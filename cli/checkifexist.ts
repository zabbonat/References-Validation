#!/usr/bin/env node
/**
 * CheckIfExist CLI — Automated BibTeX & Reference List Verifier for LaTeX / CI / GitHub Actions
 *
 * Usage:
 *   npm run check-bib -- path/to/references.bib
 *   npx tsx cli/checkifexist.ts paper.bib --fail-on not-found,retracted,mismatch --concurrency 3
 */

import fs from 'node:fs';
import path from 'node:path';
import '../mcp-server/src/dom-polyfill.js';
import '../mcp-server/src/fetch-patch.js';

import { checkWithFallback, type CheckResult } from '../src/services/SearchService.js';
import { parseBibTex } from '../src/services/BibTexService.js';
import { parsePlainTextRefs } from '../src/services/PlainTextParser.js';
import { runConcurrentBatch } from '../src/services/ResultCacheService.js';
import { generateRefereeReportParagraph } from '../src/services/RefereeReportService.js';

interface CliOptions {
    files: string[];
    failOn: Set<string>;
    concurrency: number;
    jsonOut?: string;
    markdownOut?: string;
}

interface CheckedEntry {
    file: string;
    index: number;
    key?: string;
    raw: string;
    result: CheckResult;
}

const parseArgs = (argv: string[]): CliOptions => {
    const files: string[] = [];
    let failOnRaw = 'not-found,retracted';
    let concurrency = 3;
    let jsonOut: string | undefined;
    let markdownOut: string | undefined;

    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--help' || arg === '-h') {
            console.log(`CheckIfExist CLI — Reference & BibTeX Verification

Usage:
  npx tsx cli/checkifexist.ts <file.bib|file.txt> [more-files...] [options]

Options:
  --fail-on <list>      Comma-separated failure conditions:
                        not-found, retracted, mismatch, partial, predatory, none
                        (default: not-found,retracted)
  --concurrency <1-5>   Parallel verification workers (default: 3)
  --json <path>         Write machine-readable JSON report to <path>
  --markdown <path>     Write Markdown summary report to <path>
  -h, --help            Show this help message
`);
            process.exit(0);
        } else if (arg === '--fail-on' && argv[i + 1]) {
            failOnRaw = argv[++i];
        } else if (arg.startsWith('--fail-on=')) {
            failOnRaw = arg.slice('--fail-on='.length);
        } else if (arg === '--concurrency' && argv[i + 1]) {
            concurrency = Math.min(5, Math.max(1, parseInt(argv[++i], 10) || 3));
        } else if (arg.startsWith('--concurrency=')) {
            concurrency = Math.min(5, Math.max(1, parseInt(arg.slice('--concurrency='.length), 10) || 3));
        } else if (arg === '--json' && argv[i + 1]) {
            jsonOut = argv[++i];
        } else if (arg === '--markdown' && argv[i + 1]) {
            markdownOut = argv[++i];
        } else if (!arg.startsWith('-')) {
            // Expand simple space/newline lists passed from GitHub Actions inputs
            const parts = arg.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
            files.push(...parts);
        }
    }

    const failOn = new Set(
        failOnRaw
            .split(',')
            .map(s => s.trim().toLowerCase())
            .filter(s => s && s !== 'none')
    );

    return { files, failOn, concurrency, jsonOut, markdownOut };
};

const classifyStatus = (r: CheckResult): 'verified' | 'partial' | 'mismatch' | 'domestic' | 'unavailable' | 'not-found' => {
    if (r.exists) {
        if (r.matchConfidence > 80) return 'verified';
        if (r.matchConfidence > 50) return 'partial';
        return 'mismatch';
    }
    if (r.resolutionState === 'SOURCE_UNAVAILABLE') return 'unavailable';
    if (r.resolutionState === 'WARNING_DOMESTIC_TRANSLATED' || r.domesticFlags?.isSuspectedChineseOrDomestic) return 'domestic';
    return 'not-found';
};

