#!/usr/bin/env bash
# The sets made of raw strings (PDF extraction) again, with port3: port2 plus
# a second fix. The parse of a raw string, which came with the checks for
# Chinese references, is used only on the strings those checks recognise;
# the others are compared whole, as in b8248e2, since the parse can cut the
# title short and the record found is then rejected. Pasted and BibTeX input
# never reaches that code (port3 replays them with the same labels as port).
# Then the paste sets that rerun_2026_12.sh had not finished, with port, which
# resume where they stopped. One queue, so that one process at a time queries
# arXiv and spends the OpenAlex budget.
#
#   bash rerun_2026_12_port3.sh

cd "$(dirname "$0")/harness" || exit 1
OUT=../results/rerun_2026_12
LOG=../logs/rerun_2026_12
CACHE=../cache_rerun_2026_12

run() {  # engine mode input output
    echo "$(date -Iseconds) start $1 $2 $4" >> "$LOG/progress.txt"
    npx tsx run_tool.ts --engine "$1" --mode "$2" --in "../data/$3" --out "$OUT/$4.jsonl" --cache "$CACHE" >> "$LOG/$4.log" 2>&1
    echo "$(date -Iseconds) end $1 $2 $4 exit $?" >> "$LOG/progress.txt"
}

run port3 raw   planted_manuscripts.jsonl      planted_raw_port3
run port3 raw   corpus_27_manuscripts.jsonl    corpus_raw_port3
run port3 raw   corpus_27_uncapped.jsonl       uncapped_raw_port3
run port  paste hallmark_test.jsonl            hallmark_test_paste
run port  paste hallmark_dev.jsonl             hallmark_dev_paste
run port  paste citetracer_iclr2026.jsonl      citetracer_paste
echo "$(date -Iseconds) port3 queue done" >> "$LOG/progress.txt"
