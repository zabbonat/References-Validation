"""
Numbers and tables of the evaluation, for output/.
    output/numbers_eval.tex       macros quoted in the text
    output/table_features.tex     feature prevalence by stratum
    output/table_independent.tex  independent test set
    output/table_constructed.tex  constructed set
Parts whose inputs do not exist yet are emitted as PENDING markers, which
code/check_manuscript.py refuses to pass.
"""

import gzip
import json
from pathlib import Path

import pandas as pd

HERE = Path(__file__).parent
REPO = HERE.parent
RES = HERE / "results"
DATA = HERE / "data"
OUT = REPO / "output"
OUT.mkdir(exist_ok=True)

macros = {}
PENDING = r"\pending{%s}"


def put(k, v):
    macros[k] = v


def pct(x, d=1):
    return f"{x * 100:.{d}f}"


# The rerun of December 2026: every set again with one version of the engine
# (port4: the rules of b8248e2 on the public c708ed9, with two fixes for raw
# strings and the parser of b8248e2 for every reference the Chinese-reference
# checks do not recognise), the comparison versions under the same conditions,
# live sources and a fresh cache (eval/rerun_2026_12*.sh). The names below are
# the ones the script used for the November runs; each now reads the December
# file. Runs not listed here (the development history: corpus_revised_raw,
# corpus_revised_raw_e5f4c90_working) are read as they were.
RERUN = "rerun_2026_12/"
# the release that carries port4's code (tag set by the author on GitHub)
put("EvalVersion", "v2.0.0")
ALIAS = {
    "mayr_baseline_quick": "mayr_quick_baseline",
    "mayr_baseline_paste": "mayr_paste_baseline",
    "mayr_revised_quick_b8248e2": "mayr_quick_port4s2",
    "mayr_revised_paste_b8248e2": "mayr_paste_port4s2",
    "mayr_revised_paste_b404b90_working": "mayr_paste_b404b90",
    "mayr_public_paste": "mayr_paste_c708ed9",
    "constructed_baseline_paste": "constructed_paste_baseline",
    "constructed_baseline_bibtex": "constructed_bibtex_baseline",
    "constructed_revised_paste_b8248e2": "constructed_paste_port4s2",
    "constructed_revised_bibtex_b8248e2": "constructed_bibtex_port4s2",
    "corpus_baseline_raw": "corpus_raw_baseline",
    "corpus_revised_raw_b8248e2": "corpus_raw_port4s2",
    "corpus_uncapped_b8248e2_raw": "uncapped_raw_port4s2",
    "planted_baseline_raw": "planted_raw_baseline",
    "planted_revised_raw_b8248e2": "planted_raw_port4s2",
    "hallmark_dev_b8248e2_paste": "hallmark_dev_paste_port4s2",
    "hallmark_test_b8248e2_paste": "hallmark_test_paste_port4s2",
    "hallmark_dev_b404b90_b8cache_paste": "hallmark_dev_paste_b404b90",
    "hallmark_test_b404b90_b8cache_paste": "hallmark_test_paste_b404b90",
    "citetracer_iclr2026_b8248e2_paste": "citetracer_paste_port4s2",
    "citetracer_iclr2026_b404b90_b8cache_paste": "citetracer_paste_b404b90",
    "ablation_con_cr_only": "ablation_con_cr_port4s2",
    "ablation_corp_cr_only": "ablation_corp_cr_port4s2",
    "ablation_con_all": "constructed_paste_port4s2",
    "ablation_corp_all": "corpus_raw_port4s2",
}
ALIAS.update({f"ablation_{s}_{x}": f"ablation_{s}_{x}_port4s2" for s in ("con", "corp")
              for x in ("cr_oa", "cr_oa_s2", "cr_oa_s2_ax", "cr_oa_s2_ax_dblp")})


def res_path(name):
    stem = RERUN + ALIAS[name] if name in ALIAS else name
    return RES / f"{stem}.jsonl"


# a rerun file counts only once its run has ended (the queues log a start and
# an end line for each output); a run still going is treated as missing
_last = {}
_prog = HERE / "logs" / "rerun_2026_12" / "progress.txt"
if _prog.exists():
    for line in _prog.read_text(encoding="utf-8").splitlines():
        w = line.split()
        if len(w) >= 5 and w[1] in ("start", "end"):
            _last[w[4]] = w[1]


_INPUT = [("mayr_", "mayr_104"), ("constructed_bibtex", "constructed_400_bibtex"), ("constructed_", "constructed_400"),
          ("ablation_con_", "constructed_400"), ("corpus_raw", "corpus_27_manuscripts"),
          ("ablation_corp_", "corpus_27_manuscripts"), ("uncapped_", "corpus_27_uncapped"),
          ("planted_", "planted_manuscripts"), ("hallmark_test", "hallmark_test"), ("hallmark_dev", "hallmark_dev"),
          ("citetracer_", "citetracer_iclr2026"), ("gptzero_", "gptzero_neurips2025")]


def finished(name):
    if name not in ALIAS:
        return True
    out = ALIAS[name]
    # outputs written outside the queues (the offline replays) have no entry
    # in the log; those count once they cover their whole input
    if _last.get(out, "end") != "end":
        return False
    data = next(d for pre, d in _INPUT if out.startswith(pre))
    n_in = sum(1 for l in open(DATA / f"{data}.jsonl", encoding="utf-8") if l.strip())
    p = RES / RERUN / f"{out}.jsonl"
    return not p.exists() or sum(1 for _ in open(p, encoding="utf-8")) >= n_in


def load(name):
    p = res_path(name)
    if not p.exists() or not finished(name):
        return None
    return pd.DataFrame([json.loads(l) for l in open(p, encoding="utf-8")])


STRATA = [("Arxiv_Bio_2016", "arXiv \\textit{q-bio} 2016", "QbioSixteen"),
          ("Arxiv_Bio_2023", "arXiv \\textit{q-bio} 2023", "QbioTwentythree"),
          ("Arxiv_CS_2016", "arXiv \\textit{cs.AI} 2016", "CsSixteen"),
          ("Arxiv_CS_2023", "arXiv \\textit{cs.AI} 2023", "CsTwentythree"),
          ("Arxiv_CS_2025", "arXiv \\textit{cs.AI} 2025", "CsTwentyfive"),
          ("NeurIPS_2016", "NeurIPS 2016", "NipsSixteen"),
          ("NeurIPS_2023", "NeurIPS 2023", "NipsTwentythree"),
          ("NeurIPS_2025", "NeurIPS 2025", "NipsTwentyfive"),
          ("Arxiv_General_Latest", "arXiv general 2026", "Gen")]

# ---------------------------------------------------------------- features
feat = pd.read_csv(RES / "reference_features.csv")
by = feat.groupby("Dataset").mean(numeric_only=True)
cols = [("ligature", "Ligature", "Lig"), ("no_title", "No title", "NoTitle"),
        ("merged", "Merged", "Merged"), ("not_reference", "Not a ref.", "NotRef"),
        ("web_link", "Web link", "Web"), ("arxiv_id", "arXiv id", "Arxiv")]
lines = ["\\begin{tabular}{l" + "r" * (len(cols) + 1) + "}", "\\toprule",
         "\\textbf{Stratum} & " + " & ".join(f"\\textbf{{{c[1]}}}" for c in cols) + " & \\textbf{Strings} \\\\",
         "\\midrule"]
for ds, label, tag in STRATA:
    row = [pct(by.loc[ds, c], 1) for c, _, _ in cols]
    n = int((feat.Dataset == ds).sum())
    lines.append(f"{label} & " + " & ".join(row) + f" & {n:,} \\\\".replace(",", "{,}"))
    for c, _, ctag in cols:
        put(f"Feat{ctag}{tag}", pct(by.loc[ds, c], 1))
allrow = [pct(feat[c].mean(), 1) for c, _, _ in cols]
lines += ["\\midrule", "All & " + " & ".join(allrow) + f" & {len(feat):,} \\\\".replace(",", "{,}"),
          "\\bottomrule", "\\end{tabular}"]
(OUT / "table_features.tex").write_text("\n".join(lines) + "\n", encoding="utf-8")
for c, _, ctag in cols:
    put(f"Feat{ctag}All", pct(feat[c].mean(), 1))
# features identified in the evaluation on manuscripts, reported in the text
for c, ctag in [("hyphenation", "Hyphen"), ("detached_accent", "Accent")]:
    put(f"Feat{ctag}All", pct(feat[c].mean(), 1))
    put(f"Feat{ctag}Min", pct(by[c].min(), 1))
    put(f"Feat{ctag}Max", pct(by[c].max(), 1))

# ---------------------------------------------------------------- independent set
mayr = pd.read_csv(HERE / "external" / "badalova_mayr_2026" / "manual_reference_verification_dataset.csv",
                   encoding="cp850")
mayr["id"] = mayr.document_id + "-" + mayr.reference_number
prob = mayr.manual_label == "problematic"
put("IndN", str(len(mayr)))
put("IndDocs", str(mayr.document_id.nunique()))
put("IndProb", str(int(prob.sum())))
put("IndGen", str(int((~prob).sum())))
restor = pd.read_csv(HERE / "data" / "mayr_104_restorations.csv")
put("IndRestoredChars", str(int(restor.before.str.count(r"\?").sum())))
put("IndRestoredRefs", str(len(restor)))


def conf(flagged):
    tp = int((prob & flagged).sum()); fp = int((~prob & flagged).sum())
    return tp, fp


def rates(tp, fp):
    np_, ng = int(prob.sum()), int((~prob).sum())
    return pct(tp / np_), pct(fp / ng), (pct(tp / (tp + fp)) if tp + fp else "--")


rows_ind = []
# the table shows the other tools as published and the version of CheckIfExist
# documented in the manuscript; the earlier runs feed the macros only
published = [("checkifexist", None), ("refchecker", "RefChecker"),
             ("hallucinator", "Hallucinator"), ("hallucitechecker", "HalluCiteChecker"), ("halref", "HalRef")]
for col, label in published:
    tp, fp = conf(mayr[col] == "flagged")
    if label:
        rows_ind.append(("Published by the independent study", label, tp, fp))
    if col == "checkifexist":
        put("IndPubTP", str(tp)); put("IndPubFP", str(fp))
    if col == "refchecker":
        put("IndRCTP", str(tp)); put("IndRCFP", str(fp))
        d, f, p = rates(tp, fp); put("IndRCDet", d); put("IndRCFAR", f); put("IndRCPrec", p)


def ours(name):
    df = load(name)
    if df is None:
        return None
    d = mayr[["id"]].merge(df, on="id", how="left")
    return d.label.ne("Verified").values


