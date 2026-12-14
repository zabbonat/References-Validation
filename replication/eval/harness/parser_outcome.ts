/**
 * For each pasted set: references whose parsed title differs between two
 * engine snapshots, and among them those whose label differs between two
 * result files (flagged vs not flagged), split by ground truth.
 *
 *   npx tsx parser_outcome.ts <snapA> <snapB> <data.jsonl> <resultsA.jsonl> <resultsB.jsonl> <truth-field>
 */
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const [a, b, data, ra, rb, field] = process.argv.slice(2);
const load = async (s: string) => (await import(pathToFileURL(path.join(here, 'snapshots', s, 'services', 'PlainTextParser.ts')).href)).parsePlainTextRef;
const pa = await load(a), pb = await load(b);
const rows = (f: string) => readFileSync(f, 'utf-8').split('\n').filter(Boolean).map(l => JSON.parse(l));
const A = new Map(rows(ra).map((r: any) => [r.id, r])), B = new Map(rows(rb).map((r: any) => [r.id, r]));
let differ = 0;
const out: Record<string, number> = {};
for (const it of rows(data)) {
    const text = String(it.ref ?? '').replace(/\s*\n\s*/g, ' ').trim();
    if ((pa(text).title || '') === (pb(text).title || '')) continue;
    differ++;
    const x: any = A.get(it.id), y: any = B.get(it.id);
    if (!x || !y) continue;
    const fa = x.label !== 'Verified', fb = y.label !== 'Verified';
    if (fa === fb) continue;
    const truth = field === 'kind' ? (it.kind === 'genuine' ? 'genuine' : 'problematic')
        : field === 'manual_label' ? (it.manual_label === 'verified' ? 'genuine' : 'problematic')
        : field === 'problematic' ? (it.problematic ? 'problematic' : 'genuine') : 'problematic';
    const k = `${truth}: ${fa ? 'flagged' : 'verified'} -> ${fb ? 'flagged' : 'verified'}`;
    out[k] = (out[k] || 0) + 1;
}
process.stdout.write(`${path.basename(data)}: parsed title differs on ${differ}; flag changes among them: ${JSON.stringify(out)}\n`);
