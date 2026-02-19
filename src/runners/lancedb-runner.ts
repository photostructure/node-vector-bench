/**
 * Benchmark runner for LanceDB (IVF_PQ)
 *
 * Copyright 2026 PhotoStructure Inc.
 * MIT License (see LICENSE file)
 */

import * as lancedb from "@lancedb/lancedb";
import type { Connection, Table, VectorQuery } from "@lancedb/lancedb";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BenchmarkConfig } from "../config.js";
import { Timer } from "../utils/timer.js";
import { BenchmarkRunner, type BuildResult, type SearchResult } from "./base.js";

/**
 * Benchmark runner for LanceDB
 *
 * Uses IVF_PQ index by default. Can also run without an index (flat scan)
 * for comparison.
 */
export class LanceDBRunner extends BenchmarkRunner {
  readonly name = "lancedb";

  private db!: Connection;
  private table!: Table;
  private config!: BenchmarkConfig;
  private tempDir: string | null = null;
  private nprobes = 20;
  private refineFactor: number | undefined;

  async setup(config: BenchmarkConfig): Promise<void> {
    this.config = config;
    this.nprobes = config.lancedb?.nprobes ?? 20;
    this.refineFactor = config.lancedb?.refineFactor;

    // LanceDB needs a directory for its lance format files
    this.tempDir = mkdtempSync(join(tmpdir(), "lancedb-bench-"));
    this.db = await lancedb.connect(this.tempDir);
  }

  async buildIndex(vectors: Float32Array, dim: number): Promise<BuildResult> {
    const timer = new Timer();
    timer.start();

    const count = vectors.length / dim;
    const metric = this.config.lancedb?.metric ?? "l2";
    const indexType = this.config.lancedb?.indexType ?? "ivf_pq";

    // Insert vectors in batches. LanceDB's Node.js API doesn't support passing
    // raw Arrow tables from an external apache-arrow module (different module
    // instances cause serialization failures). Use row objects with subarray to
    // avoid an extra copy per vector.
    const BATCH_SIZE = 10_000;

    for (let start = 0; start < count; start += BATCH_SIZE) {
      const end = Math.min(start + BATCH_SIZE, count);
      const rows: Array<{ vector: number[]; id: number }> = [];

      for (let i = start; i < end; i++) {
        rows.push({
          vector: Array.from(vectors.subarray(i * dim, (i + 1) * dim)),
          id: i,
        });
      }

      if (start === 0) {
        this.table = await this.db.createTable("vectors", rows);
      } else {
        await this.table.add(rows);
      }
    }

    // Create ANN index if requested
    if (indexType !== "none") {
      const numPartitions = this.config.lancedb?.numPartitions;
      const numSubVectors = this.config.lancedb?.numSubVectors;

      let indexConfig: lancedb.Index;
      if (indexType === "ivf_flat") {
        indexConfig = lancedb.Index.ivfFlat({
          numPartitions,
          distanceType: metric,
        });
      } else {
        indexConfig = lancedb.Index.ivfPq({
          numPartitions,
          numSubVectors,
          distanceType: metric,
        });
      }

      console.log(
        `  LanceDB params: index=${indexType}, metric=${metric}, ` +
          `nprobes=${this.nprobes}` +
          (numPartitions ? `, partitions=${numPartitions}` : "") +
          (numSubVectors ? `, subvectors=${numSubVectors}` : "")
      );

      await this.table.createIndex("vector", { config: indexConfig });
    } else {
      console.log(`  LanceDB params: index=none (flat scan), metric=${metric}`);
    }

    const buildTime = timer.stop();

    // Measure index size via table stats
    const stats = await this.table.stats();
    const indexSize = Number(stats.totalBytes);

    return { buildTime, indexSize };
  }

  async search(query: Float32Array, k: number): Promise<SearchResult> {
    const timer = new Timer();
    timer.start();

    let queryBuilder = (
      this.table
        .search(Array.from(query))
        .select(["id", "_distance"])
        .limit(k) as VectorQuery
    ).nprobes(this.nprobes);

    if (this.refineFactor != null) {
      queryBuilder = queryBuilder.refineFactor(this.refineFactor);
    }

    const results: Array<{ id: number; _distance: number }> =
      await queryBuilder.toArray();

    const latency = timer.stop();

    return {
      ids: results.map((r) => r.id),
      distances: results.map((r) => r._distance),
      latency,
    };
  }

  async cleanup(): Promise<void> {
    if (this.tempDir) {
      try {
        rmSync(this.tempDir, { recursive: true, force: true });
      } catch {
        // ignore cleanup errors
      }
      this.tempDir = null;
    }
  }
}