runs = [("mayr_baseline_quick", None, "Base"),
        ("mayr_baseline_paste", None, "BasePaste"),
        ("mayr_revised_quick_b8248e2", "CheckIfExist, single reference", "Rev"),
        ("mayr_revised_paste_b8248e2", "CheckIfExist, pasted bibliography", "RevPaste")]
flags_by = {}
for name, label, tag in runs:
    fl = ours(name)
    if fl is None:
        continue
    flags_by[tag] = fl
    tp, fp = conf(pd.Series(fl))
    if label:
        rows_ind.append(("This study", label, tp, fp))
    put(f"Ind{tag}TP", str(tp)); put(f"Ind{tag}FP", str(fp))
    d, f, p = rates(tp, fp); put(f"Ind{tag}Det", d); put(f"Ind{tag}FAR", f); put(f"Ind{tag}Prec", p)

pubflag = (mayr.checkifexist == "flagged").values
if "Base" in flags_by:
    put("IndAgreeQuick", pct((flags_by["Base"] == pubflag).mean()))
    dis = flags_by["Base"] != pubflag
    put("IndDisQuick", str(int(dis.sum())))
    put("IndDisQuickGen", str(int((dis & ~prob.values).sum())))
if "BasePaste" in flags_by:
    put("IndAgreePaste", pct((flags_by["BasePaste"] == pubflag).mean()))
if "Base" in flags_by and "Rev" in flags_by:
    b = int(macros["IndBaseFP"]); r = int(macros["IndRevFP"])
    put("IndFPDrop", f"{(b - r) / b * 100:.0f}")
frozen = ours("mayr_revised_paste_b404b90_working")
if frozen is not None:
    tp_, fp_ = conf(pd.Series(frozen))
    put("IndFrozenTP", str(tp_)); put("IndFrozenFP", str(fp_))
    if "Rev" in flags_by:
        ch = mayr.loc[frozen != flags_by["Rev"], ["id", "manual_label"]].assign(
            frozen=frozen[frozen != flags_by["Rev"]], final=flags_by["Rev"][frozen != flags_by["Rev"]])
        print("independent, frozen vs final:", ch.to_dict("records"))

# Two-panel Table 3: Panel A (20/84 initial) and Panel B (33/71 revised; v1.1.0 35/69 noted)
from statsmodels.stats.proportion import proportion_confint


def wilson_str(k, n):
    lo, hi = proportion_confint(k, n, method="wilson")
    return f"{k / n * 100:.1f}\\% ({lo * 100:.1f}--{hi * 100:.1f})"


def pct1(k, n):
    return f"{k / n * 100:.1f}" if n else "--"


def ci_str(k, n):
    lo, hi = proportion_confint(k, n, method="wilson")
    return f"{lo * 100:.1f}", f"{hi * 100:.1f}"


# Published Table 4 of Badalova & Mayr (2026) under initial 20/84 labels
# (P1: 21V/3P, P2: 11V/4P, P3: 52V/13P; total 104: 84 verified, 20 problematic)
INIT_PROB, INIT_GEN = 20, 84
put("IndInitProb", str(INIT_PROB))
put("IndInitGen", str(INIT_GEN))

PUB_INIT = [
    ("HalluCiteChecker", 12, 26),
    ("HalRef", 15, 62),
    ("Hallucinator", 17, 40),
    ("CheckIfExist (v1)", 19, 46),
    ("RefChecker", 20, 48),
]
put("IndVonePubTP", "19")
put("IndVonePubFP", "46")
put("IndVonePubDet", pct1(19, INIT_PROB))
put("IndVonePubFAR", pct1(46, INIT_GEN))
put("IndVonePubPrec", pct1(19, 19 + 46))

# Published CheckIfExist v1 split on Zenodo 33/71
v1_flagged = mayr["checkifexist"] == "flagged"
v1_tp = int((v1_flagged & prob).sum())
v1_fp = int((v1_flagged & ~prob).sum())
put("IndPubFlags", str(v1_tp + v1_fp))
put("IndPubSplitProb", str(v1_tp))
put("IndPubSplitGen", str(v1_fp))
put("IndVoneZenDet", pct1(v1_tp, int(prob.sum())))
put("IndVoneZenFAR", pct1(v1_fp, int((~prob).sum())))
put("IndVoneZenPrec", pct1(v1_tp, v1_tp + v1_fp))


def eval_mayr(run_name):
    df = load(run_name)
    assert df is not None, f"missing {run_name}"
    d = mayr[["id", "document_id", "manual_label"]].merge(df[["id", "label"]], on="id", how="left")
    assert d["label"].notna().all(), f"unmatched ids in {run_name}"
    d["flag"] = d["label"].ne("Verified")
    return d


d_b8 = eval_mayr("mayr_revised_paste_b8248e2")
# the comparison versions, run under the same conditions as the evaluated one
d_cmp = {tag: eval_mayr(name) for name, tag in [("mayr_baseline_paste", "VoneRerun"),
                                               ("mayr_revised_paste_b404b90_working", "Frozen"),
                                               ("mayr_public_paste", "Public")]
         if load(name) is not None}
# the evaluated version flags the same references one at a time as in a
# pasted bibliography
if load("mayr_revised_quick_b8248e2") is not None:
    d_b8_q = eval_mayr("mayr_revised_quick_b8248e2")
    put("IndQuickSameAsPaste", "yes" if (d_b8_q["flag"].values == d_b8["flag"].values).all() else "no")


# Initial 20/84 labels of the paper: only counts per document are published
# (P1 3 problematic, P2 4, P3 13), and the 13 problematic labels added in the
# Zenodo release all lie in P3. Assuming the 13 initial P3 labels are among
# the 26 revised ones, a version that flags every revised problematic P3
# reference flags every initial one, and its detection under the initial
# labels is exact; otherwise it is not determined and is left out.
def init_counts(d):
    pr = d["manual_label"] == "problematic"
    if ((d["document_id"] == "P3") & pr & ~d["flag"]).any():
        return None, None
    tp = int((d["document_id"].isin(["P1", "P2"]) & pr & d["flag"]).sum()) + 13
    fp = int(d["flag"].sum()) - tp
    return tp, fp


def rev_counts(d):
    return (int((d["flag"] & (d["manual_label"] == "problematic")).sum()),
            int((d["flag"] & (d["manual_label"] == "verified")).sum()))


b8_init_tp, b8_init_fp = init_counts(d_b8)
assert b8_init_tp is not None
for tag, d in d_cmp.items():
    tp, fp = init_counts(d)
    if tp is not None:
        put(f"Ind{tag}InitTP", str(tp)); put(f"Ind{tag}InitFP", str(fp))
        put(f"Ind{tag}InitDet", pct1(tp, INIT_PROB)); put(f"Ind{tag}InitFAR", pct1(fp, INIT_GEN))
    tp, fp = rev_counts(d)
    put(f"Ind{tag}TP", str(tp)); put(f"Ind{tag}FP", str(fp))
    put(f"Ind{tag}Det", pct1(tp, int(prob.sum()))); put(f"Ind{tag}FAR", pct1(fp, int((~prob).sum())))
    put(f"Ind{tag}Prec", pct1(tp, tp + fp))
put("IndVoneRevTP", str(b8_init_tp))
put("IndVoneRevFP", str(b8_init_fp))
put("IndVoneRevDet", pct1(b8_init_tp, INIT_PROB))
put("IndVoneRevFAR", pct1(b8_init_fp, INIT_GEN))
put("IndVoneRevPrec", pct1(b8_init_tp, b8_init_tp + b8_init_fp))

# Revised 33/71 labels (Zenodo 21457492)
b8_rev_tp, b8_rev_fp = rev_counts(d_b8)
put("IndRevTP", str(b8_rev_tp))
put("IndRevFP", str(b8_rev_fp))
put("IndRevDet", pct1(b8_rev_tp, int(prob.sum())))
put("IndRevFAR", pct1(b8_rev_fp, int((~prob).sum())))
put("IndRevPrec", pct1(b8_rev_tp, b8_rev_tp + b8_rev_fp))
lo, hi = ci_str(b8_rev_tp, int(prob.sum()))
put("CIIndRevDetLo", lo); put("CIIndRevDetHi", hi)
lo, hi = ci_str(b8_rev_fp, int((~prob).sum()))
put("CIIndRevFARLo", lo); put("CIIndRevFARHi", hi)

# Excluding BOTH dev-inspected cases P3-R3 and P3-R14
dev_cases = {"P3-R3", "P3-R14"}
d_excl = d_b8[~d_b8["id"].isin(dev_cases)]
excl_prob_n = int((d_excl["manual_label"] == "problematic").sum())
excl_gen_n = int((d_excl["manual_label"] == "verified").sum())
excl_tp = int((d_excl["flag"] & (d_excl["manual_label"] == "problematic")).sum())
excl_fp = int((d_excl["flag"] & (d_excl["manual_label"] == "verified")).sum())
put("IndExclGen", str(excl_gen_n))
put("IndExclTP", str(excl_tp))
put("IndExclFP", str(excl_fp))
put("IndExclDet", pct1(excl_tp, excl_prob_n))
put("IndExclFAR", pct1(excl_fp, excl_gen_n))
put("IndExclPrec", pct1(excl_tp, excl_tp + excl_fp))
lo, hi = ci_str(excl_fp, excl_gen_n)
put("CIIndExclFARLo", lo); put("CIIndExclFARHi", hi)

# Zenodo v1.1.0 (zenodo_23236264.csv: 35 problematic, 69 genuine)
mz11_path = HERE / "external" / "badalova_mayr_2026" / "zenodo_23236264.csv"
if mz11_path.exists():
    mz11 = pd.read_csv(mz11_path, encoding="utf-8-sig")
    mz11["id"] = mz11.document_id + "-" + mz11.reference_number
    m11 = mz11[["id", "manual_label"]].merge(d_b8[["id", "flag"]], on="id", how="left")
    v11_p = int((m11["manual_label"] == "problematic").sum())
    v11_g = int((m11["manual_label"] == "verified").sum())
    v11_tp = int((m11["flag"] & (m11["manual_label"] == "problematic")).sum())
    v11_fp = int((m11["flag"] & (m11["manual_label"] == "verified")).sum())
    put("IndVoneOneProb", str(v11_p)); put("IndVoneOneGen", str(v11_g))
    put("IndVoneOneRevTP", str(v11_tp)); put("IndVoneOneRevFP", str(v11_fp))
    put("IndVoneOneRevDet", pct1(v11_tp, v11_p))
    put("IndVoneOneRevFAR", pct1(v11_fp, v11_g))
    put("IndVoneOneRevPrec", pct1(v11_tp, v11_tp + v11_fp))