const buildMarkdownSummary = (entries: CheckedEntry[]): string => {
    const counts = {
        total: entries.length,
        verified: entries.filter(e => classifyStatus(e.result) === 'verified').length,
        partial: entries.filter(e => classifyStatus(e.result) === 'partial').length,
        mismatch: entries.filter(e => classifyStatus(e.result) === 'mismatch').length,
        notFound: entries.filter(e => classifyStatus(e.result) === 'not-found').length,
        retracted: entries.filter(e => Boolean(e.result.retracted)).length,
        predatory: entries.filter(e => Boolean(e.result.predatory)).length,
        upgrades: entries.filter(e => Boolean(e.result.publishedVersion)).length
    };

    const refereeText = generateRefereeReportParagraph(
        entries.map(e => ({ ref: e.raw, result: e.result }))
    );

    const lines: string[] = [
        '## 🔍 CheckIfExist Bibliography Verification Report',
        '',
        `| Total | ✓ Verified | ⚠ Partial | ⚠ Mismatch | ✗ Not Found | 🚨 Retracted | 💡 Preprint Upgrades |`,
        `|---:|---:|---:|---:|---:|---:|---:|`,
        `| **${counts.total}** | ${counts.verified} | ${counts.partial} | ${counts.mismatch} | ${counts.notFound} | ${counts.retracted} | ${counts.upgrades} |`,
        '',
        '### Referee Summary',
        `> ${refereeText}`,
        ''
    ];

    const flagged = entries.filter(
        e =>
            classifyStatus(e.result) !== 'verified' ||
            e.result.retracted ||
            e.result.predatory ||
            e.result.expressionOfConcern ||
            Boolean(e.result.publishedVersion)
    );

    if (flagged.length > 0) {
        lines.push('### Flagged & Actionable Entries', '');
        lines.push('| # | File / Key | Status | Source | Notes |');
        lines.push('|---:|---|---|---|---|');
        for (const item of flagged) {
            const status = classifyStatus(item.result);
            const badges: string[] = [status.toUpperCase()];
            if (item.result.retracted) badges.push('🚨 RETRACTED');
            if (item.result.predatory) badges.push('⚠ PREDATORY');
            if (item.result.publishedVersion) {
                badges.push(`💡 Published in ${item.result.publishedVersion.venue} (${item.result.publishedVersion.year})`);
            }
            const label = item.key ? `\`${item.key}\` (${path.basename(item.file)})` : path.basename(item.file);
            const note = (item.result.issues?.[0] || item.result.title || item.raw.slice(0, 80))
                .replace(/\|/g, '\\|')
                .replace(/\r?\n/g, ' ');
            lines.push(`| ${item.index} | ${label} | ${badges.join(', ')} | ${item.result.source} | ${note} |`);
        }
        lines.push('');
    }

    return lines.join('\n');
};

