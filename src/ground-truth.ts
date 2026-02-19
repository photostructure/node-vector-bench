/**
 * Ground truth computation using brute-force exact search
 *
 * Copyright 2026 PhotoStructure Inc.
 * MIT License (see LICENSE file)
 */

import { load as loadSqliteVec } from "@photostructure/sqlite-vec";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

/**
 * Ground truth nearest neighbors
 */
export interface GroundTruth {
  /** For each query: k nearest neighbor indices (0-based into index vectors) */
  neighbors: number[][];
  /** For each query: k distances */
  distances: number[][];
  /** Number of query vectors used */
  queryCount: number;
  /** k value used */
  k: number;
}

/**
 * Load ground truth from JSON file if valid, otherwise compute it
 *
 * @param indexVectors - Index vectors in flat Float32Array
 * @param queryVectors - Held-out query vectors in flat Float32Array
 * @param dim - Vector dimensionality
 * @param k - Number of nearest neighbors
 * @param cachePath - Path to cache file (optional)
 * @returns Ground truth object
 */
export function loadOrComputeGroundTruth(
  indexVectors: Float32Array,
  queryVectors: Float32Array,
  dim: number,
  k: number,
  cachePath?: string
): GroundTruth {
  const queryCount = queryVectors.length / dim;

  // Try to load from cache
  let cached: GroundTruth | undefined;
  if (cachePath && existsSync(cachePath)) {
    try {
      const json = readFileSync(cachePath, "utf-8");
      cached = JSON.parse(json) as GroundTruth;

      const countMatch = cached.queryCount === queryCount;
      const kSufficient = cached.k >= k;

      if (countMatch && kSufficient) {
        return cached;
      }

      console.warn(
        `Ground truth cache stale (queries: ${cached.queryCount} vs ${queryCount}, ` +
          `cached k: ${cached.k} vs requested k: ${k}), recomputing...`
      );
    } catch (error) {
      console.warn(`Failed to load ground truth from ${cachePath}:`, error);
    }
  }

  // Compute ground truth (always uses L2 distance via sqlite-vec)
  const groundTruth = computeGroundTruth(indexVectors, queryVectors, dim, k);

  // Save to cache (don't overwrite a cache with more queries or higher k)
  if (cachePath) {
    const shouldSave =
      !cached || (cached.queryCount <= queryCount && cached.k <= k);
    if (shouldSave) {
      try {
        writeFileSync(cachePath, JSON.stringify(groundTruth, null, 2));
      } catch (error) {
        console.warn(`Failed to save ground truth to ${cachePath}:`, error);
      }
    }
  }

  return groundTruth;
}

/**
 * Compute ground truth using sqlite-vec brute-force search
 *
 * @param indexVectors - Index vectors in flat Float32Array
 * @param queryVectors - Held-out query vectors in flat Float32Array
 * @param dim - Vector dimensionality
 * @param k - Number of nearest neighbors
 * @returns Ground truth object
 *
 * Note: sqlite-vec uses L2 (Euclidean) distance. Ground truth is only valid
 * for recall computation when the ANN library also uses L2/L2sq distance.
 */
export function computeGroundTruth(
  indexVectors: Float32Array,
  queryVectors: Float32Array,
  dim: number,
  k: number
): GroundTruth {
  if (indexVectors.length % dim !== 0) {
    throw new Error(
      `indexVectors.length (${indexVectors.length}) not divisible by dim (${dim})`
    );
  }
  if (queryVectors.length % dim !== 0) {
    throw new Error(
      `queryVectors.length (${queryVectors.length}) not divisible by dim (${dim})`
    );
  }

  const indexCount = indexVectors.length / dim;
  const queryCount = queryVectors.length / dim;

  // Create in-memory database with extension loading enabled
  const db = new DatabaseSync(":memory:", { allowExtension: true });
  db.enableLoadExtension(true);
  loadSqliteVec(db);

  // Disable unnecessary journaling for throwaway in-memory DB
  db.exec("PRAGMA journal_mode=OFF");
  db.exec("PRAGMA synchronous=OFF");

  // Create virtual table
  db.exec(`CREATE VIRTUAL TABLE vec USING vec0(embedding float[${dim}])`);

  // Insert only the index vectors (let SQLite auto-generate rowid)
  const insertStmt = db.prepare(`INSERT INTO vec(embedding) VALUES (?)`);
  for (let i = 0; i < indexCount; i++) {
    const vec = indexVectors.subarray(i * dim, (i + 1) * dim);
    insertStmt.run(vec);
  }

  // Search for each held-out query vector
  const groundTruth: GroundTruth = {
    neighbors: [],
    distances: [],
    queryCount,
    k,
  };

  const searchStmt = db.prepare(`
    SELECT rowid, distance
    FROM vec
    WHERE embedding MATCH ?
      AND k = ?
    ORDER BY distance
  `);

  for (let q = 0; q < queryCount; q++) {
    const queryVec = queryVectors.subarray(q * dim, (q + 1) * dim);
    const results = searchStmt.all(queryVec, k) as Array<{
      rowid: number;
      distance: number;
    }>;

    // Convert SQLite rowid (1-based) back to our 0-based indices
    groundTruth.neighbors.push(results.map((r) => r.rowid - 1));
    groundTruth.distances.push(results.map((r) => r.distance));
  }

  db.close();

  return groundTruth;
}