rows_a = [(lbl, tp, INIT_PROB, fp, INIT_GEN) for lbl, tp, fp in PUB_INIT]
CMP_LABELS = [("VoneRerun", "CheckIfExist (v1), rerun"), ("Frozen", "CheckIfExist, frozen (\\texttt{b404b90})"),
              ("Public", "CheckIfExist, public (\\texttt{c708ed9})")]
# the paper describes only the version evaluated; the other versions run on
# this set (CMP_LABELS) stay in the macros, not in the table
rows_a.append(("CheckIfExist (\\EvalVersion)", b8_init_tp, INIT_PROB, b8_init_fp, INIT_GEN))

REV_PROB, REV_GEN = int(prob.sum()), int((~prob).sum())
rows_b = []
for col, lbl in [("hallucitechecker", "HalluCiteChecker"), ("halref", "HalRef"), ("hallucinator", "Hallucinator"),
                 ("checkifexist", "CheckIfExist (v1)"), ("refchecker", "RefChecker")]:
    fl = mayr[col] == "flagged"
    rows_b.append((lbl, int((fl & prob).sum()), REV_PROB, int((fl & ~prob).sum()), REV_GEN))
rows_b.append(("CheckIfExist (\\EvalVersion)", b8_rev_tp, REV_PROB, b8_rev_fp, REV_GEN))

def render_rows(rows):
    out = []
    for lbl, tp, np_, fp, ng in rows:
        prec = f"{tp / (tp + fp) * 100:.1f}\\%" if (tp + fp) else "--"
        out.append(f"{lbl} & {tp}/{np_} & {wilson_str(tp, np_)} & {fp}/{ng} & {wilson_str(fp, ng)} & {prec} \\\\")
    return out

lines = [
    "\\begin{tabular}{lrlrlr}",
    "\\toprule",
    " & \\multicolumn{2}{c}{\\textbf{Detection (Problematic)}} & \\multicolumn{2}{c}{\\textbf{False alarms (Genuine)}} & \\\\",
    "\\cmidrule(lr){2-3} \\cmidrule(lr){4-5}",
    "\\textbf{Tool} & \\textbf{TP/N} & \\textbf{\\% (95\\% CI)} & \\textbf{FP/N} & \\textbf{\\% (95\\% CI)} & \\textbf{Prec.} \\\\",
    "\\midrule",
    f"\\multicolumn{{6}}{{l}}{{\\textit{{Panel A: Initial labels of \\citet{{badalova2026}} (20 problematic, 84 genuine)}}}} \\\\",
    *render_rows(rows_a),
    "\\midrule",
    f"\\multicolumn{{6}}{{l}}{{\\textit{{Panel B: Revised Zenodo labels \\citep{{badalova2026data}} (33 problematic, 71 genuine)}}}} \\\\",
    *render_rows(rows_b),
    "\\bottomrule",
    "\\end{tabular}",
]
(OUT / "table_independent.tex").write_text("\n".join(lines) + "\n", encoding="utf-8")

# ---------------------------------------------------------------- sources in the rerun
# Every request of the December rerun is in its cache, with the status the
# source returned. A request is answered when the source returned data or a
# definite "nothing found"; it fails when the source returned an error, a
# rate limit, a bot challenge or nothing within the time limit. Per reference,
# the result files record what each source did for the evaluated version.
import urllib.parse
HOSTS = {"api.crossref.org": ("CR", "Crossref"), "api.openalex.org": ("OA", "OpenAlex"),
         "api.semanticscholar.org": ("STwo", "Semantic Scholar"), "export.arxiv.org": ("AX", "arXiv"),
         "dblp.org": ("DBLP", "DBLP")}
seen = {t: [] for t, _ in HOSTS.values()}
dblp_bot = s2_limited = 0
for f in (HERE / "cache_rerun_2026_12").rglob("*.json.gz"):
    rec = json.loads(gzip.open(f).read().decode("utf-8"))
    tag = HOSTS.get(urllib.parse.urlparse(rec["url"]).hostname, (None,))[0]
    if tag is None:
        continue
    body = rec["body"] if isinstance(rec["body"], str) else json.dumps(rec["body"])
    b = body.lstrip()
    data = rec["status"] == 200 and (b[:1] in "{[" or b.startswith("<?xml") or b.startswith("<feed"))
    seen[tag].append(data or rec["status"] == 404)
    if tag == "DBLP" and "not a bot" in body:
        dblp_bot += 1
    if tag == "STwo" and rec["status"] in (429, 599):
        s2_limited += 1
for tag, v in seen.items():
    put(f"{tag}Answered", pct(sum(v) / len(v), 0) if v else PENDING % f"{tag} availability")
    put(f"{tag}Requests", f"{len(v):,}".replace(",", "{,}"))
put("DBLPBot", f"{dblp_bot:,}".replace(",", "{,}"))
put("STwoLimited", f"{s2_limited:,}".replace(",", "{,}"))

# per reference, over the sets run with the evaluated version: the share of
# references for which each source was queried, and among those the share it
# answered
SRC_SETS = ["mayr_revised_paste_b8248e2", "constructed_revised_paste_b8248e2", "constructed_revised_bibtex_b8248e2",
            "corpus_revised_raw_b8248e2", "corpus_uncapped_b8248e2_raw", "planted_revised_raw_b8248e2",
            "hallmark_dev_b8248e2_paste", "hallmark_test_b8248e2_paste", "citetracer_iclr2026_b8248e2_paste"]
st = [s for n in SRC_SETS if (d := load(n)) is not None for s in d.sourceStatuses.dropna()]
put("SrcRefsN", f"{len(st):,}".replace(",", "{,}"))
# the table counts the references of the evaluation sets, not the requests in
# the cache, which also holds the requests of earlier runs without a key
src_lines = ["\\begin{tabular}{lrr}", "\\toprule",
             "\\textbf{Source} & \\textbf{References queried} & \\textbf{Answered} \\\\", "\\midrule"]
for (tag, label), key in zip(HOSTS.values(), ["CrossRef", "OpenAlex", "SemanticScholar", "Arxiv", "DBLP"]):
    asked = [s[key]["status"] for s in st if key in s and s[key]["status"] != "skipped"]
    ok = sum(x in ("ok", "not_found") for x in asked)
    put(f"{tag}RefsAsked", f"{len(asked):,}".replace(",", "{,}"))
    put(f"{tag}RefsAnswered", pct(ok / len(asked), 0) if asked else "--")
    src_lines.append(f"{label} & {macros[tag + 'RefsAsked']} & {macros[tag + 'RefsAnswered']}\\% \\\\")
src_lines += ["\\bottomrule", "\\end{tabular}"]
(OUT / "table_sources.tex").write_text("\n".join(src_lines) + "\n", encoding="utf-8")

# ---------------------------------------------------------------- constructed set
con = pd.DataFrame([json.loads(l) for l in open(HERE / "data" / "constructed_400.jsonl", encoding="utf-8")])
put("ConN", str(len(con)))
put("ConGen", str(int((con.kind == "genuine").sum())))
put("ConAlt", str(int((con.kind != "genuine").sum())))
put("ConKindN", str(int((con.kind == "invented").sum())))
KINDS = [("genuine", "Genuine (false alarms)"), ("invented", "Invented work"), ("extended", "Extended title"),
         ("swapped", "Swapped authors"), ("altered", "Altered year and venue")]
# The version evaluated blind on this set (c5dc047) belongs to the November
# runs; the December rerun compares the original version with the evaluated one.
con_runs = [("constructed_baseline_paste", "Original", "Base"),
            ("constructed_revised_paste_b8248e2", "Revised, final", "RevFinal"),
            ("constructed_revised_bibtex_b8248e2", "Revised, BibTeX", "RevBib"),
            ("constructed_baseline_bibtex", "Original, BibTeX", "BaseBib")]
have = {}
for name, label, tag in con_runs:
    df = load(name)
    if df is None or len(df) < len(con):
        continue
    d = con.merge(df[["id", "label"]], on="id")
    d["flag"] = d.label != "Verified"
    have[tag] = d
    put(f"ConFAR{tag}", pct(d[d.kind == "genuine"].flag.mean()))
    put(f"ConDet{tag}", pct(d[d.kind != "genuine"].flag.mean()))
    for k, _ in KINDS[1:]:
        put(f"ConDet{tag}{k.capitalize()}", pct(d[d.kind == k].flag.mean()))
    alt = d[d.kind != "genuine"]
    put(f"ConDet{tag}DOI", pct(alt[alt.has_doi].flag.mean()))
    put(f"ConDet{tag}NoDOI", pct(alt[~alt.has_doi].flag.mean()))
    put(f"ConVerified{tag}", str(int((alt.label == "Verified").sum())))
for tag in ["Base"]:
    if tag not in have:
        for k in ["ConFAR", "ConDet"]:
            put(f"{k}{tag}", PENDING % "constructed set")

# RefChecker on the same BibTeX. It drops entries whose title repeats an
# earlier one, so the 100 altered entries that keep their genuine title
# (swapped authors, altered metadata) were run in a second, separate file.
# Each problem it reports is an error, a warning or an item of information;
# a reference counts as flagged if it has an error, a warning or a
# hallucination assessment ("lenient", the definition of Badalova and Mayr),
# or only if it has an error or an assessment ("strict").
RC = HERE / "refchecker_runs"


def refchecker_flags(path):
    out = {}
    d = json.load(open(path, encoding="utf-8"))
    for r in d["records"]:
        key = (r.get("original_reference") or {}).get("bibtex_key")
        items = r.get("_original_errors") or []
        err = any("error_type" in e for e in items) or bool(r.get("hallucination_assessment"))
        warn = any("warning_type" in e for e in items)
        out[key] = (err, err or warn)
    return out, d["summary"]["total_references_processed"]


