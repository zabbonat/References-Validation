"""
Which references did Badalova and Mayr label problematic in the first version
of their paper (arXiv:2607.22693v1, 20 problematic and 84 verified)?

Only the labels of the second version (33/71, Zenodo 1.0.0) and of the later
correction (35/69, Zenodo 1.1.0) are released reference by reference. The first
version reports, per document, the number of problematic references (P1 3, P2 4,
P3 13, the same as later for P1 and P2) and, per tool, the confusion matrix.
The 13 references relabelled in P3 are therefore a subset R of the 26 P3
references problematic under 33/71, with |R| = 13, such that for every tool
the number of references in R it flagged equals TP(v2) - TP(v1).

This script enumerates every subset consistent with those constraints, grouping
references by the pattern of flags the five tools gave them, and returns, for
any further tool output, the range of its true positives under the 20/84 labels
over all consistent subsets. If the range is a single value, the v1 result is
determined exactly.
"""

from itertools import product
from math import comb
from pathlib import Path

import pandas as pd

HERE = Path(__file__).parent
BM = HERE / "external" / "badalova_mayr_2026"
TOOLS = ["checkifexist", "hallucitechecker", "hallucinator", "halref", "refchecker"]
# arXiv:2607.22693, Table 4, TP column: v1 (20/84) and v2 (33/71)
TP_V1 = {"checkifexist": 19, "hallucitechecker": 12, "hallucinator": 17, "halref": 15, "refchecker": 20}
TP_V2 = {"checkifexist": 31, "hallucitechecker": 18, "hallucinator": 29, "halref": 24, "refchecker": 32}
N_RELABELLED = 13


def load_v2():
    m = pd.read_csv(BM / "zenodo_21457492.csv", encoding="cp850")
    m["id"] = m.document_id + "-" + m.reference_number
    return m


def feasible_groups(m, extra=None):
    """Enumerate counts drawn from each flag-pattern group of the P3 problematic
    references. `extra` is an optional boolean Series (indexed like m) of a
    further tool whose flags are added to the pattern."""
    cand = m[(m.document_id == "P3") & (m.manual_label == "problematic")].copy()
    cols = TOOLS + (["extra"] if extra is not None else [])
    for t in TOOLS:
        cand[t] = cand[t] == "flagged"
    if extra is not None:
        cand["extra"] = extra.loc[cand.index].astype(bool).values
    groups = cand.groupby(cols).size()
    need = {t: TP_V2[t] - TP_V1[t] for t in TOOLS}
    pats, sizes = list(groups.index), list(groups.values)
    sols = []
    for ks in product(*[range(s + 1) for s in sizes]):
        if sum(ks) != N_RELABELLED:
            continue
        ok = all(sum(k for k, p in zip(ks, pats) if p[TOOLS.index(t)]) == need[t] for t in TOOLS)
        if ok:
            ways = 1
            for k, s in zip(ks, sizes):
                ways *= comb(s, k)
            sols.append((ks, ways))
    return pats, sizes, sols


def v1_range(m, flagged):
    """Range of (TP, FP) of a tool under the 20/84 labels over all subsets
    consistent with the published tables. `flagged` is a boolean Series."""
    pats, sizes, sols = feasible_groups(m, flagged)
    prob = m.manual_label == "problematic"
    tp_v2 = int((prob & flagged).sum())
    fp_v2 = int((~prob & flagged).sum())
    vals = set()
    for ks, _ in sols:
        moved = sum(k for k, p in zip(ks, pats) if p[-1])
        vals.add((tp_v2 - moved, fp_v2 + moved))
    return sorted(vals), sum(w for _, w in sols)


if __name__ == "__main__":
    m = load_v2()
    pats, sizes, sols = feasible_groups(m)
    print(f"{len(pats)} flag patterns among the 26 P3 problematic references")
    print(f"{len(sols)} feasible count vectors, {sum(w for _, w in sols)} subsets")
    for t in TOOLS:
        r, _ = v1_range(m, m[t] == "flagged")
        print(t, r)
