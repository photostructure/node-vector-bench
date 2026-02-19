#!/usr/bin/env tsx
/**
 * Ground truth preparation script
 *
 * Pre-computes brute-force exact k-NN ground truth for each dataset config.
 * Vectors are generated deterministically from seed (no binary files needed).
 *
 * Reads dataset configs from profile JSONs to stay in sync with benchmarks.
 *
 * Copyright 2026 PhotoStructure Inc.
 * MIT License (see LICENSE file)
 */

import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { BenchmarkConfig } from "../src/config.js";
import { GROUND_TRUTH_K, QUERY_COUNT } from "../src/config.js";
import { generateDataset } from "../src/dataset.js";
import { loadOrComputeGroundTruth } from "../src/ground-truth.js";

function main() {
  const rootDir = resolve(import.meta.dirname, "..");

  console.log("\n=== Preparing Ground Truth ===\n");

  mkdirSync(join(rootDir, "datasets/ground-truth"), { recursive: true });

  const profileDir = join(rootDir, "profiles");
  const profileFiles = readdirSync(profileDir)
    .filter((f) => f.endsWith(".json"))
    .sort();

  for (const file of profileFiles) {
    const profilePath = join(profileDir, file);
    const config: BenchmarkConfig = JSON.parse(
      readFileSync(profilePath, "utf-8")
    );

    const gtPath = config.metrics.groundTruthPath;
    if (!gtPath) {
      console.log(`\n${file}: no groundTruthPath configured, skipping`);
      continue;
    }

    if (existsSync(gtPath)) {
      console.log(`\n${config.dataset.name} ground truth exists, skipping`);
      continue;
    }

    const totalCount = config.dataset.count + QUERY_COUNT;
    console.log(
      `\nGenerating ${config.dataset.name} (${totalCount} vectors, ${config.dataset.dim}d) and computing ground truth (k=${GROUND_TRUTH_K})...`
    );

    const { vectors, queryVectors, dim } = generateDataset(config.dataset);

    loadOrComputeGroundTruth(vectors, queryVectors, dim, GROUND_TRUTH_K, gtPath);
    console.log(`  Ground truth saved to ${gtPath}`);
  }

  console.log("\n\nAll ground truth prepared.\n");
  console.log("Run benchmarks:");
  console.log("  npm run bench:xs   - 1k vectors");
  console.log("  npm run bench:s    - 10k vectors");
  console.log("  npm run bench:m    - 100k vectors");
  console.log("  npm run bench:l    - 500k vectors");
  console.log("  npm run bench:xl   - 1M vectors");
  console.log("  npm run bench:xxl  - 2M vectors\n");
}

main();