rc_files = [RC / "constructed_400.json", RC / "constructed_100_same_title.json"]
if all(p.exists() for p in rc_files):
    f1, n1 = refchecker_flags(rc_files[0])
    f2, n2 = refchecker_flags(rc_files[1])
    first_run = set(con[~con.kind.isin(["swapped", "altered"]) | (con.kind == "genuine")].id)
    rc = []
    for _, r in con.iterrows():
        src = f1 if (r.kind not in ("swapped", "altered")) else f2
        strict, lenient = src.get(r.id, (False, False))
        rc.append({"id": r.id, "kind": r.kind, "strict": strict, "lenient": lenient})
    rc = pd.DataFrame(rc)
    # what RefChecker reports on the genuine references it flags: only warnings
    # on year or venue, or something else
    yv, other = 0, 0
    for r in json.load(open(rc_files[0], encoding="utf-8"))["records"]:
        key = (r.get("original_reference") or {}).get("bibtex_key")
        if key not in set(con[con.kind == "genuine"].id):
            continue
        kinds = {("e:" + e["error_type"]) if "error_type" in e else ("w:" + e["warning_type"])
                 for e in (r.get("_original_errors") or []) if "error_type" in e or "warning_type" in e}
        if r.get("hallucination_assessment"):
            kinds.add("hallucination")
        if kinds:
            if kinds <= {"w:year", "w:venue"}:
                yv += 1
            else:
                other += 1
    put("RCGenYearVenue", str(yv))
    put("RCGenFlagged", str(yv + other))
    put("RCProcessedFirst", str(n1))
    put("RCProcessedSecond", str(n2))
    for col, tag in [("lenient", "RC"), ("strict", "RCStrict")]:
        put(f"ConFAR{tag}", pct(rc[rc.kind == "genuine"][col].mean()))
        put(f"ConDet{tag}", pct(rc[rc.kind != "genuine"][col].mean()))
        for k, _ in KINDS[1:]:
            put(f"ConDet{tag}{k.capitalize()}", pct(rc[rc.kind == k][col].mean()))
    have_rc = rc
else:
    have_rc = None
    put("ConFARRC", PENDING % "RefChecker"); put("ConDetRC", PENDING % "RefChecker")

# table: CheckIfExist (final version) on APA strings and on BibTeX, RefChecker
# on the same BibTeX, lenient and strict
cols_t = [(t, l) for t, l in [("RevFinal", "Strings"), ("RevBib", "BibTeX")] if t in have]
if len(cols_t) == 2 and have_rc is not None:
    head = ["\\multicolumn{2}{c}{\\textbf{CheckIfExist}}",
            "\\multicolumn{2}{c}{\\textbf{RefChecker, BibTeX}}"]
    lines = ["\\begin{tabular}{l" + "r" * (len(cols_t) + 2) + "}", "\\toprule",
             " & " + " & ".join(head) + " \\\\",
             f"\\cmidrule(lr){{2-{1 + len(cols_t)}}} \\cmidrule(lr){{{2 + len(cols_t)}-{3 + len(cols_t)}}}",
             "\\textbf{Kind} & " + " & ".join(f"\\textbf{{{l}}}" for t, l in cols_t)
             + " & \\textbf{Errors, warnings} & \\textbf{Errors} \\\\",
             "\\midrule"]

    def cell(df, sel, col):
        return pct(df[sel(df)][col].mean()) + "\\%"

    for k, label in KINDS:
        vals = [cell(have[t], lambda x: x.kind == k, "flag") for t, _ in cols_t]
        vals += [cell(have_rc, lambda x: x.kind == k, c) for c in ("lenient", "strict")]
        lines.append(f"{label} & " + " & ".join(vals) + " \\\\")
        if k == "genuine":
            lines.append("\\midrule")
    vals = [cell(have[t], lambda x: x.kind != "genuine", "flag") for t, _ in cols_t]
    vals += [cell(have_rc, lambda x: x.kind != "genuine", c) for c in ("lenient", "strict")]
    lines += ["\\midrule", "All altered & " + " & ".join(vals) + " \\\\", "\\bottomrule", "\\end{tabular}"]
    (OUT / "table_constructed.tex").write_text("\n".join(lines) + "\n", encoding="utf-8")
else:
    (OUT / "table_constructed.tex").write_text(PENDING % "constructed-set table" + "\n", encoding="utf-8")

# corrections made after this set was evaluated: references they change
if "Rev" in have and "RevFinal" in have:
    m = have["Rev"][["id", "kind", "flag"]].merge(have["RevFinal"][["id", "flag"]], on="id", suffixes=("_b", "_f"))
    ch = m[m.flag_b != m.flag_f]
    put("ConFinalChanged", str(len(ch)))
    put("ConFinalGained", str(int((ch.flag_f & (ch.kind != "genuine")).sum())))
    put("ConFinalLost", str(int((~ch.flag_f & (ch.kind != "genuine")).sum())))
    put("ConFinalGenuine", str(int((ch.kind == "genuine").sum())))
    print("constructed, blind vs final:", ch[["id", "kind", "flag_b", "flag_f"]].to_dict("records"))

# ---------------------------------------------------------------- source availability
AVAIL = [("mayr_baseline_quick", "Ind"), ("constructed_baseline_paste", "Con"), ("corpus_baseline_raw", "Corp")]
for name, tag in AVAIL:
    df = load(name)
    if df is None:
        continue
    for host, htag in [("api.openalex.org", "OA"), ("api.semanticscholar.org", "STwo"), ("dblp.org", "DBLP")]:
        put(f"{tag}Fail{htag}", pct(df.failedRequests.apply(lambda l: host in l).mean(), 0))

# the table is written after the RefChecker results are read, below

# ---------------------------------------------------------------- manuscripts
# Reference strings of 27 manuscripts as the corpus pipeline extracted them: at
# most the first fifty per paper, each cut at 500 characters. Rates are pooled
# over strings and expressed per fifty references.
corp = pd.DataFrame([json.loads(l) for l in open(HERE / "data" / "corpus_27_manuscripts.jsonl", encoding="utf-8")])
put("CorpMss", str(corp.paper.nunique()))
put("CorpRefs", str(len(corp)))
size = corp.groupby("paper").size()
put("CorpCapped", str(int((size == 50).sum())))
put("CorpFew", str(int((size <= 5).sum())))
SCRUTINY = ["Not Found", "Partial Match", "Mismatch"]
LIMITS = ["Extraction problem", "Web resource"]
corp_runs = [("corpus_baseline_raw", "Base"), ("corpus_revised_raw_e5f4c90_working", "RevBlind"), ("corpus_revised_raw", "RevPre"), ("corpus_revised_raw_b8248e2", "Rev")]
cl = {}
for name, tag in corp_runs:
    df = load(name)
    if df is None or len(df) < len(corp):
        for k in ["Flag", "Scrut", "Limit"]:
            put(f"Corp{k}Fifty{tag}", PENDING % "manuscripts")
        continue
    d = corp.merge(df[["id", "label", "issues", "reason"]], on="id")
    cl[tag] = d
    for k, sel in [("Flag", d.label != "Verified"), ("Scrut", d.label.isin(SCRUTINY)), ("Limit", d.label.isin(LIMITS))]:
        put(f"Corp{k}N{tag}", str(int(sel.sum())))
        put(f"Corp{k}Rate{tag}", pct(sel.mean()))
        put(f"Corp{k}Fifty{tag}", f"{50 * sel.mean():.1f}")
    for lab, key in [("Not Found", "NotFound"), ("Partial Match", "Partial"), ("Mismatch", "Mismatch"),
                     ("Extraction problem", "Extraction"), ("Web resource", "Web")]:
        put(f"Corp{key}N{tag}", str(int((d.label == lab).sum())))

# fall in the flags that present a reference as possibly wrong, against the original
for tag in ["RevBlind", "Rev"]:
    if {"Base", tag} <= cl.keys():
        b_ = cl["Base"].label.isin(SCRUTINY).mean()
        put(f"CorpScrutDrop{tag}", f"{(b_ - cl[tag].label.isin(SCRUTINY).mean()) / b_ * 100:.0f}")

# references the blind version flagged although the original verified them, and
# how many of these the final version verifies after the corrections
if {"Base", "RevBlind", "Rev"} <= cl.keys():
    m = (cl["Base"][["id", "label"]].merge(cl["RevBlind"][["id", "label"]], on="id", suffixes=("_b", "_x"))
         .merge(cl["Rev"][["id", "label"]].rename(columns={"label": "label_f"}), on="id"))
    newb = m[(m.label_b == "Verified") & (m.label_x != "Verified")]
    put("CorpNewFlagsBlind", str(len(newb)))
    put("CorpNewFlagsBlindCleared", str(int((newb.label_f == "Verified").sum())))

# how the final revision changes the verdict on each string, against the original
if {"Base", "Rev"} <= cl.keys():
    m = cl["Base"][["id", "label"]].merge(cl["Rev"][["id", "label"]], on="id", suffixes=("_b", "_r"))
    put("CorpCleared", str(int(((m.label_b != "Verified") & (m.label_r == "Verified")).sum())))
    put("CorpNewFlags", str(int(((m.label_b == "Verified") & (m.label_r != "Verified")).sum())))
    put("CorpRelabeled", str(int((m.label_b.isin(SCRUTINY) & m.label_r.isin(LIMITS)).sum())))
    put("CorpStillFlagged", str(int((m.label_b.isin(SCRUTINY) & m.label_r.isin(SCRUTINY)).sum())))

# ---------------------------------------------------------------- planted fabrications
# Fabrications written in the style of the manuscripts (build_planted.py). A
# referee reading a bibliography of fifty references, one of them fabricated,
# sees the scrutiny flags raised by the other forty-nine and, with the detection
# probability, the fabrication; the share of those flags that is the
# fabrication is what the check contributes to finding it.
pl = pd.DataFrame([json.loads(l) for l in open(HERE / "data" / "planted_manuscripts.jsonl", encoding="utf-8")])
put("PlantN", str(len(pl)))
put("PlantMss", str(pl.paper.nunique()))
put("PlantKindMin", str(int(pl.kind.value_counts().min())))
put("PlantKindMax", str(int(pl.kind.value_counts().max())))
plant = {}
for name, tag in [("planted_baseline_raw", "Base"), ("planted_revised_raw_b8248e2", "Rev")]:
    df = load(name)
    if df is None or len(df) < len(pl):
        put(f"PlantDet{tag}", PENDING % "planted fabrications")
        put(f"PlantShare{tag}", PENDING % "planted fabrications")
        continue
    d = pl.merge(df[["id", "label", "issues"]], on="id")
    d["flag"] = d.label != "Verified"
    plant[tag] = d
    p = d.flag.mean()
    p_s = d.label.isin(SCRUTINY).mean()          # flagged as possibly wrong
    put(f"PlantDet{tag}", pct(p))
    put(f"PlantDetScrut{tag}", pct(p_s))
    for k in ["invented", "extended", "swapped"]:
        put(f"PlantDet{tag}{k.capitalize()}", pct(d[d.kind == k].flag.mean()))
    if tag in cl:
        noise_s = 49 * cl[tag].label.isin(SCRUTINY).mean()
        noise = 49 * (cl[tag].label != "Verified").mean()
        put(f"PlantNoise{tag}", f"{noise_s:.1f}")
        put(f"PlantNoiseAll{tag}", f"{noise:.1f}")
        put(f"PlantShare{tag}", pct(p_s / (noise_s + p_s), 0))
        put(f"PlantShareAll{tag}", pct(p / (noise + p), 0))

