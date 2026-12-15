/**
 * Manuscript Body <-> Bibliography Cross-Check Service
 *
 * Analyzes extracted PDF/DOCX body text (prior to the References heading) against
 * the extracted reference list to detect:
 *   1. In-text citations missing from the bibliography (e.g., "(Zhang et al., 2024)" or "[43]")
 *   2. Uncited ("orphan") bibliography entries never referenced in the manuscript body
 *
 * Automatically detects whether the manuscript uses numbered ("[1]", "[2-5]") or
 * author-year ("Smith (2023)", "(Smith & Jones, 2023)") citations.
 */

import { parsePlainTextRef } from './PlainTextParser';
import { foldText } from './TextNormalize';

export type DetectedCitationStyle = 'numbered' | 'author-year' | 'unknown';

export interface MissingInBibItem {
    label: string;
    contextSnippet?: string;
}

export interface UncitedBibItem {
    index: number; // 1-based index in the extracted bibliography
    label: string;
    rawReference: string;
}

export interface InTextCrossCheckReport {
    style: DetectedCitationStyle;
    totalBibEntries: number;
    citedBibCount: number;
    missingFromBibliography: MissingInBibItem[];
    uncitedInBody: UncitedBibItem[];
}

const NON_AUTHOR_WORDS = new Set([
    'figure', 'figures', 'fig', 'figs', 'table', 'tables', 'tab', 'section', 'sections',
    'sec', 'equation', 'equations', 'eq', 'chapter', 'chapters', 'appendix', 'appendices',
    'algorithm', 'theorem', 'lemma', 'proposition', 'corollary', 'definition', 'example',
    'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september',
    'october', 'november', 'december', 'spring', 'summer', 'autumn', 'fall', 'winter',
    'copyright', 'version', 'model', 'dataset', 'corpus', 'study', 'experiment', 'phase',
    'group', 'part', 'step', 'stage', 'type', 'class', 'level', 'grade', 'scale', 'index',
    'survey', 'report', 'cohort', 'sample', 'trial', 'case', 'item', 'note', 'rule', 'law',
    'act', 'directive', 'regulation', 'standard', 'iso', 'ieee', 'acm', 'arxiv', 'doi',
    'http', 'https', 'see', 'also', 'e.g', 'i.e', 'cf', 'viz', 'circa'
]);

const normalizeToken = (s: string): string =>
    foldText(s).toLowerCase().replace(/[^a-z0-9]/g, '');