const main = async (): Promise<void> => {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.files.length === 0) {
        console.error('Error: Please specify at least one .bib or .txt file to verify (use --help for usage).');
        process.exit(2);
    }

    interface WorkTask {
        file: string;
        index: number;
        key?: string;
        raw: string;
        query: string;
        expected?: {
            title?: string;
            authors?: string;
            journal?: string;
            year?: string;
            doi?: string;
            citationKey?: string;
        };
    }

    const tasks: WorkTask[] = [];
    for (const filePath of opts.files) {
        const resolved = path.resolve(process.cwd(), filePath);
        if (!fs.existsSync(resolved)) {
            console.error(`Error: File not found: ${filePath}`);
            process.exit(2);
        }
        const content = fs.readFileSync(resolved, 'utf8');
        const trimmed = content.trim();
        if (!trimmed) continue;

        if (/^\s*@\w+\s*\{/m.test(trimmed)) {
            const bibEntries = parseBibTex(trimmed);
            bibEntries.forEach((entry, idx) => {
                const title = entry.entryTags.title || entry.citationKey;
                const author = entry.entryTags.author || '';
                const escapedKey = entry.citationKey
                    ? entry.citationKey.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')
                    : '';
                let rawBlock = '';
                if (escapedKey) {
                    const blockRegex = new RegExp(`@[a-zA-Z]+\\s*\\{\\s*${escapedKey}\\s*,[\\s\\S]*?(?=\\n[ \\t]*@|$)`, 'i');
                    const m = trimmed.match(blockRegex);
                    if (m) rawBlock = m[0].trim();
                }
                tasks.push({
                    file: filePath,
                    index: idx + 1,
                    key: entry.citationKey,
                    raw: rawBlock || `${title}. ${author} (${entry.entryTags.year || ''})`.trim(),
                    query: `${title} ${author}`.trim(),
                    expected: {
                        title: entry.entryTags.title,
                        authors: entry.entryTags.author,
                        journal: entry.entryTags.journal || entry.entryTags.booktitle,
                        year: entry.entryTags.year,
                        doi: entry.entryTags.doi,
                        citationKey: entry.citationKey
                    }
                });
            });
        } else {
            const plainEntries = parsePlainTextRefs(trimmed);
            plainEntries.forEach((entry, idx) => {
                const hasTitle = Boolean(entry.title && entry.title.length > 5);
                tasks.push({
                    file: filePath,
                    index: idx + 1,
                    raw: entry.raw,
                    query: hasTitle ? `${entry.title} ${entry.authors || ''}`.trim() : entry.raw,
                    expected: hasTitle
                        ? {
                              title: entry.title,
                              authors: entry.authors,
                              journal: entry.journal,
                              year: entry.year
                          }
                        : undefined
                });
            });
        }
    }

    if (tasks.length === 0) {
        console.log('No bibliography entries found in supplied file(s).');
        process.exit(0);
    }

    console.log(`🔍 CheckIfExist: verifying ${tasks.length} reference(s) (concurrency=${opts.concurrency})...\n`);

    const results: CheckedEntry[] = new Array(tasks.length);
    await runConcurrentBatch(
        tasks,
        async (task, i) => {
            const res = await checkWithFallback(task.query, task.expected, task.raw);
            results[i] = {
                file: task.file,
                index: task.index,
                key: task.key,
                raw: task.raw,
                result: res
            };
            const st = classifyStatus(res);
            const icon =
                res.retracted ? '🚨' :
                st === 'verified' ? '✓' :
                st === 'partial' || st === 'domestic' ? '⚠' :
                st === 'unavailable' ? '⏳' : '✗';
            const label = task.key ? `[${task.key}]` : `[#${task.index}]`;
            const titlePreview = (res.title || task.expected?.title || task.raw).replace(/\s+/g, ' ').slice(0, 68);
            const upgradeHint = res.publishedVersion ? ` (💡 published in ${res.publishedVersion.venue})` : '';
            console.log(`  ${icon} ${label} ${st.toUpperCase()} (${res.source}, ${res.matchConfidence}%) — ${titlePreview}${upgradeHint}`);
            return false;
        },
        {
            concurrency: opts.concurrency,
            staggerMs: 250,
            isCancelled: () => false
        }
    );

    const md = buildMarkdownSummary(results);
    console.log('\n' + generateRefereeReportParagraph(results.map(r => ({ ref: r.raw, result: r.result }))) + '\n');

    if (opts.jsonOut) {
        fs.writeFileSync(path.resolve(process.cwd(), opts.jsonOut), JSON.stringify(results, null, 2), 'utf8');
    }
    if (opts.markdownOut) {
        fs.writeFileSync(path.resolve(process.cwd(), opts.markdownOut), md, 'utf8');
    }
    if (process.env.GITHUB_STEP_SUMMARY) {
        fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n', 'utf8');
    }

    let failedCount = 0;
    for (const entry of results) {
        const st = classifyStatus(entry.result);
        if (opts.failOn.has('not-found') && st === 'not-found') failedCount++;
        else if (opts.failOn.has('retracted') && entry.result.retracted) failedCount++;
        else if (opts.failOn.has('mismatch') && st === 'mismatch') failedCount++;
        else if (opts.failOn.has('partial') && st === 'partial') failedCount++;
        else if (opts.failOn.has('predatory') && entry.result.predatory) failedCount++;
    }

    if (failedCount > 0) {
        console.error(`❌ Verification failed: ${failedCount} reference(s) triggered --fail-on (${Array.from(opts.failOn).join(', ')}).`);
        process.exit(1);
    }

    console.log('✅ All bibliography checks passed!');
};

main().catch(err => {
    console.error('Fatal error in CheckIfExist CLI:', err);
    process.exit(1);
});
