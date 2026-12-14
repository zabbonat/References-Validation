# GPTZero, hallucinated citations in NeurIPS 2025 accepted papers

Source: table on https://gptzero.me/news/neurips/, downloaded 2026-12-03 and
parsed into `gptzero_neurips2025_citations.csv` (one row per citation).

GPTZero's terms of use do not allow the table to be redistributed, so that
file is not in this folder. Save the page as HTML and, from `eval/`, run
`python prepare_gptzero.py neurips.html`: it writes the CSV here and
`eval/data/gptzero_neurips2025.jsonl`. `proceedings_match.tsv` maps
each paper's OpenReview identifier to its page in the NeurIPS proceedings.

- 100 citations in 51 distinct papers (titles compared without case). Ansari
  (arXiv 2602.05930) reports 53 papers for the same 100 citations; the page
  itself says "over 51".
- `in_badalova_mayr = 1`: 13 of the 100 citations come from "Efficient Semantic
  Uncertainty Quantification in Language Models via Diversity-Steered
  Sampling", which is document P3 of the Badalova and Mayr benchmark. They
  must not be counted twice.
- `in_diagnostic_corpus = 1`: none. The 13 NeurIPS 2025 papers of the
  diagnostic corpus (titles from proceedings.neurips.cc) are not in the list.
