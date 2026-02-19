#!/usr/bin/env tsx
/**
 * Isolated benchmark runner — runs each library in a separate process
 * wrapped with \time to get accurate peak RSS and CPU measurements.
 *
 * Copyright 2026 PhotoStructure Inc.
 * MIT License (see LICENSE file)
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { BenchmarkConfig, BenchmarkResult, ExportedResults } from "../src/config.js";
import { generateAndWriteAllCharts } from "../src/reporters/chart-utils.js";
import { printResults } from "../src/reporters/console.js";
import { exportJSON } from "../src/reporters/json.js";

/** Format string for \time: wall,user,sys,peakRssKb,majorFaults,minorFaults,volCSW,involCSW,exit */
const TIME_FORMAT = "%e,%U,%S,%M,%F,%R,%w,%c,%x";

interface TimeResult {
  peakRssKb: number;
  userTimeSec: number;
  sysTimeSec: number;
  wallTimeSec: number;
  majorFaults: number;
  minorFaults: number;
}

function parseTimeOutput(csv: string): TimeResult {
  const parts = csv.trim().split(",");
  if (parts.length < 6) {
    throw new Error(`Failed to parse \\time output: "${csv}"`);
  }
  return {
    wallTimeSec: parseFloat(parts[0]),
    userTimeSec: parseFloat(parts[1]),
    sysTimeSec: parseFloat(parts[2]),
    peakRssKb: parseInt(parts[3], 10),
    majorFaults: parseInt(parts[4], 10),
    minorFaults: parseInt(parts[5], 10),
  };
}

/**
 * Run a single library benchmark in an isolated process with \time measurement.
 *
 * Returns the benchmark results with resource usage attached.
 */
function runLibraryIsolated(
  profilePath: string,
  library: string,
): { results: BenchmarkResult[]; time: TimeResult } {
  const timeOutputFile = join(tmpdir(), `vecbench-time-${library}-${Date.now()}.txt`);

  const rootDir = resolve(import.meta.dirname, "..");
  const benchScript = join(rootDir, "scripts", "run-benchmark.ts");

  // Build the inner command that node will execute
  const nodeArgs = [
    "--max-old-space-size=16384",
    "--import", "tsx/esm",
    benchScript,
    profilePath,
    "--library", library,
  ];

  console.log(`\n${"=".repeat(60)}`);
  console.log(`Running ${library} in isolated process...`);
  console.log(`${"=".repeat(60)}\n`);

  try {
    // Run with \time wrapper, capturing time output to file
    const stdout = execFileSync("/usr/bin/time", [
      "-f", TIME_FORMAT,
      "-o", timeOutputFile,
      "node",
      ...nodeArgs,
    ], {
      cwd: rootDir,
      encoding: "utf-8",
      stdio: ["inherit", "pipe", "inherit"],
      maxBuffer: 50 * 1024 * 1024,
      timeout: 30 * 60 * 1000, // 30 minutes max per library
    });

    // Print the child's stdout (benchmark output)
    process.stdout.write(stdout);

    // Parse \time output
    const timeOutput = readFileSync(timeOutputFile, "utf-8");
    const time = parseTimeOutput(timeOutput);

    console.log(
      `  Resource usage: peak RSS ${(time.peakRssKb / 1024).toFixed(0)} MB, ` +
      `CPU ${(time.userTimeSec + time.sysTimeSec).toFixed(1)}s ` +
      `(${time.userTimeSec.toFixed(1)}u + ${time.sysTimeSec.toFixed(1)}s), ` +
      `wall ${time.wallTimeSec.toFixed(1)}s`
    );

    // Find the results JSON file that run-benchmark.ts wrote
    const resultsDir = join(rootDir, "results");
    const resultFiles = readdirSync(resultsDir)
      .filter((f) => f.startsWith("results-") && f.endsWith(".json"))
      .sort();
    const latestResultFile = resultFiles[resultFiles.length - 1];

    if (!latestResultFile) {
      throw new Error(`No results file found after running ${library}`);
    }

    const exported: ExportedResults = JSON.parse(
      readFileSync(join(resultsDir, latestResultFile), "utf-8")
    );

    // Attach resource usage to each result
    for (const result of exported.results) {
      result.resourceUsage = {
        peakRssKb: time.peakRssKb,
        userTimeSec: time.userTimeSec,
        sysTimeSec: time.sysTimeSec,
        wallTimeSec: time.wallTimeSec,
        majorFaults: time.majorFaults,
        minorFaults: time.minorFaults,
      };
    }

    return { results: exported.results, time };
  } finally {
    // Clean up temp files
    try { unlinkSync(timeOutputFile); } catch { /* ignore */ }
  }
}

async function main() {
  const profilePath = process.argv[2] ?? "profiles/quick.json";

  console.log(`\nIsolated benchmark runner: ${profilePath}\n`);

  // Load configuration to get the library list
  let config: BenchmarkConfig;
  try {
    const json = readFileSync(profilePath, "utf-8");
    config = JSON.parse(json);
  } catch (error) {
    console.error(`Failed to load profile: ${error}`);
    process.exit(1);
  }

  console.log(`Profile: ${config.name}`);
  console.log(`Libraries: ${config.libraries.map((l) => l.name).join(", ")}\n`);

  // Run each library in isolation
  const allResults: BenchmarkResult[] = [];

  for (const libConfig of config.libraries) {
    const { results } = runLibraryIsolated(profilePath, libConfig.name);
    allResults.push(...results);
  }

  // Print combined results
  console.log("\n" + "=".repeat(60));
  console.log("Combined Results (with resource usage)");
  console.log("=".repeat(60));
  printResults(allResults);

  // Print resource usage summary
  console.log("=== Resource Usage ===\n");
  for (const result of allResults) {
    if (result.resourceUsage) {
      const ru = result.resourceUsage;
      console.log(
        `${result.library}: peak RSS ${(ru.peakRssKb / 1024).toFixed(0)} MB, ` +
        `CPU ${(ru.userTimeSec + ru.sysTimeSec).toFixed(1)}s, ` +
        `wall ${ru.wallTimeSec.toFixed(1)}s`
      );
    }
  }
  console.log("");

  // Export combined results with resource usage
  const rootDir = resolve(import.meta.dirname, "..");
  const resultsOutDir = join(rootDir, "results");
  mkdirSync(resultsOutDir, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outputPath = join(resultsOutDir, `results-${timestamp}.json`);
  exportJSON(allResults, outputPath);

  // Generate SVG charts (per-profile bars + scaling lines)
  generateAndWriteAllCharts(allResults, resultsOutDir, join(rootDir, "charts"));
}

main().catch((error) => {
  console.error("\nBenchmark failed:", error);
  process.exit(1);
});
