/**
 * Benchmark runner for sqlite-vec
 *
 * Copyright 2026 PhotoStructure Inc.
 * MIT License (see LICENSE file)
 */

import { load as loadSqliteVec } from "@photostructure/sqlite-vec";
import { DatabaseSync } from "node:sqlite";
import type { BenchmarkConfig } from "../config.js";
import { Timer } from "../utils/timer.js";
import { BenchmarkRunner, type BuildResult, type SearchResult } from "./base.js";

/**
 * Benchmark runner for sqlite-vec
 */
export class VecRunner extends BenchmarkRunner {
  readonly name = "sqlite-vec";

  private db!: DatabaseSync;
  private searchStmt!: ReturnType<DatabaseSync["prepare"]>;
  private tableName = "bench_vectors";

  setup(_config: BenchmarkConfig): void {
    // Use in-memory database with extension loading enabled
    this.db = new DatabaseSync(":memory:", { allowExtension: true });
    this.db.enableLoadExtension(true);
    loadSqliteVec(this.db);
  }

  buildIndex(vectors: Float32Array, dim: number): BuildResult {
    const timer = new Timer();
    timer.start();

    // Create virtual table (no index build - brute force)
    console.log(`  sqlite-vec params: brute-force (no index)`);

    this.db.exec(`
      CREATE VIRTUAL TABLE ${this.tableName} USING vec0(
        embedding float[${dim}]
      )
    `);

    // Insert vectors in a single transaction (let SQLite auto-generate rowid)
    const count = vectors.length / dim;
    const insertStmt = this.db.prepare(
      `INSERT INTO ${this.tableName}(embedding) VALUES (?)`
    );

    this.db.exec("BEGIN");
    for (let i = 0; i < count; i++) {
      const vec = vectors.subarray(i * dim, (i + 1) * dim);
      insertStmt.run(vec);
    }
    this.db.exec("COMMIT");

    // Note: rowid will be auto-generated 1-based, so rowid-1 gives us the original index

    // Prepare search statement for reuse
    this.searchStmt = this.db.prepare(`
      SELECT rowid, distance
      FROM ${this.tableName}
      WHERE embedding MATCH ?
        AND k = ?
      ORDER BY distance
    `);

    const buildTime = timer.stop();

    // Measure index size
    const sizeResult = this.db
      .prepare(
        "SELECT page_count * page_size as size FROM pragma_page_count(), pragma_page_size()"
      )
      .get() as { size: number };

    return {
      buildTime,
      indexSize: sizeResult.size,
    };
  }

  search(query: Float32Array, k: number): SearchResult {
    const timer = new Timer();
    timer.start();

    const results = this.searchStmt.all(query, k) as Array<{
      rowid: number;
      distance: number;
    }>;

    const latency = timer.stop();

    return {
      // Convert SQLite rowid (1-based) back to our 0-based indices
      ids: results.map((r) => r.rowid - 1),
      distances: results.map((r) => r.distance),
      latency,
    };
  }

  cleanup(): void {
    this.db.close();
  }
}
