#!/usr/bin/env bash
# The sets made of raw strings (PDF extraction) again, with port2: port plus
# the fix that compares the authors of a raw string on the whole string
# rather than on the parser's author field, which can cut the list short.
# Pasted and BibTeX input never reaches that code, and port2 replays the
# benchmark identically, so those sets keep their port results.
# With --wait it first waits for rerun_2026_12.sh to finish, so that only one
# run queries arXiv at a time.
#
#   bash rerun_2026_12_fix.sh [--wait]

cd "$(dirname "$0")/harness" || exit 1
OUT=../results/rerun_2026_12
LOG=../logs/rerun_2026_12
CACHE=../cache_rerun_2026_12
if [ "$1" = "--wait" ]; then
    until grep -q "all done" "$LOG/progress.txt" 2>/dev/null; do sleep 60; done
fi

run() {  # engine mode input output
    echo "$(date -Iseconds) start $1 $2 $4" >> "$LOG/progress.txt"
    npx tsx run_tool.ts --engine "$1" --mode "$2" --in "../data/$3" --out "$OUT/$4.jsonl" --cache "$CACHE" > "$LOG/$4.log" 2>&1
    echo "$(date -Iseconds) end $1 $2 $4 exit $?" >> "$LOG/progress.txt"
}

run port2 raw planted_manuscripts.jsonl    planted_raw_port2
run port2 raw corpus_27_manuscripts.jsonl  corpus_raw_port2
run port2 raw corpus_27_uncapped.jsonl     uncapped_raw_port2
echo "$(date -Iseconds) fix done" >> "$LOG/progress.txt"
