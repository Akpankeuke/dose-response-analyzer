#!/usr/bin/env bash
# Runs every test. Usage: ./run_tests.sh [scratch_dir]
set -u
cd "$(dirname "$0")"
SCRATCH="${1:-/tmp/bioassay-tests}"
mkdir -p "$SCRATCH"
status=0

for t in engine published helpers chart export compare history; do
  printf '%-10s ' "$t"
  out=$(node "test/$t.test.js" 2>&1) || status=1
  echo "$out" | tail -1
done

printf '%-10s ' "crosscheck"
out=$(python3 test/crosscheck.py "$SCRATCH/cc" 400 2>&1) || status=1
echo "$out" | head -1

printf '%-10s ' "seo"
out=$(python3 test/seo_check.py 2>&1) || status=1
echo "$out" | tail -1

printf '%-10s ' "browser"
out=$(python3 test/ui_smoke.py "$SCRATCH/shots" 2>&1) || status=1
if echo "$out" | grep -q "All UI checks passed"; then
  echo "all UI checks passed ($(echo "$out" | grep -c '  ok ') checks)"
else
  echo "FAILED"; echo "$out" | grep FAIL
fi

[ $status -eq 0 ] && echo "ALL TESTS PASSED" || echo "SOME TESTS FAILED"
exit $status
