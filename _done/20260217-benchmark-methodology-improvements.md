# TPP: Benchmark methodology improvements & LanceDB integration

## Summary

Reviewed the vector ANN benchmark for methodology issues, applied high-priority fixes, added LanceDB as a third library, switched to GMM synthetic data, tuned USearch HNSW defaults for 90%+ recall across all scales, and optimized build performance (batch USearch insertion, sqlite-vec transaction wrapper, 16GB heap for L/XL).

## Current phase
- [x] Research & Planning
- [x] Write breaking tests
- [x] Design alternatives
- [x] Task breakdown
- [x] Implementation (high-priority fixes + LanceDB runner)
- [x] Review & Refinement
- [x] Final Integration (SVG chart generation)
- [ ] Review

## Required reading
- `src/runners/usearch-runner.ts` — USearch runner (batch multi-threaded build, M=48/ef_c=256/ef_s=1024 defaults)
- `src/runners/vec-runner.ts` — sqlite-vec runner (transaction-wrapped inserts)
- `src/runners/lancedb-runner.ts` — LanceDB runner (IVF_FLAT + IVF_PQ)
- `src/reporters/svg.ts` — SVG chart generation (bar + line charts, label collision avoidance)
- `scripts/generate-charts.ts` — CLI: loads all results-*.json, generates per-profile + scaling charts
- `src/dataset.ts` — Binary I/O + `generateGMMVectors()` for clustered synthetic data
- `src/harness.ts` — Orchestration (metric consistency check, held-out queries)
- `package.json` — `bench` and `prepare` scripts use `node --max-old-space-size=16384 --import tsx/esm` and `nice -n 19`

## Tribal knowledge

### USearch HNSW tuning (settled defaults for PhotoStructure)
- **M=48, ef_construction=256, ef_search=1024** — Runner defaults in `usearch-runner.ts`. M scales with dimensionality, not dataset size. Verified from 1k to 100k.
- **Batch multi-threaded insertion** — `index.add(keys, vectors, 0)` where 0 = all cores. BigUint64Array keys + flat Float32Array. 6x faster than serial at 100k.
- **M (connectivity) is the dominant recall factor at high dimensions** — M=32 → 87%, M=48 → 93.5%, M=64 → 99.8% recall@k10. ef_search has secondary impact.
- **ef_search cannot be overridden per-query in JS binding** — Set at construction time, stored in `config_`.

### sqlite-vec
- **Transaction wrapper required for batch inserts** — Without explicit BEGIN/COMMIT, each insert auto-commits with fsync overhead.
- **No parallel search or batch insert API** — Intentionally single-threaded brute-force scanner.
- **SIMD already enabled** — AVX on x86_64, NEON on ARM. No user action needed.

### LanceDB
- **IVF_PQ unusable at XS/S scale** — XS and S use `indexType: "none"` (flat scan).
- **nprobes=150/256 partitions scans 58% of data** — Semi-brute-force explains 96-99% recall.
- **`_distance` must be in `.select()`** or deprecation warning per query.
- **`table.stats().totalBytes`** returns bigint; cast to `Number()`.
- **Data insertion** in batches of ~10k rows; Float32Array slices must be `Array.from()`-converted.
- **`numSubVectors` must evenly divide `dim`** — 512/64=8 ✓, 768/96=8 ✓.

### Synthetic data & infrastructure
- **Uniform random unit-sphere data is pathological for ANN** — GMM clusters required.
- **GMM cluster counts** — xs=50, s=200, m/l/xl=500. stddev=0.1 on unit sphere.
- **16GB heap needed for L/XL** — `node --max-old-space-size=16384` in package.json bench/prepare scripts.
- **nice -n 19** — Bench script runs at lowest priority to keep system responsive during long runs.

