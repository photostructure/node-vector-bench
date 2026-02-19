#!/usr/bin/env tsx
/**
 * Generate SVG charts from benchmark results
 *
 * Usage:
 *   npm run charts                                    # all results: per-profile bars + scaling lines
 *   npm run charts -- results/results-XXXX.json     # single results file: per-profile bars only
 *
 * Copyright 2026 PhotoStructure Inc.
 * MIT License (see LICENSE file)
 */

import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { ExportedResults } from "../src/config.js";
import { loadAllProfiles, writeCharts } from "../src/reporters/chart-utils.js";
import { generateScalingCharts, generateSvgCharts } from "../src/reporters/svg.js";

function main() {
  const rootDir = resolve(import.meta.dirname, "..");
  const outDir = join(rootDir, "charts");
  mkdirSync(outDir, { recursive: true });

  let totalCharts = 0;
  const specificFile = process.argv[2];

  if (specificFile) {
    // Single file: per-profile bar charts only
    console.log(`Reading results from ${specificFile}`);
    const exported: ExportedResults = JSON.parse(readFileSync(specificFile, "utf-8"));
    const charts = generateSvgCharts(exported.results);
    writeCharts(charts, outDir);
    totalCharts += charts.size;
  } else {
    // All files: per-profile bars for latest of each + scaling line charts
    const resultsDir = join(rootDir, "results");
    const profiles = loadAllProfiles(resultsDir);

    if (profiles.length === 0) {
      throw new Error(
        `No results-*.json files found in ${resultsDir}. Run a benchmark first: npm run bench:m`,
      );
    }

    for (const profile of profiles) {
      const name = profile.results[0]?.config.name ?? "unknown";
      console.log(`\nProfile: ${name}`);
      const charts = generateSvgCharts(profile.results);
      writeCharts(charts, outDir);
      totalCharts += charts.size;
    }

    // Scaling charts (need 2+ profiles)
    if (profiles.length >= 2) {
      console.log("\nScaling charts:");
      const scalingCharts = generateScalingCharts(profiles);
      writeCharts(scalingCharts, outDir);
      totalCharts += scalingCharts.size;
    }
  }

  console.log(`\nGenerated ${totalCharts} charts in ${outDir}`);
}

main();
