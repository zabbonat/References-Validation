#!/usr/bin/env bash
# Second pass of rerun_2026_12_s2.sh: the sets in which some Semantic Scholar
# requests still failed (bursts of refusals during the night of 10 December)
# are run again from the cache, asking again only the requests that failed.
#
#   bash rerun_2026_12_s2_pass2.sh

cd "$(dirname "$0")/harness" || exit 1
OUT=../results/rerun_2026_12
LOG=../logs/rerun_2026_12
CACHE=../cache_rerun_2026_12

run() {  # engine mode input output [extra harness flags]
    e=$1; m=$2; i=$3; o=$4; shift 4
    rm -f "$OUT/$o.jsonl"
    echo "$(date -Iseconds) start $e $m $o (pass 2) $*" >> "$LOG/progress.txt"
    npx tsx run_tool.ts --engine "$e" --mode "$m" --in "../data/$i" --out "$OUT/$o.jsonl" --cache "$CACHE" --retry-failed s2,arxiv "$@" >> "$LOG/$o.log" 2>&1
    echo "$(date -Iseconds) end $e $m $o exit $?" >> "$LOG/progress.txt"
}

run port4 paste  constructed_400.jsonl          constructed_paste_port4s2
run port4 bibtex constructed_400_bibtex.jsonl   constructed_bibtex_port4s2
run port4 raw    corpus_27_manuscripts.jsonl    corpus_raw_port4s2
run port4 raw    corpus_27_uncapped.jsonl       uncapped_raw_port4s2
run port4 raw    planted_manuscripts.jsonl      planted_raw_port4s2
run port4 paste  gptzero_neurips2025.jsonl      gptzero_paste_port4s2
run port4 paste  hallmark_test.jsonl            hallmark_test_paste_port4s2
run port4 paste  hallmark_dev.jsonl             hallmark_dev_paste_port4s2
run port4 paste  citetracer_iclr2026.jsonl      citetracer_paste_port4s2
run port4 raw    corpus_27_manuscripts.jsonl    ablation_corp_cr_oa_s2_port4s2 --sources crossref,openalex,s2
run port4 paste  constructed_400.jsonl          ablation_con_cr_oa_s2_port4s2  --sources crossref,openalex,s2
run port4 paste  constructed_400.jsonl          ablation_con_cr_oa_s2_ax_port4s2 --sources crossref,openalex,s2,arxiv
run port4 paste  constructed_400.jsonl          ablation_con_cr_oa_s2_ax_dblp_port4s2 --sources crossref,openalex,s2,arxiv,dblp
echo "$(date -Iseconds) s2 pass 2 done" >> "$LOG/progress.txt"