# ---------------------------------------------------------------- verified by hand
# 1. every reference the original verified and the final version flags, with
#    the record each version selected, classified by hand
aud = HERE / "data" / "manuscript_changes_audit.csv"
if aud.exists():
    a = pd.read_csv(aud, dtype=str).fillna("")
    assert (a["class"] != "").all(), "unclassified rows in manuscript_changes_audit.csv"
    put("ChangesN", str(len(a)))
    for c, tag in [("another work", "Other"), ("another version", "Version"), ("extraction damage", "Damage"),
                   ("not retrieved", "Lost"), ("false disagreement", "False")]:
        put(f"Changes{tag}", str(int((a["class"] == c).sum())))
else:
    put("ChangesN", PENDING % "classification of new flags")
# 1b. every reference the original flagged and the final version verifies,
#     checked against the record the final version selected
aud = HERE / "data" / "manuscript_cleared_audit.csv"
if aud.exists():
    a = pd.read_csv(aud, dtype=str).fillna("")
    put("ClearedN", str(len(a)))
    put("ClearedWrong", str(int((a.verdict == "another work").sum())))
    put("ClearedRight", str(int((a.verdict == "work cited").sum())))
else:
    put("ClearedN", PENDING % "check of newly verified references")
# 2. every string the final version presents as possibly wrong in the December
#    run (corpus_raw_port4s2), each verified individually; the November sample
#    of 40 (manuscript_flags_audit.csv) is kept as the record of the earlier run
smp = HERE / "data" / "manuscript_flags_audit_dec.csv"
if smp.exists():
    a = pd.read_csv(smp, dtype=str).fillna("")
    assert (a.verdict != "").all(), "unverified rows in manuscript_flags_audit_dec.csv"
    put("SampleN", str(len(a)))
    for c, tag in [("citation error", "Error"), ("correct", "Correct"), ("extraction damage", "Damage"),
                   ("unverifiable", "Unverifiable"), ("not a reference", "NotRef"), ("fabricated", "Fabricated")]:
        put(f"Sample{tag}", str(int((a.verdict == c).sum())))
    # correct citations: no record found, or matched to a record with differences
    c = a[a.verdict == "correct"]
    put("SampleCorrectNotFound", str(int((c.label_dec == "Not Found").sum())))
    put("SampleCorrectMatched", str(int((c.label_dec != "Not Found").sum())))
else:
    put("SampleN", PENDING % "verified flags")
if {"Base", "RevPre", "Rev"} <= cl.keys():
    b_l = cl["Base"].set_index("id")["label"]
    p_l = cl["RevPre"].set_index("id")["label"]
    r_l = cl["Rev"].set_index("id")["label"]
    put("CorpBaseScrutN", str(int(b_l.isin(SCRUTINY).sum())))
    put("CorpRevPreScrutN", str(int(p_l.isin(SCRUTINY).sum())))
    put("CorpBaseToRevNewFlags", str(int(((b_l == "Verified") & (r_l != "Verified")).sum())))
    put("CorpBaseToRevCleared", str(int(((b_l != "Verified") & (r_l == "Verified")).sum())))


# ---------------------------------------------------------------- paired tests
# The two versions are compared on the same references: exact McNemar tests on
# the discordant pairs, and Wilson intervals for the proportions.
import statsmodels.formula.api as smf
from statsmodels.stats.contingency_tables import mcnemar
from statsmodels.stats.proportion import proportion_confint


def pfmt(p):
    return "$p<0.001$" if p < 0.001 else f"$p={p:.2g}$"


def paired_test(a, b, tag):
    a, b = pd.Series(a).astype(bool).values, pd.Series(b).astype(bool).values
    table = [[int((a & b).sum()), int((a & ~b).sum())], [int((~a & b).sum()), int((~a & ~b).sum())]]
    p = mcnemar(table, exact=True).pvalue
    put(f"{tag}P", pfmt(p))
    put(f"{tag}Lost", str(table[0][1]))      # flagged by the original only
    put(f"{tag}Gained", str(table[1][0]))    # flagged by the revised version only
    for side, x in [("Base", a), ("Rev", b)]:
        lo, hi = proportion_confint(int(x.sum()), len(x), method="wilson")
        put(f"{tag}{side}Lo", pct(lo))
        put(f"{tag}{side}Hi", pct(hi))
    return p


if {"Base", "Rev"} <= flags_by.keys():
    paired_test(flags_by["Base"][prob.values], flags_by["Rev"][prob.values], "TestIndDet")
    paired_test(flags_by["Base"][~prob.values], flags_by["Rev"][~prob.values], "TestIndFAR")
if {"Base", "RevFinal"} <= have.keys():
    g = have["Base"].kind.eq("genuine").values
    paired_test(have["Base"].flag.values[~g], have["RevFinal"].flag.values[~g], "TestConDet")
    paired_test(have["Base"].flag.values[g], have["RevFinal"].flag.values[g], "TestConFAR")
if {"Base", "Rev"} <= plant.keys():
    paired_test(plant["Base"].flag, plant["Rev"].flag, "TestPlant")
    kind_p = [paired_test(plant["Base"].flag[plant["Base"].kind == k], plant["Rev"].flag[plant["Rev"].kind == k],
                          f"TestPlant{k.capitalize()}") for k in ["invented", "extended", "swapped"]]
    put("TestPlantKindMaxP", pfmt(max(kind_p)))


# Wilson intervals for the version documented in the manuscript
def wilson(x, tag):
    x = pd.Series(x).astype(bool).values
    lo, hi = proportion_confint(int(x.sum()), len(x), method="wilson")
    put(f"{tag}Lo", pct(lo))
    put(f"{tag}Hi", pct(hi))


if "Rev" in flags_by:
    wilson(flags_by["Rev"][prob.values], "CIIndDet")
    wilson(flags_by["Rev"][~prob.values], "CIIndFAR")
for tag, out in [("RevFinal", "CICon"), ("RevBib", "CIConBib")]:
    if tag in have:
        g = have[tag].kind.eq("genuine").values
        wilson(have[tag].flag.values[~g], f"{out}Det")
        wilson(have[tag].flag.values[g], f"{out}FAR")
if "Rev" in plant:
    wilson(plant["Rev"].flag, "CIPlantDet")
# share of manuscript references presented as possibly wrong, per fifty, with
# standard errors clustered by manuscript
if "Rev" in cl:
    d = cl["Rev"].assign(y=cl["Rev"].label.isin(SCRUTINY).astype(int))
    m = smf.ols("y ~ 1", data=d).fit(cov_type="cluster", cov_kwds={"groups": d.paper})
    lo, hi = m.conf_int().loc["Intercept"]
    put("CICorpScrutFiftyLo", f"{50 * lo:.1f}")
    put("CICorpScrutFiftyHi", f"{50 * hi:.1f}")

# Manuscripts: references are clustered in papers. The change in the share
# presented as possibly wrong is estimated with reference fixed effects on the
# two versions stacked, and standard errors clustered by manuscript.
for tag in ["RevBlind", "Rev"]:
    if not {"Base", tag} <= cl.keys():
        continue
    s = pd.concat([cl["Base"].assign(revised=0), cl[tag].assign(revised=1)], ignore_index=True)
    s["y"] = s.label.isin(SCRUTINY).astype(int)
    m = smf.ols("y ~ revised + C(id)", data=s).fit(cov_type="cluster", cov_kwds={"groups": s.paper})
    lo, hi = m.conf_int().loc["revised"]
    put(f"CorpDiff{tag}", f"${m.params['revised'] * 100:+.1f}$")
    put(f"CorpDiff{tag}Lo", f"${lo * 100:+.1f}$")
    put(f"CorpDiff{tag}Hi", f"${hi * 100:+.1f}$")
    put(f"CorpDiff{tag}P", pfmt(m.pvalues["revised"]))

# ---------------------------------------------------------------- regression on the manuscripts
# Probability that a reference string of the manuscripts is presented as
# possibly wrong, on the features of Table 2 (computed for every string of the
# corpus by eval/reference_features.py, joined here by row), with stratum fixed
# effects and standard errors clustered by manuscript. A linear probability
# model: under the revised tool some features predict the outcome perfectly,
# which rules out a logit.
REG = [("ligature", "Ligature", "Lig"), ("hyphenation", "Word broken across lines", "Hyphen"),
       ("detached_accent", "Accent apart from its letter", "Accent"), ("no_title", "No title", "NoTitle"),
       ("merged", "Merged entries", "Merged"), ("not_reference", "Not a reference", "NotRef"),
       ("web_link", "Web link", "Web"), ("arxiv_id", "arXiv identifier", "Arxiv"), ("doi", "DOI", "Doi")]
