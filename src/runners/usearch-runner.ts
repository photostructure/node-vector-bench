/**
 * Benchmark runner for USearch (HNSW)
 *
 * Copyright 2026 PhotoStructure Inc.
 * MIT License (see LICENSE file)
 */

import { statSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Index, MetricKind, ScalarKind } from "usearch";
import type { BenchmarkConfig } from "../config.js";
import { Timer } from "../utils/timer.js";
import { BenchmarkRunner, type BuildResult, type SearchResult } from "./base.js";

/**
 * Map our metric names to USearch MetricKind
 */
function mapMetric(metric: "cosine" | "euclidean" | "dot"): MetricKind {
  switch (metric) {
    case "euclidean":
      return MetricKind.L2sq;
    case "cosine":
      return MetricKind.Cos;
    case "dot":
      return MetricKind.IP;
  }
}

/**
 * Benchmark runner for USearch (HNSW)
 *
 * Uses batch multi-threaded insertion for index construction and
 * single-threaded search for fair latency comparison.
 */
export class USearchRunner extends BenchmarkRunner {
  readonly name = "usearch";

  private index!: Index;
  private config!: BenchmarkConfig;
  private tempPath: string | null = null;

  setup(config: BenchmarkConfig): void {
    this.config = config;
  }

  buildIndex(vectors: Float32Array, dim: number): BuildResult {
    const timer = new Timer();
    timer.start();

    // Tuned for 512d embeddings: M=24 for sufficient graph connectivity in
    // high-dimensional spaces (default 16 is too sparse above 256d),
    // ef_construction=200 for high-quality graph, ef_search=400 for recall.
    const connectivity = this.config.usearch?.connectivity ?? 24;
    const expansionAdd = this.config.usearch?.expansionAdd ?? 200;
    const expansionSearch = this.config.usearch?.expansionSearch ?? 400;
    const metricName = this.config.usearch?.metric ?? "euclidean";
    const metric = mapMetric(metricName);
    const quantization =
      this.config.usearch?.quantization === "f16"
        ? ScalarKind.F16
        : ScalarKind.F32;

    // Ensure expansion_search >= 2*max(k) for reasonable recall
    const maxK = Math.max(...this.config.queries.k);
    const effectiveExpansionSearch = Math.max(expansionSearch, maxK * 2);

    this.index = new Index({
      dimensions: dim,
      metric,
      quantization,
      connectivity,
      expansion_add: expansionAdd,
      expansion_search: effectiveExpansionSearch,
      multi: false,
    });

    console.log(
      `  USearch params: M=${this.index.connectivity()}, ` +
        `ef_construction=${expansionAdd}, ` +
        `ef_search=${effectiveExpansionSearch}, ` +
        `quantization=${this.config.usearch?.quantization ?? "f32"}`
    );

    // Batch insert all vectors with multi-threaded graph construction
    const count = vectors.length / dim;
    const keys = new BigUint64Array(count);
    for (let i = 0; i < count; i++) {
      keys[i] = BigInt(i);
    }
    this.index.add(keys, vectors, 0); // 0 = use all available cores

    const buildTime = timer.stop();

    // Measure index size by saving to temp file
    this.tempPath = join(tmpdir(), `usearch-bench-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.index`);
    this.index.save(this.tempPath);
    const indexSize = statSync(this.tempPath).size;

    return { buildTime, indexSize };
  }

  search(query: Float32Array, k: number): SearchResult {
    const timer = new Timer();
    timer.start();

    // Single-threaded search for fair comparison
    const results = this.index.search(query, k, 1);

    const latency = timer.stop();

    return {
      ids: Array.from(results.keys).map(Number),
      distances: Array.from(results.distances),
      latency,
    };
  }

  cleanup(): void {
    if (this.tempPath) {
      try {
        unlinkSync(this.tempPath);
      } catch {
        // ignore cleanup errors
      }
      this.tempPath = null;
    }
  }
}
