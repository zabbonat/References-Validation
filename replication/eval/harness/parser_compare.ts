/**
 * Titles the paste parser of two engine snapshots extracts from the same
 * references, and how often each title is one the reference really cites.
 *
 *   npx tsx parser_compare.ts <snapshotA> <snapshotB> <data.jsonl>...
 *
 * A title "agrees" when its words are all words of the reference's own title
 * (field `title` of the input, when the set has one).
 */
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const [a, b, ...files] = process.argv.slice(2);
const load = async (s: string) => (await import(pathToFileURL(path.join(here, 'snapshots', s, 'services', 'PlainTextParser.ts')).href)).parsePlainTextRef;
const pa = await load(a), pb = await load(b);
const words = (s: string) => (s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 2);
const agrees = (t: string | undefined, truth: string) => {
    if (!t || !truth) return false;
    const tw = new Set(words(truth)), pw = words(t);
    return pw.length > 0 && pw.filter(w => tw.has(w)).length / pw.length >= 0.8 && pw.length >= 0.5 * tw.size;
};
for (const f of files) {
    const items = readFileSync(f, 'utf-8').split('\n').filter(Boolean).map(l => JSON.parse(l));
    let differ = 0, okA = 0, okB = 0, withTruth = 0;
    const ex: string[] = [];
    for (const it of items) {
        const text = String(it.ref ?? '').replace(/\s*\n\s*/g, ' ').trim();
        const ta = pa(text).title, tb = pb(text).title;
        if ((ta || '') !== (tb || '')) {
            differ++;
            if (ex.length < 4) ex.push(`  ${it.id}\n    ${a}: ${ta}\n    ${b}: ${tb}`);
        }
        if (it.title) {
            withTruth++;
            if (agrees(ta, it.title)) okA++;
            if (agrees(tb, it.title)) okB++;
        }
    }
    process.stdout.write(`${path.basename(f)}: ${items.length} refs, titles differ on ${differ}` +
        (withTruth ? `; title agrees with the cited one: ${a} ${okA}/${withTruth}, ${b} ${okB}/${withTruth}` : '') + '\n' + ex.join('\n') + '\n');
}
