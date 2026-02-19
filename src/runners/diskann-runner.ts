/**
 * Benchmark runner for sqlite-diskann
 *
 * Copyright 2026 PhotoStructure Inc.
 * MIT License (see LICENSE file)
 */

import { getExtensionPath } from "@photostructure/sqlite-diskann";
import { DatabaseSync } from "node:sqlite";
import type { BenchmarkConfig } from "../config.js";
import { Timer } from "../utils/timer.js";
import { BenchmarkRunner, type BuildResult, type SearchResult } from "./base.js";

/**
 * Benchmark runner for sqlite-diskann (DiskANN graph index)
 *
 * Uses raw SQL to avoid type incompatibilities between node:sqlite's
 * DatabaseSync and sqlite-diskann's DatabaseLike interface (the .d.ts
 * was built against an older node:sqlite where changes was number-only).
 */
export class DiskAnnRunner extends BenchmarkRunner {
  readonly name = "sqlite-diskann";

  private db!: DatabaseSync;
  private searchStmt!: ReturnType<DatabaseSync["prepare"]>;
  private config!: BenchmarkConfig;
  private readonly tableName = "bench_vectors";

  setup(config: BenchmarkConfig): void {
    this.config = config;
    this.db = new DatabaseSync(":memory:", { allowExtension: true });
    this.db.enableLoadExtension(true);

    const extPath = getExtensionPath().replace(/\.(so|dylib|dll)$/, "");
    this.db.loadExtension(extPath);
  }

  buildIndex(vectors: Float32Array, dim: number): BuildResult {
    const timer = new Timer();
    timer.start();

    const cfg = this.config.diskann ?? {};
    const metric = cfg.metric ?? "euclidean";
    const maxDegree = cfg.maxDegree ?? 32;
    const buildSearchListSize = cfg.buildSearchListSize ?? 100;

    console.log(
      `  DiskANN params: metric=${metric}, max_degree=${maxDegree}, ` +
        `build_search_list_size=${buildSearchListSize}` +
        (cfg.searchListSize != null ? `, search_list_size=${cfg.searchListSize}` : "")
    );

    this.db.exec(`
      CREATE VIRTUAL TABLE ${this.tableName} USING diskann(
        dimension=${dim},
        metric=${metric},
        max_degree=${maxDegree},
        build_search_list_size=${buildSearchListSize}
      )
    `);

    // Insert vectors with explicit 1-based rowids
    const count = vectors.length / dim;
    const insertStmt = this.db.prepare(
      `INSERT INTO ${this.tableName}(rowid, vector) VALUES (?, ?)`
    );

    this.db.exec("BEGIN");
    for (let i = 0; i < count; i++) {
      const vec = vectors.subarray(i * dim, (i + 1) * dim);
      insertStmt.run(i + 1, vec);
    }
    this.db.exec("COMMIT");

    const buildTime = timer.stop();

    // Prepare search statement for reuse
    const searchListSize = cfg.searchListSize;
    if (searchListSize != null) {
      this.searchStmt = this.db.prepare(`
        SELECT rowid, distance
        FROM ${this.tableName}
        WHERE vector MATCH ? AND k = ? AND search_list_size = ${searchListSize}
      `);
    } else {
      this.searchStmt = this.db.prepare(`
        SELECT rowid, distance
        FROM ${this.tableName}
        WHERE vector MATCH ? AND k = ?
      `);
    }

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
      // Convert 1-based rowid back to 0-based index
      ids: results.map((r) => r.rowid - 1),
      distances: results.map((r) => r.distance),
      latency,
    };
  }

  cleanup(): void {
    this.db.close();
  }
}
