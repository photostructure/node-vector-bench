/**
 * Benchmark configuration and result types
 *
 * Copyright 2026 PhotoStructure Inc.
 * MIT License (see LICENSE file)
 */

/** Default random seed for reproducible vector generation */
export const DEFAULT_SEED = 42;

/** Number of held-out query vectors (split from same distribution) */
export const QUERY_COUNT = 200;

/** k value for ground truth pre-computation */
export const GROUND_TRUTH_K = 100;

/**
 * Dataset configuration — vectors are generated deterministically from seed
 */
export interface DatasetConfig {
  /** Human-readable name (e.g. "xxl-512d-2m") */
  name: string;
  /** Number of index vectors */
  count: number;
  /** Vector dimensionality */
  dim: number;
  /** Number of GMM clusters */
  clusters: number;
  /** GMM cluster standard deviation (default: 0.1). Higher = more overlap between clusters. */
  clusterStddev?: number;
  /** Random seed (default: 42) */
  seed?: number;
}

/**
 * Configuration for a benchmark run
 */
export interface BenchmarkConfig {
  /** Name of this benchmark configuration */
  name: string;

  /** Dataset configuration — vectors are generated deterministically from seed */
  dataset: DatasetConfig;

  /** Query configuration */
  queries: {
    /** k values to test (e.g., [1, 10, 50, 100]) */
    k: number[];
  };

  /** Libraries to benchmark */
  libraries: Array<{
    /** Library name */
    name: "vec" | "usearch" | "lancedb" | "duckdb-vss" | "diskann";
    /** Library-specific parameters */
    params?: Record<string, unknown>;
  }>;

  /** USearch (HNSW) configuration */
  usearch?: {
    /** HNSW connectivity parameter (M). Default: 24 (tuned for 512d) */
    connectivity?: number;
    /** Expansion factor during index construction (ef_construction). Default: 200 */
    expansionAdd?: number;
    /** Expansion factor during search (ef). Default: 400, floor of 2*max(k) */
    expansionSearch?: number;
    /** Distance metric */
    metric?: "cosine" | "euclidean" | "dot";
    /** Scalar quantization: "f32" (default) or "f16" (faster build, lower memory) */
    quantization?: "f32" | "f16";
  };

  /** LanceDB configuration */
  lancedb?: {
    /** Distance metric: "l2" | "cosine" | "dot" */
    metric?: "l2" | "cosine" | "dot";
    /** Index type: "ivf_pq" | "ivf_flat" | "none" (flat scan, no index) */
    indexType?: "ivf_pq" | "ivf_flat" | "none";
    /** Number of IVF partitions (default: sqrt(numVectors)) */
    numPartitions?: number;
    /** Number of PQ sub-vectors (default: dim/16) */
    numSubVectors?: number;
    /** Number of IVF probes at search time (default: 20) */
    nprobes?: number;
    /** Refine factor for PQ (default: none) */
    refineFactor?: number;
  };

  /** DuckDB VSS (HNSW) configuration */
  duckdb?: {
    /** Distance metric: "l2sq" | "cosine" | "ip". Default: "l2sq" */
    metric?: "l2sq" | "cosine" | "ip";
    /** HNSW M parameter (max connections per node). Default: 16 */
    M?: number;
    /** HNSW ef_construction parameter. Default: 200 */
    efConstruction?: number;
    /** HNSW ef_search parameter (SET hnsw_ef_search). Default: 400 */
    efSearch?: number;
    /** Whether to create an index or use flat scan. Default: true */
    createIndex?: boolean;
  };

  /** sqlite-diskann (DiskANN graph index) configuration */
  diskann?: {
    /** Distance metric: "euclidean" | "cosine" | "dot". Default: "euclidean" */
    metric?: "euclidean" | "cosine" | "dot";
    /** Max graph degree (edges per node). Default: 32 */
    maxDegree?: number;
    /** Search list size during index build. Default: 100 */
    buildSearchListSize?: number;
    /** Search list size during query (beam width). Default: auto-scaled */
    searchListSize?: number;
  };

  /** sqlite-vec-specific configuration */
  vec?: {
    /** Chunk size for vector scanning (optional) */
    chunkSize?: number;
    /** SQLite page size (optional) */
    pageSize?: number;
  };

  /** Metrics configuration */
  metrics: {
    /** Whether to compute recall@k */
    computeRecall: boolean;
    /** Path to ground truth file (if not specified, will be computed) */
    groundTruthPath?: string;
    /** Whether to measure memory usage */
    measureMemory: boolean;
    /** Number of warmup queries before timing */
    warmupQueries: number;
  };
}

/**
 * Search result statistics for a specific k value
 */
export interface SearchStats {
  /** k value (number of neighbors) */
  k: number;
  /** Total number of queries run */
  totalQueries: number;
  /** Total time for all queries (ms) */
  totalTime: number;
  /** 50th percentile latency (ms) */
  latencyP50: number;
  /** 95th percentile latency (ms) */
  latencyP95: number;
  /** 99th percentile latency (ms) */
  latencyP99: number;
  /** Queries per second */
  qps: number;
  /** Recall@k (if ground truth available) */
  recall?: number;
}

/**
 * Result from a benchmark run
 */
export interface BenchmarkResult {
  /** Configuration used for this benchmark */
  config: BenchmarkConfig;
  /** Library name */
  library: string;
  /** Parameters used for this run */
  params: Record<string, unknown>;

  /** Build metrics */
  buildTime: number; // ms
  indexSize: number; // bytes

  /** Resource usage from isolated process measurement (\time) */
  resourceUsage?: {
    /** Peak resident set size in KB */
    peakRssKb: number;
    /** User CPU time in seconds */
    userTimeSec: number;
    /** System CPU time in seconds */
    sysTimeSec: number;
    /** Wall clock time in seconds */
    wallTimeSec: number;
    /** Major page faults */
    majorFaults: number;
    /** Minor page faults */
    minorFaults: number;
  };

  /** Search metrics for each k value */
  search: SearchStats[];
}

/**
 * Exported results with metadata
 */
export interface ExportedResults {
  /** Timestamp of benchmark run */
  timestamp: string;
  /** Package version */
  version: string;
  /** Platform information */
  platform: {
    node: string;
    platform: string;
    arch: string;
  };
  /** Benchmark results */
  results: BenchmarkResult[];
}
