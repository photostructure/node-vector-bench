/**
 * Main benchmark orchestration
 *
 * Copyright 2026 PhotoStructure Inc.
 * MIT License (see LICENSE file)
 */

import type { BenchmarkConfig, BenchmarkResult, SearchStats } from "./config.js";
import { generateDataset } from "./dataset.js";
import { type GroundTruth, loadOrComputeGroundTruth } from "./ground-truth.js";
import { computeRecallAtK, computeStats } from "./metrics.js";
import type { BenchmarkRunner } from "./runners/base.js";
import { DiskAnnRunner } from "./runners/diskann-runner.js";
import { DuckDBVSSRunner } from "./runners/duckdb-vss-runner.js";
import { LanceDBRunner } from "./runners/lancedb-runner.js";
import { USearchRunner } from "./runners/usearch-runner.js";
import { VecRunner } from "./runners/vec-runner.js";

/**
 * The distance metric used by sqlite-vec for ground truth computation.
 * Recall is only meaningful when the ANN library uses a compatible metric.
 */
const GROUND_TRUTH_METRIC = "euclidean";

/**
 * Metrics that produce the same ranking as L2 ground truth.
 * L2sq is monotonically related to L2 (same ordering).
 */
const L2_COMPATIBLE_METRICS = new Set(["euclidean", "l2sq"]);

/**
 * Create a runner for the specified library
 */
function createRunner(name: string): BenchmarkRunner {
  switch (name) {
    case "vec":
      return new VecRunner();
    case "usearch":
      return new USearchRunner();
    case "lancedb":
      return new LanceDBRunner();
    case "duckdb-vss":
      return new DuckDBVSSRunner();
    case "diskann":
      return new DiskAnnRunner();
    default:
      throw new Error(`Unknown library: ${name}`);
  }
}

/**
 * Find libraries with metrics incompatible with L2 ground truth.
 * Returns an array of "library: metric" strings for offending libraries.
 */
function findIncompatibleMetrics(config: BenchmarkConfig): string[] {
  const incompatible: string[] = [];

  for (const lib of config.libraries) {
    if (lib.name === "usearch") {
      const metric = config.usearch?.metric ?? "euclidean";
      if (!L2_COMPATIBLE_METRICS.has(metric)) incompatible.push(`usearch: "${metric}"`);
    }
    if (lib.name === "lancedb") {
      const metric = config.lancedb?.metric ?? "l2";
      if (metric !== "l2") incompatible.push(`lancedb: "${metric}"`);
    }
    if (lib.name === "duckdb-vss") {
      const metric = config.duckdb?.metric ?? "l2sq";
      if (!L2_COMPATIBLE_METRICS.has(metric)) incompatible.push(`duckdb-vss: "${metric}"`);
    }
    if (lib.name === "diskann") {
      const metric = config.diskann?.metric ?? "euclidean";
      if (!L2_COMPATIBLE_METRICS.has(metric)) incompatible.push(`diskann: "${metric}"`);
    }
  }
  return incompatible;
}

/**
 * Run benchmark with the given configuration
 *
 * @param config - Benchmark configuration
 * @returns Array of benchmark results
 */
export async function runBenchmark(
  config: BenchmarkConfig
): Promise<BenchmarkResult[]> {
  const results: BenchmarkResult[] = [];

  console.log(`\n=== Generating dataset: ${config.dataset.name} ===\n`);

  // 1. Generate dataset deterministically from seed
  const { vectors, queryVectors, dim, count, queryCount } = generateDataset(
    config.dataset
  );

  console.log(
    `Generated ${count} index vectors + ${queryCount} held-out query vectors (${dim}d)\n`
  );

  // 2. Metric consistency check
  if (config.metrics.computeRecall) {
    const incompatible = findIncompatibleMetrics(config);
    if (incompatible.length > 0) {
      throw new Error(
        `Metric mismatch: ground truth uses ${GROUND_TRUTH_METRIC} distance, ` +
          `but incompatible metric configured for: ${incompatible.join(", ")}. ` +
          `Recall computation would be invalid. ` +
          `Set metrics to "euclidean"/"l2"/"l2sq" or disable computeRecall.`
      );
    }
  }

  // 3. Load or compute ground truth using held-out query vectors
  let groundTruth: GroundTruth | undefined;

  if (config.metrics.computeRecall) {
    if (config.queries.k.length === 0) {
      throw new Error("config.queries.k is empty");
    }
    const maxK = Math.max(...config.queries.k);

    console.log(
      `Computing ground truth for ${queryCount} held-out queries (k=${maxK})...`
    );

    groundTruth = loadOrComputeGroundTruth(
      vectors,
      queryVectors,
      dim,
      maxK,
      config.metrics.groundTruthPath
    );

    console.log(`Ground truth ready\n`);
  }

  // 4. Extract query vectors into individual Float32Arrays
  const queries: Float32Array[] = [];
  for (let i = 0; i < queryCount; i++) {
    queries.push(queryVectors.subarray(i * dim, (i + 1) * dim));
  }

  // 5. Run benchmarks for each library
  for (const libConfig of config.libraries) {
    const label = libConfig.name;

    console.log(`\n=== Benchmarking ${label} ===\n`);

    const runner = createRunner(libConfig.name);

    try {
      await runner.setup(config);

      // Build index (only index vectors, not query vectors)
      console.log(`Building index...`);
      const buildResult = await runner.buildIndex(vectors, dim);
      const { buildTime, indexSize } = buildResult;
      console.log(
        `  Build time: ${(buildTime / 1000).toFixed(1)}s, Index size: ${(indexSize / 1024 / 1024).toFixed(1)} MB\n`
      );

      // Warmup
      if (config.metrics.warmupQueries > 0) {
        console.log(`Warming up with ${config.metrics.warmupQueries} queries...`);
        for (let i = 0; i < config.metrics.warmupQueries; i++) {
          await runner.search(queries[i % queries.length], config.queries.k[0]);
        }
        console.log(`Warmup complete\n`);
      }

      // Run searches for each k
      const searchStats: SearchStats[] = [];

      for (const k of config.queries.k) {
        console.log(`Running searches (k=${k})...`);

        const latencies: number[] = [];
        const recalls: number[] = [];

        for (let i = 0; i < queries.length; i++) {
          const searchResult = await runner.search(queries[i], k);
          const { ids, latency } = searchResult;
          latencies.push(latency);

          // Compute recall if ground truth available
          if (groundTruth) {
            const gtIds = groundTruth.neighbors[i].slice(0, k);
            const recall = computeRecallAtK(ids, gtIds);
            recalls.push(recall);
          }
        }

        // Compute statistics
        const stats = computeStats(latencies);
        const totalTime = latencies.reduce((a, b) => a + b, 0);
        const qps = (1000 * queries.length) / totalTime;
        const avgRecall =
          recalls.length > 0
            ? recalls.reduce((a, b) => a + b) / recalls.length
            : undefined;

        searchStats.push({
          k,
          totalQueries: queries.length,
          totalTime,
          latencyP50: stats.p50,
          latencyP95: stats.p95,
          latencyP99: stats.p99,
          qps,
          recall: avgRecall,
        });

        console.log(
          `  QPS: ${qps.toFixed(0)}, p50: ${stats.p50.toFixed(2)}ms, Recall: ${avgRecall ? (avgRecall * 100).toFixed(1) + "%" : "N/A"}\n`
        );
      }

      // Collect results
      results.push({
        config,
        library: runner.name,
        params: libConfig.params ?? {},
        buildTime,
        indexSize,
        search: searchStats,
      });
    } finally {
      await runner.cleanup();
    }
  }

  return results;
}
