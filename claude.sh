#!/usr/bin/env bash
# claude.sh — TPP-aware Claude Code wrapper for node-vector-bench
#
# Details: https://photostructure.com/coding/claude-code-tpp/
#
# Usage: ./claude.sh [claude args...]
# Alias:  alias claude='if [ -f "./claude.sh" ]; then ./claude.sh "$@"; else command claude "$@"; fi'

set -euo pipefail

SYSTEM_ADDENDUM="$(cat <<'EOF'
## Project: node-vector-bench

You are working on a Node.js vector search benchmarking framework. Before starting any non-trivial task:

1. **Check for active TPPs**: Look in `_todo/` for `.md` files. If any exist, read the most recent one with `/tpp <path>` before proceeding.

2. **Create a TPP for new work**: For any task that will span >1 session or touch >3 files, create a TPP in `_todo/YYYYMMDD-name.md` using the template in `docs/TPP-GUIDE.md`.

3. **Update before ending**: When context reaches ~80% full, run `/handoff` to update the active TPP before the session ends.

4. **Key conventions**:
   - TypeScript strict mode — always run `npx tsc --noEmit` before marking work complete
   - Use `MaybePromise<T>` return types in runners (see `src/runners/base.ts`)
   - Verify benchmarks at `xs` scale minimum before shipping
   - Never commit without user approval

5. **Required reading for new sessions**:
   - `docs/TPP-GUIDE.md` — workflow and phase definitions
   - `~/.claude/CLAUDE.md` — global coding standards

EOF
)"

exec claude --append-system-prompt "$SYSTEM_ADDENDUM" "$@"
