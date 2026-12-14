#!/usr/bin/env bash
# Every set again with port4 once a Semantic Scholar API key is available
# (S2_API_KEY in harness/.env.local). Requests that Semantic Scholar or arXiv
# had refused are asked again (--retry-failed); every other answer comes from
# the cache of the December rerun. DBLP still answers automated clients with a
# bot check, which is not circumvented. Outputs end in _port4s2. One queue, so
# that one process at a time queries arXiv and Semantic Scholar. Each run
# resumes where it stopped, so the script can be started again.
#
#   bash rerun_2026_12_s2.sh

cd "$(dirname "$0")/harness" || exit 1
OUT=../results/rerun_2026_12
LOG=../logs/rerun_2026_12
CACHE=../cache_rerun_2026_12

run() {  # engine mode input output [extra harness flags]
    e=$1; m=$2; i=$3; o=$4; shift 4
    echo "$(date -Iseconds) start $e $m $o $*" >> "$LOG/progress.txt"
    npx tsx run_tool.ts --engine "$e" --mode "$m" --in "../data/$i" --out "$OUT/$o.jsonl" --cache "$CACHE" --retry-failed s2,arxiv "$@" >> "$LOG/$o.log" 2>&1
    echo "$(date -Iseconds) end $e $m $o exit $?" >> "$LOG/progress.txt"
}

run port4 paste  mayr_104.jsonl                 mayr_paste_port4s2
run port4 quick  mayr_104.jsonl                 mayr_quick_port4s2
run port4 paste  constructed_400.jsonl          constructed_paste_port4s2
run port4 bibtex constructed_400_bibtex.jsonl   constructed_bibtex_port4s2
run port4 raw    corpus_27_manuscripts.jsonl    corpus_raw_port4s2
run port4 raw    corpus_27_uncapped.jsonl       uncapped_raw_port4s2
run port4 raw    planted_manuscripts.jsonl      planted_raw_port4s2
run port4 paste  gptzero_neurips2025.jsonl      gptzero_paste_port4s2
run port4 paste  hallmark_test.jsonl            hallmark_test_paste_port4s2
run port4 paste  hallmark_dev.jsonl             hallmark_dev_paste_port4s2
run port4 paste  citetracer_iclr2026.jsonl      citetracer_paste_port4s2
for s in crossref crossref,openalex crossref,openalex,s2 crossref,openalex,s2,arxiv crossref,openalex,s2,arxiv,dblp; do
    tag=$(echo "$s" | sed -e 's/crossref/cr/' -e 's/openalex/oa/' -e 's/arxiv/ax/' -e 's/,/_/g')
    run port4 paste constructed_400.jsonl         ablation_con_${tag}_port4s2  --sources "$s"
    run port4 raw   corpus_27_manuscripts.jsonl   ablation_corp_${tag}_port4s2 --sources "$s"
done

echo "$(date -Iseconds) s2 queue done" >> "$LOG/progress.txt"
