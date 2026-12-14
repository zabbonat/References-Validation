/**
 * Plain-Text Reference Parser
 * Parses common reference formats (APA, Vancouver, Chinese [J]/[M], numbered)
 * into structured metadata for batch validation.
 */

import { cleanTitleForAPISearch, detectDomesticReferenceHeuristics } from '../utils/referenceHeuristics';
import { parsePlainTextRef as parseOtherRef, parseGeneric as parseOtherGeneric } from './LegacyPlainTextParser';

export interface ParsedPlainTextRef {
    raw: string;
    title?: string;
    authors?: string;
    journal?: string;
    year?: string;
    doi?: string;
    refNumber?: number; // e.g., [1], [23]
}

const cleanExtractedDoi = (rawDoi: string): string => {
    let doi = rawDoi.replace(/[.\s,;})\]>"']+$/, '');
    const openParens = (rawDoi.match(/\(/g) || []).length;
    const closeParens = (doi.match(/\)/g) || []).length;
    if (openParens > closeParens && rawDoi.startsWith(doi + ')')) {
        doi += ')';
    }
    return doi;
};

/**
 * Extract DOI from a reference string
 */
const extractDOI = (ref: string): string | undefined => {
    // Match DOI patterns: DOI:10.xxx/yyy, doi={10.xxx/yyy}, or https://doi.org/10.xxx/yyy
    const doiPatterns = [
        /(?:DOI\s*[：:=]\s*[{"]?)(10\.\d{4,9}\/[^\s,;{}[\]<>"']+)/i,
        /(?:https?:\/\/(?:dx\.)?doi\.org\/)(10\.\d{4,9}\/[^\s,;{}[\]<>"']+)/i,
        /\b(10\.\d{4,9}\/[^\s,;{}[\]<>"']+)/
    ];
    for (const pattern of doiPatterns) {
        const match = ref.match(pattern);
        if (match) return cleanExtractedDoi(match[1]);
    }
    return undefined;
};

/**
 * Extract year from a reference string
 */
const extractYear = (ref: string): string | undefined => {
    // Look for 4-digit years (1900-2099)
    const years = ref.match(/\b(19|20)\d{2}\b/g);
    if (years && years.length > 0) {
        // Return the first year found (usually publication year)
        return years[0];
    }
    return undefined;
};

/**
 * Extract reference number like [1], [23], (1), etc.
 */
const extractRefNumber = (ref: string): number | undefined => {
    const match = ref.match(/^\s*[[(\s]*(\d{1,4})[\])\s]*[.\s]/);
    if (match) return parseInt(match[1]);
    return undefined;
};

const NON_ABBR_BOUNDARY_WORDS = new Set([
    'al', 'dr', 'mr', 'mrs', 'ms', 'prof', 'sr', 'jr', 'st',
    'fig', 'figs', 'tab', 'eq', 'sec', 'ch', 'chap', 'vol', 'no', 'nos', 'nr', 'pp', 'ed', 'eds',
    'vs', 'etc', 'approx', 'ca', 'inc', 'ltd', 'corp', 'co', 'rev', 'dept', 'univ'
]);

/**
 * Find sentence boundaries in reference text while skipping common abbreviations
 * (e.g., "U.S.", "e.g.", "et al.", "Fig.") and single-letter initials before another initial.
 */
const findSentenceSplitIndices = (text: string): number[] => {
    const indices: number[] = [];
    const re = /([.?!])\s+/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
        const punct = m[1];
        const punctIdx = m.index;
        const afterIdx = m.index + m[0].length;
        if (punct === '.') {
            const before = text.slice(0, punctIdx);
            const after = text.slice(afterIdx);
            // Multi-dot abbreviations like "U.S.", "U.K.", "e.g.", "i.e.", "Ph.D."
            if (/(?:^|[\s(])[A-Za-z]{1,3}\.[A-Za-z]{1,2}$/.test(before)) continue;
            // Known abbreviations like "et al.", "vs.", "Fig.", "Dr."
            const lastWord = before.match(/([A-Za-z]+)$/)?.[1]?.toLowerCase();
            if (lastWord && NON_ABBR_BOUNDARY_WORDS.has(lastWord)) continue;
            // Single uppercase initial followed by another initial (e.g., "J. A.")
            if (/(?:^|[\s.,(-])[A-Z]$/.test(before) && /^[A-Z]\.(?:[\s,)]|$)/.test(after)) continue;
        }
        indices.push(punctIdx);
    }
    return indices;
};

/**
 * Extract the clean journal, book, or conference proceedings name from the venue
 * segment of a reference. Handles edited-volume chapters ("In: Editor (Ed.), Book Title..."),
 * proceedings ("In Proceedings of..."), commas/numbers in venue names, and trailing metadata.
 */
export const extractVenueName = (rawVenue: string): string | undefined => {
    if (!rawVenue) return undefined;
    let venue = rawVenue
        .replace(/^\/\/\s*/, '')
        .replace(/\[(in\s+)?chinese\]|\((in\s+)?chinese\)/gi, '')
        .replace(/\s*[.,]?\s*(?:https?:\/\/\S+|doi\s*[：:]\s*\S+)\s*$/i, '')
        .trim();

    if (!venue) return undefined;

    // Strip leading "In:" / "In " for book chapters and conference proceedings
    const hadInPrefix = /^(?:in\s*:\s*|In\s+)/.test(venue);
    if (hadInPrefix) {
        venue = venue.replace(/^(?:in\s*:\s*|In\s+)/i, '').trim();
    }

    // Strip editor list before book title, e.g. "Meig, H.A. (Ed.), Book Title..."
    const editorPrefix = /^[^()]*?\(\s*(?:eds?\.?|editors?\.?|hrsg\.?|dir\.?|coord\.?|a\s+cura\s+di)\s*\)[,:\s]*/i;
    const hadEditorPrefix = editorPrefix.test(venue);
    if (hadEditorPrefix) {
        venue = venue.replace(editorPrefix, '').trim();
    } else if (hadInPrefix && /^edited\s+by\s+/i.test(venue)) {
        venue = venue.replace(/^edited\s+by\s+[^,.:]+[,:\s]+/i, '').trim();
    }

    // Strip trailing bibliographic metadata without cutting valid commas/digits inside venue names
    venue = venue
        .replace(/\s*\(\s*(?:pp?\.?|vol\.?|no\.?|ed\.?|\d+(?:st|nd|rd|th)?\s+ed\.?)\b[^)]*\).*$/i, '')
        .replace(/\s*\(\s*[^():]{2,45}:\s*[^()]{2,70}\s*\).*$/, '')
        .replace(/\s*\(\s*(?:19|20)\d{2}[a-z]?\s*\)(?:\s*[,.;:].*)?$/, '')
        .replace(/,\s*(?:vol\.?|volume|no\.?|nr\.?|issue|iss\.?|pp?\.?|pages?|art\.?|ch\.?|chap\.?|sec\.?|ed\.?|edition)\b.*$/i, '')
        .replace(/,\s*\d{1,5}\s*(?:\(\s*[\w\-–]+\s*\)|[,:\-–.;/]|$).*$/, '')
        .replace(/\s+\d{1,4}\s*\(\s*[\w\-–]+\s*\)(?:[\s,:;].*)?$/, '')
        .replace(/\s+\d{1,4}\s*[,:]\s*\d{1,5}(?:\s*[-–.]\s*\d{1,5})?.*$/, '')
        .replace(/\s+(?:vol\.?|volume|no\.?|issue)\s*\d+.*$/i, '')
        .replace(/\s+pp?\.\s*\d+.*$/i, '')
        .replace(/\.\s+(?:(?:19|20)\d{2}[a-z]?\b|\d{1,4}\s*[;(,:]|(?:vol\.?|no\.?|pp?\.?|ed\.?)\b).*$/i, '')
        .replace(/\s+(?:19|20)\d{2}[a-z]?\s*[;:].*$/, '')
        .replace(/\s*;.*$/, '');

    // For edited volumes / chapters, strip trailing ". Place: Publisher" or ". Publisher" sentence
    if (hadInPrefix || hadEditorPrefix) {
        venue = venue
            .replace(/\.\s+[^.]{2,40}:\s+[^.]{2,70}\.?$/, '')
            .replace(/\.\s+[^.]*\b(?:press|springer|elsevier|wiley|routledge|sage|palgrave|macmillan|kluwer|curran|associates|publishing|publishers|verlag|editions?)\b.*$/i, '');
    }

    venue = venue.replace(/^[:;,.\s]+|[:;,.\s]+$/g, '').trim();
    return venue.length > 0 ? venue : undefined;
};

/**
 * Parse a Chinese-style reference with [J], [M], [C], [D], [R], [S], [P], [N], [EB/OL] markers
 * Formats supported:
 *  - [N] Authors. Title [J]. Journal, Year, Vol(Issue): Pages. DOI:...
 *  - Authors (Year). Title [J]. Journal, Vol(Issue), Pages. [in Chinese]
 */
const parseChineseStyle = (ref: string): ParsedPlainTextRef | null => {
    // Detect Chinese-style GB/T 7714 markers
    const gbtRegex = /\[\s*(?:J|M|D|C|R|S|P|N|Z|EB\/OL)\s*\]/i;
    if (!gbtRegex.test(ref)) return null;

    const result: ParsedPlainTextRef = { raw: ref };
    result.refNumber = extractRefNumber(ref);
    result.doi = extractDOI(ref);
    result.year = extractYear(ref);

    // Remove ref number prefix
    const cleaned = ref.replace(/^\s*[[(\s]*\d{1,4}[\])\s]*[.\s]?/, '').trim();

    // Split on the type marker [J], [M], [EB/OL], etc.
    const markerMatch = cleaned.match(/^(.*?)\[\s*(J|M|D|C|R|S|P|N|Z|EB\/OL)\s*\]/i);
    if (markerMatch) {
        const beforeMarker = markerMatch[1].trim();
        const docType = markerMatch[2].toUpperCase();
        const afterMarker = cleaned.substring(markerMatch[0].length).trim();

        // Check if beforeMarker has an APA-like "(Year)." separator, e.g. "Zhang, L., & Wang, Y. (2023). Title"
        const apaYearSplit = beforeMarker.match(/^(.+?)\s*\((\d{4}[a-z]?)\)\.?\s+(.+?)\.?\s*$/);
        if (apaYearSplit) {
            result.authors = apaYearSplit[1].trim().replace(/\.$/, '');
            result.year = apaYearSplit[2].slice(0, 4);
            result.title = cleanTitleForAPISearch(apaYearSplit[3]);
        } else {
            // Standard GB/T 7714: "Authors. Title" — split on the LAST period before the marker
            // Greedy (.+) before `\.\s+` ensures we don't split prematurely on author initials like "Zhang, L."
            const authorTitleSplit = beforeMarker.replace(/\.$/, '').match(/^(.+)\.\s*([^.]+)$/);
            if (authorTitleSplit) {
                result.authors = authorTitleSplit[1].trim().replace(/\.$/, '');
                result.title = cleanTitleForAPISearch(authorTitleSplit[2]);
            } else {
                // Fallback: entire before-marker text is the title
                result.title = cleanTitleForAPISearch(beforeMarker);
            }
        }

        // After marker: ". Journal, Year, Vol(Issue): Pages" or "//Proceedings..."
        // Standalone [M] monographs without "//" list "City: Publisher", not a journal
        if (afterMarker && (docType !== 'M' || afterMarker.includes('//'))) {
            const cleanAfter = afterMarker
                .replace(/\[(in\s+)?chinese\]|\((in\s+)?chinese\)/gi, '')
                .replace(/^[.\s]+/, '')
                .trim();
            result.journal = extractVenueName(cleanAfter);
        }
    }

    // Clean up title — remove trailing dots and markers
    if (result.title) {
        result.title = cleanTitleForAPISearch(result.title);
    }

    return result;
};

/**
 * Parse an APA / Harvard author-year reference
 * Formats:
 *  - Authors (Year). Title. Journal, Vol(Issue), Pages. DOI
 *  - Authors (Year). Chapter Title. In: Editor (Ed.), Book Title (Place: Publisher), pp. X-Y.
 */
const parseAPAStyle = (ref: string): ParsedPlainTextRef | null => {
    const result: ParsedPlainTextRef = { raw: ref };
    result.refNumber = extractRefNumber(ref);
    result.doi = extractDOI(ref);
    result.year = extractYear(ref);

    // Remove ref number prefix and trailing language tags like [in Chinese]
    const cleaned = ref
        .replace(/^\s*[[(\s]*\d{1,4}[\])\s]*[.\s]?/, '')
        .replace(/\[(in\s+)?chinese\]|\((in\s+)?chinese\)/gi, '')
        .trim();

    // Match Authors (YYYY) or Authors (YYYYa) with optional dot after closing paren
    const yearMatch = cleaned.match(/^(.+?)\s*\((\d{4}[a-z]?)\)(\.)?\s+(.+)$/i);
    if (!yearMatch) return null;

    const rawAuthors = yearMatch[1].trim();
    const hasDotAfterYear = Boolean(yearMatch[3]);
    // Guard against matching a parenthetical year inside a title when there is no dot after ")"
    if (!hasDotAfterYear && rawAuthors.length > 150) return null;

    result.authors = rawAuthors.replace(/\.$/, '');
    result.year = yearMatch[2].slice(0, 4);

    const body = yearMatch[4]
        .replace(/\s*[.,]?\s*(?:https?:\/\/\S+|doi\s*[：:]\s*\S+)\s*$/i, '')
        .trim();

    // Prefer splitting right before "In:" / "In ..." for book chapters & proceedings
    const inChapterMatch = body.match(/^(.+?[.?!])\s+((?:in\s*:\s*|In\s+(?:[A-Z]|the\b|proceedings\b)).+)$/);
    if (inChapterMatch) {
        result.title = cleanTitleForAPISearch(inChapterMatch[1]);
        result.journal = extractVenueName(inChapterMatch[2]);
        return result;
    }

    // Split title from venue at the first non-abbreviation sentence boundary ([.?!] + space)
    const boundaries = findSentenceSplitIndices(body);
    let splitIdx = boundaries[0];

    // If every boundary looked like an abbreviation (e.g. title ending in "U.S."),
    // fall back to the first boundary followed by an uppercase venue or the last boundary
    if (splitIdx === undefined) {
        const allPunct: number[] = [];
        const fallbackRe = /([.?!])\s+/g;
        let m: RegExpExecArray | null;
        while ((m = fallbackRe.exec(body)) !== null) {
            allPunct.push(m.index);
        }
        if (allPunct.length > 0) {
            splitIdx = allPunct.find(idx => !/^[a-z]/.test(body.slice(idx + 1).trimStart())) ?? allPunct[allPunct.length - 1];
        }
    }

    if (splitIdx !== undefined) {
        // Preserve '?' / '!' at the end of a question/exclamation title; strip '.'
        const rawTitle = body.slice(0, splitIdx + 1).replace(/\.$/, '');
        const venuePart = body.slice(splitIdx + 1).trim();
        result.title = cleanTitleForAPISearch(rawTitle);
        result.journal = extractVenueName(venuePart);
        return result;
    }

    // No sentence boundary after title (e.g. title-only APA citation)
    result.title = cleanTitleForAPISearch(body);
    return result;
};

/**
 * Parse a Vancouver/numbered style reference
 * Format: N. Authors. Title. Journal. Year;Vol(Issue):Pages.
 */
export const parseVancouverStyle = (ref: string): ParsedPlainTextRef | null => {
    const result: ParsedPlainTextRef = { raw: ref };
    result.refNumber = extractRefNumber(ref);
    result.doi = extractDOI(ref);
    result.year = extractYear(ref);

    // Vancouver style usually starts with a number. If there's no number prefix,
    // don't try to parse it as Vancouver (prevents false positives on plain text)
    if (!/^\s*[[(\s]*\d{1,4}[\])\s]*[.\s]/.test(ref)) {
        return null;
    }

    // Remove ref number prefix
    const cleaned = ref.replace(/^\s*[[(\s]*\d{1,4}[\])\s]*[.\s]?/, '').trim();

    // Handle numbered Author-Year without parens: "Authors. 1993. Title. Venue..."
    const yearSplit = cleaned.match(/^(.+?)\.\s+(\d{4}[a-z]?)\.\s+(.+)$/i);
    if (yearSplit) {
        result.authors = yearSplit[1].trim();
        result.year = yearSplit[2].slice(0, 4);
        const rest = yearSplit[3].trim();
        const inChapter = rest.match(/^(.+?[.?!])\s+((?:in\s*:\s*|In\s+(?:[A-Z]|the\b|proceedings\b)).+)$/);
        if (inChapter) {
            result.title = cleanTitleForAPISearch(inChapter[1]);
            result.journal = extractVenueName(inChapter[2]);
            return result;
        }
        const splits = findSentenceSplitIndices(rest);
        if (splits.length > 0) {
            result.title = cleanTitleForAPISearch(rest.slice(0, splits[0] + 1).replace(/\.$/, ''));
            result.journal = extractVenueName(rest.slice(splits[0] + 1).trim());
        } else {
            result.title = cleanTitleForAPISearch(rest);
        }
        return result;
    }

    // Split on sentence boundaries while keeping abbreviated segments (e.g. "J. Am. Chem. Soc.") intact
    const splitPoints = findSentenceSplitIndices(cleaned);
    if (splitPoints.length >= 2) {
        const firstSplit = splitPoints[0];
        const secondSplit = splitPoints[1];
        const authors = cleaned.slice(0, firstSplit).trim();
        const title = cleaned.slice(firstSplit + 1, secondSplit + 1).replace(/\.$/, '').trim();
        const venueRest = cleaned.slice(secondSplit + 1).trim();

        if (authors.length > 2 && title.length > 3) {
            result.authors = authors;
            result.title = cleanTitleForAPISearch(title);
            result.journal = extractVenueName(venueRest);
            return result;
        }
    }

    return null;
};

/**
 * Generic fallback parser — tries to extract at least title and year
 */
const parseGenericDomestic = (ref: string): ParsedPlainTextRef => {
    const result: ParsedPlainTextRef = { raw: ref };
    result.refNumber = extractRefNumber(ref);
    result.doi = extractDOI(ref);
    result.year = extractYear(ref);

    // Remove ref number prefix, DOI, URLs, years in parentheses, and language tags
    const cleaned = ref
        .replace(/^\s*[[(\s]*\d{1,4}[\])\s]*[.\s]?/, '')
        .replace(/(?:DOI\s*[：:]\s*)10\.\d{4,9}\/[^\s,;]+/gi, '')
        .replace(/https?:\/\/[^\s,]+/gi, '')
        .replace(/\[(in\s+)?chinese\]|\((in\s+)?chinese\)/gi, '')
        .replace(/\(?\b(19|20)\d{2}[a-z]?\b\)?/g, '')
        .replace(/\(\s*\)/g, '')
        .trim();

    // Split on sentence boundaries without breaking abbreviations like "U.S." or "J. Am. Chem."
    const splitPoints = findSentenceSplitIndices(cleaned);
    const segments: string[] = [];
    let prev = 0;
    for (const pt of splitPoints) {
        const seg = cleaned.slice(prev, pt + 1).trim().replace(/\.$/, '').trim();
        if (seg.length > 5) segments.push(seg);
        prev = pt + 1;
    }
    const tailSeg = cleaned.slice(prev).trim().replace(/\.$/, '').trim();
    if (tailSeg.length > 5) segments.push(tailSeg);

    if (segments.length >= 2) {
        // Heuristics to distinguish title from authors:
        // - Authors have: "and" connecting names, comma-separated capitalized names
        // - Journal/venue has: known keywords (journal, proceedings, advances, etc.)
        // - Title: typically the segment with most lowercase content words
        const authorPattern = /\b(and)\b.*(?:,|\band\b)/i;
        const venueKeywords = /\b(journal|proceedings|conference|transactions|advances|letters|review|annals|bulletin|workshop|symposium|arxiv|ieee|acm|springer|nature|science)\b/i;

        let bestTitleIdx = 0;
        let bestTitleScore = -1;

        for (let i = 0; i < segments.length; i++) {
            const seg = segments[i];
            const words = seg.split(/\s+/);
            const lowercaseWords = words.filter(w => w.length > 2 && w[0] === w[0].toLowerCase()).length;
            const ratio = words.length > 0 ? lowercaseWords / words.length : 0;
            let score = seg.length * (0.5 + ratio);

            // Penalize author-like segments
            if (authorPattern.test(seg)) score *= 0.05;
            // Penalize venue-like segments
            if (venueKeywords.test(seg)) score *= 0.05;

            if (score > bestTitleScore) {
                bestTitleScore = score;
                bestTitleIdx = i;
            }
        }

        result.title = cleanTitleForAPISearch(segments[bestTitleIdx]);

        // Find authors: the segment that looks most like an author list
        let authorsIdx = -1;
        for (let i = 0; i < segments.length; i++) {
            if (i === bestTitleIdx) continue;
            if (authorPattern.test(segments[i]) || /^[A-Z{][A-Za-z\\"{}\-]+,/.test(segments[i]) || (i === 0 && segments.length >= 3 && bestTitleIdx === 1)) {
                result.authors = segments[i];
                authorsIdx = i;
                break;
            }
        }

        // Find journal: segment after authors/title matching venue keywords or In:/editor marker
        for (let i = 0; i < segments.length; i++) {
            if (i === bestTitleIdx || i === authorsIdx) continue;
            if (venueKeywords.test(segments[i]) || /^(?:in\s*:\s*|In\s+)/.test(segments[i])) {
                result.journal = extractVenueName(segments[i]);
                break;
            }
        }
    } else if (segments.length === 1) {
        result.title = cleanTitleForAPISearch(segments[0]);
    }

    return result;
};

/**
 * Parse a single plain-text reference, trying multiple format parsers
 */
const parsePlainTextRefDomestic = (ref: string): ParsedPlainTextRef => {
    // Try parsers in order of specificity
    return parseChineseStyle(ref)
        || parseAPAStyle(ref)
        || parseVancouverStyle(ref)
        || parseGenericDomestic(ref);
};

// References the Chinese-reference checks recognise keep the parser above,
// written together with those checks. The others use the parser of the
// evaluated version: the sentence splitter above also cuts at "?" and "!", so
// "How Chronic Is Polypharmacy in Old Age? A Longitudinal Study" lost its
// subtitle, and a venue could be read as the title of a reference.
const isDomestic = (ref: string): boolean =>
    detectDomesticReferenceHeuristics(ref).isSuspectedChineseOrDomestic;

export const parsePlainTextRef = (ref: string): ParsedPlainTextRef =>
    isDomestic(ref) ? parsePlainTextRefDomestic(ref) : parseOtherRef(ref);

export const parseGeneric = (ref: string): ParsedPlainTextRef =>
    isDomestic(ref) ? parseGenericDomestic(ref) : parseOtherGeneric(ref);

/**
 * Parse multiple plain-text references (one per line)
 * Returns parsed refs with detected metadata
 */
export const parsePlainTextRefs = (text: string): ParsedPlainTextRef[] => {
    return text
        .split('\n')
        .map(line => line.trim())
        .filter(line => line.length > 10) // Skip empty/short lines
        .map(parsePlainTextRef);
};

/**
 * Helper returning raw reference strings (used by batch scripts)
 */
export const parseReferences = (text: string): string[] => {
    return parsePlainTextRefs(text).map(r => r.raw);
};

/**
 * Detect duplicate references in a batch
 * Returns an array of duplicate groups: [[idx1, idx2], [idx3, idx4]]
 */
export const detectDuplicates = (refs: ParsedPlainTextRef[]): Map<number, number[]> => {
    const duplicates = new Map<number, number[]>();
    
    const normalize = (s: string) => s.toLowerCase().replace(/[^\w\s]/g, '').replace(/\s+/g, ' ').trim();

    for (let i = 0; i < refs.length; i++) {
        const titleI = normalize(refs[i].title || refs[i].raw);
        
        for (let j = i + 1; j < refs.length; j++) {
            const titleJ = normalize(refs[j].title || refs[j].raw);
            
            // Check near-exact similarity
            if (titleI === titleJ || 
                (titleI.length > 20 && titleJ.length > 20 && 
                 (titleI.includes(titleJ) || titleJ.includes(titleI)))) {
                
                if (!duplicates.has(i)) {
                    duplicates.set(i, []);
                }
                duplicates.get(i)!.push(j);
            }
        }
    }

    return duplicates;
};
