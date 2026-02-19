/**
 * Benchmark runner for DuckDB VSS (HNSW)
 *
 * Copyright 2026 PhotoStructure Inc.
 * MIT License (see LICENSE file)
 */

import {
  ARRAY,
  arrayValue,
  DuckDBConnection,
  DuckDBInstance,
  FLOAT,
} from "@duckdb/node-api";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BenchmarkConfig } from "../config.js";
import { Timer } from "../utils/timer.js";
import { BenchmarkRunner, type BuildResult, type SearchResult } from "./base.js";

/**
 * Benchmark runner for DuckDB with VSS (Vector Similarity Search) extension.
 *
 * Uses HNSW index for approximate nearest neighbor search.
 */
export class DuckDBVSSRunner extends BenchmarkRunner {
  readonly name = "duckdb-vss";

  private instance!: DuckDBInstance;
  private connection!: DuckDBConnection;
  private config!: BenchmarkConfig;
  private tempDir: string | null = null;
  private dbPath!: string;
  private dim!: number;

  async setup(config: BenchmarkConfig): Promise<void> {
    this.config = config;

    this.tempDir = mkdtempSync(join(tmpdir(), "duckdb-vss-bench-"));
    this.dbPath = join(this.tempDir, "bench.duckdb");

    this.instance = await DuckDBInstance.create(this.dbPath);
    this.connection = await this.instance.connect();

    // Load VSS extension and enable persistent HNSW indexes
    await this.connection.run("INSTALL vss;");
    await this.connection.run("LOAD vss;");
    await this.connection.run(
      "SET hnsw_enable_experimental_persistence = true;"
    );
  }

  async buildIndex(vectors: Float32Array, dim: number): Promise<BuildResult> {
    this.dim = dim;
    const timer = new Timer();
    timer.start();

    const count = vectors.length / dim;
    const duckdbConfig = this.config.duckdb;
    const createIndex = duckdbConfig?.createIndex !== false;
    const metric = duckdbConfig?.metric ?? "l2sq";

    // Create table with fixed-size FLOAT array column
    await this.connection.run(
      `CREATE TABLE vectors (id INTEGER, vec FLOAT[${dim}]);`
    );

    // Batch insert using appender (fast sync bulk-load API)
    const appender = await this.connection.createAppender("vectors");
    const vecType = ARRAY(FLOAT, dim);

    for (let i = 0; i < count; i++) {
      appender.appendInteger(i);
      const vecSlice = Array.from(vectors.subarray(i * dim, (i + 1) * dim));
      appender.appendArray(arrayValue(vecSlice), vecType);
      appender.endRow();
    }
    appender.flushSync();
    appender.closeSync();

    // Create HNSW index if requested
    if (createIndex) {
      const M = duckdbConfig?.M;
      const efConstruction = duckdbConfig?.efConstruction;

      const withClauses: string[] = [`metric = '${metric}'`];
      if (M != null) withClauses.push(`M = ${M}`);
      if (efConstruction != null)
        withClauses.push(`ef_construction = ${efConstruction}`);

      const indexSql =
        `CREATE INDEX hnsw_idx ON vectors USING HNSW (vec)` +
        ` WITH (${withClauses.join(", ")});`;

      console.log(
        `  DuckDB params: metric=${metric}` +
          (M != null ? `, M=${M}` : "") +
          (efConstruction != null ? `, ef_construction=${efConstruction}` : "")
      );

      await this.connection.run(indexSql);
    } else {
      console.log(`  DuckDB params: index=none (flat scan), metric=${metric}`);
    }

    // Set ef_search for query time
    const efSearch = duckdbConfig?.efSearch;
    if (efSearch != null) {
      await this.connection.run(`SET hnsw_ef_search = ${efSearch};`);
      console.log(`  DuckDB ef_search=${efSearch}`);
    }

    const buildTime = timer.stop();

    // Checkpoint to flush WAL to disk for accurate size measurement
    await this.connection.run("CHECKPOINT;");

    // Measure on-disk size
    const indexSize = statSync(this.dbPath).size;

    return { buildTime, indexSize };
  }

  async search(query: Float32Array, k: number): Promise<SearchResult> {
    const timer = new Timer();
    timer.start();

    // Use SQL literal for vector parameter to avoid potential binding issues
    // with the FLOAT[] type in the current @duckdb/node-api.
    // NOTE: ORDER BY must use array_distance() directly (not the alias) so
    // DuckDB's HNSW index intercepts the query plan.
    const vecLiteral = `[${Array.from(query).join(",")}]::FLOAT[${this.dim}]`;
    const sql =
      `SELECT id, array_distance(vec, ${vecLiteral}) AS distance ` +
      `FROM vectors ` +
      `ORDER BY array_distance(vec, ${vecLiteral}) ` +
      `LIMIT ${k};`;

    const reader = await this.connection.runAndReadAll(sql);
    const rows = reader.getRowsJson();

    const latency = timer.stop();

    const ids: number[] = [];
    const distances: number[] = [];
    for (const row of rows) {
      ids.push(row[0] as number);
      distances.push(row[1] as number);
    }

    return { ids, distances, latency };
  }

  async cleanup(): Promise<void> {
    try {
      this.connection?.closeSync();
    } catch {
      // ignore
    }
    try {
      this.instance?.closeSync();
    } catch {
      // ignore
    }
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
