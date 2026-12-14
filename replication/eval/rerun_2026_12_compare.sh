#!/usr/bin/env bash
# The comparisons of the paper under the conditions of the December rerun
# (same cache, same sources, same day's availability), so that every row
# compares versions or source sets on equal terms:
#   - the original version (baseline, v1) and the frozen b404b90 on the
#     independent benchmark, and port3 one reference at a time;
#   - the cumulative ablation of sources with port3 on the constructed set
#     and the manuscripts;
#   - v1 on the constructed set, the manuscripts and the planted set, for the
#     paired tests;
#   - b404b90 on HALLMARK and CiteTracer.
# The ablation runs last: it uses the evaluated version, which may still change
# (the parser of main cuts titles at a question mark). Each run resumes where
# it stopped, so the script can be started again.
#
#   bash rerun_2026_12_compare.sh

cd "$(dirname "$0")/harness" || exit 1
OUT=../results/rerun_2026_12
LOG=../logs/rerun_2026_12
CACHE=../cache_rerun_2026_12

run() {  # engine mode input output [extra harness flags]
    e=$1; m=$2; i=$3; o=$4; shift 4
    echo "$(date -Iseconds) start $e $m $o $*" >> "$LOG/progress.txt"
    npx tsx run_tool.ts --engine "$e" --mode "$m" --in "../data/$i" --out "$OUT/$o.jsonl" --cache "$CACHE" "$@" >> "$LOG/$o.log" 2>&1
    echo "$(date -Iseconds) end $e $m $o exit $?" >> "$LOG/progress.txt"
}

run baseline paste mayr_104.jsonl mayr_paste_baseline
run baseline quick mayr_104.jsonl mayr_quick_baseline
run b404b90  paste mayr_104.jsonl mayr_paste_b404b90
run port3    quick mayr_104.jsonl mayr_quick_port3


run baseline paste  constructed_400.jsonl          constructed_paste_baseline
run baseline bibtex constructed_400_bibtex.jsonl   constructed_bibtex_baseline
run baseline raw    corpus_27_manuscripts.jsonl    corpus_raw_baseline
run baseline raw    planted_manuscripts.jsonl      planted_raw_baseline

run b404b90 paste hallmark_test.jsonl         hallmark_test_paste_b404b90
run b404b90 paste citetracer_iclr2026.jsonl   citetracer_paste_b404b90
run b404b90 paste hallmark_dev.jsonl          hallmark_dev_paste_b404b90
for s in crossref crossref,openalex crossref,openalex,s2 crossref,openalex,s2,arxiv crossref,openalex,s2,arxiv,dblp; do
    tag=$(echo "$s" | sed -e 's/crossref/cr/' -e 's/openalex/oa/' -e 's/arxiv/ax/' -e 's/,/_/g')
    run port3 paste constructed_400.jsonl         ablation_con_$tag  --sources "$s"
    run port3 raw   corpus_27_manuscripts.jsonl   ablation_corp_$tag --sources "$s"
done

echo "$(date -Iseconds) compare queue done" >> "$LOG/progress.txt"
