# [CheckIfExist](https://zabbonat.github.io/References-Validation/) - Reference Verification Tool 🔍

[**CheckIfExist**](https://zabbonat.github.io/References-Validation/) is a tool for researchers and academics to verify the authenticity of references. It cross-checks citations against the CrossRef, Semantic Scholar, OpenAlex, DBLP, and arXiv databases to detect hallucinations, verify metadata, and ensure accuracy in your bibliography.

> **Version 2.0.0: fewer false alarms**  
> Once a record is found, the tool now checks that it is the work cited: whether the cited title adds words of its own to the record's title, whether the cited authors are the record's, and whether the years agree. These checks can only lower the confidence of a match. Plain-text references are split into fields without cutting titles at "?" or "!", names and titles are compared as PDF extraction and the sources write them (ligatures, separated accents, initials, hyphenation at line breaks), DOIs that Crossref does not register are resolved through DataCite, and strings that are not single references (several references run together, body text, web pages) are reported as such. The evaluation of this version is in [`replication/`](replication/) (see [Replication](#-replication) below).

> **UPDATE: Translated Chinese & Domestic Reference Detection (CNKI / GB/T 7714)**  
> CheckIfExist now detects translated Chinese and domestic database references (such as **CNKI** or **Wanfang** citations formatted with **GB/T 7714** tags like `[J]`, `[in Chinese]`, or university journal editions). When these citations aren't indexed with a DOI on CrossRef, CheckIfExist cascades to **OpenAlex** (with Pinyin-aware author matching) and flags unverifiable translated sources with a dedicated warning and a direct **Baidu Scholar / CNKI** lookup button—helping editors and reviewers distinguish genuine domestic literature from AI-generated hallucinations.

> **Update: arXiv and DBLP integration**  
> CheckIfExist also features fallback integration with both **arXiv** and **DBLP**. This ensures that recent computer science conference papers (e.g., NeurIPS, ICLR, CVPR) and preprints are successfully found and validated, even if they aren't indexed on CrossRef or Semantic Scholar yet.

## 🚀 Features
- **Quick Verification**: Verification of single references via text selection or clipboard.
- **PDF & DOCX Batch Processing**: Upload your full PDF/DOCX papers directly. CheckIfExist will automatically locate the References section, extract all citations across multiple pages, and batch verify them!
- **Batch Processing**: Paste a list of BibTeX entries or plain text/numbered citations to verify them all at once. Includes a progress bar and summary statistics.
- **File Upload**: Upload references directly from txt/bib/docx files without manually copying or pasting.
- **Advanced Validation Logic**:
  - Detects partial matches (e.g., correct title but wrong author or year).
  - Validates DOIs: explicitly flags **Mismatch/Error** if the provided DOI points to an unrelated paper.
  - Handles "First Name Last Name" vs "Last Name First Name" variations.
  - Penalizes scores for missing authors in the query.
  - Retraction & Editorial Notice Check: Automatically alerts if an article has been retracted, has an **Expression of Concern**, or has a **Published Erratum** based on CrossRef, OpenAlex, and PubMed data.
  - Multi-Registry Fallbacks (**OpenReview**, **PubMed**, **Open Library**, **arXiv**, **DBLP**): Covers AI/ML conference papers (NeurIPS, ICLR, ICML, TMLR, CVPR via OpenReview), biomedical literature (PubMed / PMID), books & monographs without DOIs (Open Library / ISBN), and preprints (arXiv via dedicated Cloudflare Worker CORS proxy).
  - Preprint → Published Version Upgrade: Automatically detects when a cited preprint (arXiv, bioRxiv, medRxiv, SSRN) has since been published in a peer-reviewed journal or conference, offering a 1-click citation upgrade.
  - arXiv, PMID & ISBN Direct Lookup: References containing an arXiv ID (`arXiv:2301.12345`), `PMID`, or `ISBN` are resolved directly against their authoritative registries.
  - In-Text Citations ↔ Bibliography Cross-Check (PDF/DOCX): Detects in-text citations missing from the bibliography as well as uncited ("orphan") bibliography entries across both numbered (`[1]`) and author–year (`Smith, 2023`) manuscripts.
  - 1-Click Formal Referee Report Paragraph: Generates a neutral, publication-ready summary paragraph for journal peer review.
  - 3× Parallel Batch Verification & 24h Local Cache: Configurable parallel worker pool (1×–5×) with instant local browser caching and optional API key configuration (⚙️ Settings).
  - Chinese / Domestic Source Detection: Recognizes GB/T 7714 markers (`[J]`, `[D]`, `[M]`), `[in Chinese]` tags, and translated university journals, combining OpenAlex fallback with a dedicated warning for non-DOI domestic literature.
- **Smart Filtering & Reporting**:
  - Dynamic filter bar (All, Verified, Partial, Mismatch, Domestic Warning, Not Found, Issues) to quickly isolate problematic references in batch reports.
- **Bibliometric Data**:
  - Citation Counts: Displays the number of citations received by each validated paper to gauge its impact.
- **Manual Verification Fallbacks**:
  - Automatically strips malformed DOIs/URLs before searching on Google Scholar, and provides a direct **Baidu Scholar / CNKI** search button for domestic Chinese citations.
- **Output Formats & In-line Editing**:
  - APA, MLA, ISO 690, and BibTeX: Get the correct citations instantly.
  - In-line Editing: Directly edit the generated reference formats within the result card before copying or downloading.

## 🤖 Use as an MCP Server

You can use CheckIfExist directly inside AI assistants like **Claude Desktop** or **VS Code Copilot** through the Model Context Protocol (MCP). This allows the AI to automatically verify references against our databases while you chat.

### How to install

1. Clone this repository:
   ```bash
   git clone https://github.com/zabbonat/References-Validation.git
   cd References-Validation/mcp-server
   npm install
   ```

2. Add the server to your AI client's configuration:

   **For Claude Desktop** (edit `%APPDATA%\Claude\claude_desktop_config.json` on Windows or `~/Library/Application Support/Claude/claude_desktop_config.json` on macOS):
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

   **For VS Code Copilot** (edit `.vscode/settings.json`):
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

3. Restart your AI client.

### How it works

Once configured, just ask the AI normally:
> "Check if these references are real: [paste bibliography]"

The AI will automatically run the CheckIfExist engine in the background and return verified metadata, warning you about fake authors, mismatched years, or retracted papers.

## ⚡ CLI & GitHub Action (for LaTeX / BibTeX Repositories)

Verify `.bib` or `.txt` bibliography files from the terminal or automatically on every push/PR in LaTeX & Overleaf-synced repositories.

### CLI Usage

```bash
npm run check-bib -- path/to/references.bib
# Custom failure thresholds & reports:
npx tsx cli/checkifexist.ts paper.bib --fail-on not-found,retracted,mismatch --concurrency 3 --markdown report.md
```

### GitHub Action Usage

Create `.github/workflows/verify-references.yml` in your paper repository:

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
```

## 🛠 **Run Locally**

If you want to run the code yourself:

1.  **Clone the repo**
    ```bash
    git clone https://github.com/zabbonat/References-Validation.git
    cd References-Validation
    ```

2.  **Install dependencies**
    ```bash
    npm install
    ```

3.  **Run the web app**
    ```bash
    npm run dev
    ```

## 📊 Replication

[`replication/`](replication/) holds the evaluation of version 2.0.0: the test sets, the code that runs the tool on them outside the browser, every response the bibliographic sources gave during the evaluation (December 2026), the results, and the reference-by-reference audits. The engine evaluated is the one tagged `v2.0.0`, in `src/services`.

### Contents

| Folder | What |
|---|---|
| `eval/harness/` | `run_tool.ts` runs the engine on a set of references along the code paths of the web interface (`paste`, `quick`, `raw` for strings extracted from PDFs, `bibtex`). `--engine revised` runs `src/services` of this repository; `--engine <name>` runs a snapshot in `snapshots/` (`port4` is identical to `src/services` of v2.0.0, the others are earlier versions); `baseline/` is the first public version. |
| `eval/cache_rerun_2026_12/` | Every response of Crossref, OpenAlex, Semantic Scholar, arXiv, DBLP (which answered with a bot check), DataCite, GitHub and Hugging Face in the December 2026 runs, failures included: one gzip-compressed JSON file per request URL, API keys removed. |
| `eval/data/` | The test sets (`*.jsonl`): the 104 references of Badalova and Mayr (`mayr_104`), the constructed set (`constructed_400*`), the reference strings of 27 manuscripts (`corpus_27_*`) and the references planted in them (`planted_manuscripts`), the HALLMARK dev and test splits, the CiteTracer ICLR 2026 citations, and the references extracted from 47 NeurIPS 2025 papers in the proceedings. The audits: `manuscript_flags_audit_dec.csv` (every string presented as possibly wrong in the December run, verified one by one), `manuscript_flags_audit.csv` (the November sample of 40), `manuscript_changes_audit.csv`, `manuscript_cleared_audit.csv`. |
| `eval/results/` | The outputs of the runs the numbers of the paper come from (`rerun_2026_12/*_port4s2.jsonl` for v2.0.0, `*_baseline.jsonl` for the first version), the reference features of the diagnostic corpus, and the NeurIPS 2025 case study (`case_study/`). |
| `eval/*.py`, `eval/*.sh` | Construction of the sets (`build_sets.py`, `build_planted.py`, `prepare_mayr.py`, `prepare_gptzero.py`), the run queues (`rerun_2026_12*.sh`), and the analysis (`make_paper_numbers.py`, `make_paper_figures.py`, `threshold_curve.py`, `case_study_proceedings.py`). |
| `eval/external/` | Badalova and Mayr's dataset (Zenodo, [10.5281/zenodo.21457492](https://doi.org/10.5281/zenodo.21457492), CC BY 4.0), HALLMARK files ([rpatrik96/hallmark](https://github.com/rpatrik96/hallmark), MIT) and CiteTracer files ([aaFrostnova/CiteTracer](https://github.com/aaFrostnova/CiteTracer), MIT), each with its licence. |
| `eval/refchecker_runs/` | RefChecker 3.0.190 on the constructed set, without a language model. |
| `data/`, `code/` | The diagnostic corpus (22,479 reference strings of 919 papers, `longitudinal_dataset_N22479.xlsx`), its reference-by-reference audit, and the scripts that produced it (their input and output paths are those of the author's machine). |

### Regenerating the results offline

Every request the tool makes is answered from the cache, so the results do not depend on the state of the sources on the day they are regenerated. With Node.js 20 or later:

```bash
cd replication/eval/harness
npm ci
npx tsx run_tool.ts --engine revised --mode paste --in ../data/mayr_104.jsonl \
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
