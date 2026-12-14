/**
 * Reference strings of PDF manuscripts, as CheckIfExist's PDF upload reads them.
 *
 * Text comes from pdf.js (the version the tool installs, legacy build for Node)
 * joined as extractTextFromPdf joins it: each text item followed by a newline
 * when it ends a line and by a space otherwise, the last 50 pages only, pages
 * separated by the tool's page-break marker. The References section and the
 * individual references come from the engine's own findReferencesSection and
 * splitIntoReferences.
 *
 *   npx tsx extract_pdf_refs.ts --engine port4 --pdfs DIR --out refs.jsonl --meta meta.csv [--text DIR]
 *
 * Each PDF is named <paper id>.pdf. Output lines: {id, ref, paper, stratum}.
 * With --text DIR the text of every page is also written to DIR/<paper id>.txt.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args: Record<string, string> = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const ENGINE = args.engine ?? 'port4';
const STRATUM = args.stratum ?? 'NeurIPS_2025_GPTZero';
const LAST_N_PAGES = 50;

const svc = await import(pathToFileURL(path.join(here, 'snapshots', ENGINE, 'services', 'PdfExtractService.ts')).href);

const pageText = async (doc: any, i: number): Promise<string> => {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    return tc.items.map((it: any) => ('str' in it ? it.str + (it.hasEOL ? '\n' : ' ') : '')).join('');
};

const out: string[] = [];
const meta: string[] = ['paper,pages,first_page_read,heading_found,heading,n_refs,pdf_created,pdf_modified'];
for (const f of readdirSync(args.pdfs).filter(f => f.toLowerCase().endsWith('.pdf')).sort()) {
    const paper = f.replace(/\.pdf$/i, '');
    const data = new Uint8Array(readFileSync(path.join(args.pdfs, f)));
    const doc = await pdfjsLib.getDocument({ data, verbosity: 0 }).promise;
    const start = Math.max(1, doc.numPages - LAST_N_PAGES + 1);
    const pages: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) pages.push(await pageText(doc, i));
    // --text keeps every page, to check whether a citation is in the PDF at all
    if (args.text) writeFileSync(path.join(args.text, `${paper}.txt`), pages.join('\n\n--- PAGE BREAK ---\n\n'), 'utf-8');
    const raw = pages.slice(start - 1).join('\n\n--- PAGE BREAK ---\n\n');
    const { found, sectionText, headingMatch } = svc.findReferencesSection(raw);
    const refs: string[] = svc.splitIntoReferences(sectionText);
    refs.forEach((ref, k) => out.push(JSON.stringify({
        id: `${paper}-${String(k + 1).padStart(3, '0')}`, ref, paper, stratum: STRATUM,
    })));
    const info: any = (await doc.getMetadata()).info ?? {};
    meta.push([paper, doc.numPages, start, found ? 1 : 0, JSON.stringify(headingMatch), refs.length,
        info.CreationDate ?? '', info.ModDate ?? ''].join(','));
    console.log(`${paper}: ${doc.numPages} pages, heading ${found ? JSON.stringify(headingMatch) : 'not found'}, ${refs.length} references`);
    await doc.destroy();
}
writeFileSync(args.out, out.join('\n') + '\n', 'utf-8');
if (args.meta) writeFileSync(args.meta, meta.join('\n') + '\n', 'utf-8');
console.log(`${out.length} references written to ${args.out}`);
