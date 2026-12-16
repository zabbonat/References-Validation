# [CheckIfExist](https://zabbonat.github.io/References-Validation/) — Academic Reference Verification Tool 🔍

[**CheckIfExist**](https://zabbonat.github.io/References-Validation/) is an open-source tool for researchers, journal editors, and peer reviewers to verify the authenticity and metadata accuracy of academic references. It cross-checks citations against **Crossref, OpenAlex, Semantic Scholar, arXiv, OpenReview, PubMed (NCBI), Open Library, DataCite, and DBLP** to detect AI-generated citation hallucinations, metadata discrepancies, retracted articles, and predatory venues.

> **Version 2.0+ Engine — Agreement Checks & Fewer False Alarms**  
> Once a candidate record is retrieved, CheckIfExist verifies that it genuinely matches the work cited: checking whether the cited title appends fabricated words not present in the record, whether the cited authors agree with the record's author list, and whether publication years align. Each agreement check can only lower match confidence. Plain-text references are segmented without truncating titles at `?` or `!`; typographic ligatures, separated accents, initials, and PDF line-break hyphenations are normalized prior to search and comparison; non-Crossref DOIs are resolved via DataCite; and non-reference strings (merged PDF entries, body text, web links) are classified explicitly rather than misreported as missing. See [`replication/`](replication/) ([Replication](#-replication) below) for the full empirical evaluation of `v2.0.0`.

---

## 🗄️ Bibliographic Coverage & Cascading Architecture

CheckIfExist combines fast primary lookups with lazy domain-specific fallbacks and direct identifier resolution, routed in the browser through a dedicated **Cloudflare Worker CORS proxy** ([`cloudflare-worker/`](cloudflare-worker/)) for low-latency, reliable access without third-party proxy timeouts:

| Tier | Source / Registry | Primary Coverage | Direct ID / Special Capabilities |
|---|---|---|---|
| **Primary (Parallel)** | **Crossref** & **DataCite** | 160M+ scholarly articles, proceedings, datasets & preprints | Direct `DOI` validation, retraction notices (`update-to` / `is-retracted-by`), metadata-only rescue for title-less physics/astronomy styles |
| **Primary (Parallel)** | **OpenAlex** | 250M+ works, including MAG & non-DOI domestic/CNKI records | Pinyin-aware Chinese/domestic fallback, citation counts, retraction flags, preprint → published venue linking |
| **Lazy Fallback** | **arXiv** | Physics, mathematics, computer science, quantitative biology preprints | Direct `arXiv:YYMM.NNNNN` & `10.48550/arXiv.*` lookup with polite 3s pacing |
| **Lazy Fallback** | **OpenReview** | AI/ML conferences & workshops (NeurIPS, ICLR, ICML, TMLR, CVPR, DBLP-synced records) | Covers recent peer-reviewed ML proceedings even when `dblp.org` enforces anti-bot challenges |
| **Lazy Fallback** | **PubMed (NCBI)** | 37M+ biomedical & life-sciences records | Direct `PMID` lookup + official **Retraction**, **Expression of Concern**, and **Published Erratum** notices |
| **Lazy Fallback** | **Open Library** | Books, monographs, textbooks, and manuals without DOIs | Direct `ISBN-10` / `ISBN-13` lookup + `Title + Author` book matching |
| **Lazy Fallback** | **Semantic Scholar** & **DBLP** | Computer science & interdisciplinary academic graph | Lazy invocation preserves rate-limit quotas for unresolved or low-confidence citations |
| **Repository Check** | **GitHub** & **Hugging Face** | Software packages, models, and datasets | Confirms live existence of cited code/data repositories not indexed in bibliographic databases |

---

## 🚀 Key Features

### 🔬 For Peer Reviewers & Journal Editors
- **1-Click Formal Referee Report Paragraph**: Generates a neutral, publication-ready summary paragraph in academic English (with exact `#ref` indices for unlocated items, metadata discrepancies, retracted works, predatory venues, and in-text mismatches) ready to paste into journal review forms.
- **In-Text Citations ↔ Bibliography Cross-Check (PDF & DOCX)**: Automatically extracts both the manuscript body and the `References` section, auto-detects **numbered (`[1]`, `[2–5]`)** vs. **author–year (`Smith et al., 2023`)** citation style, and flags:
  1. *Cited in text, missing from Bibliography* (with surrounding context snippets);
  2. *Uncited ("orphan") entries in Bibliography* never referenced in the manuscript body.
- **Retraction, Expression of Concern, Erratum & Predatory Venue Alerts**: Prominent warnings when a cited paper is retracted (Crossref, OpenAlex, PubMed), carries an **Expression of Concern** or **Published Erratum** (PubMed), or appears on predatory journal watchlists.
- **Translated Chinese & Domestic Reference Detection (CNKI / GB/T 7714)**: Recognizes GB/T 7714 markers (`[J]`, `[D]`, `[M]`), `[in Chinese]` notes, and Chinese university journal editions—cascading to OpenAlex and surfacing a dedicated warning + **Baidu Scholar / CNKI** lookup button instead of false hallucination alarms.
- **Transparent API Availability Tracking**: Explicitly distinguishes *"confirmed absent in responding databases"* from *"API temporarily rate-limited or blocked"*, never conflating network errors with fabricated references.

### ✍️ For Authors & Researchers
- **Preprint → Peer-Reviewed Published Version Upgrade**: Automatically detects when a cited preprint (`arXiv`, `bioRxiv`, `medRxiv`, `SSRN`) has since appeared in a peer-reviewed journal or conference (e.g., *NeurIPS*, *ICLR*, *Nature*) and offers a **1-click citation upgrade** to the official published BibTeX/APA record.
- **PDF, DOCX, BibTeX & Plain-Text Batch Processing**: Upload full manuscripts (`.pdf`, `.docx`) or bibliography files (`.bib`, `.txt`), or paste mixed reference lists directly.
- **Instant Citation Formatting & In-Line Editing**: Export or edit verified citations in **APA**, **MLA**, **ISO 690**, **BibTeX (`.bib`)**, **Zotero/Mendeley (`.ris`)**, and **Excel (`.xlsx`)** (including scientometric columns for citation counts, retraction status, and predatory flags).
- **3× Parallel Batch Engine, 24h Local Cache & Settings (`⚙️`)**:
  - Configurable parallel worker pool (`1×–5×`, default `3×`) verifies full 60-reference manuscripts in ~20 seconds.
  - 24-hour local browser cache (`⚡ Cached`) resolves previously checked references in `<1 ms` when re-checking revised drafts.
  - Optional `⚙️` Settings modal stores personal **Semantic Scholar** / **OpenAlex** API keys and polite-pool email strictly in your browser's `localStorage`.

---

## ⚡ CLI & GitHub Action (for LaTeX / BibTeX & Overleaf Repositories)

Automate bibliography verification from the terminal or on every commit / Pull Request in LaTeX repositories (including Overleaf projects synced with GitHub).

### Terminal CLI

```bash
# Check one or more .bib or .txt files
npm run check-bib -- path/to/references.bib

# Customize CI failure thresholds, parallelism, and Markdown/JSON reports
npx tsx cli/checkifexist.ts paper.bib \
  --fail-on not-found,retracted,mismatch \
  --concurrency 3 \
  --markdown bibliography-report.md \
  --json bibliography-report.json
```

### GitHub Action

Add `.github/workflows/verify-references.yml` to your paper repository:

```yaml
name: Verify Bibliography
on: [push, pull_request]

jobs:
  check-references:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: zabbonat/References-Validation@main
        with:
          files: 'references.bib'
          fail-on: 'not-found,retracted'
          concurrency: '3'
          # Optional secrets for higher rate limits on large bibliographies:
          # openalex-api-key: ${{ secrets.OPENALEX_API_KEY }}
          # s2-api-key: ${{ secrets.S2_API_KEY }}
```

The Action automatically publishes a formatted **Verification Summary Table** and **Referee Summary Paragraph** directly to the GitHub Actions Job Summary (`$GITHUB_STEP_SUMMARY`).

| Input | Default | Description |
|---|---|---|
| `files` | *(required)* | Path (or newline-separated paths) to `.bib` or `.txt` files |
| `fail-on` | `not-found,retracted` | Comma-separated failure triggers: `not-found`, `retracted`, `mismatch`, `partial`, `predatory`, or `none` |
| `concurrency` | `3` | Parallel verification workers (`1`–`5`) |
| `openalex-api-key` | `''` | Optional OpenAlex API key |
| `s2-api-key` | `''` | Optional Semantic Scholar API key |

---

## 🤖 Use as an MCP Server

Use CheckIfExist directly inside **Claude Desktop**, **VS Code Copilot**, or **Cursor** via the Model Context Protocol (MCP) so your AI assistant verifies citations against live bibliographic registries while writing or reviewing.

### Setup

1. Clone and install the MCP server dependencies:
   ```bash
   git clone https://github.com/zabbonat/References-Validation.git
   cd References-Validation/mcp-server
   npm install
   ```

2. Add the server to your AI client configuration:

   **Claude Desktop** (`%APPDATA%\Claude\claude_desktop_config.json` on Windows or `~/Library/Application Support/Claude/claude_desktop_config.json` on macOS):
   ```json
   {
     "mcpServers": {
       "checkifexist": {
         "command": "npx",
         "args": ["tsx", "/absolute/path/to/References-Validation/mcp-server/src/index.ts"]
       }
     }
   }
   ```

   **VS Code Copilot** (`.vscode/settings.json`):
   ```json
   {
     "github.copilot.chat.mcpServers": {
       "checkifexist": {
         "command": "npx",
         "args": ["tsx", "/absolute/path/to/References-Validation/mcp-server/src/index.ts"]
       }
     }
   }
   ```

3. Restart your AI client and prompt naturally:
   > *"Check if these references exist and flag any metadata mismatches or retractions: [paste bibliography]"*

---

## 🛠️ Run Locally

```bash
git clone https://github.com/zabbonat/References-Validation.git
cd References-Validation
npm install
npm run dev
```

*(Optional)* The dedicated browser CORS proxy Worker lives in [`cloudflare-worker/`](cloudflare-worker/) and can be deployed to your own Cloudflare account via `cd cloudflare-worker && npm install && npx cloudflare deploy`, then configured via `VITE_CORS_PROXY_URL` or the in-app `⚙️` Settings modal.

---

## 📊 Replication

[`replication/`](replication/) holds the evaluation of version 2.0.0: the test sets, the code that runs the tool on them outside the browser, every response the bibliographic sources gave during the evaluation (December 2026), the results, and the reference-by-reference audits. The exact engine evaluated in the paper is tagged `v2.0.0` (and preserved in `replication/eval/harness/snapshots/port4`).

### Contents

| Folder | What |
|---|---|
| `eval/harness/` | `run_tool.ts` runs the engine on a set of references along the code paths of the web interface (`paste`, `quick`, `raw` for strings extracted from PDFs, `bibtex`). `--engine port4` runs the exact `v2.0.0` snapshot evaluated in the paper (`--engine revised` runs the current `src/services` of this repository); `baseline/` is the first public version. |
| `eval/cache_rerun_2026_12/` | Every response of Crossref, OpenAlex, Semantic Scholar, arXiv, DBLP (which answered with a bot check), DataCite, GitHub and Hugging Face in the December 2026 runs, failures included: one gzip-compressed JSON file per request URL, API keys removed. |
| `eval/data/` | The test sets (`*.jsonl`): the 104 references of Badalova and Mayr (`mayr_104`), the constructed set (`constructed_400*`), the reference strings of 27 manuscripts (`corpus_27_*`) and the references planted in them (`planted_manuscripts`), the HALLMARK dev and test splits, the CiteTracer ICLR 2026 citations, and the references extracted from 47 NeurIPS 2025 papers in the proceedings. The audits: `manuscript_flags_audit_dec.csv` (every string presented as possibly wrong in the December run, verified one by one), `manuscript_flags_audit.csv` (the November sample of 40), `manuscript_changes_audit.csv`, `manuscript_cleared_audit.csv`. |
| `eval/results/` | The outputs of the runs the numbers of the paper come from (`rerun_2026_12/*_port4s2.jsonl` for v2.0.0, `*_baseline.jsonl` for the first version), the reference features of the diagnostic corpus, and the NeurIPS 2025 case study (`case_study/`). |
| `eval/*.py`, `eval/*.sh` | Construction of the sets (`build_sets.py`, `build_planted.py`, `prepare_mayr.py`, `prepare_gptzero.py`), the run queues (`rerun_2026_12*.sh`), and the analysis (`make_paper_numbers.py`, `make_paper_figures.py`, `threshold_curve.py`, `case_study_proceedings.py`). |
| `eval/external/` | Badalova and Mayr's dataset (Zenodo, [10.5281/zenodo.21457492](https://doi.org/10.5281/zenodo.21457492), CC BY 4.0), HALLMARK files ([rpatrik96/hallmark](https://github.com/rpatrik96/hallmark), MIT) and CiteTracer files ([aaFrostnova/CiteTracer](https://github.com/aaFrostnova/CiteTracer), MIT), each with its licence. |
| `eval/refchecker_runs/` | RefChecker 3.0.190 on the constructed set, without a language model. |
| `data/`, `code/` | The diagnostic corpus (22,479 reference strings of 919 papers, `longitudinal_dataset_N22479.xlsx`), its reference-by-reference audit, and the scripts that produced it (their input and output paths are those of the author's machine). |

### Regenerating the results offline

Every request the tool makes is answered from the cache, so the results do not depend on the state of the sources on the day they are regenerated. To reproduce the `v2.0.0` paper outputs byte-for-byte with Node.js 20 or later (use `--engine port4`, or `git checkout v2.0.0` with `--engine revised`):

```bash
cd replication/eval/harness
npm ci
npx tsx run_tool.ts --engine port4 --mode paste --in ../data/mayr_104.jsonl \
    --out mayr_paste.jsonl --cache ../cache_rerun_2026_12 --offline --delay 0
```

The labels written to `mayr_paste.jsonl` are those of `../results/rerun_2026_12/mayr_paste_port4s2.jsonl`. The other sets run the same way: `rerun_2026_12_s2.sh` gives the mode and input of each output file. Without `--offline` the harness queries the sources for any request missing from the cache; keys, if any, are read from the environment (`OPENALEX_API_KEY`, `S2_API_KEY`), never from the code.

The numbers and tables of the paper come from the result files, with Python 3.11 or later (pandas, statsmodels, openpyxl):

```bash
cd replication/eval
python prepare_gptzero.py neurips.html   # see below
python make_paper_numbers.py             # writes replication/output/*.tex
```

### Not redistributed

- **GPTZero's table** of hallucinated citations in NeurIPS 2025 papers (<https://gptzero.me/news/neurips/>): its terms of use do not allow redistribution. Save the page as HTML; `eval/prepare_gptzero.py` rebuilds from it `eval/external/gptzero_neurips2025/gptzero_neurips2025_citations.csv` and `eval/data/gptzero_neurips2025.jsonl` (from the page as served in December 2026, both identical byte for byte to the files used). For the same reason `eval/results/case_study/gptzero_in_proceedings.csv`, which quotes the citations, is left out; `case_study_proceedings.py` rebuilds it from GPTZero's table and the text of the proceedings PDFs.
- **PDFs.** The 27 manuscripts are on arXiv and in the NeurIPS proceedings (the `paper` field of `corpus_27_*.jsonl` gives the arXiv identifier or file name); the 47 NeurIPS 2025 papers of the case study are on <https://proceedings.neurips.cc> (`eval/external/gptzero_neurips2025/proceedings_match.tsv` gives the page of each, `eval/data/pdfs_neurips2025_meta.csv` the dates of the PDFs). `eval/harness/extract_pdf_refs.ts` extracts their references as the tool's PDF upload does.
- **Earlier caches** (November 2026 and before): some of their DBLP answers came from a local index rather than from the DBLP API, and none of the results reported comes from them. Run logs and the RefChecker environment are not included either.

---

## 📖 Citation

If you use CheckIfExist in your research, peer-review process, or academic workflow, please cite:

> Abbonato, D. (2026). CheckIfExist: Detecting Citation Hallucinations in the Era of AI-Generated Content. *arXiv preprint arXiv:2602.15871*.

```bibtex
@article{abbonato2026checkifexist,
  title={CheckIfExist: Detecting Citation Hallucinations in the Era of AI-Generated Content},
  author={Abbonato, Diletta},
  journal={arXiv preprint arXiv:2602.15871},
  year={2026}
}
```

---
*Disclaimer: The tool may occasionally misclassify authentic references, so always double-check flagged items manually.*