if "Rev" in cl:
    rows = corp.id.str[1:].astype(int).values
    rd = feat.loc[rows, [c for c, _, _ in REG if c != "doi"]].reset_index(drop=True).astype(int)
    rd["doi"] = corp.ref.str.contains(r"10\.\d{4,9}/", regex=True).astype(int).values
    rd = pd.concat([corp[["id", "paper", "stratum"]].reset_index(drop=True), rd], axis=1)
    # the join by row is checked on a feature recomputed from the strings themselves
    again = corp.ref.str.contains(r"arXiv[:\s]*\d{4}\.\d{4,5}|arxiv\.org/abs/\d{4}\.\d{4,5}", regex=True, case=False)
    assert (again.astype(int).values == rd.arxiv_id.values).all(), "features not aligned with the manuscripts"
    rhs = " + ".join(c for c, _, _ in REG) + " + C(stratum)"
    fits = {}
    for tag in [t for t in ["Base", "Rev"] if t in cl]:
        d = rd.assign(y=rd.id.map(cl[tag].set_index("id").label.isin(SCRUTINY).astype(int)))
        fits[tag] = (smf.ols(f"y ~ {rhs}", data=d).fit(cov_type="cluster", cov_kwds={"groups": d.paper}), d)
        for c, _, ctag in REG:
            put(f"Reg{tag}{ctag}", f"{fits[tag][0].params[c] * 100:.1f}")
            put(f"Reg{tag}{ctag}Abs", f"{abs(fits[tag][0].params[c]) * 100:.1f}")
        put(f"Reg{tag}NoTitleRate", pct(d[d.no_title == 1].y.mean(), 0))
    # flags raised on a resolved DOI whose record has another title, and how
    # many of them are the tail of a reference that extraction separated from
    # its title (verdict "extraction damage" in the audit of every flag)
    if "Rev" in cl and smp.exists():
        dec = pd.read_csv(smp, dtype=str).fillna("").set_index("id").verdict
        rv = cl["Rev"]
        doi_flags = rv[rv.label.isin(SCRUTINY)
                       & rv.issues.apply(lambda l: any("Title mismatch with DOI metadata" in i for i in l))]
        put("DoiPathFlags", str(len(doi_flags)))
        put("DoiPathTails", str(int((doi_flags.id.map(dec) == "extraction damage").sum())))
    # has the revision changed the effect of a feature? both versions stacked,
    # with the version interacted with every regressor
    for tag in [t for t in ["Rev"] if "Base" in fits]:
        a, b = fits["Base"][1].assign(rev=0), fits[tag][1].assign(rev=1)
        s = pd.concat([a, b], ignore_index=True)
        inter = " + ".join(f"rev:{c}" for c, _, _ in REG)
        m = smf.ols(f"y ~ {rhs} + rev + {inter} + rev:C(stratum)", data=s).fit(
            cov_type="cluster", cov_kwds={"groups": s.paper})
        for c, _, ctag in REG:
            put(f"RegChange{tag}{ctag}", f"{abs(m.params['rev:' + c]) * 100:.1f}")
            put(f"RegChange{tag}{ctag}P", pfmt(m.pvalues["rev:" + c]))

    def cell(m, c):
        b, p = m.params[c] * 100, m.pvalues[c]
        stars = "^{***}" if p < 0.01 else "^{**}" if p < 0.05 else "^{*}" if p < 0.1 else ""
        return f"${b:.1f}{stars}$", f"$({m.bse[c] * 100:.1f})$"

    # the table shows the version documented in the manuscript
    m, d = fits["Rev"]
    lines = ["\\begin{tabular}{lr}", "\\toprule", "& \\textbf{CheckIfExist} \\\\", "\\midrule"]
    for c, label, _ in REG:
        b, se = cell(m, c)
        lines += [f"{label} ({pct(rd[c].mean())}\\%) & {b} \\\\", f" & {se} \\\\"]
    lines += ["\\midrule",
              "Stratum fixed effects & yes \\\\",
              f"Presented as possibly wrong & {pct(d.y.mean())}\\% \\\\",
              f"$R^2$ & {m.rsquared:.2f} \\\\",
              f"Strings (manuscripts) & {len(rd)} ({rd.paper.nunique()}) \\\\",
              "\\bottomrule", "\\end{tabular}"]
    (OUT / "table_regression.tex").write_text("\n".join(lines) + "\n", encoding="utf-8")
else:
    (OUT / "table_regression.tex").write_text(PENDING % "regression table" + "\n", encoding="utf-8")

# ---------------------------------------------------------------- ablation table & macros
ABL_STEPS = [
    ("cr_only", "Crossref only", "CR"),
    ("cr_oa", "+ OpenAlex", "OA"),
    ("cr_oa_s2", "+ Semantic Scholar", "STwo"),
    ("cr_oa_s2_ax", "+ arXiv", "AX"),
    ("cr_oa_s2_ax_dblp", "+ DBLP", "DBLP"),
    ("all", "+ DataCite / repos (All)", "All"),
]

ab_rows = []
for slug, label, tag in ABL_STEPS:
    cdf = load(f"ablation_con_{slug}")
    mdf = load(f"ablation_corp_{slug}")
    if cdf is None or mdf is None:
        continue
    assert len(cdf) == len(con) and len(mdf) == len(corp), f"ablation count mismatch on {slug}"
    mc = con[["id", "kind"]].merge(cdf[["id", "label"]], on="id")
    mc["flag"] = mc["label"].ne("Verified")
    det = float(mc.loc[mc["kind"] != "genuine", "flag"].mean())
    far = float(mc.loc[mc["kind"] == "genuine", "flag"].mean())
    ver = float(mdf["label"].eq("Verified").mean())
    scr = float(mdf["label"].isin(SCRUTINY).mean())
    nf = float(mdf["label"].eq("Not Found").mean())
    lim = float(mdf["label"].isin(["Extraction problem", "Web resource"]).mean())
    unres = 1.0 - ver
    put(f"Ablation{tag}Det", pct(det))
    put(f"Ablation{tag}FAR", pct(far))
    put(f"Ablation{tag}Ver", pct(ver))
    put(f"Ablation{tag}Scrut", pct(scr))
    put(f"Ablation{tag}NF", pct(nf))
    put(f"Ablation{tag}Lim", pct(lim))
    put(f"Ablation{tag}Unres", pct(unres))
    ab_rows.append((label, det, far, ver, scr, nf, lim))

if ab_rows:
    ab_lines = [
        "\\begin{tabular}{lrrrrrr}",
        "\\toprule",
        " & \\multicolumn{2}{c}{\\textbf{Constructed set}} & \\multicolumn{4}{c}{\\textbf{Manuscripts}} \\\\",
        "\\cmidrule(lr){2-3} \\cmidrule(lr){4-7}",
        "\\textbf{Sources} & \\textbf{Detection} & \\shortstack[r]{\\textbf{False}\\\\\\textbf{alarms}} & \\textbf{Verified} & \\shortstack[r]{\\textbf{Possibly}\\\\\\textbf{wrong}} & \\shortstack[r]{\\textbf{Not}\\\\\\textbf{found}} & \\shortstack[r]{\\textbf{Check}\\\\\\textbf{limits}} \\\\",
        "\\midrule",
    ]
    for label, det, far, ver, scr, nf, lim in ab_rows:
        ab_lines.append(f"{label} & {pct(det)}\\% & {pct(far)}\\% & {pct(ver)}\\% & {pct(scr)}\\% & {pct(nf)}\\% & {pct(lim)}\\% \\\\")
    ab_lines += ["\\bottomrule", "\\end{tabular}"]
    (OUT / "table_ablation.tex").write_text("\n".join(ab_lines) + "\n", encoding="utf-8")
else:
    (OUT / "table_ablation.tex").write_text(PENDING % "ablation table" + "\n", encoding="utf-8")

# ---------------------------------------------------------------- external benchmarks (HALLMARK & CiteTracer)
EXT_DATA = HERE / "data"
HL_BASELINES = HERE / "external" / "hallmark" / "data" / "v1.2" / "baseline_results"


def eval_hallmark(split, run_suffix):
    mp = EXT_DATA / f"hallmark_{split}.jsonl"
    rp = res_path(f"hallmark_{split}_{run_suffix}")
    if not (mp.exists() and rp.exists()):
        return None
    meta = pd.DataFrame([json.loads(l) for l in open(mp, encoding="utf-8")])
    res = pd.DataFrame([json.loads(l) for l in open(rp, encoding="utf-8")]).rename(columns={"label": "tool_label"})
    m = meta.merge(res[["id", "tool_label"]], on="id")
    m["flag"] = m["tool_label"].ne("Verified")
    prob_m = m[m["problematic"] == True]
    gen_m = m[m["problematic"] == False]
    tp, nh = int(prob_m["flag"].sum()), len(prob_m)
    fp, nv = int(gen_m["flag"].sum()), len(gen_m)
    return {
        "df": m, "prob": prob_m, "gen": gen_m,
        "tp": tp, "nh": nh, "fp": fp, "nv": nv,
        "det": tp / nh, "far": fp / nv,
        "prec": tp / (tp + fp) if (tp + fp) else 0.0,
    }


hl_dev_b8 = eval_hallmark("dev", "b8248e2_paste")
hl_test_b8 = eval_hallmark("test", "b8248e2_paste")
hl_dev_b4 = eval_hallmark("dev", "b404b90_b8cache_paste")
hl_test_b4 = eval_hallmark("test", "b404b90_b8cache_paste")

if hl_dev_b8 and hl_test_b8:
    put("HallmarkDevN", f"{len(hl_dev_b8['df']):,}".replace(",", "{,}"))
    put("HallmarkDevH", str(hl_dev_b8["nh"]))
    put("HallmarkDevV", str(hl_dev_b8["nv"]))
    put("HallmarkTestN", str(len(hl_test_b8["df"])))
    put("HallmarkTestH", str(hl_test_b8["nh"]))
    put("HallmarkTestV", str(hl_test_b8["nv"]))
    put("HallmarkTypesN", str(hl_dev_b8["prob"]["hallucination_type"].nunique()))
    put("HallmarkTiersN", str(int(hl_dev_b8["prob"]["difficulty_tier"].nunique())))

    for prefix, st in [("HallmarkDev", hl_dev_b8), ("HallmarkTest", hl_test_b8),
                       ("HallmarkFrozenDev", hl_dev_b4), ("HallmarkFrozenTest", hl_test_b4)]:
        if not st:
            continue
        put(f"{prefix}Det", pct(st["det"]))
        put(f"{prefix}FAR", pct(st["far"]))
        put(f"{prefix}Prec", pct(st["prec"]))
        put(f"{prefix}TP", str(st["tp"]))
        put(f"{prefix}FP", str(st["fp"]))
        for tnum, tname in [(1, "One"), (2, "Two"), (3, "Three")]:
            sub = st["prob"][st["prob"]["difficulty_tier"] == tnum]
            put(f"{prefix}Tier{tname}", pct(sub["flag"].mean()))

    TYPE_TAGS = {
        "plausible_fabrication": "PlausibleFab",
        "chimeric_title": "ChimericTitle",
        "placeholder_authors": "PlaceholderAuth",
        "future_date": "FutureDate",
        "hybrid_fabrication": "HybridFab",
        "merged_citation": "MergedCit",
        "swapped_authors": "SwappedAuth",
        "arxiv_version_mismatch": "ArxivMismatch",
        "partial_author_list": "PartialAuth",
        "near_miss_title": "NearMiss",
        "wrong_venue": "WrongVenue",
        "nonexistent_venue": "NonexistVenue",
        "fabricated_doi": "FabDoi",
        "preprint_as_published": "PreprintPub",
    }
    for prefix, st in [("HallmarkDev", hl_dev_b8), ("HallmarkTest", hl_test_b8)]:
        by_type = st["prob"].groupby("hallucination_type")["flag"].mean()
        for htype, mtag in TYPE_TAGS.items():
            if htype in by_type:
                put(f"{prefix}{mtag}", pct(by_type[htype]))


def load_hl_baseline(fname):
    fp = HL_BASELINES / fname
    if not fp.exists():
        return None
    return json.loads(fp.read_text(encoding="utf-8"))


def hl_prec(d):
    if not d:
        return None
    nh, nv = d["num_hallucinated"], d["num_valid"]
    if "llm_" in (d.get("tool_name") or "") and d.get("per_tier_metrics"):
        nv_eval = next(iter(d["per_tier_metrics"].values()))["num_valid"]
        nh_eval = nh - ((d.get("num_uncertain") or 0) - (nv - nv_eval))
        tp = round(d["detection_rate"] * nh_eval)
        fp = round(d["false_positive_rate"] * nv_eval)
    else:
        tp = round(d["detection_rate"] * nh)
        fp = round(d["false_positive_rate"] * nv)
    return tp / (tp + fp) if (tp + fp) else 0.0