const extractPrimarySurnameAndYear = (rawRef: string): { surname: string; displaySurname: string; year: string; fullFolded: string } => {
    const parsed = parsePlainTextRef(rawRef);
    const fullFolded = foldText(rawRef).toLowerCase();

    const yearMatch = (parsed.year && /^(18|19|20)\d{2}$/.test(parsed.year))
        ? [parsed.year]
        : rawRef.match(/\b(18|19|20)\d{2}\b/);
    const year = yearMatch ? yearMatch[0] : '';

    // Strip leading [1] or 1. marker
    const stripped = rawRef.replace(/^\s*[[(]?\d{1,4}[\].)]\s*/, '').trim();

    let displaySurname = '';
    if (parsed.authors) {
        const firstAuthorChunk = parsed.authors.split(/,|&|\band\b|;/i)[0]?.trim() || '';
        // In "Smith, J." chunk before comma is "Smith"; in "J. Smith" take last word
        if (stripped.indexOf(',') > 0 && stripped.indexOf(',') < 30) {
            displaySurname = stripped.slice(0, stripped.indexOf(',')).trim().split(/\s+/).pop() || firstAuthorChunk;
        } else {
            const parts = firstAuthorChunk.split(/\s+/).filter(p => !/^[A-Z]\.?$/.test(p));
            displaySurname = parts[parts.length - 1] || firstAuthorChunk;
        }
    }

    if (!displaySurname) {
        const leadMatch = stripped.match(/^([A-Z\u00C0-\u024F][\p{L}'’-]{1,25})/u);
        displaySurname = leadMatch ? leadMatch[1] : '';
    }

    const surname = normalizeToken(displaySurname);
    return { surname, displaySurname, year, fullFolded };
};

const analyzeNumberedCitations = (bodyText: string, references: string[]): InTextCrossCheckReport => {
    const bibNumbers = new Map<number, { idx: number; raw: string }>();
    references.forEach((raw, idx) => {
        const m = raw.match(/^\s*[[(]?(\d{1,4})[\].)]\s+/);
        const num = m ? parseInt(m[1], 10) : idx + 1;
        if (!bibNumbers.has(num)) {
            bibNumbers.set(num, { idx: idx + 1, raw });
        }
    });

    const maxBibNum = Math.max(...Array.from(bibNumbers.keys()), references.length);
    const citedNumbers = new Set<number>();
    const outOfRangeSnippets = new Map<number, string>();

    // Match bracketed numeric citations like [1], [1, 2, 5], [3-7], [3–7]
    const bracketRegex = /\[\s*(\d{1,3}(?:\s*[-–—,]\s*\d{1,3})*)\s*\]/g;
    let match: RegExpExecArray | null;
    while ((match = bracketRegex.exec(bodyText)) !== null) {
        const inner = match[1];
        const parts = inner.split(',');
        for (const part of parts) {
            const trimmed = part.trim();
            const rangeMatch = trimmed.match(/^(\d{1,3})\s*[-–—]\s*(\d{1,3})$/);
            if (rangeMatch) {
                const start = parseInt(rangeMatch[1], 10);
                const end = parseInt(rangeMatch[2], 10);
                if (start >= 1 && end > start && end - start <= 30) {
                    for (let n = start; n <= end; n++) {
                        citedNumbers.add(n);
                    }
                }
            } else if (/^\d{1,3}$/.test(trimmed)) {
                const n = parseInt(trimmed, 10);
                if (n >= 1 && !(n >= 1900 && n <= 2099)) {
                    citedNumbers.add(n);
                    if (!bibNumbers.has(n) && n <= maxBibNum + 40 && !outOfRangeSnippets.has(n)) {
                        const ctxStart = Math.max(0, match.index - 45);
                        const ctxEnd = Math.min(bodyText.length, match.index + match[0].length + 45);
                        outOfRangeSnippets.set(n, bodyText.slice(ctxStart, ctxEnd).replace(/\s+/g, ' ').trim());
                    }
                }
            }
        }
    }

    const uncitedInBody: UncitedBibItem[] = [];
    let citedBibCount = 0;
    for (const [num, entry] of bibNumbers.entries()) {
        if (citedNumbers.has(num)) {
            citedBibCount++;
        } else {
            uncitedInBody.push({
                index: entry.idx,
                label: `[${num}]`,
                rawReference: entry.raw
            });
        }
    }

    const missingFromBibliography: MissingInBibItem[] = Array.from(outOfRangeSnippets.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([num, snippet]) => ({
            label: `[${num}]`,
            contextSnippet: snippet
        }));

    return {
        style: 'numbered',
        totalBibEntries: references.length,
        citedBibCount,
        missingFromBibliography,
        uncitedInBody
    };
};

const analyzeAuthorYearCitations = (bodyText: string, references: string[]): InTextCrossCheckReport => {
    const cleanBody = bodyText
        .replace(/(\p{Ll})-\s+(\p{Ll})/gu, '$1$2')
        .replace(/\s+/g, ' ');
    const foldedBody = foldText(cleanBody).toLowerCase();

    const bibMeta = references.map((raw, idx) => ({
        index: idx + 1,
        raw,
        ...extractPrimarySurnameAndYear(raw)
    }));

    // 1. Check which bibliography entries are cited in the body text
    const uncitedInBody: UncitedBibItem[] = [];
    let citedBibCount = 0;

    for (const item of bibMeta) {
        if (!item.surname || item.surname.length < 2 || !item.year) {
            // Cannot reliably test malformed entry; avoid false uncited alarm
            citedBibCount++;
            continue;
        }

        // Look for primary surname appearing within 120 chars before the year (handles narrative & parenthetical)
        const escapedSurname = item.surname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const proximityRegex = new RegExp(`\\b${escapedSurname}\\b.{0,120}\\b${item.year}[a-z]?\\b`, 'i');
        if (proximityRegex.test(foldedBody)) {
            citedBibCount++;
        } else {
            uncitedInBody.push({
                index: item.index,
                label: `${item.displaySurname || item.surname} (${item.year})`,
                rawReference: item.raw
            });
        }
    }

    // 2. Detect explicit in-text author-year citations that have no matching entry in the bibliography
    const missingMap = new Map<string, MissingInBibItem>();

    const registerCandidate = (rawSurname: string, year: string, matchIdx: number, matchLen: number) => {
        const normSurname = normalizeToken(rawSurname);
        if (normSurname.length < 3 || NON_AUTHOR_WORDS.has(rawSurname.toLowerCase()) || NON_AUTHOR_WORDS.has(normSurname)) {
            return;
        }

        // Match if ANY bibliography item contains this surname token AND the exact year
        const existsInBib = bibMeta.some(b =>
            b.year === year && (b.surname === normSurname || b.fullFolded.includes(normSurname))
        );
        if (existsInBib) return;

        const key = `${normSurname}:${year}`;
        if (missingMap.has(key)) return;

        // Check if same author exists with a different year in bibliography (helpful hint!)
        const sameAuthorOtherYears = bibMeta
            .filter(b => (b.surname === normSurname || b.fullFolded.startsWith(normSurname)) && b.year)
            .map(b => b.year);
        const uniqueYears = Array.from(new Set(sameAuthorOtherYears));
        const yearHint = uniqueYears.length > 0 ? ` (bibliography has ${uniqueYears.join(', ')})` : '';

        const ctxStart = Math.max(0, matchIdx - 40);
        const ctxEnd = Math.min(cleanBody.length, matchIdx + matchLen + 40);
        missingMap.set(key, {
            label: `${rawSurname} (${year})${yearHint}`,
            contextSnippet: cleanBody.slice(ctxStart, ctxEnd).trim()
        });
    };

    // Pattern A: Narrative citations, e.g. "Smith et al. (2023)", "Smith and Jones (2021a)"
    const narrativeRegex = /\b([A-Z\u00C0-\u024F][\p{L}'’-]{2,24})(?:\s+(?:et\s+al\.?|(?:and|&)\s+[A-Z\u00C0-\u024F][\p{L}'’-]{2,24}))\s*\(((?:19|20)\d{2})[a-z]?(?:,\s*p{1,2}\.?\s*\d+)?\)/gu;
    let m: RegExpExecArray | null;
    while ((m = narrativeRegex.exec(cleanBody)) !== null) {
        registerCandidate(m[1], m[2], m.index, m[0].length);
    }

    // Pattern B: Parenthetical citations, e.g. "(Smith, 2023; Zhang et al., 2024; Doe & Roe, 2022)"
    const parenRegex = /\(([^()]{4,180})\)/g;
    while ((m = parenRegex.exec(cleanBody)) !== null) {
        const inner = m[1];
        if (!/\b(19|20)\d{2}[a-z]?\b/.test(inner)) continue;
        const clauses = inner.split(';');
        for (const clause of clauses) {
            const cleanedClause = clause.replace(/^\s*(?:e\.g\.|i\.e\.|see|cf\.|also),?\s+/i, '').trim();
            const cm = cleanedClause.match(
                /^([A-Z\u00C0-\u024F][\p{L}'’-]{2,24})(?:\s+et\s+al\.?|\s*(?:,|&|\band\b)\s*[A-Z\u00C0-\u024F][\p{L}'’-]{2,24})*,?\s*((?:19|20)\d{2})[a-z]?$/u
            );
            if (cm) {
                registerCandidate(cm[1], cm[2], m.index, m[0].length);
            }
        }
    }

    return {
        style: 'author-year',
        totalBibEntries: references.length,
        citedBibCount,
        missingFromBibliography: Array.from(missingMap.values()).slice(0, 50),
        uncitedInBody
    };
};

export const analyzeInTextCitations = (
    bodyText: string | undefined,
    references: string[]
): InTextCrossCheckReport | null => {
    if (!bodyText || bodyText.trim().length < 80 || references.length === 0) {
        return null;
    }

    const numberedBibCount = references.filter(r => /^\s*[[(]?\d{1,4}[\].)]\s+/.test(r)).length;
    const bracketMatches = bodyText.match(/\[\s*\d{1,3}(?:\s*[-–—,]\s*\d{1,3})*\s*\]/g) || [];

    if (numberedBibCount >= Math.ceil(references.length * 0.6) && bracketMatches.length >= 2) {
        return analyzeNumberedCitations(bodyText, references);
    }

    return analyzeAuthorYearCitations(bodyText, references);
};
