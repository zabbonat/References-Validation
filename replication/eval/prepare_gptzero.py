"""
GPTZero's list of hallucinated citations in NeurIPS 2025 accepted papers,
from its page https://gptzero.me/news/neurips/ (published 21 January 2026).
GPTZero's terms of use do not allow the table to be redistributed, so the
replication package does not contain it: save the page as HTML and run

    python prepare_gptzero.py neurips.html

which writes
    external/gptzero_neurips2025/gptzero_neurips2025_citations.csv
        one row per citation: paper, OpenReview link, scan, citation, comment
    data/gptzero_neurips2025.jsonl
        the citations as GPTZero transcribed them, the input of the tool
in_badalova_mayr marks the paper that is document P3 of the Badalova and
Mayr benchmark. in_diagnostic_corpus is 0 for every row: none of the 13
NeurIPS 2025 papers of the diagnostic corpus is in the list (titles checked
by hand on proceedings.neurips.cc).
"""

import csv
import json
import re
import sys
from html import unescape
from html.parser import HTMLParser
from pathlib import Path

HERE = Path(__file__).parent
P3 = "efficient semantic uncertainty quantification in language models via diversity-steered sampling"


class Table(HTMLParser):
    # the first table of the page; cells keep their text and their links, and
    # a cell spanning several rows is repeated in each of them
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.depth = 0
        self.done = False
        self.rows, self.row, self.cell = [], None, None
        self.span = {}

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if self.done:
            return
        if tag == "table":
            self.depth += 1
        elif self.depth and tag == "tr":
            self.row = []
        elif self.depth and tag == "td":
            self.cell = {"text": "", "href": [], "rowspan": int(a.get("rowspan", 1))}
        elif self.cell is not None and tag == "a" and a.get("href"):
            self.cell["href"].append(a["href"])

    def handle_endtag(self, tag):
        if self.done:
            return
        if tag == "td" and self.cell is not None:
            self.row.append(self.cell)
            self.cell = None
        elif tag == "tr" and self.row is not None:
            full, k = [], 0
            for col in range(len(self.row) + len(self.span)):
                if col in self.span:
                    c, left = self.span[col]
                    full.append(c)
                    self.span[col] = (c, left - 1)
                    if left - 1 == 0:
                        del self.span[col]
                elif k < len(self.row):
                    c = self.row[k]
                    k += 1
                    full.append(c)
                    if c["rowspan"] > 1:
                        self.span[col] = (c, c["rowspan"] - 1)
            self.rows.append(full)
            self.row = None
        elif tag == "table":
            self.depth -= 1
            self.done = self.depth == 0

    def handle_data(self, data):
        # text pieces joined by a space, as in the copy used by the paper
        if self.cell is not None:
            self.cell["text"] += " " + data


def clean(s):
    return re.sub(r"\s+", " ", unescape(s).replace("\xa0", " ")).strip()


t = Table()
t.feed(Path(sys.argv[1]).read_text(encoding="utf-8"))
header, body = t.rows[0], t.rows[1:]
assert [clean(c["text"]) for c in header] == ["Published Paper", "GPTZero Scan",
                                              "Example of Verified Hallucination", "Comment"]

out = []
for i, (paper, scan, cit, com) in enumerate(body, 1):
    link = next((h for h in paper["href"] if "openreview.net" in h), "")
    title = clean(paper["text"])
    out.append({"row": i, "paper_title": title, "openreview": link, "gptzero_scan": clean(scan["text"]),
                "hallucinated_citation": clean(cit["text"]), "gptzero_comment": clean(com["text"]),
                "in_badalova_mayr": int(title.lower() == P3), "in_diagnostic_corpus": 0})

G = HERE / "external" / "gptzero_neurips2025"
G.mkdir(parents=True, exist_ok=True)
with open(G / "gptzero_neurips2025_citations.csv", "w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=list(out[0]))
    w.writeheader()
    w.writerows(out)
with open(HERE / "data" / "gptzero_neurips2025.jsonl", "w", encoding="utf-8") as f:
    for r in out:
        pid = re.search(r"id=([^&]+)", r["openreview"])
        f.write(json.dumps({"id": f"G{r['row']:03d}", "ref": r["hallucinated_citation"],
                            "paper": pid.group(1) if pid else "", "in_badalova_mayr": r["in_badalova_mayr"]},
                           ensure_ascii=False) + "\n")
print(f"{len(out)} citations in {len({r['paper_title'].lower() for r in out})} papers")
