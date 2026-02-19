/**
 * Shared chart generation utilities
 *
 * Copyright 2026 PhotoStructure Inc.
 * MIT License (see LICENSE file)
 */

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BenchmarkResult, ExportedResults } from "../config.js";
import { generateScalingCharts, generateSvgCharts } from "./svg.js";

/**
 * Load all results files from a directory, keeping only the most recent per profile name.
 */
export function loadAllProfiles(dir: string): ExportedResults[] {
  const files = readdirSync(dir)
    .filter((f) => f.startsWith("results-") && f.endsWith(".json"))
    .sort()
    .map((f) => join(dir, f));

  const byProfile = new Map<string, ExportedResults>();
  for (const file of files) {
    const exported: ExportedResults = JSON.parse(readFileSync(file, "utf-8"));
    if (exported.results.length === 0) continue;
    const profileName = exported.results[0].config.name;
    byProfile.set(profileName, exported); // later file wins (sorted ascending)
  }

  return [...byProfile.values()];
}

/**
 * Write chart SVGs to a directory.
 */
export function writeCharts(
  charts: Map<string, string>,
  outDir: string
): void {
  for (const [filename, svg] of charts) {
    const outPath = join(outDir, filename);
    writeFileSync(outPath, svg);
    console.log(`  ${outPath}`);
  }
}

/**
 * Generate all charts (per-profile bars + scaling lines) and write them to disk.
 *
 * @param results - Current benchmark results for per-profile bar charts
 * @param resultsDir - Directory containing all results-*.json files for scaling charts
 * @param chartsDir - Output directory for SVG files
 * @returns Total number of charts generated
 */
export function generateAndWriteAllCharts(
  results: BenchmarkResult[],
  resultsDir: string,
  chartsDir: string
): number {
  mkdirSync(chartsDir, { recursive: true });

  // Per-profile bar charts
  const barCharts = generateSvgCharts(results);
  writeCharts(barCharts, chartsDir);

  // Scaling charts (need 2+ profiles)
  let scalingCount = 0;
  const profiles = loadAllProfiles(resultsDir);
  if (profiles.length >= 2) {
    const scalingCharts = generateScalingCharts(profiles);
    writeCharts(scalingCharts, chartsDir);
    scalingCount = scalingCharts.size;
  }

  const total = barCharts.size + scalingCount;
  console.log(`Generated ${total} charts\n`);
  return total;
}
