# TPP Guide: Technical Project Plans for node-vector-bench

TPPs (Technical Project Plans) are structured markdown files that preserve context across Claude Code sessions. They live in `_todo/` and move to `_done/` when complete.

## Why TPPs

Claude Code sessions have bounded context. When a session ends, all discovered context — gotchas, failed approaches, API quirks — is lost. TPPs solve this by acting as a structured handoff document: the next session reads the TPP and picks up exactly where the previous one left off.

Completed TPPs in `_done/` become institutional memory. When a bug reappears or related work starts, the completed plan shows what was tried, what was rejected, and why.

## Workflow

```
Plan mode → /tpp <file> → work → /handoff → repeat → mv _todo/ → _done/
```

1. **Start new work in plan mode.** Let Claude explore before writing code.
2. **Create a TPP** in `_todo/` (see template below). Date-prefix the filename.
3. **Begin a session** with `/tpp _todo/YYYYMMDD-name.md`.
4. **Work through tasks.** Claude reads the TPP, identifies the current phase, and proceeds.
5. **When context reaches ~80%**, run `/handoff` to update the TPP.
6. **Start a new session** with `/tpp` again. Repeat until complete.
7. **Move finished TPPs** to `_done/`: `mv _todo/file.md _done/`

## TPP Template

```markdown
# TPP: <Short title>

## Summary

<What problem this solves. Under 10 lines.>

## Current phase

- [ ] Research & Planning
- [ ] Write breaking tests
- [ ] Design alternatives
- [ ] Task breakdown
- [ ] Implementation
- [ ] Review & Refinement
- [ ] Final Integration

## Required reading

- `src/runners/base.ts` — BenchmarkRunner base class
- `src/harness.ts` — orchestration and timing
- `src/config.ts` — type definitions
- (add specific files relevant to this feature)

## Description

<Detailed problem context. Under 20 lines.>

## Tribal knowledge

<Non-obvious constraints, gotchas, discovered API quirks.>

## Solutions

<Evaluated alternatives with pros/cons. Add during Design phase.>

## Tasks

### Must do

- [ ] Task 1 — verify with: `npm run bench:xs`
- [ ] Task 2

### Nice to have

- [ ] Task 3

## Completed tasks

<Moved here as sessions complete them.>
```

## Phase Definitions

| Phase                | What Claude does                                                                  |
| -------------------- | --------------------------------------------------------------------------------- |
| Research & Planning  | Reads codebase, documents findings, updates Required reading and Tribal knowledge |
| Write breaking tests | Writes failing tests that define the target behavior                              |
| Design alternatives  | Generates ≥2 implementation approaches with pros/cons                             |
| Task breakdown       | Converts the chosen design into specific, verifiable tasks                        |
| Implementation       | Works through the task list, checking items off as they complete                  |
| Review & Refinement  | Checks recent changes for correctness, DRY opportunities, docs gaps               |
| Final Integration    | Runs full type-check (`npx tsc --noEmit`) and relevant benchmarks                 |

## Conventions for this project

- **Verification commands**: Each task should include its verification command, e.g. `npx tsc --noEmit`, `npm run bench:xs`, `node scripts/run-benchmark.ts profiles/xs.json`
- **TypeScript**: Type-check passes before marking Implementation complete
- **Benchmarks**: Run at least `xs` scale to verify correctness before marking Final Integration complete
- **Commit**: Always ask user before committing. Use Conventional Commits format.
- **TPP length**: Keep under 400 lines. Trim redundancy after each session.

## File locations

| Path                | Purpose                          |
| ------------------- | -------------------------------- |
| `_todo/*.md`        | Active TPPs                      |
| `_done/*.md`        | Completed TPPs (reference)       |
| `docs/TPP-GUIDE.md` | This file                        |
| `src/runners/`      | Library runner implementations   |
| `src/harness.ts`    | Benchmark orchestration          |
| `src/config.ts`     | Profile type definitions         |
| `profiles/*.json`   | Benchmark profiles (xs/s/m/l/xl) |