hl_doi_d = load_hl_baseline("doi_only_dev_public.json")
hl_doi_t = load_hl_baseline("doi_only_test_public.json")
hl_btu_d = load_hl_baseline("bibtexupdater_dev_public.json")
hl_btu_t = load_hl_baseline("bibtexupdater_test_public.json")
hl_harc_d = load_hl_baseline("harc_with_s2key_dev_public.json")
hl_son_d = load_hl_baseline("llm_openrouter_claude_sonnet_4_6_dev_public.json")
hl_son_t = load_hl_baseline("llm_openrouter_claude_sonnet_4_6_test_public.json")

for prefix, d in [("HallmarkDoiDev", hl_doi_d), ("HallmarkDoiTest", hl_doi_t),
                  ("HallmarkBtuDev", hl_btu_d), ("HallmarkBtuTest", hl_btu_t),
                  ("HallmarkHarcDev", hl_harc_d),
                  ("HallmarkSonnetDev", hl_son_d), ("HallmarkSonnetTest", hl_son_t)]:
    if d:
        put(f"{prefix}Det", pct(d["detection_rate"]))
        put(f"{prefix}FAR", pct(d["false_positive_rate"]))
        pr = hl_prec(d)
        if pr is not None:
            put(f"{prefix}Prec", pct(pr))
        if d.get("coverage") is not None:
            put(f"{prefix}Cov", pct(d["coverage"]))

# CiteTracer ICLR 2026
ct_meta_p = EXT_DATA / "citetracer_iclr2026.jsonl"
ct_res_p = res_path("citetracer_iclr2026_b8248e2_paste")
ct_froz_p = res_path("citetracer_iclr2026_b404b90_b8cache_paste")
ct_struct_p = HERE / "external" / "citetracer" / "data" / "iclr2026_hallucinated" / "hallucinated_refs_structured.json"

ct_pop, ct_tot = 646, 647
if ct_struct_p.exists():
    ct_raw = json.loads(ct_struct_p.read_text(encoding="utf-8"))
    ct_tot = len(ct_raw)
    ct_pop = sum(1 for x in ct_raw if x.get("hallucinated_citations"))
put("CiteTracerPopPapers", str(ct_pop))
put("CiteTracerTotalPapers", str(ct_tot))
put("CiteTracerUnpubN", "150")
put("CiteTracerUnpubPapers", "41")

ct_b8 = pd.DataFrame([json.loads(l) for l in open(ct_res_p, encoding="utf-8")]) if ct_res_p.exists() else None
ct_b4 = pd.DataFrame([json.loads(l) for l in open(ct_froz_p, encoding="utf-8")]) if ct_froz_p.exists() else None
if ct_b8 is not None:
    put("CiteTracerN", str(len(ct_b8)))
    ct_b8_n = int(ct_b8["label"].ne("Verified").sum())
    put("CiteTracerDetN", str(ct_b8_n))
    put("CiteTracerDet", pct(ct_b8_n / len(ct_b8)))
    for lbl, mtag in [("Not Found", "NF"), ("Partial Match", "PM"), ("Mismatch", "MM"),
                      ("Extraction problem", "Ext"), ("Web resource", "Web"), ("Verified", "Ver")]:
        put(f"CiteTracer{mtag}", str(int((ct_b8["label"] == lbl).sum())))
if ct_b4 is not None:
    ct_b4_n = int(ct_b4["label"].ne("Verified").sum())
    put("CiteTracerFrozenDetN", str(ct_b4_n))
    put("CiteTracerFrozenDet", pct(ct_b4_n / len(ct_b4)))

if hl_dev_b8 and hl_test_b8 and ct_b8 is not None:
    def hl_row(label, dev_d, test_d, is_json=True):
        def cols(d):
            if d is None:
                return ["--", "--", "--"]
            if is_json:
                det_s = f"{d['detection_rate'] * 100:.1f}\\%"
                far_s = f"{d['false_positive_rate'] * 100:.1f}\\%"
                pr = hl_prec(d)
                pr_s = f"{pr * 100:.1f}\\%" if pr is not None else "--"
                return [det_s, far_s, pr_s]
            return [f"{pct(d['det'])}\\%", f"{pct(d['far'])}\\%", f"{pct(d['prec'])}\\%"]
        c = cols(dev_d) + cols(test_d)
        return f"{label} & " + " & ".join(c) + " \\\\"

    ext_lines = [
        "\\begin{tabular}{lrrrrrr}",
        "\\toprule",
        " & \\multicolumn{3}{c}{\\textbf{Dev}} & \\multicolumn{3}{c}{\\textbf{Test}} \\\\", "\\cmidrule(lr){2-4} \\cmidrule(lr){5-7}", "\\textbf{Benchmark / Tool} & \\textbf{Det.} & \\textbf{FAR} & \\textbf{Prec.} & \\textbf{Det.} & \\textbf{FAR} & \\textbf{Prec.} \\\\",
        "\\midrule",
        f"\\multicolumn{{7}}{{l}}{{\\textit{{Panel A: HALLMARK v1.2 \\citep{{kim2026hallmark}}}}}} \\\\",
        hl_row("\\textit{doi\\_only}", hl_doi_d, hl_doi_t, True),
        hl_row("\\textit{harc}$^{a}$", hl_harc_d, None, True),
        hl_row("\\textit{bibtex-updater}$^{b}$", hl_btu_d, hl_btu_t, True),
        hl_row("Claude Sonnet 4.6$^{c}$", hl_son_d, hl_son_t, True),
        hl_row("CheckIfExist (\\EvalVersion)", hl_dev_b8, hl_test_b8, False),
        "\\midrule",
        f"\\multicolumn{{7}}{{l}}{{\\textit{{Panel B: CiteTracer ICLR 2026 \\citep{{li2026citetracer}}}}}} \\\\",
        f"CheckIfExist (\\EvalVersion) & \\multicolumn{{6}}{{r}}{{{ct_b8_n}/{len(ct_b8)} ({pct(ct_b8_n / len(ct_b8))}\\%) flagged ({int((ct_b8['label']=='Verified').sum())} Verified)}} \\\\",
        "\\bottomrule",
        "\\end{tabular}",
    ]
    (OUT / "table_external.tex").write_text("\n".join(ext_lines) + "\n", encoding="utf-8")
else:
    (OUT / "table_external.tex").write_text(PENDING % "external benchmarks" + "\n", encoding="utf-8")

# ---------------------------------------------------------------- pre-LLM heterogeneity & uncapped/full 27 manuscripts
from scipy.stats import chi2_contingency

xlsx_path = REPO / "data" / "longitudinal_dataset_N22479.xlsx"
df_long = pd.read_excel(xlsx_path)
df_long["flag"] = df_long["Status"] != "Verified"
tbl_long = df_long.groupby("Dataset")["flag"].agg(["sum", "count"])
put("PreLLMBioFAR", f"{tbl_long.loc['Arxiv_Bio_2016', 'sum'] / tbl_long.loc['Arxiv_Bio_2016', 'count'] * 100:.2f}")
put("PreLLMCsFAR", f"{tbl_long.loc['Arxiv_CS_2016', 'sum'] / tbl_long.loc['Arxiv_CS_2016', 'count'] * 100:.2f}")
put("PreLLMNipsFAR", f"{tbl_long.loc['NeurIPS_2016', 'sum'] / tbl_long.loc['NeurIPS_2016', 'count'] * 100:.2f}")
sub_pre = tbl_long.loc[["Arxiv_Bio_2016", "Arxiv_CS_2016", "NeurIPS_2016"]]
c2_pre, p_pre, dof_pre, _ = chi2_contingency(sub_pre[["sum"]].assign(ok=sub_pre["count"] - sub_pre["sum"]).values)
put("PreLLMChiSq", f"{c2_pre:.2f}")
put("PreLLMDoF", str(int(dof_pre)))
put("PreLLMPVal", pfmt(p_pre))
c2_all, p_all, dof_all, _ = chi2_contingency(tbl_long[["sum"]].assign(ok=tbl_long["count"] - tbl_long["sum"]).values)
put("AllStrataChiSq", f"{c2_all:.2f}")
put("AllStrataDoF", str(int(dof_all)))
put("AllStrataPVal", pfmt(p_all))
put("LongitCRCount", f"{int((df_long['Source'] == 'CrossRef').sum()):,}".replace(",", "{,}"))
put("LongitVerifiedCount", f"{int((df_long['Status'] == 'Verified').sum()):,}".replace(",", "{,}"))
put("BioTwentyThreeFAR", f"{tbl_long.loc['Arxiv_Bio_2023', 'sum'] / tbl_long.loc['Arxiv_Bio_2023', 'count'] * 100:.2f}")
put("CsTwentyThreeFAR", f"{tbl_long.loc['Arxiv_CS_2023', 'sum'] / tbl_long.loc['Arxiv_CS_2023', 'count'] * 100:.2f}")
put("CsTwentyFiveFAR", f"{tbl_long.loc['Arxiv_CS_2025', 'sum'] / tbl_long.loc['Arxiv_CS_2025', 'count'] * 100:.2f}")
put("NipsTwentyThreeFAR", f"{tbl_long.loc['NeurIPS_2023', 'sum'] / tbl_long.loc['NeurIPS_2023', 'count'] * 100:.2f}")
put("NipsTwentyFiveFAR", f"{tbl_long.loc['NeurIPS_2025', 'sum'] / tbl_long.loc['NeurIPS_2025', 'count'] * 100:.2f}")
put("GenLatestFAR", f"{tbl_long.loc['Arxiv_General_Latest', 'sum'] / tbl_long.loc['Arxiv_General_Latest', 'count'] * 100:.2f}")
if hl_harc_d:
    put("HallmarkHarcProbN", str(hl_harc_d["num_hallucinated"]))
    put("HallmarkHarcGenN", str(hl_harc_d["num_valid"]))

