/**
 * Console table reporter
 *
 * Copyright 2026 PhotoStructure Inc.
 * MIT License (see LICENSE file)
 */

import Table from "cli-table3";
import type { BenchmarkResult } from "../config.js";

/**
 * Print benchmark results to console as formatted tables
 *
 * @param results - Benchmark results to display
 */
export function printResults(results: BenchmarkResult[]): void {
  if (results.length === 0) {
    console.log("\nNo results to display\n");
    return;
  }

  console.log("\n\n=== Benchmark Results ===\n");

  // Group by dataset and k
  const grouped: Map<string, BenchmarkResult[]> = new Map();

  for (const result of results) {
    for (const search of result.search) {
      const key = `${result.config.name}-k${search.k}`;
      const group = grouped.get(key);
      if (group) {
        group.push({
          ...result,
          search: [search],
        });
      } else {
        grouped.set(key, [
          {
            ...result,
            search: [search],
          },
        ]);
      }
    }
  }

  // Print table for each group
  for (const [key, group] of grouped.entries()) {
    const hasMemory = group.some((r) => r.resourceUsage != null);

    const head = [
      "Library",
      "Build (s)",
      "Index (MB)",
      ...(hasMemory ? ["RSS (MB)"] : []),
      "QPS",
      "p50 (ms)",
      "p95 (ms)",
      "p99 (ms)",
      "Recall@k",
    ];
    const colWidths = [
      18, 12, 12,
      ...(hasMemory ? [12] : []),
      10, 10, 10, 10, 12,
    ];

    const table = new Table({
      head,
      colWidths,
      style: {
        head: ["cyan"],
        border: ["gray"],
      },
    });

    // Sort by QPS descending (fastest first)
    const sorted = group.sort((a, b) => b.search[0].qps - a.search[0].qps);

    for (const result of sorted) {
      const s = result.search[0];
      const row = [
        result.library,
        (result.buildTime / 1000).toFixed(1),
        (result.indexSize / 1024 / 1024).toFixed(1),
        ...(hasMemory
          ? [result.resourceUsage
              ? (result.resourceUsage.peakRssKb / 1024).toFixed(0)
              : "N/A"]
          : []),
        s.qps.toFixed(0),
        s.latencyP50.toFixed(2),
        s.latencyP95.toFixed(2),
        s.latencyP99.toFixed(2),
        s.recall !== undefined ? `${(s.recall * 100).toFixed(1)}%` : "N/A",
      ];
      table.push(row);
    }

    console.log(`${key}\n`);
    console.log(table.toString());
    console.log("");
  }

  // Compare libraries if more than one
  if (results.length > 1) {
    console.log("=== Comparison ===\n");

    const baseline = results[0];

    for (const search of baseline.search) {
      const k = search.k;
      const baselineQps = search.qps;

      console.log(`k=${k}:`);
      for (const result of results.slice(1)) {
        const s = result.search.find((s) => s.k === k);
        if (!s) continue;
        const speedup = s.qps / baselineQps;
        const recallStr = s.recall !== undefined ? ` (recall ${(s.recall * 100).toFixed(1)}%)` : "";
        console.log(
          `  ${result.library} is ${speedup.toFixed(1)}x ${speedup >= 1 ? "faster" : "slower"} than ${baseline.library}${recallStr}`
        );
      }
    }
  }

  console.log("");
}
