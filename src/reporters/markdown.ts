/**
 * Markdown report generator
 *
 * Copyright 2026 PhotoStructure Inc.
 * MIT License (see LICENSE file)
 */

import type { BenchmarkResult } from "../config.js";

/**
 * Generate markdown report from benchmark results
 *
 * @param results - Benchmark results
 * @returns Markdown string
 */
export function generateMarkdownReport(results: BenchmarkResult[]): string {
  let md = "# Benchmark results\n\n";
  md += `Generated: ${new Date().toISOString()}\n\n`;

  if (results.length === 0) {
    md += "No results to display.\n";
    return md;
  }

  // Summary table
  md += "## Summary\n\n";
  md +=
    "| Library | Dataset | k | Build (s) | QPS | p50 (ms) | p95 (ms) | Recall@k |\n";
  md +=
    "|---------|---------|---|-----------|-----|----------|----------|----------|\n";

  for (const result of results) {
    for (const search of result.search) {
      md += `| ${result.library} | ${result.config.name} | ${search.k} | ${(result.buildTime / 1000).toFixed(1)} | ${search.qps.toFixed(0)} | ${search.latencyP50.toFixed(2)} | ${search.latencyP95.toFixed(2)} | ${search.recall !== undefined ? `${(search.recall * 100).toFixed(1)}%` : "N/A"} |\n`;
    }
  }

  // Compare libraries if more than one
  if (results.length > 1) {
    md += "\n## Comparison\n\n";

    const baseline = results[0];

    for (const search of baseline.search) {
      const k = search.k;
      const baselineQps = search.qps;

      md += `### k=${k}\n\n`;
      for (const result of results.slice(1)) {
        const s = result.search.find((s) => s.k === k);
        if (!s) continue;
        const speedup = s.qps / baselineQps;
        const recallStr = s.recall !== undefined ? ` (${(s.recall * 100).toFixed(1)}% recall)` : "";
        md += `- **${result.library}** is ${speedup.toFixed(1)}x ${speedup >= 1 ? "faster" : "slower"} than ${baseline.library}${recallStr}\n`;
      }
      md += "\n";
    }
  }

  return md;
}
