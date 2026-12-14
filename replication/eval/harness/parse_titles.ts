/**
 * Title, authors and year of each reference of a JSONL set, as the engine's
 * plain-text parser reads them (the parser of a pasted reference).
 *
 *   npx tsx parse_titles.ts --engine port4 --in ../data/set.jsonl --out parsed.jsonl
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args: Record<string, string> = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const p = await import(pathToFileURL(path.join(here, 'snapshots', args.engine ?? 'port4', 'services', 'PlainTextParser.ts')).href);
const out = readFileSync(args.in, 'utf-8').split('\n').filter(Boolean).map(l => {
    const it = JSON.parse(l);
    const r = p.parsePlainTextRef(String(it.ref).replace(/\s*\n\s*/g, ' ').trim());
    return JSON.stringify({ id: it.id, title: r.title ?? '', authors: r.authors ?? '', year: r.year ?? '' });
});
writeFileSync(args.out, out.join('\n') + '\n', 'utf-8');
console.log(`${out.length} references parsed`);
