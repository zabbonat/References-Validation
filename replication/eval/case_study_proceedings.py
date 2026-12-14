"""
NeurIPS 2025 case study: are the citations GPTZero flagged still in the
version of each paper published in the proceedings?

GPTZero scanned the papers on OpenReview. The proceedings PDFs
(proceedings.neurips.cc, downloaded 2026-12-10, text extracted with pdf.js by
harness/extract_pdf_refs.ts --text) were mostly produced between January and
March 2026, after GPTZero's report. For each flagged citation this script
finds the stretch of the published text that shares the most word 4-grams
with it and writes both, for a manual reading, with
    share        the share of the citation's 4-grams found anywhere in the PDF
    title_share  the same for its title, as port4's parser reads it
                 (harness/parse_titles.ts), with 3-grams
    auto         kept (share of at least 0.9), title (the title is there,
                 other fields changed) or absent
The manual class (kept, corrected, removed or replaced) is added by hand in
results/case_study/gptzero_in_proceedings_coded.csv.
"""

import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

import pandas as pd

HERE = Path(__file__).parent
G = HERE / "external" / "gptzero_neurips2025"
TEXT = HERE / "data" / "pdfs_neurips2025_text"
OUT = HERE / "results" / "case_study"
OUT.mkdir(parents=True, exist_ok=True)
N = 4


def words(s):
    s = unicodedata.normalize("NFKC", s)
    s = re.sub(r"-\s*\n\s*", "", s)
    s = s.replace("--- PAGE BREAK ---", " ")
    return re.findall(r"[^\W_]+", s.lower())


g = pd.read_csv(G / "gptzero_neurips2025_citations.csv")
g["paper"] = g.openreview.str.extract(r"id=(\w+)", expand=False)
meta = pd.read_csv(HERE / "data" / "pdfs_neurips2025_meta.csv")
parsed = pd.read_json(OUT / "gptzero_parsed_port4.jsonl", lines=True)
g["title"] = g.row.map(dict(zip(parsed.id.str.slice(1).astype(int), parsed.title)))

rows = []
for _, c in g.iterrows():
    tf = TEXT / f"{c.paper}.txt"
    if not tf.exists():
        rows.append(dict(row=c.row, paper=c.paper, in_pdf=0, share=None, title_share=None, window=""))
        continue
    full = words(tf.read_text(encoding="utf-8"))
    pos = defaultdict(list)
    for i in range(len(full) - N + 1):
        pos[tuple(full[i:i + N])].append(i)
    cit = words(c.hallucinated_citation)
    grams = [tuple(cit[i:i + N]) for i in range(len(cit) - N + 1)]
    share = sum(g_ in pos for g_ in set(grams)) / max(1, len(set(grams)))
    tw = words(c.title)
    tri = {tuple(tw[i:i + 3]) for i in range(len(tw) - 2)}
    full3 = {tuple(full[i:i + 3]) for i in range(len(full) - 2)}
    title_share = sum(t in full3 for t in tri) / max(1, len(tri))
    votes = Counter(p - k for k, g_ in enumerate(grams) for p in pos.get(g_, []))
    window = ""
    if votes:
        start = max(0, votes.most_common(1)[0][0] - 10)
        window = " ".join(full[start:start + len(cit) + 20])
    rows.append(dict(row=c.row, paper=c.paper, in_pdf=1, share=round(share, 2),
                     title_share=round(title_share, 2), window=window))

d = g[["row", "paper", "in_badalova_mayr", "hallucinated_citation", "title"]].merge(pd.DataFrame(rows), on=["row", "paper"])
d["auto"] = "absent"
d.loc[d.title_share >= 0.8, "auto"] = "title"
d.loc[d.share >= 0.9, "auto"] = "kept"
d.loc[d.in_pdf == 0, "auto"] = "no pdf"
d = d.merge(meta[["paper", "pdf_created"]], on="paper", how="left")
d.to_csv(OUT / "gptzero_in_proceedings.csv", index=False)
print(f"{d.in_pdf.sum()} of {len(d)} citations in papers with a proceedings PDF")
print(d.auto.value_counts())
