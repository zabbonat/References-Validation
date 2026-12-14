#!/usr/bin/env bash
# Rerun of every evaluation set with one version of the engine (the port of
# b8248e2's rules onto c708ed9, snapshots/port), live sources and a fresh
# cache. One OpenAlex key from harness/.env.local; Semantic Scholar without a
# key until one is available. The harness resumes a set where it stopped, so
# the script can be started again after an interruption.
#
#   bash rerun_2026_12.sh

cd "$(dirname "$0")/harness" || exit 1
OUT=../results/rerun_2026_12
LOG=../logs/rerun_2026_12
CACHE=../cache_rerun_2026_12
mkdir -p "$OUT" "$LOG"
date -Iseconds >> "$LOG/started.txt"

run() {  # engine mode input output
    echo "$(date -Iseconds) start $1 $2 $4" >> "$LOG/progress.txt"
    npx tsx run_tool.ts --engine "$1" --mode "$2" --in "../data/$3" --out "$OUT/$4.jsonl" --cache "$CACHE" > "$LOG/$4.log" 2>&1
    echo "$(date -Iseconds) end $1 $2 $4 exit $?" >> "$LOG/progress.txt"
}

run port    paste  mayr_104.jsonl                 mayr_paste
run c708ed9 paste  mayr_104.jsonl                 mayr_paste_c708ed9
run port    paste  constructed_400.jsonl          constructed_paste
run port    raw    planted_manuscripts.jsonl      planted_raw
run port    raw    corpus_27_manuscripts.jsonl    corpus_raw
run port    bibtex constructed_400_bibtex.jsonl   constructed_bibtex
run port    raw    corpus_27_uncapped.jsonl       uncapped_raw
run port    paste  hallmark_test.jsonl            hallmark_test_paste
run port    paste  hallmark_dev.jsonl             hallmark_dev_paste
run port    paste  citetracer_iclr2026.jsonl      citetracer_paste
echo "$(date -Iseconds) all done" >> "$LOG/progress.txt"