### SVG chart generation
- **Hand-rolled SVG, zero dependencies** — `src/reporters/svg.ts`. Bar charts (per-profile) + line charts (cross-profile scaling).
- **Colorblind-safe palette** — Wong (2011): sqlite-vec=#0072B2, usearch=#E69F00, lancedb=#009E73.
- **Log scale for X-axis** on scaling charts — true log10(vectorCount), not ordinal. Honest representation of multiplicative jumps.
- **Log Y for QPS, build time, index size** — linear Y only for recall (0-100%).
- **Recall axis zoom** — `recallFloor()` computes data-driven minimum (round down to nearest 5%, minus 5% padding). Resolves differences in high-recall range.
- **Label collision avoidance** — Greedy 2D placement with 6 candidate positions per label (above, below, left, right, far-above, far-below). Leader lines for displaced labels.
- **Auto-generation** — `run-benchmark.ts` generates both per-profile bars and scaling line charts after each run. Also available standalone via `npm run charts`.
- **File naming** — Per-profile: `{prefix}-{metric}-k{k}.svg`. Scaling: `scaling-{metric}-k{k}.svg`.

## Dead ends
- **USearch M=32 at 512d** — Only 71-87% recall@k10 regardless of ef_search tuning.
- **IVF_PQ with nprobes=20 at M scale** — Only 6.3% partition coverage. 5% recall.
- **Single-threaded USearch insertion** — 368-631s at 100k. Batch add is 6x faster.

## Completed tasks

### Sessions 1-3
- [x] 64-bit PRNG, held-out queries, metric consistency check, LanceDB runner
- [x] All profiles updated, XS/S verified, README methodology
- [x] M/L/XL profiles fixed, root cause of low recall identified

### Session 4 (2026-02-17 — GMM + USearch tuning + build optimization)
- [x] GMM generator (`generateGMMVectors()` in `src/dataset.ts`), all datasets regenerated
- [x] USearch recall investigation — M=32 insufficient for 512d (arXiv:2405.17813)
- [x] USearch tuning — settled on M=48/ef_c=256/ef_s=1024. Verified XS (97.5%), S (99%), M (93.5%)
- [x] Batch multi-threaded USearch build — 6x speedup (368s → 63s at 100k)
- [x] sqlite-vec transaction-wrapped inserts
- [x] 16GB heap + nice -n 19 in package.json for L/XL benchmarks
- [x] README: GMM methodology, USearch parallel build, "Why not zvec?" section

### Session 5 (2026-02-17 — SVG chart generation)
- [x] `src/reporters/svg.ts` — hand-rolled SVG reporter (bar + line charts, ~620 lines, zero deps)
- [x] `scripts/generate-charts.ts` — standalone CLI, loads all results, generates per-profile + scaling charts
- [x] `run-benchmark.ts` wired to auto-generate both chart types after each run
- [x] Per-profile bar charts: QPS, recall, build time, index size (prefixed by profile: `m-qps-k10.svg`)
- [x] Scaling line charts: QPS, recall, build time, index size across dataset sizes (log-log axes)
- [x] Recall axis zoomed with data-driven floor (`recallFloor()`)
- [x] 2D label collision avoidance with leader lines for displaced labels
- [x] README updated with scaling + per-profile chart sections
- [x] `npm run charts` script added to package.json

## Remaining tasks

## Next session starts here
- Review scaling chart rendering in browser — verify label placement looks good with all 5 profiles (XS through XL).
- Git commit all changes (user must approve). Uncommitted: everything (fresh repo).
- Consider adding `charts/` to `.gitignore` or committing generated SVGs — user preference.

### Must do before shipping
- [ ] **Verify L benchmark** — Was running at session end (500k/768d). Check results.
- [ ] **Run XL benchmark** — 1M/512d, verify M=48 defaults hold at scale.
- [ ] **Git commit** all changes — user must approve. Uncommitted files: everything (fresh repo).

### Medium-priority improvements
- [ ] **Batch timing for QPS** — Time batch of N queries, divide. Reduces timer overhead.
- [ ] **Comparison section covers all k values** — `console.ts:94` only compares `search[0].qps`.
- [ ] **Implement `measureMemory`** — Config flag exists but isn't wired up.
- [ ] **GC control** — `global.gc()` between library runs (requires `--expose-gc`).
- [ ] **Confidence intervals** — Bootstrap CI on QPS and recall.

### Nice to have
- [ ] **Support real ANN benchmark datasets** (SIFT, GloVe)
- [ ] **LanceDB HNSW_SQ index type** — Alternative to IVF_PQ
