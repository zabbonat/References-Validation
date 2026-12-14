"""
Detection against false alarms as the Verified threshold varies.

A reference is Verified when a record was found and its match confidence
exceeds the threshold (80 in the tool). Lowering the threshold verifies more
references, raising it flags more. The curve is computed on the constructed
set (genuine and altered references), on the planted fabrications, and on the
manuscript strings, where the flag rate per string stands for the workload.

    python threshold_curve.py b8248e2
"""

import json
import sys
from pathlib import Path

import matplotlib.pyplot as plt
import pandas as pd

HERE = Path(__file__).parent
ENGINE = sys.argv[1] if len(sys.argv) > 1 else "b8248e2"
THRESHOLDS = list(range(0, 101, 5))

load = lambda name: pd.DataFrame([json.loads(l) for l in open(HERE / "results" / name, encoding="utf-8")])

truth = pd.DataFrame([json.loads(l) for l in open(HERE / "data" / "constructed_400.jsonl", encoding="utf-8")])
con = load(f"constructed_revised_paste_{ENGINE}.jsonl").merge(truth[["id", "kind"]], on="id")
plant = load(f"planted_revised_raw_{ENGINE}.jsonl")
corp = load(f"corpus_revised_raw_{ENGINE}.jsonl")

flagged = lambda df, t: ~(df["exists"].astype(bool) & (df["matchConfidence"] > t))

rows = []
for t in THRESHOLDS:
    gen = con[con["kind"] == "genuine"]
    alt = con[con["kind"] != "genuine"]
    rows.append({
        "threshold": t,
        "constructed_detection": 100 * flagged(alt, t).mean(),
        "constructed_false_alarms": 100 * flagged(gen, t).mean(),
        "planted_detection": 100 * flagged(plant, t).mean(),
        "manuscript_flag_rate": 100 * flagged(corp, t).mean(),
    })
curve = pd.DataFrame(rows)
curve.round(1).to_csv(HERE / "results" / f"threshold_curve_{ENGINE}.csv", index=False)

fig, ax = plt.subplots(figsize=(4.5, 3.6))
ax.plot(curve["constructed_false_alarms"], curve["constructed_detection"], marker="o", ms=3, label="Constructed set")
ax.plot(curve["manuscript_flag_rate"], curve["planted_detection"], marker="s", ms=3, label="Planted set (x: manuscript flags)")
for _, r in curve[curve["threshold"].isin([50, 80])].iterrows():
    ax.annotate(f"{r['threshold']:.0f}", (r["constructed_false_alarms"], r["constructed_detection"]),
                textcoords="offset points", xytext=(4, -10), fontsize=7)
    ax.annotate(f"{r['threshold']:.0f}", (r["manuscript_flag_rate"], r["planted_detection"]),
                textcoords="offset points", xytext=(4, -10), fontsize=7)
ax.set_xlabel("Genuine references flagged (%)")
ax.set_ylabel("Problematic references flagged (%)")
ax.set_xlim(0, 100)
ax.set_ylim(0, 100)
ax.legend(fontsize=7, frameon=False, loc="lower right")
fig.tight_layout()
fig.savefig(HERE.parent / "output" / "figures" / "fig_threshold.pdf")
print(curve.round(1).to_string(index=False))
