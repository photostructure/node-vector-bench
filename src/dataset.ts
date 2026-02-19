/**
 * Dataset generation
 *
 * Vectors are generated deterministically from seed — no binary file I/O needed.
 *
 * Copyright 2026 PhotoStructure Inc.
 * MIT License (see LICENSE file)
 */

import { type DatasetConfig, DEFAULT_SEED, QUERY_COUNT } from "./config.js";
import { createSeededRandom } from "./utils/vector-gen.js";

/**
 * Dataset structure
 */
export interface Dataset {
  /** Index vectors in a flat Float32Array */
  vectors: Float32Array;
  /** Held-out query vectors in a flat Float32Array */
  queryVectors: Float32Array;
  /** Vector dimensionality */
  dim: number;
  /** Number of index vectors */
  count: number;
  /** Number of query vectors */
  queryCount: number;
}

/**
 * Generate a dataset deterministically from configuration.
 *
 * Generates all vectors from the same GMM distribution, then splits into
 * index vectors and held-out query vectors. This mirrors ann-benchmarks'
 * train_test_split approach: queries come from the same distribution as
 * the index, ensuring ANN recall is meaningful.
 */
export function generateDataset(config: DatasetConfig): Dataset {
  const { count, dim, clusters, clusterStddev, seed = DEFAULT_SEED } = config;
  const totalCount = count + QUERY_COUNT;

  const allVectors = generateGMMVectors(totalCount, dim, seed, clusters, clusterStddev);

  const vectors = allVectors.subarray(0, count * dim);
  const queryVectors = allVectors.subarray(count * dim);

  return { vectors, queryVectors, dim, count, queryCount: QUERY_COUNT };
}

/**
 * Normalize a vector in-place to unit length
 */
function normalizeInPlace(vectors: Float32Array, offset: number, dim: number): void {
  let norm = 0;
  for (let j = 0; j < dim; j++) {
    norm += vectors[offset + j] ** 2;
  }
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let j = 0; j < dim; j++) {
      vectors[offset + j] /= norm;
    }
  }
}

/**
 * Generate clustered unit-normalized vectors using a Gaussian Mixture Model
 *
 * Produces clustered data with exploitable structure for ANN algorithms,
 * unlike uniform-on-sphere which is pathological for IVF/HNSW.
 *
 * Algorithm:
 * 1. Generate `numClusters` random unit vectors as cluster centers
 * 2. For each vector, pick a random cluster and add Gaussian noise (σ = `clusterStddev`)
 * 3. Re-normalize to unit sphere
 *
 * Effective intra-cluster cosine similarity ≈ 1 / (1 + dim × σ²). At dim=512:
 * σ=0.03 → cos_sim ~0.68, σ=0.05 → ~0.44, σ=0.1 → ~0.16, σ=0.3 → ~0.02.
 * Real CLIP embeddings have same-category cos_sim ~0.55–0.75; face embeddings
 * ~0.55–0.88. Target ~250 vectors/cluster for realistic overlap.
 *
 * @param count - Number of vectors to generate
 * @param dim - Vector dimensionality
 * @param seed - Random seed for reproducibility
 * @param numClusters - Number of Gaussian clusters. Target count/numClusters ≈ 250.
 * @param clusterStddev - Per-component Gaussian noise σ. Effective spread scales
 *   with √dim, so the same σ produces much looser clusters at higher dimensions.
 * @returns Flat Float32Array (count * dim elements)
 */
export function generateGMMVectors(
  count: number,
  dim: number,
  seed: number,
  numClusters: number,
  clusterStddev = 0.1
): Float32Array {
  const rng = createSeededRandom(seed);

  // Step 1: Generate cluster centers as random unit vectors
  const centers = new Float32Array(numClusters * dim);
  for (let c = 0; c < numClusters; c++) {
    const offset = c * dim;
    for (let j = 0; j < dim; j++) {
      centers[offset + j] = rng.randn();
    }
    normalizeInPlace(centers, offset, dim);
  }

  // Step 2: Assign each vector to a random cluster and perturb
  const vectors = new Float32Array(count * dim);
  for (let i = 0; i < count; i++) {
    const cluster = Math.floor(rng.random() * numClusters);
    const centerOffset = cluster * dim;
    const vecOffset = i * dim;

    for (let j = 0; j < dim; j++) {
      vectors[vecOffset + j] = centers[centerOffset + j] + clusterStddev * rng.randn();
    }
    normalizeInPlace(vectors, vecOffset, dim);
  }

  return vectors;
}
