#!/usr/bin/env bash
# One command for every check: banned patterns, third-party licenses file, TypeScript types, the frontend build,
# Rust lints (clippy), Rust tests, RustSec audit. Does not start the app or touch running processes.
set -uo pipefail
cd "$(dirname "$0")/.."

failed=0
step() { printf '\n\033[1m▶ %s\033[0m\n' "$1"; }
fail() { printf '\033[31m✖ %s\033[0m\n' "$1"; failed=1; }
quiet_node() { grep -v -i -e "ExperimentalWarning" -e "trace-warnings" -e "loading ES Module" || true; }

step "Banned patterns (CLAUDE.md: «Качество кода — запреты»)"
# TypeScript has no compiler switch for these, so they are searched for.
if grep -rn -E '@ts-(ignore|expect-error|nocheck)|eslint-disable' src; then
  fail "suppression comments in src/ — fix the cause instead"
else
  echo "ok"
fi

step "Third-party licenses (THIRD-PARTY-LICENSES.txt up to date)"
node scripts/licenses.mjs --check 2>&1 | quiet_node
[ "${PIPESTATUS[0]}" -eq 0 ] || fail "licenses: run npm run licenses"

step "TypeScript (tsc)"
npx tsc 2>&1 | quiet_node
[ "${PIPESTATUS[0]}" -eq 0 ] || fail "tsc"

step "Frontend build (vite)"
npx vite build --logLevel warn 2>&1 | quiet_node
[ "${PIPESTATUS[0]}" -eq 0 ] || fail "vite build"

step "Rust lints (clippy: warnings, dead code, deprecated, #[allow], todo!)"
(cd src-tauri && cargo clippy --all-targets --quiet) || fail "clippy"

step "Rust tests (cargo test)"
(cd src-tauri && cargo test --quiet 2>&1 | grep -E "test result|FAILED|panicked|^error" ; exit "${PIPESTATUS[0]}") || fail "cargo test"

step "RustSec (cargo audit)"
if command -v cargo-audit >/dev/null 2>&1; then
  # vulnerabilities fail the check; unmaintained/yanked are printed as warnings
  if ! (cd src-tauri && cargo audit --quiet 2>/dev/null); then
    # no network: use the last downloaded advisory database instead of failing for that reason
    if (cd src-tauri && cargo audit --quiet --no-fetch --stale); then
      echo "(offline: checked against the cached advisory database)"
    else
      fail "cargo audit: vulnerable dependencies"
    fi
  fi
else
  fail "cargo-audit is not installed: cargo install cargo-audit"
fi

if [ "$failed" -ne 0 ]; then
  printf '\n\033[31m✖ checks failed\033[0m\n'
  exit 1
fi
printf '\n\033[32m✔ all checks passed\033[0m\n'
