#!/usr/bin/env tsx
/**
 * Benchmark runner CLI
 *
 * Copyright 2026 PhotoStructure Inc.
 * MIT License (see LICENSE file)
 */

import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { BenchmarkConfig } from "../src/config.js";
import { runBenchmark } from "../src/harness.js";
import { generateAndWriteAllCharts } from "../src/reporters/chart-utils.js";
import { printResults } from "../src/reporters/console.js";
import { exportJSON } from "../src/reporters/json.js";

function parseArgs(): { profilePath: string; library?: string } {
  let profilePath = "profiles/quick.json";
  let library: string | undefined;

  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--library" && i + 1 < args.length) {
      library = args[++i];
    } else if (!args[i].startsWith("--")) {
      profilePath = args[i];
    }
  }

  return { profilePath, library };
}

async function main() {
  const { profilePath, library } = parseArgs();

  console.log(`\nLoading benchmark profile: ${profilePath}\n`);

  // Load configuration
  let config: BenchmarkConfig;
  try {
    const json = readFileSync(profilePath, "utf-8");
    config = JSON.parse(json);
  } catch (error) {
    console.error(`Failed to load profile: ${error}`);
    console.log("\nUsage: npm run bench [profile-path] [--library name]");
    console.log("\nAvailable profiles:");
    console.log("  profiles/xs.json  - 1k vectors");
    console.log("  profiles/s.json   - 10k vectors");
    console.log("  profiles/m.json   - 100k vectors");
    console.log("  profiles/l.json   - 500k vectors");
    console.log("  profiles/xl.json  - 1M vectors");
    console.log("  profiles/xxl.json - 2M vectors");
    process.exit(1);
  }

  // Filter to a single library if --library specified
  if (library) {
    const match = config.libraries.find((l) => l.name === library);
    if (!match) {
      console.error(`Unknown library: ${library}`);
      console.error(`Available: ${config.libraries.map((l) => l.name).join(", ")}`);
      process.exit(1);
    }
    config = { ...config, libraries: [match] };
  }

  console.log(`Benchmark: ${config.name}\n`);

  // Run benchmark
  const results = await runBenchmark(config);

  // Print results to console
  printResults(results);

  // Export to JSON
  const rootDir = resolve(import.meta.dirname, "..");
  const resultsDir = join(rootDir, "results");
  mkdirSync(resultsDir, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outputPath = join(resultsDir, `results-${timestamp}.json`);
  exportJSON(results, outputPath);

  // Generate SVG charts (per-profile bars + scaling lines)
  generateAndWriteAllCharts(results, resultsDir, join(rootDir, "charts"));
}

main().catch((error) => {
  console.error("\nBenchmark failed:", error);
  process.exit(1);
});
