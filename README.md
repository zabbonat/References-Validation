# [CheckIfExist](https://zabbonat.github.io/References-Validation/) — Academic Reference Verification Tool 🔍

[**CheckIfExist**](https://zabbonat.github.io/References-Validation/) is an open-source tool for researchers, peer reviewers, and journal editors to verify the authenticity and metadata accuracy of academic references. It cross-checks citations across **Crossref, OpenAlex, DataCite, Semantic Scholar, arXiv, OpenReview, PubMed (NCBI), Open Library, and DBLP** (plus **GitHub** and **Hugging Face** for software/data repositories) to detect AI-generated hallucinations, metadata discrepancies, retracted articles, and predatory venues.

> **Version 2.0+: agreement checks & expanded coverage**  
> Once a record is found, CheckIfExist verifies that it is truly the work cited: whether the cited title adds words not present in the record, whether the cited authors agree with the record's author list, and whether the publication years match. Each check can only lower confidence—preventing near-miss real papers from masking fabricated or corrupted citations. Plain-text references are parsed without truncating titles at `?` or `!`; ligatures, separated PDF accents, initials, and line-break hyphenations are normalized; non-reference strings (merged PDF entries, body text, web links) are classified explicitly. The frozen evaluation package for the accompanying paper (`v2.0.0`) is in [`replication/`](replication/) (see [Replication](#-replication) below).

---

## 🗄️ Supported Bibliographic Registries

CheckIfExist uses a fast **two-stage cascading architecture**: high-throughput primary registries (**Crossref** and **OpenAlex**) are queried in parallel first, while specialized and rate-sensitive registries are queried **lazily** only when primary sources do not yield a high-confidence match (or directly when an explicit identifier such as `arXiv:`, `PMID:`, or `ISBN` is present).

| Registry | Primary Coverage | Direct ID Lookup | Notes |
|---|---|---|---|
| **Crossref** | Journal articles, proceedings, book chapters (150M+ DOIs) | `10.xxxx/...` | Retraction notices (`update-to` / `is-retracted-by`) & titleless metadata rescue |
| **OpenAlex** | Global scholarly works (250M+), including CNKI/MAG non-DOI records | DOI / OpenAlex | Retraction flags, citation counts, Pinyin-aware domestic fallback & preprint-to-published linking |
| **DataCite** | Datasets, software, Zenodo, institutional & arXiv DOIs | `10.xxxx/...` | Resolves valid DOIs not registered through Crossref |
| **arXiv** | Physics, CS, math, q-bio, stat & quantitative finance preprints | `arXiv:YYMM.NNNNN` | Routed via dedicated Cloudflare Worker CORS proxy in browsers with 3s polite pacing |
| **OpenReview** | AI/ML conferences & workshops (NeurIPS, ICLR, ICML, TMLR, CVPR) | Forum URL / Title | Routed via Cloudflare Worker CORS proxy; covers recent proceedings even when DBLP challenges bots |
| **PubMed (NCBI)** | Biomedicine, clinical medicine & life sciences (37M+ records) | `PMID: NNNNNNNN` | Flags **Retracted Publications**, **Expressions of Concern**, and **Published Errata** |
| **Open Library** | Books, monographs, textbooks & manuals without DOIs | `ISBN-10` / `ISBN-13` | Edition-aware publication year and author agreement |
| **Semantic Scholar** | Interdisciplinary CS, biomedicine & social sciences | Title + Author | Lazy fallback with optional personal `x-api-key` support |
| **DBLP** | Computer science journals, conferences & workshops | Title + Author | Lazy fallback with transparent anti-bot challenge detection |
| **GitHub / Hugging Face** | Open-source codebases, models & dataset repositories | Direct URL | Confirms live repository existence for cited software/data URLs |

---

## 🚀 Key Features

### For Peer Reviewers & Journal Editors
- **PDF & DOCX Full-Manuscript Extraction**: Upload one or multiple `.pdf` or `.docx` manuscripts. CheckIfExist automatically locates the *References / Bibliography* heading across multiple languages, extracts every citation, and batch-verifies them.
- **In-Text Citations ↔ Bibliography Cross-Check**: Automatically detects whether a manuscript uses **numbered** (`[1]`, `[2–5]`) or **author–year** (`Smith et al., 2023`) citations and flags:
  1. **Missing from Bibliography**: in-text citations in the manuscript body that have no matching entry in the bibliography;
  2. **Uncited in Body**: "orphan" bibliography entries never cited in the manuscript text.
- **1-Click Formal Referee Report Paragraph**: Generates a neutral, publication-ready summary paragraph in formal academic English listing verified counts, retracted works, editorial concerns, predatory-watchlist venues, metadata discrepancies (`Ref. #N`), unlocated entries, and in-text cross-check findings.
- **Retractions, Editorial Notices & Predatory Venues**:
  - Prominent alerts for **Retracted** papers (Crossref, OpenAlex, PubMed), **Expressions of Concern**, and **Published Errata** (PubMed).
  - Automatic screening against known **predatory journal** watchlists.
- **Translated Chinese & Domestic Reference Detection (CNKI / GB/T 7714)**: Recognizes GB/T 7714 markers (`[J]`, `[D]`, `[M]`), `[in Chinese]` tags, and translated university journals, cascading to OpenAlex and providing a direct **Baidu Scholar / CNKI** verification button instead of false-alarm *Not Found* verdicts.
- **Transparent API Availability Tracking**: Distinguishes *"confirmed absent in responding databases"* from *"API temporarily rate-limited or unavailable"* so network hiccups are never silently conflated with fabricated references.

### For Authors & Researchers
- **Preprint → Published Version Upgrade**: When you cite a preprint (`arXiv`, `bioRxiv`, `medRxiv`, `SSRN`) that has since appeared in a peer-reviewed journal or conference, CheckIfExist displays a **Peer-reviewed version available** banner with a **1-click citation upgrade** (and instant copy for the published BibTeX / APA).
- **Quick & Batch Verification**: Paste a single citation, a `.bib` file, or a plain-text reference list (or drag-and-drop `.bib`, `.txt`, `.docx` files), with automatic duplicate reference detection.
- **Instant Multi-Format Export & In-Line Editing**: Edit citations inline and copy or download verified bibliographies in **BibTeX (`.bib`)** (preserving your original citation keys), **APA**, **MLA**, **ISO 690**, **Zotero / EndNote / Mendeley (`.ris`)**, and **Excel (`.xlsx`)** (complete with scientometric columns for citation counts, retraction flags, and predatory indicators).
- **3× Parallel Batch Engine, 24-Hour Local Cache & Settings (`⚙️`)**:
  - Configurable parallel verification pool (`1×`–`5×`, default `3×`) with a **24-hour local browser cache** (`⚡ Cached`) so re-checking a revised draft is near-instant.
  - Optional browser-only configuration (`⚙️` in the header) for personal **Semantic Scholar** / **OpenAlex** API keys and polite-pool email—stored strictly in your browser's `localStorage`.

---

## ⚡ CLI & GitHub Action (for LaTeX / BibTeX Repositories)

Automate bibliography verification from the terminal or on every push / Pull Request in LaTeX and Overleaf-synced GitHub repositories.

### CLI Usage

```bash
# Verify one or more .bib or .txt files
npm run check-bib -- path/to/references.bib

# Customize failure conditions, concurrency, and Markdown/JSON report outputs
npx tsx cli/checkifexist.ts paper.bib \
  --fail-on not-found,retracted,mismatch \
  --concurrency 3 \
  --markdown report.md \
  --json report.json
```

Supported `--fail-on` tokens: `not-found`, `retracted`, `mismatch`, `partial`, `predatory`, or `none` (default: `not-found,retracted`). When executed inside GitHub Actions, the CLI automatically publishes a formatted Markdown verification table and Referee Summary to `$GITHUB_STEP_SUMMARY`.

### GitHub Action Usage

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

---

## 🤖 Use as an MCP Server

Use CheckIfExist directly inside AI assistants such as **Claude Desktop** or **VS Code Copilot** via the Model Context Protocol (MCP), allowing the assistant to verify citations against live bibliographic databases before suggesting or auditing references.

### Setup

1. Clone the repository and install MCP server dependencies:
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

3. Restart your client and ask naturally:
   > *"Check if these references are real: [paste bibliography]"*

---

## 🛠 Run Locally & Self-Host

1. **Clone and install**
   ```bash
   git clone https://github.com/zabbonat/References-Validation.git
   cd References-Validation
   npm install
   ```

2. **Start the development server**
   ```bash
   npm run dev
   ```

3. **Optional: Deploy your own Cloudflare Worker CORS Proxy**  
   In browser environments, `export.arxiv.org`, `api2.openreview.net`, `dblp.org`, and `HTTP 429` responses from `api.semanticscholar.org` omit `Access-Control-Allow-Origin` headers. [`cloudflare-worker/`](cloudflare-worker/) contains a lightweight, origin-restricted Cloudflare Worker proxy:
   ```bash
   cd cloudflare-worker
   npm install
   # Update ALLOWED_ORIGINS in cloudflare.config.ts for your domain, then:
   npx cloudflare deploy
   ```
   Point your frontend build at your custom Worker via `VITE_CORS_PROXY_URL` or the in-app **Settings (`⚙️`)** modal. (Node.js runtimes—CLI, MCP server, and `replication/`—call upstream APIs directly and do not use the browser proxy.)

---

## 📊 Replication

[`replication/`](replication/) holds the evaluation of version 2.0.0: the test sets, the code that runs the tool on them outside the browser, every response the bibliographic sources gave during the evaluation (December 2026), the results, and the reference-by-reference audits. The exact frozen engine evaluated in the paper is tagged [`v2.0.0`](https://github.com/zabbonat/References-Validation/releases/tag/v2.0.0) (and preserved in `replication/eval/harness/snapshots/port4`).

### Contents

| Folder | What |
|---|---|
| `eval/harness/` | `run_tool.ts` runs the engine on a set of references along the code paths of the web interface (`paste`, `quick`, `raw` for strings extracted from PDFs, `bibtex`). `--engine port4` runs the exact frozen `v2.0.0` snapshot evaluated in the paper (`--engine revised` runs the current `src/services` of this repository; `baseline/` is the first public version). |
| `eval/cache_rerun_2026_12/` | Every response of Crossref, OpenAlex, Semantic Scholar, arXiv, DBLP (which answered with a bot check), DataCite, GitHub and Hugging Face in the December 2026 runs, failures included: one gzip-compressed JSON file per request URL, API keys removed. |
| `eval/data/` | The test sets (`*.jsonl`): the 104 references of Badalova and Mayr (`mayr_104`), the constructed set (`constructed_400*`), the reference strings of 27 manuscripts (`corpus_27_*`) and the references planted in them (`planted_manuscripts`), the HALLMARK dev and test splits, the CiteTracer ICLR 2026 citations, and the references extracted from 47 NeurIPS 2025 papers in the proceedings. The audits: `manuscript_flags_audit_dec.csv` (every string presented as possibly wrong in the December run, verified one by one), `manuscript_flags_audit.csv` (the November sample of 40), `manuscript_changes_audit.csv`, `manuscript_cleared_audit.csv`. |
| `eval/results/` | The outputs of the runs the numbers of the paper come from (`rerun_2026_12/*_port4s2.jsonl` for v2.0.0, `*_baseline.jsonl` for the first version), the reference features of the diagnostic corpus, and the NeurIPS 2025 case study (`case_study/`). |
| `eval/*.py`, `eval/*.sh` | Construction of the sets (`build_sets.py`, `build_planted.py`, `prepare_mayr.py`, `prepare_gptzero.py`), the run queues (`rerun_2026_12*.sh`), and the analysis (`make_paper_numbers.py`, `make_paper_figures.py`, `threshold_curve.py`, `case_study_proceedings.py`). |
| `eval/external/` | Badalova and Mayr's dataset (Zenodo, [10.5281/zenodo.21457492](https://doi.org/10.5281/zenodo.21457492), CC BY 4.0), HALLMARK files ([rpatrik96/hallmark](https://github.com/rpatrik96/hallmark), MIT) and CiteTracer files ([aaFrostnova/CiteTracer](https://github.com/aaFrostnova/CiteTracer), MIT), each with its licence. |
| `eval/refchecker_runs/` | RefChecker 3.0.190 on the constructed set, without a language model. |
| `data/`, `code/` | The diagnostic corpus (22,479 reference strings of 919 papers, `longitudinal_dataset_N22479.xlsx`), its reference-by-reference audit, and the scripts that produced it (their input and output paths are those of the author's machine). |

### Regenerating the results offline

Every request the tool makes is answered from the cache, so the results do not depend on the state of the sources on the day they are regenerated. With Node.js 20 or later (use `--engine port4` for exact `v2.0.0` reproduction):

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