# Uncapped raw-extractor (corpus_27_uncapped) + full layout-segmented (corpus_27_full)
unc_in_p = EXT_DATA / "corpus_27_uncapped.jsonl"
unc_res_p = res_path("corpus_uncapped_b8248e2_raw")
full_in_p = EXT_DATA / "corpus_27_full.jsonl"
if unc_in_p.exists() and unc_res_p.exists():
    unc_in = pd.DataFrame([json.loads(l) for l in open(unc_in_p, encoding="utf-8")])
    unc_res = pd.DataFrame([json.loads(l) for l in open(unc_res_p, encoding="utf-8")])
    unc_m = unc_in[["id", "paper", "stratum"]].merge(unc_res[["id", "label"]], on="id")
    n_p = int(unc_m["paper"].nunique())
    per_p = unc_m.groupby("paper").size()
    put("UncappedRefsN", str(len(unc_m)))
    put("UncappedRefsAvg", f"{len(unc_m) / n_p:.1f}")
    put("UncappedRefsMed", str(int(per_p.median())))
    put("UncappedRefsMin", str(int(per_p.min())))
    put("UncappedRefsMax", str(int(per_p.max())))
    put("UncappedLeFivePapers", str(int((per_p <= 5).sum())))
    put("UncappedFlagsAvg", f"{int((unc_m['label'] != 'Verified').sum()) / n_p:.2f}")
    put("UncappedExtAvg", f"{int(unc_m['label'].isin(['Extraction problem', 'Web resource']).sum()) / n_p:.2f}")
    put("UncappedSuspectAvg", f"{int(unc_m['label'].isin(SCRUTINY).sum()) / n_p:.2f}")
    put("UncappedVerN", str(int((unc_m["label"] == "Verified").sum())))
    put("UncappedFlagsN", str(int((unc_m["label"] != "Verified").sum())))
    put("UncappedLimN", str(int(unc_m["label"].isin(["Extraction problem", "Web resource"]).sum())))
    put("UncappedScrutN", str(int(unc_m["label"].isin(SCRUTINY).sum())))

if full_in_p.exists():
    full_in = pd.DataFrame([json.loads(l) for l in open(full_in_p, encoding="utf-8")])
    f_p = full_in.groupby("paper").size()
    put("FullRefsN", f"{len(full_in):,}".replace(",", "{,}"))
    put("FullRefsAvg", f"{len(full_in) / full_in['paper'].nunique():.1f}")
    put("FullRefsMed", str(int(f_p.median())))
    put("FullRefsMin", str(int(f_p.min())))
    put("FullRefsMax", str(int(f_p.max())))
    put("FullRefsLeFivePapers", str(int((f_p <= 5).sum())))

put("CorpCapRefs", "50")
put("CorpCapChars", "500")
put("CorpStrataN", "9")

# ---------------------------------------------------------------- HALLMARK by origin of the entry
# Detection by how the benchmark made each fabricated entry, and the share of
# fabricated entries whose type describes a work that exists.
EXISTING = ["wrong_venue", "preprint_as_published", "partial_author_list", "arxiv_version_mismatch"]
for split, tag in [("dev", "Dev"), ("test", "Test")]:
    h = pd.read_json(DATA / f"hallmark_{split}.jsonl", lines=True).drop(columns=["label"])
    r = load(f"hallmark_{split}_b8248e2_paste")
    if r is None:
        continue
    d = h.merge(r[["id", "label"]], on="id")
    d["flag"] = d.label != "Verified"
    fab = d[d.problematic]
    put(f"Hallmark{tag}ExistingShare", pct(fab.hallucination_type.isin(EXISTING).mean()))
    for gm, gtag in [("real_world", "RealWorld"), ("perturbation", "Perturb"), ("llm_generated", "LLMGen"),
                     ("adversarial", "Advers")]:
        x = fab[fab.generation_method == gm]
        put(f"Hallmark{tag}{gtag}N", str(len(x)))
        put(f"Hallmark{tag}{gtag}TP", str(int(x.flag.sum())))
        put(f"Hallmark{tag}{gtag}Det", pct(x.flag.mean()))

# ---------------------------------------------------------------- case study: NeurIPS 2025
# The 100 citations GPTZero reported in NeurIPS 2025 papers, as GPTZero
# transcribed them, checked like pasted references; 13 come from document P3
# of the independent test set and are counted apart. Then what became of each
# citation in the version of the paper published in the proceedings
# (case_study_proceedings.py, coded by hand).
import re as _re
GZ = HERE / "external" / "gptzero_neurips2025"
gz = pd.read_csv(GZ / "gptzero_neurips2025_citations.csv")
gz["id"] = gz.row.map(lambda r: f"G{r:03d}")
gz["paper"] = gz.openreview.str.extract(r"id=(\w+)", expand=False)
own = gz.in_badalova_mayr == 0
put("GZN", str(len(gz)))
put("GZPapers", str(gz.paper.nunique()))
put("GZPthreeN", str(int((~own).sum())))
put("GZOwnN", str(int(own.sum())))
put("GZOwnPapers", str(gz[own].paper.nunique()))
# document P3 in the two versions of the labels of the independent test set:
# the study counts 13 problematic references in it (published figure), the
# released dataset more
_bm = pd.read_csv(HERE / "external" / "badalova_mayr_2026" / "manual_reference_verification_dataset.csv", encoding="cp850")
put("IndPthreeStudyProb", "13")
put("IndPthreeDataProb", str(int(((_bm.document_id == "P3") & (_bm.manual_label == "problematic")).sum())))
_norm = lambda t: _re.sub(r"[^a-z0-9]+", " ", str(t).lower()).strip()
_hm = pd.concat([pd.read_json(DATA / f"hallmark_{x}.jsonl", lines=True) for x in ("dev", "test")])
_parsed = pd.read_json(RES / "case_study" / "gptzero_parsed_port4.jsonl", lines=True)
put("GZInHallmark", str(int(_parsed.title.map(_norm).isin(set(_hm[_hm.problematic].title.map(_norm))).sum())))
LAB = [("Verified", "Ver"), ("Partial Match", "PM"), ("Mismatch", "MM"), ("Not Found", "NF"),
       ("Extraction problem", "Ext"), ("Web resource", "Web")]
gz_tab = {}
for run, tag in [("gptzero_paste_baseline", "Vone"), ("gptzero_paste_port4s2", "Rev")]:
    f = RES / RERUN / f"{run}.jsonl"
    r = pd.read_json(f, lines=True) if f.exists() and _last.get(run, "end") == "end" else None
    if r is None or len(r) < len(gz):
        put(f"GZDet{tag}", PENDING % "case study")
        continue
    d = gz.merge(r[["id", "label"]], on="id")
    d["flag"] = d.label != "Verified"
    put(f"GZDet{tag}", str(int(d[own].flag.sum())))
    put(f"GZDetAll{tag}", str(int(d.flag.sum())))
    put(f"GZDetPthree{tag}", str(int(d[~own].flag.sum())))
    for lab, ltag in LAB:
        put(f"GZ{ltag}{tag}", str(int((d[own].label == lab).sum())))
    gz_tab[tag] = d
# the published versions
coded = pd.read_csv(RES / "case_study" / "gptzero_in_proceedings_coded.csv")
meta = pd.read_csv(DATA / "pdfs_neurips2025_meta.csv")
meta["made"] = pd.to_datetime(meta.pdf_created.fillna(meta.pdf_modified).str.slice(2, 10), format="%Y%m%d")
report = pd.Timestamp("2026-01-21")
after = meta[meta.made > report]
put("GZProcPapers", str(len(meta)))
put("GZProcMissing", str(gz.paper.nunique() - len(meta)))
put("GZProcAfter", str(len(after)))
put("GZProcBefore", str(int((meta.made <= report).sum())))
_before = meta[meta.made <= report].made
put("GZProcBeforeDate", f"{_before.max().strftime('%B')} {_before.max().year}" if len(_before) else "--")
_day = lambda t: f"{t.day} {t.strftime('%B')} {t.year}"
put("GZProcFirst", _day(after.made.min()))
put("GZProcLast", _day(after.made.max()))
put("GZProcRefs", f"{sum(1 for _ in open(DATA / 'neurips2025_proceedings_refs.jsonl', encoding='utf-8')):,}".replace(",", "{,}"))
put("GZProcFewRefs", str(int((meta.n_refs <= 15).sum())))
inpdf = coded[coded.manual != "no proceedings PDF"]
put("GZProcCites", str(len(inpdf)))
put("GZProcCitesOwn", str(int((inpdf.in_badalova_mayr == 0).sum())))
for cls, ctag in [("kept", "Kept"), ("corrected", "Corrected"), ("removed or replaced", "Removed")]:
    put(f"GZProc{ctag}", str(int((inpdf.manual == cls).sum())))
    put(f"GZProc{ctag}Own", str(int(((inpdf.manual == cls) & (inpdf.in_badalova_mayr == 0)).sum())))
put("GZProcNoPdf", str(int((coded.manual == "no proceedings PDF").sum())))
put("GZMMIdentifier", str(int(gz_tab["Rev"].pipe(lambda d: d[own & (d.label == "Mismatch")]).id.isin(
    pd.read_json(RES / RERUN / "gptzero_paste_port4s2.jsonl", lines=True).pipe(
        lambda r: r[r.issues.apply(lambda l: any(("identifier resolves to a different" in i) or ("DOI" in i and "unrelated" in i) for i in (l or [])))].id)).sum())) if "Rev" in gz_tab else "--")
put("GZProcJudgement", str(int(coded.note.fillna("").str.contains("judgement").sum())))
if "Rev" in gz_tab:
    lines = [r"\begin{tabular}{lr}", r"\toprule", r"\textbf{Label} & \textbf{Citations} \\", r"\midrule"]
    for lab, ltag in LAB:
        lines.append(f"{lab} & {macros['GZ' + ltag + 'Rev']} \\\\")
    lines += [r"\midrule", f"Flagged & {macros['GZDetRev']}/{macros['GZOwnN']} \\\\",
              r"\bottomrule", r"\end{tabular}"]
    (OUT / "table_casestudy.tex").write_text("\n".join(lines) + "\n", encoding="utf-8")
else:
    (OUT / "table_casestudy.tex").write_text(PENDING % "case study" + "\n", encoding="utf-8")


# ---------------------------------------------------------------- write
# any quantity the text uses that the available results cannot supply yet is
# marked pending, so that the manuscript compiles and check_manuscript fails
import re
# (the replication package has no manuscript: then every macro is written as computed)
if (OUT / "main.tex").exists() and (OUT / "numbers.tex").exists():
    used = set(re.findall(r"\\([A-Z][A-Za-z]+)\{\}", (OUT / "main.tex").read_text(encoding="utf-8")))
    defined_elsewhere = set(re.findall(r"\\newcommand\{\\([A-Za-z]+)\}", (OUT / "numbers.tex").read_text(encoding="utf-8")))
    for k in sorted(used - defined_elsewhere - set(macros)):
        put(k, PENDING % k)
text = ["% Generated by eval/make_paper_numbers.py. Do not edit by hand.", ""]
text += [f"\\newcommand{{\\{k}}}{{{v}}}" for k, v in macros.items()]
(OUT / "numbers_eval.tex").write_text("\n".join(text) + "\n", encoding="utf-8")
print(f"{len(macros)} macros; pending: {sum('pending' in str(v) for v in macros.values())}")

