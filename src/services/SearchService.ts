import { searchSemanticScholarWithStatus, formatSemanticScholarAPA, generateSemanticScholarBibTeX, formatSemanticScholarMLA, formatSemanticScholarISO690 } from './SemanticScholarService';
import { searchOpenAlexWithStatus, formatOpenAlexAPA, generateOpenAlexBibTeX, formatOpenAlexMLA, formatOpenAlexISO690, matchOpenAlexAuthors, computeOpenAlexTitleSimilarity, getPoliteMailto } from './OpenAlexService';
import { searchArxivWithStatus, resolveArxivById, formatArxivAPA, formatArxivMLA, formatArxivISO690, generateArxivBibTeX } from './ArxivService';
import { searchDblpWithStatus, formatDblpAPA, formatDblpMLA, formatDblpISO690, generateDblpBibTeX } from './DblpService';
import { searchOpenReviewWithStatus, formatOpenReviewAPA, formatOpenReviewMLA, formatOpenReviewISO690, generateOpenReviewBibTeX } from './OpenReviewService';
import { searchPubMedWithStatus, extractPmid, resolvePubMedByPmid, formatPubMedAPA, formatPubMedMLA, formatPubMedISO690, generatePubMedBibTeX } from './PubMedService';
import { searchBookWithStatus, extractIsbn, resolveBookByIsbn, formatBookAPA, formatBookMLA, formatBookISO690, generateBookBibTeX } from './BookService';
import { detectPublishedVersionUpgrade, type PublishedVersionUpgrade } from './PreprintUpgradeService';
import { buildResultCacheKey, getCachedCheckResult, setCachedCheckResult } from './ResultCacheService';
import {
    SOURCE_ORDER,
    areAllQueriedSourcesUnavailable,
    formatUnavailableSourceLabel,
    formatUnavailableSourcesSummary,
    getUnavailableSourceNames,
    getUnavailableSources,
    isSourceUnavailable,
    type ServiceSearchOutcome,
    type SourceName,
    type SourceOutcome,
    type SourceQueryStatus,
    type SourceStatusMap
} from './SourceStatus';
import { isPredatory } from './PredatoryService';
import { detectDomesticReferenceHeuristics, cleanTitleForAPISearch, type DomesticSourceFlags } from '../utils/referenceHeuristics';
import { parsePlainTextRef } from './PlainTextParser';

export {
    SOURCE_ORDER,
    areAllQueriedSourcesUnavailable,
    formatUnavailableSourceLabel,
    formatUnavailableSourcesSummary,
    getUnavailableSourceNames,
    getUnavailableSources,
    isSourceUnavailable,
    type SourceName,
    type SourceOutcome,
    type SourceQueryStatus,
    type SourceStatusMap
};

export type ValidationResolutionState =
    | 'VERIFIED_CROSSREF'
    | 'VERIFIED_OPENALEX'
    | 'VERIFIED_OTHER_FALLBACK'
    | 'WARNING_DOMESTIC_TRANSLATED'
    | 'SOURCE_UNAVAILABLE'
    | 'UNVERIFIED_HIGH_RISK';

export const DOMESTIC_TRANSLATED_TOOLTIP =
    'Non-DOI / Domestic Database Reference (e.g., CNKI/Wanfang): Translated title or GB/T 7714 format detected. Cannot be verified on international registries; requires manual check of original language source.';

export const SOURCE_UNAVAILABLE_TOOLTIP =
    'One or more bibliographic APIs were unavailable or rate-limited during verification. Retry later before treating an unverified result as non-existent.';
import { foldText, dropSpacingAccents } from './TextNormalize';
import {
    titleSurplus, segmentBeforeTitle, authorAgreement, yearGap, citedYears,
    classifyEntry, hasWebLink, metadataAgreement, checkRepository,
} from './CitationChecks';

export interface CheckResult {
    exists: boolean;
    title?: string;
    authors?: string;
    year?: string;
    journal?: string;
    url?: string;
    doi?: string;
    score?: number; // CrossRef score
    retracted?: boolean; // Whether the paper has been retracted
    expressionOfConcern?: boolean; // Whether an Expression of Concern notice exists (PubMed)
    hasErratum?: boolean; // Whether a Published Erratum / Correction notice exists (PubMed)
    editorialNotices?: string[]; // Detailed PubMed / registry editorial notices
    predatory?: boolean; // Whether the paper is from a predatory journal
    publishedVersion?: PublishedVersionUpgrade; // Peer-reviewed journal/conference version if input was a preprint
    fromCache?: boolean; // Served from 24h local browser verification cache

    // Formatted Output
    apa?: string;
    mla?: string;
    iso690?: string;
    bibtex?: string;
    correctedApa?: string; // APA from fallback source if issues found
    correctedMla?: string;
    correctedIso690?: string;
    correctedBibtex?: string; // BibTeX from fallback source

    // Validations
    matchConfidence: number; // 0-100
    titleMatchScore: number;
    authorMatchScore: number;
    journalMatchScore: number;
    issues: string[]; // e.g., "Authors Mismatch"

    // Enrichment
    citations?: number;

    source: 'CrossRef' | 'SemanticScholar' | 'OpenAlex' | 'Arxiv' | 'OpenReview' | 'PubMed' | 'OpenLibrary' | 'DBLP' | 'DataCite' | 'Web' | 'NotFound';
    fallbackSource?: 'SemanticScholar' | 'OpenAlex' | 'Arxiv' | 'OpenReview' | 'PubMed' | 'OpenLibrary' | 'DBLP'; // Source of correction

    // Per-source API availability tracking (distinguishes "not found" from "source unavailable")
    sourceStatuses?: SourceStatusMap;
    unavailableSources?: SourceName[];

    // Domestic / Chinese Heuristic Flags & Granular Resolution State
    domesticFlags?: DomesticSourceFlags;
    resolutionState?: ValidationResolutionState;
    resolutionTooltip?: string;

    // Full author names of the selected record, used by the agreement checks
    authorList?: string[];
    // Why a reference was not verified, when the reason is not "not found":
    //   merged_entries   several references run together by the PDF segmenter
    //   not_a_reference  body text, a formula or a table
    //   web_resource     a web page, which bibliographic databases do not index
    // or how it was verified, when not by title:
    //   metadata_match   first author, volume, page and year (no title given)
    //   repository       a software or data repository that exists at the cited URL
    reason?: 'merged_entries' | 'not_a_reference' | 'web_resource' | 'metadata_match' | 'repository';
}

// Rate limiting delay between batch requests (ms)
// Semantic Scholar: 100 req / 5 min = ~3 sec between requests to be safe
export const BATCH_REQUEST_DELAY = 1200;

// ===== PREPRINT VENUE DETECTION =====
const PREPRINT_VENUES = [
    'arxiv', 'biorxiv', 'medrxiv', 'chemrxiv', 'ssrn', 'preprints',
    'research square', 'osf preprints', 'techrxiv', 'eartharxiv',
    'engrxiv', 'socarxiv', 'psyarxiv', 'edarxiv', 'hal', 'repec',
    'nber working paper', 'working paper'
];

const isPreprint = (venue: string): boolean => {
    if (!venue) return false;
    const lower = venue.toLowerCase();
    return PREPRINT_VENUES.some(p => lower.includes(p));
};

/**
 * Clean a query string by removing LaTeX/BibTeX artifacts ({}, \textbf, etc.)
 * so that API queries work correctly
 */
const cleanQuery = (text: string): string => {
    return text
        .replace(/[{}]/g, '')                              // Remove curly braces: {Matthew} → Matthew
        .replace(/\\textbf|\\textit|\\emph|\\textrm/g, '') // Remove LaTeX formatting commands
        .replace(/\\&/g, '&')                              // LaTeX escaped ampersand
        .replace(/~/g, ' ')                                // LaTeX non-breaking space
        .replace(/\s{2,}/g, ' ')                           // Collapse multiple spaces
        .trim();
};

/**
 * Extract the likely title from a full plain-text reference string.
 * Strips author initials (e.g., "PC", "MS"), page numbers, volume/issue,
 * years, and other metadata that confuses API search.
 * 
 * Example:
 *   "Produção e uso setorial de tecnologia no Brasil PC Morceiro, MS Tessarin, JJM Guilhoto Economia Aplicada 26 (4), 517-55"
 *   → "Produção e uso setorial de tecnologia no Brasil"
 */
const extractLikelyTitle = (rawRef: string): string | null => {
    let ref = rawRef.trim();
    if (!ref || ref.length < 10) return null;

    // Strip GB/T 7714 markers ([J], [M], [EB/OL], etc.) and explicit language tags ([in Chinese])
    ref = ref
        .replace(/\[\s*(?:J|M|D|C|R|S|P|N|Z|EB\/OL)\s*\]/gi, '')
        .replace(/\[(in\s+)?chinese\]|\((in\s+)?chinese\)/gi, '');

    // Remove page numbers: "517-55", "pp. 123-456", "p. 45"
    ref = ref.replace(/\b[Pp]{1,2}\.?\s*\d+[-–]\d+/g, '');
    ref = ref.replace(/\b\d{1,5}\s*[-–]\s*\d{1,5}\b/g, '');

    // Remove volume/issue: "26 (4)", "Vol. 12", "Issue 3", "vol 8, no. 2"
    ref = ref.replace(/\b[Vv]ol\.?\s*\d+/g, '');
    ref = ref.replace(/\b[Nn]o\.?\s*\d+/g, '');
    ref = ref.replace(/\b[Ii]ssue\s*\d+/g, '');
    ref = ref.replace(/\b\d{1,4}\s*\(\d{1,4}\)/g, '');

    // Remove years: "(2022)", "2022", but only 4-digit years
    ref = ref.replace(/\(?\b(19|20)\d{2}\b\)?/g, '');

    // Remove DOI patterns
    ref = ref.replace(/https?:\/\/doi\.org\/[^\s,]+/gi, '');
    ref = ref.replace(/\bdoi:\s*[^\s,]+/gi, '');

    // Remove standalone author initials (1-3 uppercase letters before a capitalized name)
    // e.g., "PC Morceiro" → remove "PC", "JJM Guilhoto" → remove "JJM"
    // This pattern: 1-3 uppercase letters followed by a space and a capitalized word
    ref = ref.replace(/\b[A-Z]{1,4}\s+(?=[A-Z][a-zà-ö])/g, '');

    // Remove common trailing metadata words often found after the title
    // Pattern: after removing initials, author last names are capitalized words
    // We try to detect the boundary by looking for sequences of:
    //   Capitalized-Word, Capitalized-Word (likely authors or journal)
    // Strategy: split on sentence boundaries (period/comma/semicolon followed by space)
    // and take the segment that looks most like a title
    const segments = ref.split(/[,;]|(?<=\.)\s+(?=[A-Z])/)
        .map(s => s.trim().replace(/^[.]+|[.]+$/g, '').trim())
        .filter(s => s.length > 5);

    if (segments.length > 1) {
        // Known journal/venue keywords — penalize segments containing these
        const venueKeywords = /\b(journal|proceedings|conference|transactions|advances|letters|review|annals|bulletin|workshop|symposium|arxiv)\b/i;
        // Author-like patterns: "and" connecting names, or comma-separated capitalized words
        const authorPattern = /\b(and)\b.*\b(and)\b|\b[A-Z][a-z]+\s+and\s+[A-Z][a-z]+/;

        const scored = segments.map(seg => {
            const words = seg.split(/\s+/);
            // Count how many words are lowercase (title-like) vs ALL CAPS / Capitalized (author-like)
            const lowercaseWords = words.filter(w => w.length > 2 && w[0] === w[0].toLowerCase()).length;
            const ratio = words.length > 0 ? lowercaseWords / words.length : 0;
            let score = seg.length * (0.5 + ratio);

            // Penalize segments that look like journal/venue names
            if (venueKeywords.test(seg)) score *= 0.3;
            // Penalize segments that look like author lists
            if (authorPattern.test(seg)) score *= 0.3;

            return { seg, score };
        });
        scored.sort((a, b) => b.score - a.score);
        ref = scored[0].seg;
    }

    // Final cleanup
    ref = cleanTitleForAPISearch(
        ref
            .replace(/\s{2,}/g, ' ')
            .replace(/^[,;.\s]+|[,;.\s]+$/g, '')
            .trim()
    );

    // Only return if we got something meaningful (at least 10 chars and different from input)
    if (ref.length >= 10 && ref.length < rawRef.length * 0.95) {
        return ref;
    }
    return null;
};

// ===== MINIMUM TITLE SIMILARITY TO ACCEPT A RESULT =====
// Below this threshold, the result is treated as "Not Found" rather than showing a different paper
const MIN_TITLE_SIMILARITY = 70; // Minimum title similarity to consider a match
const OPENALEX_FALLBACK_THRESHOLD = 65; // 0.65 acceptance threshold for OpenAlex fallback when authors match

export const normalize = (str: string): string => foldText(str);
const squashSpaces = (s: string): string => s.replace(/\s+/g, '');

// Crossref stores many subtitles separately from the title
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const crossrefTitle = (item: any): string => {
    const t: string = item.title?.[0] || '';
    const sub: string = item.subtitle?.[0] || '';
    return sub && !foldText(t).includes(foldText(sub)) ? `${t}: ${sub}` : t;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const crossrefAuthors = (item: any): string[] =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (item.author || []).map((a: any) => [a.given, a.family].filter(Boolean).join(' ') || a.name || '').filter(Boolean);

// "et al." and the APA 7 ellipsis both mark a truncated author list
const TRUNCATED_AUTHORS = /\bet\s*al\b|\band\s+others\b|\u2026|\.\.\./i;

// Levenshtein distance for string similarity
const levenshteinDistance = (a: string, b: string): number => {
    const matrix = [];
    for (let i = 0; i <= b.length; i++) {
        matrix[i] = [i];
    }
    for (let j = 0; j <= a.length; j++) {
        matrix[0][j] = j;
    }
    for (let i = 1; i <= b.length; i++) {
        for (let j = 1; j <= a.length; j++) {
            if (b.charAt(i - 1) === a.charAt(j - 1)) {
                matrix[i][j] = matrix[i - 1][j - 1];
            } else {
                matrix[i][j] = Math.min(
                    matrix[i - 1][j - 1] + 1,
                    Math.min(matrix[i][j - 1] + 1, matrix[i - 1][j] + 1)
                );
            }
        }
    }
    return matrix[b.length][a.length];
};

/**
 * Word-overlap (Jaccard) similarity — robust to word reordering.
 * "Produção e uso setorial de tecnologia no Brasil"
 * vs "Produção e uso de tecnologia setorial no Brasil"
 * → ~100% instead of ~75% with Levenshtein
 */
const wordOverlapSimilarity = (str1: string, str2: string): number => {
    const words1 = foldText(str1).split(/\s+/).filter(w => w.length > 0);
    const words2 = foldText(str2).split(/\s+/).filter(w => w.length > 0);
    if (words1.length === 0 || words2.length === 0) return 0;

    const set1 = new Set(words1);
    const set2 = new Set(words2);

    let intersection = 0;
    for (const word of set1) {
        if (set2.has(word)) intersection++;
    }

    const union = new Set([...set1, ...set2]).size;
    if (union === 0) return 0;

    return Math.round((intersection / union) * 100);
};

const calculateSimilarity = (str1: string, str2: string): number => {
    if (!str1 || !str2) return 0;
    const clean1 = normalize(str1);
    const clean2 = normalize(str2);
    if (clean1 === clean2) return 100;

    // Levenshtein-based similarity (character-level, penalizes word reordering)
    const distance = levenshteinDistance(clean1, clean2);
    const maxLength = Math.max(clean1.length, clean2.length);
    const levenSim = maxLength === 0 ? 0 : Math.max(0, Math.round((1 - distance / maxLength) * 100));

    // Word-overlap similarity (word-level, robust to word reordering)
    const wordSim = wordOverlapSimilarity(str1, str2);

    // Use the best of both — handles both character typos AND word reordering
    return Math.max(levenSim, wordSim);
};

const VENUE_STOP_WORDS = new Set([
    'of', 'the', 'and', 'in', 'on', 'for', 'to', 'a', 'an', 'at', 'by', 'with',
    'de', 'la', 'le', 'les', 'des', 'du', 'et', 'und', 'der', 'die', 'das', 'fur', 'di', 'del', 'della', 'e'
]);

const VENUE_ABBR_EXPANSIONS: Record<string, string> = {
    natl: 'national',
    intl: 'international',
    mgmt: 'management',
    mfg: 'manufacturing',
    dept: 'department',
    assn: 'association',
    jpn: 'japanese',
    jrnl: 'journal',
    govt: 'government',
    engl: 'english',
    bldg: 'building',
};

const BOOK_LIKE_CROSSREF_TYPES = new Set([
    'book', 'monograph', 'edited-book', 'reference-book', 'dissertation', 'report'
]);

const TRAILING_PUBLISHER_RE = /(?:,|\.\s+|\s*\()\s*(?:springer(?:\s+international\s+publishing|\s+nature|\s+verlag)?|elsevier(?:\s+bv)?|wiley(?:-blackwell)?|routledge|sage(?:\s+publications)?|cambridge\s+university\s+press|oxford\s+university\s+press|harvard\s+university\s+press|princeton\s+university\s+press|edward\s+elgar(?:\s+publishing)?|mcgraw[-\s]hill|pearson|academic\s+press|lexington\s+books?|university\s+press|palgrave(?:\s+macmillan)?|macmillan|taylor\s*(?:&|and)\s*francis|curran\s+associates|kluwer|ieee|acm)\b.*$/i;

const foldVenueText = (s: string): string =>
    (s || '')
        .normalize('NFKD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, '')
        .replace(/\s+/g, ' ')
        .trim();

const cleanExpectedVenue = (raw: string, stripTrailingPublisher: boolean): string => {
    let cleaned = raw
        .replace(/^\/\/\s*/, '')
        .replace(/^(?:in\s*:\s*|In\s+)/i, '')
        .replace(/^[^()]*?\(\s*(?:eds?\.?|editors?\.?|hrsg\.?|dir\.?|coord\.?|a\s+cura\s+di)\s*\)[,:\s]*/i, '')
        .replace(/\s*\(\s*(?:pp?\.?|vol\.?|no\.?|ed\.?|\d+(?:st|nd|rd|th)?\s+ed\.?)\b[^)]*\).*$/i, '')
        .replace(/\s*\(\s*[^():]{2,45}:\s*[^()]{2,70}\s*\).*$/, '')
        .replace(/\b\d{1,5}\s*[-–]\s*\d{1,5}\b/g, '');

    if (stripTrailingPublisher) {
        const stripped = cleaned
            .replace(TRAILING_PUBLISHER_RE, '')
            .replace(/\bpublishing\b/gi, '')
            .trim();
        if (stripped.length >= 4 && stripped.split(/\s+/).length >= 2) {
            cleaned = stripped;
        }
    }

    return cleaned
        .replace(/[:,.\s]+$/, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
};

const ampToAnd = (s: string): string => s.replace(/&/g, ' and ').replace(/\s+/g, ' ').trim();

const normVenueStr = (s: string): string =>
    foldVenueText(ampToAnd(s).replace(/['’]/g, ''))
        .replace(/\bthe\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

const venueContentTokens = (s: string): string[] => {
    const tokens = foldVenueText(s.replace(/&/g, ' ').replace(/['’]/g, ''))
        .split(/\s+/)
        .filter(t => t.length > 0 && !VENUE_STOP_WORDS.has(t));
    // Drop a trailing country tag (e.g., "U.S.A." in "Proc. Natl. Acad. Sci. U.S.A.")
    if (tokens.length >= 4 && /^(?:usa|us|uk)$/.test(tokens[tokens.length - 1])) {
        tokens.pop();
    }
    return tokens;
};

const expandVenueAbbrToken = (t: string): string => VENUE_ABBR_EXPANSIONS[t] || t;

const tokensMatchAsAbbr = (aTokens: string[], bTokens: string[]): boolean => {
    if (aTokens.length < 2 || aTokens.length !== bTokens.length) return false;
    let substantialMatches = 0;
    for (let i = 0; i < aTokens.length; i++) {
        const ea = expandVenueAbbrToken(aTokens[i]);
        const eb = expandVenueAbbrToken(bTokens[i]);
        if (ea !== eb && !ea.startsWith(eb) && !eb.startsWith(ea)) return false;
        if (Math.min(ea.length, eb.length) >= 3) substantialMatches++;
    }
    return substantialMatches >= 1 && substantialMatches >= Math.floor(aTokens.length / 2);
};

const venueAbbreviationMatch = (a: string, b: string): number => {
    const tA = venueContentTokens(a);
    const tB = venueContentTokens(b);
    if (tA.length === 0 || tB.length === 0) return 0;

    // 1-to-1 ordered prefix match (e.g., "J. Clean. Prod." vs "Journal of Cleaner Production")
    if (tokensMatchAsAbbr(tA, tB)) return 92;

    // Acronym match: single token >= 3 chars vs initials or parenthetical "(ACRONYM)"
    const checkAcronym = (shortTokens: string[], longStr: string, longContent: string[]): boolean => {
        if (shortTokens.length !== 1 || shortTokens[0].length < 3 || longContent.length < 2) return false;
        const acr = shortTokens[0];
        const parens = Array.from(longStr.matchAll(/\(([^)]+)\)/g), m => foldVenueText(m[1]).replace(/\s+/g, ''));
        if (parens.some(p => p === acr)) return true;
        const contentInitials = longContent.map(w => w[0]).join('');
        if (contentInitials === acr) return true;
        const allInitials = foldVenueText(ampToAnd(longStr)).split(/\s+/).filter(Boolean).map(w => w[0]).join('');
        return allInitials === acr;
    };
    if (checkAcronym(tA, b, tB) || checkAcronym(tB, a, tA)) return 92;

    return 0;
};

const stripProceedingsChrome = (s: string): string =>
    normVenueStr(s.replace(/\([^)]*\)/g, ' '))
        .replace(/^proceedings\s+(?:of\s+)?/i, '')
        .replace(/\b(?:19|20)\d{2}\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

export const scoreVenueSimilarity = (expectedRaw: string, candidateVenue: string): number => {
    if (!expectedRaw || !candidateVenue) return 0;

    const variants = [
        cleanExpectedVenue(expectedRaw, false),
        cleanExpectedVenue(expectedRaw, true),
    ].filter((v, idx, arr) => v.length > 0 && arr.indexOf(v) === idx);

    let best = 0;
    const candAmp = ampToAnd(candidateVenue);
    const candNorm = normVenueStr(candidateVenue);
    const candNoChrome = stripProceedingsChrome(candidateVenue);

    for (const exp of variants) {
        best = Math.max(
            best,
            calculateSimilarity(exp, candidateVenue),
            calculateSimilarity(ampToAnd(exp), candAmp),
            venueAbbreviationMatch(exp, candidateVenue)
        );

        const expNorm = normVenueStr(exp);
        if (expNorm && candNorm) {
            if (expNorm === candNorm) {
                best = 100;
            } else if (expNorm.length >= 3 && candNorm.length >= 3 && (expNorm.includes(candNorm) || candNorm.includes(expNorm))) {
                best = Math.max(best, 95);
            }
        }

        const expNoChrome = stripProceedingsChrome(exp);
        if (expNoChrome.split(' ').length >= 3 && candNoChrome.split(' ').length >= 3) {
            if (expNoChrome === candNoChrome) {
                best = Math.max(best, 95);
            } else {
                best = Math.max(best, calculateSimilarity(expNoChrome, candNoChrome));
            }
        }
    }

    return best;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const getCrossrefVenues = (item: any): { primary: string; containers: string[]; all: string[] } => {
    const containers: string[] = (Array.isArray(item?.['container-title']) ? item['container-title'] : [])
        .map((t: unknown) => (typeof t === 'string' ? t.trim() : ''))
        .filter(Boolean);
    const shorts: string[] = (Array.isArray(item?.['short-container-title']) ? item['short-container-title'] : [])
        .map((t: unknown) => (typeof t === 'string' ? t.trim() : ''))
        .filter(Boolean);

    const all = [...containers, ...shorts];
    if (BOOK_LIKE_CROSSREF_TYPES.has(item?.type) && typeof item?.publisher === 'string' && item.publisher.trim()) {
        all.push(item.publisher.trim());
    }

    return {
        primary: containers[0] || '',
        containers,
        all: [...new Set(all)],
    };
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const evaluateJournalMatch = (expectedJournal: string, item: any): { sim: number; matchedJournal: string } => {
    const { primary, containers, all } = getCrossrefVenues(item);
    if (all.length === 0) {
        return { sim: 100, matchedJournal: primary };
    }

    let bestSim = 0;
    let bestContainer = primary;
    let bestContainerSim = -1;

    for (const cand of all) {
        const sim = scoreVenueSimilarity(expectedJournal, cand);
        if (sim > bestSim) bestSim = sim;
        if (containers.includes(cand) && sim > bestContainerSim) {
            bestContainerSim = sim;
            bestContainer = cand;
        }
    }

    return {
        sim: bestSim,
        matchedJournal: bestContainerSim >= 70 ? bestContainer : primary,
    };
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const queryContainsVenue = (validationQuery: string, item: any): { matched: boolean; matchedJournal: string } => {
    const { primary, containers, all } = getCrossrefVenues(item);
    if (all.length === 0) return { matched: true, matchedJournal: primary };

    const nValidation = normalize(ampToAnd(validationQuery));
    const qTokens = foldVenueText(validationQuery.replace(/&/g, ' ').replace(/['’]/g, ''))
        .split(/\s+/)
        .filter(t => t.length > 0 && !VENUE_STOP_WORDS.has(t));
    const qSet = new Set(qTokens);

    for (const venue of all) {
        const journalWords = normalize(ampToAnd(venue)).split(/\s+/).filter(w => w.length >= 4);
        const wordMatched = journalWords.length > 0
            ? journalWords.some(word => nValidation.includes(word))
            : qSet.has(foldVenueText(venue));

        let abbrMatched = false;
        if (!wordMatched) {
            const cTokens = venueContentTokens(venue);
            if (cTokens.length >= 2 && qTokens.length >= cTokens.length) {
                for (let i = 0; i <= qTokens.length - cTokens.length; i++) {
                    if (tokensMatchAsAbbr(qTokens.slice(i, i + cTokens.length), cTokens)) {
                        abbrMatched = true;
                        break;
                    }
                }
            }
            if (!abbrMatched && cTokens.length >= 3) {
                const acr = cTokens.map(w => w[0]).join('');
                if (acr.length >= 3 && qSet.has(acr)) abbrMatched = true;
            }
        }

        if (wordMatched || abbrMatched) {
            return {
                matched: true,
                matchedJournal: containers.includes(venue) ? venue : primary,
            };
        }
    }

    return { matched: false, matchedJournal: primary };
};

export const computeTitleSim = (expectedTitle: string, resultTitle: string): number => {
    if (!expectedTitle || !resultTitle) return 0;
    
    const cleanExpected = normalize(cleanTitleForAPISearch(expectedTitle));
    const cleanResult = normalize(cleanTitleForAPISearch(resultTitle));

    let sim = calculateSimilarity(cleanExpected, cleanResult);

    // If the expected title contains the result title (e.g. expected is a full citation).
    // Spaces are ignored: extraction and sources differ in the spacing around
    // dashes ("End2you–the" against "End2You -- The").
    if (sim < 90 && squashSpaces(cleanExpected).includes(squashSpaces(cleanResult)) && cleanResult.length > 20) {
        sim = 95;
    }

    return sim;
};

/**
 * Computes author similarity by checking if the family names of the result authors 
 * are present in the expected authors string or the original user query.
 * Accounts for both Western ("Y. Wang") and Pinyin ("Wang Y.") name orders.
 */
export const computeAuthorSim = (expectedAuthorsStr: string, resultAuthors: string[]): number => {
    if (!expectedAuthorsStr || resultAuthors.length === 0) return 100;
    const matched = matchOpenAlexAuthors(expectedAuthorsStr, resultAuthors).authorMatchScore;
    // A truncated author list ("et al.", APA ellipsis) cannot name every author.
    if (TRUNCATED_AUTHORS.test(expectedAuthorsStr) && matched > 0) return 100;
    return matched;
};

// Decode common LaTeX special characters in BibTeX
const decodeLatex = (text: string): string => {
    return text
        .replace(/\{?\\'?\{?([aeiouAEIOU])\}?\}?/g, '$1')  // acute: {\'a} or \'a
        .replace(/\{?\\`\{?([aeiouAEIOU])\}?\}?/g, '$1')  // grave
        .replace(/\{?\\\^\{?([aeiouAEIOU])\}?\}?/g, '$1') // circumflex
        .replace(/\{?\\"\{?([aeiouAEIOU])\}?\}?/g, '$1') // umlaut
        .replace(/\{?\\v\{?([a-zA-Z])\}?\}?/g, '$1')      // caron: {\v{r}}
        .replace(/\{?\\~\{?([nN])\}?\}?/g, '$1')          // tilde
        .replace(/\{?\\c\{?([cC])\}?\}?/g, '$1')          // cedilla
        .replace(/[{}]/g, '')                              // remove remaining braces
        .trim();
};

// Check if first letter matches (for given names)
const firstLetterMatches = (name1: string, name2: string): boolean => {
    const clean1 = decodeLatex(name1).replace(/[^a-zA-Z]/g, '');
    const clean2 = decodeLatex(name2).replace(/[^a-zA-Z]/g, '');
    if (!clean1 || !clean2) return false;
    return clean1[0].toLowerCase() === clean2[0].toLowerCase();
};

export interface ExpectedMetadata {
    title?: string;
    authors?: string;
    journal?: string;
    year?: string;
    doi?: string;
    citationKey?: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const formatAPA = (item: any): string => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const authors = (item.author || []).map((a: any) => `${a.family}, ${a.given ? a.given[0] + '.' : ''}`).join(', ');
    const year = item.published?.['date-parts']?.[0]?.[0] || 'n.d.';
    const title = item.title?.[0] || 'Untitled';
    const journal = item['container-title']?.[0] || '';
    const doi = item.DOI ? `https://doi.org/${item.DOI}` : item.URL || '';

    let citation = `${authors} (${year}). ${title}.`;
    if (journal) {
        citation += ` ${journal}.`;
    }
    if (doi) {
        citation += ` ${doi}`;
    }
    return citation;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const formatMLA = (item: any): string => {
    let authorsStr = '';
    const authors = item.author || [];
    if (authors.length === 1) {
        authorsStr = `${authors[0].family}, ${authors[0].given || ''}`.trim();
    } else if (authors.length === 2) {
        authorsStr = `${authors[0].family}, ${authors[0].given || ''}, and ${authors[1].given || ''} ${authors[1].family}`.trim();
    } else if (authors.length > 2) {
        authorsStr = `${authors[0].family}, ${authors[0].given || ''}, et al`.trim();
    }
    
    if (authorsStr && !authorsStr.endsWith('.')) authorsStr += '.';
    
    const title = item.title?.[0] || 'Untitled';
    const journal = item['container-title']?.[0] || '';
    const year = item.published?.['date-parts']?.[0]?.[0] || 'n.d.';
    const doi = item.DOI ? `https://doi.org/${item.DOI}` : item.URL || '';
    
    let citation = authorsStr ? `${authorsStr} ` : '';
    citation += `"${title}."`;
    if (journal) citation += ` ${journal},`;
    citation += ` ${year}.`;
    if (doi) citation += ` ${doi}.`;
    
    return citation;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const formatISO690 = (item: any): string => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const authors = (item.author || []).map((a: any) => {
        const family = (a.family || '').toUpperCase();
        const given = a.given ? `, ${a.given}` : '';
        return `${family}${given}`;
    }).join('; ');
    
    const year = item.published?.['date-parts']?.[0]?.[0] || 'n.d.';
    const title = item.title?.[0] || 'Untitled';
    const journal = item['container-title']?.[0] || '';
    const doi = item.DOI ? `https://doi.org/${item.DOI}` : item.URL || '';
    
    let citation = authors ? `${authors}. ` : '';
    citation += `${title}.`;
    if (journal) citation += ` ${journal},`;
    citation += ` ${year}.`;
    if (doi) citation += ` ${doi}`;
    
    return citation;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const generateBibTeX = (item: any): string => {
    // Safety check for authors: handle missing given names
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const authors = (item.author || []).map((a: any) => `${a.family}${a.given ? ', ' + a.given : ''}`).join(' and ');
    const year = item.published?.['date-parts']?.[0]?.[0] || 'n.d.';
    const title = item.title?.[0] || 'Untitled';
    const journal = item['container-title']?.[0] || '';
    const doi = item.DOI || '';

    // Generate simple ID
    const firstAuthor = item.author?.[0]?.family || 'Unknown';
    // Remove all non-alphanumeric chars from title for the ID
    const cleanTitle = title.split(' ')[0].replace(/[^a-zA-Z0-9]/g, '');
    const id = `${firstAuthor}${year}${cleanTitle}`;

    // Construct valid BibTeX
    let bib = `@article{${id},
  title={${title}},
  author={${authors}},
  year={${year}}`;

    if (journal) bib += `,\n  journal={${journal}}`;
    if (doi) bib += `,\n  doi={${doi}}`;

    bib += `\n}`;
    return bib;
};

export const checkReference = async (rawQuery: string, expected?: ExpectedMetadata, originalQuery?: string): Promise<CheckResult> => {
    try {
        // Clean LaTeX/BibTeX artifacts from query
        const query = cleanQuery(cleanTitleForAPISearch(rawQuery));
        // Use originalQuery for validation (checking if authors/journal/year appear in the text)
        // This is important when retrying with extracted title — we still want to validate against the full text
        const validationQuery = originalQuery ? cleanQuery(originalQuery) : cleanQuery(rawQuery);

        // Also clean expected metadata if present
        const cleanedExpected = expected ? {
            ...expected,
            title: expected.title ? cleanTitleForAPISearch(cleanQuery(expected.title)) : expected.title,
            authors: expected.authors ? cleanQuery(expected.authors) : expected.authors,
            journal: expected.journal ? cleanQuery(expected.journal) : expected.journal,
        } : expected;
        expected = cleanedExpected;

        // Fetch top 5 results for better version matching (using rotating Polite Pool email)
        const response = await fetch(`https://api.crossref.org/works?query=${encodeURIComponent(query)}&rows=5&mailto=${encodeURIComponent(getPoliteMailto())}`);
        if (!response.ok) {
            const crossRefStatus: SourceQueryStatus = response.status === 429
                ? { status: 'rate_limited', httpStatus: 429, message: 'Rate limit reached' }
                : { status: 'error', httpStatus: response.status, message: `HTTP ${response.status}` };
            console.warn(`CrossRef API error (HTTP ${response.status})`);
            return {
                exists: false,
                source: 'NotFound',
                matchConfidence: 0,
                titleMatchScore: 0,
                authorMatchScore: 0,
                journalMatchScore: 0,
                issues: [],
                sourceStatuses: { CrossRef: crossRefStatus },
                unavailableSources: ['CrossRef']
            };
        }
        const data = await response.json();
        const items = data.message?.items || [];

        if (items.length > 0) {
            // Helper to clean strings for comparison
            const nQuery = normalize(query);

            // Helper: extract ALL years from a CrossRef item (published, published-print, published-online, issued, created)
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const getAllYears = (item: any): string[] => {
                const years = new Set<string>();
                const dateFields = ['published', 'published-print', 'published-online', 'issued', 'created'];
                for (const field of dateFields) {
                    const year = item[field]?.['date-parts']?.[0]?.[0];
                    if (year) years.add(year.toString());
                }
                return [...years];
            };

            // Helper: get the primary displayed year (prefer published-print > published > issued)
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const getPrimaryYear = (item: any): string => {
                return item['published-print']?.['date-parts']?.[0]?.[0]?.toString()
                    || item.published?.['date-parts']?.[0]?.[0]?.toString()
                    || item.issued?.['date-parts']?.[0]?.[0]?.toString()
                    || '';
            };

            // ===== SELECT BEST MATCH =====
            // Use combined score: title + year + journal to prefer the version matching user's metadata
            let bestItem = items[0];
            let bestCombinedScore = -1;

            for (const item of items) {
                const iTitle: string = crossrefTitle(item);
                const iYears = getAllYears(item);
                const iPrimaryYear = getPrimaryYear(item);

                let titleScore = 0;
                if (expected?.title) {
                    titleScore = calculateSimilarity(expected.title, iTitle);
                } else {
                    const nTitle = normalize(iTitle);
                    // A record whose title is the cited title ranks above one
                    // whose title merely contains it ("... Using Partial
                    // Incentives"): containment alone used to tie at 100, and
                    // the order of the search results decided.
                    const sTitle = squashSpaces(nTitle), sQuery = squashSpaces(nQuery);
                    if (sTitle && sTitle === sQuery) {
                        titleScore = 100;
                    } else if (sTitle && (sQuery.includes(sTitle) || sTitle.includes(sQuery))) {
                        titleScore = 99;
                    } else {
                        // Try word-overlap: check BOTH directions to prevent false positives.
                        // e.g., result title "Advances in Neural Information Processing Systems"
                        // would falsely match because those words appear in the query's journal field.
                        const titleWords = nTitle.split(/\s+/).filter(w => w.length >= 3);
                        const queryWords = nQuery.split(/\s+/).filter(w => w.length >= 3);
                        const matchingTitleWords = titleWords.filter(w => nQuery.includes(w));
                        const wordOverlap = titleWords.length > 0 ? matchingTitleWords.length / titleWords.length : 0;

                        // Bidirectional check: what fraction of query words does the title cover?
                        const matchingQueryWords = queryWords.filter(w => nTitle.includes(w));
                        const reverseOverlap = queryWords.length > 0 ? matchingQueryWords.length / queryWords.length : 0;
                        
                        if (wordOverlap >= 0.8 && reverseOverlap >= 0.4) {
                            // Title covers enough of the query — likely correct
                            titleScore = Math.round(85 + wordOverlap * 15); // 85-100 range
                        } else {
                            titleScore = calculateSimilarity(query, iTitle);
                        }
                    }
                }

                // Combined score starts with title
                let combinedScore = titleScore * 3; // Title is most important

                // Year bonus (when expected metadata is provided)
                if (expected?.year) {
                    if (iYears.includes(expected.year)) {
                        combinedScore += 40; // Strong boost: any date field matches
                    } else if (iPrimaryYear && Math.abs(parseInt(expected.year) - parseInt(iPrimaryYear)) <= 1) {
                        combinedScore += 10; // Small boost for ±1 year
                    }
                } else if (!expected?.title) {
                    // Quick Check: check if year from query matches any date field.
                    // The search query is often the extracted title alone, so the
                    // years are read from the text as cited.
                    const yearsInQuery: string[] = citedYears(validationQuery).map(String);
                    if (yearsInQuery.length > 0 && iYears.some(y => yearsInQuery.includes(y))) {
                        combinedScore += 30;
                    }
                }

                // Journal bonus
                if (expected?.journal) {
                    const { sim: jSim } = evaluateJournalMatch(expected.journal, item);
                    combinedScore += Math.round(jSim * 0.2);
                }

                if (combinedScore > bestCombinedScore) {
                    bestCombinedScore = combinedScore;
                    bestItem = item;
                }
            }

            // Use the Best Item found
            const item = bestItem;
            const resultTitle = crossrefTitle(item);
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const resultAuthors = (item.author || []).map((a: any) => a.family).join(", ");
            const resultAllYears = getAllYears(item);
            const resultYear = (expected?.year && resultAllYears.includes(expected.year)) ? expected.year : getPrimaryYear(item);
            let resultJournal = item['container-title']?.[0] || "";

            // ===== TITLE SIMILARITY CHECK =====
            let titleSim = 0;
            if (expected?.title) {
                titleSim = calculateSimilarity(expected.title, resultTitle);
            } else {
                const nTitle = normalize(resultTitle);
                if (nQuery.includes(nTitle) || nTitle.includes(nQuery)) {
                    titleSim = 100;
                } else {
                    // Try word-overlap: check BOTH directions to prevent false positives
                    const titleWords = nTitle.split(/\s+/).filter(w => w.length >= 3);
                    const queryWords = nQuery.split(/\s+/).filter(w => w.length >= 3);
                    const matchingTitleWords = titleWords.filter(w => nQuery.includes(w));
                    const wordOverlap = titleWords.length > 0 ? matchingTitleWords.length / titleWords.length : 0;

                    // Bidirectional check: result title must cover enough of the query
                    const matchingQueryWords = queryWords.filter(w => nTitle.includes(w));
                    const reverseOverlap = queryWords.length > 0 ? matchingQueryWords.length / queryWords.length : 0;
                    
                    if (wordOverlap >= 0.8 && reverseOverlap >= 0.4) {
                        titleSim = Math.round(85 + wordOverlap * 15); // 85-100 range
                    } else {
                        titleSim = calculateSimilarity(query, resultTitle);
                    }
                }
            }

            // ===== STRICT TITLE THRESHOLD =====
            // If the best match title is too different, return "Not Found" instead of a wrong paper
            if (titleSim < MIN_TITLE_SIMILARITY) {
                return {
                    exists: false,
                    source: 'NotFound',
                    matchConfidence: 0,
                    titleMatchScore: titleSim,
                    authorMatchScore: 0,
                    journalMatchScore: 0,
                    issues: ['Title not found — no sufficiently similar result in CrossRef'],
                    sourceStatuses: { CrossRef: { status: 'not_found', httpStatus: response.status } }
                };
            }

            // Validation Logic
            let authorSim = 0;
            let journalSim = 0;
            let overallSim = 0;
            const issues: string[] = [];

            const nResultTitle = normalize(resultTitle);

            // Fetch Real Authors for comparison (Cleaned)
             
            const realAuthorFamilies: string[] = (item.author || [])
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                .map((a: any) => normalize(a.family || ""))
                .filter((name: string) => name.length > 1);

            // Fetch Real Author Given Names for first-letter matching
             
            const realAuthorGivens: string[] = (item.author || [])
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                .map((a: any) => (a.given || "").trim())
                .filter((name: string) => name.length > 0);

            if (expected?.title) {
                // strict validation (Batch Mode)

                if (expected.authors) {
                    // Strict Author Check
                    const normExpected = normalize(expected.authors);

                    // Check 1: Are real authors present?
                    const authorsFound = realAuthorFamilies.filter(author => normExpected.includes(author));
                    const hasEtAlBatch = TRUNCATED_AUTHORS.test(expected.authors);

                    if (authorsFound.length > 0) {
                        if (hasEtAlBatch) {
                            authorSim = 100;
                        } else {
                            authorSim = Math.min(100, Math.round((authorsFound.length / realAuthorFamilies.length) * 100));
                        }
                    } else {
                        // Fallback to strict similarity if containment fails
                        authorSim = calculateSimilarity(expected.authors, resultAuthors);
                    }

                    // Check 2: Are there EXTRA authors in expected?
                    const decodedExpectedAuthors = decodeLatex(expected.authors);
                    const hasAndOrSemicolon = /\sand\s|;/i.test(decodedExpectedAuthors);
                    const expectedList = decodedExpectedAuthors
                        .split(hasAndOrSemicolon ? /\sand\s|;|&/i : /[,&]|\sand\s/i)
                        .map(s => s.trim())
                        .filter(s => s.length > 1);

                    const extraAuthors = [];
                    for (const expAuth of expectedList) {
                        const nExp = normalize(expAuth);
                        const matchesFamily = realAuthorFamilies.some(real => real.includes(nExp) || nExp.includes(real));
                        const matchesGiven = realAuthorGivens.some(given => firstLetterMatches(expAuth, given));

                        if (!matchesFamily && !matchesGiven) {
                            // Don't flag "et al" or "others" as a fake author
                            if (!expAuth.toLowerCase().includes('et al') && !expAuth.toLowerCase().includes('others') && !expAuth.toLowerCase().includes('al.')) {
                                extraAuthors.push(expAuth);
                            }
                        }
                    }

                    if (extraAuthors.length > 0) {
                        issues.push(`Extra/Fake Authors detected: ${extraAuthors.join(", ")}`);
                        authorSim -= (20 * extraAuthors.length);
                    }

                } else {
                    authorSim = 100;
                }

                // ===== JOURNAL MATCHING (Batch Mode) — PREPRINT AWARE =====
                if (expected.journal) {
                    const { sim: bestVenueSim, matchedJournal } = evaluateJournalMatch(expected.journal, item);
                    resultJournal = matchedJournal;
                    journalSim = bestVenueSim;

                    // Preprint-aware: if one is preprint and the other is a real journal, be lenient
                    if (journalSim < 50) {
                        const expectedIsPreprint = isPreprint(expected.journal);
                        const resultIsPreprint = isPreprint(resultJournal);

                        if (expectedIsPreprint !== resultIsPreprint && titleSim > 70) {
                            // One is preprint, the other is published — this is a version difference, not a real mismatch
                            issues.push(`Version difference: "${expected.journal}" vs "${resultJournal}" (preprint/published)`);
                            journalSim = 70; // Mild — not a hard mismatch
                        }
                    }
                } else {
                    journalSim = 100; // No journal to compare
                }

                // ===== YEAR MATCHING (Batch Mode) — MULTI-DATE AWARE =====
                let yearSim = 100;
                if (expected.year && resultYear) {
                    // Check if the expected year matches ANY of the CrossRef date fields
                    if (expected.year === resultYear || resultAllYears.includes(expected.year)) {
                        yearSim = 100; // Exact match with any date field
                    } else {
                        const yearDiff = Math.abs(parseInt(expected.year) - parseInt(resultYear));
                        const eitherIsPreprint = isPreprint(expected.journal || '') || isPreprint(resultJournal);

                        if (yearDiff <= 2 && eitherIsPreprint) {
                            yearSim = 85;
                            issues.push(`Year differs by ${yearDiff} year(s): expected ${expected.year}, found ${resultYear} (likely preprint/published version)`);
                        } else if (yearDiff <= 2 && titleSim > 80) {
                            // Even without preprint label, ±2 year with high title match is likely online-first vs print
                            yearSim = 85;
                            issues.push(`Note: expected ${expected.year}, CrossRef shows ${resultYear} (likely online-first vs print date)`);
                        } else if (yearDiff === 1 && titleSim > 70) {
                            yearSim = 75;
                            issues.push(`Year differs by 1: expected ${expected.year}, found ${resultYear} (possible version difference)`);
                        } else {
                            yearSim = 0;
                            issues.push(`Year Mismatch: expected ${expected.year}, found ${resultYear}`);
                        }
                    }
                }

                overallSim = (titleSim + authorSim + journalSim + yearSim) / 4;
            } else {
                // Free text validation (Quick Check)
                // Use the full original text for validation (handles retry with extracted title)
                const nValidation = normalize(validationQuery);
                const hasEtAl = TRUNCATED_AUTHORS.test(validationQuery);
                // Year disagreement is scored below, after the overall score is set;
                // it was previously subtracted before that score was overwritten.
                let yearPenalty = 0;

                // ===== 1. TITLE =====
                if (titleSim < 95 && nValidation.includes(nResultTitle)) {
                    titleSim = 95;
                }

                // ===== 2. AUTHORS from CrossRef =====
                const authorsFound = realAuthorFamilies.filter(author => nValidation.includes(author));
                const authorsMissing = realAuthorFamilies.filter(author => !nValidation.includes(author));

                if (authorsFound.length === realAuthorFamilies.length) {
                    authorSim = 100;
                } else if (authorsFound.length > 0) {
                    if (hasEtAl) {
                        // If they used et al., and found at least one author (likely the first), don't penalize
                        authorSim = 100;
                    } else {
                        authorSim = Math.round((authorsFound.length / realAuthorFamilies.length) * 100);
                    }
                    if (authorsMissing.length > 0 && titleSim > 70) {
                        // Don't flag missing authors if user just truncated (et al)
                    }
                } else {
                    authorSim = 0;
                    if (titleSim > 80) {
                        issues.push(`Author Mismatch: none of the real authors found`);
                    }
                }

                // ===== DETECT FAKE AUTHORS (Quick Check) =====
                // Pre-clean the validation query: remove reference markers, DOI, pages, volume/issue, years
                const cleanedValidation = validationQuery
                    .replace(/\[\s*(?:J|M|D|C|R|S|P|N|Z|EB\/OL)\s*\]/gi, '') // Chinese-style ref markers: [J], [M], [C], etc.
                    .replace(/\[(in\s+)?chinese\]|\((in\s+)?chinese\)/gi, '')
                    .replace(/\/\/[^.]+/g, '')                      // Book series after // (e.g. //Handbook of...)
                    .replace(/DOI\s*[:：]\s*[^\s,]+/gi, '')          // DOI:10.xxx/yyy
                    .replace(/https?:\/\/[^\s,]+/gi, '')             // URLs
                    .replace(/\b[Pp]{1,2}\.?\s*\d+[-–]\d+/g, '')   // pp. 123-456
                    .replace(/\b\d{1,5}\s*[-–]\s*\d{1,5}\b/g, '')  // Page ranges: 517-55
                    .replace(/\b\d{1,4}\s*\(\d{1,4}\)/g, '')       // Volume(Issue): 26(4)
                    .replace(/\b[Vv]ol\.?\s*\d+/g, '')              // Vol. 12
                    .replace(/\b[Nn]o\.?\s*\d+/g, '')               // No. 3
                    .replace(/\(?\b(19|20)\d{2}\b\)?/g, '')         // Years: (2022), 2022
                    .replace(/\bet\s+al\.?/gi, '')                  // et al.
                    .replace(/\s{2,}/g, ' ')                        // Collapse spaces
                    .trim();

                const queryTokens = cleanedValidation.split(/[\s,.:;()]+/);
                const potentialFakeAuthors = [];
                const stopWords = new Set([
                    // Generic metadata
                    "vol", "issue", "doi", "http", "https", "org", "com", "www",
                    "pages", "page", "chapter", "edition", "eds", "editor", "editors",
                    "proceedings", "conference", "symposium", "workshop", "series",
                    "isbn", "issn", "abstract", "available", "accessed", "online", "retrieved",
                    // Publishers
                    "publishing", "publisher", "publishers", "press", "books",
                    "springer", "elsevier", "wiley", "routledge", "mcgraw", "pearson",
                    "academic", "lexington", "edward", "elgar", "sage", "informa",
                    "palgrave", "macmillan", "kluwer", "emerald", "ieee", "acm",
                    "taylor", "francis", "dekker", "plenum", "pergamon", "addison",
                    // University presses and locations
                    "cambridge", "oxford", "harvard", "princeton", "stanford", "chicago",
                    "columbia", "yale", "university", "institute", "school",
                    "dordrecht", "netherlands", "london", "york", "berlin", "heidelberg",
                    // Common reference words
                    "translated", "revised", "reprint", "forthcoming",
                    "review", "journal", "annals", "bulletin", "quarterly",
                    "international", "national", "american", "european", "british",
                    // Common short title words that get capitalized at start
                    "from", "with", "than", "into", "upon", "about", "between",
                    "through", "toward", "towards", "across", "beyond"
                ]);

                // Also gather the CrossRef publisher name for comparison
                const resultPublisher = normalize(item.publisher || '');
                // Get all container-title variants (book series, etc.)
                const allContainerTitles = (item['container-title'] || []).map((t: string) => normalize(t)).join(' ');

                for (const token of queryTokens) {
                    const nToken = normalize(token);
                    if (nToken.length < 4) continue;                           // Skip short tokens (initials, "et", "al")
                    if (!/^[A-Z]/.test(token)) continue;                        // Only check capitalized tokens
                    if (/^\d+$/.test(token)) continue;                         // Skip pure numbers
                    if (stopWords.has(nToken)) continue;                        // Skip known non-author words

                    // Check against result title
                    if (nResultTitle.includes(nToken)) continue;
                    // Check against result journal
                    if (resultJournal && normalize(resultJournal).includes(nToken)) continue;
                    // Check against result year
                    if (resultYear && resultYear.includes(token)) continue;
                    // Check against publisher
                    if (resultPublisher && resultPublisher.includes(nToken)) continue;
                    // Check against all container titles (book series, etc.)
                    if (allContainerTitles && allContainerTitles.includes(nToken)) continue;

                    // Check if it's a real author (family name) — also check substrings for compound names
                    // e.g. "Silva" should match "da Silva Meireles"
                    const isRealAuthorFamily = realAuthorFamilies.some(real => 
                        real.includes(nToken) || nToken.includes(real) || 
                        // Also check individual words of multi-word family names
                        real.split(/\s+/).some(part => part === nToken || nToken === part)
                    );
                    const isRealAuthorGiven = realAuthorGivens.some(given => firstLetterMatches(token, given));

                    if (!isRealAuthorFamily && !isRealAuthorGiven) {
                        potentialFakeAuthors.push(token);
                    }
                }

                if (potentialFakeAuthors.length > 0) {
                    const uniqueFakes = [...new Set(potentialFakeAuthors)];
                    if (uniqueFakes.length <= 5) {
                        issues.push(`Possible Extra/Fake Authors: ${uniqueFakes.join(", ")}`);
                        authorSim -= (10 * uniqueFakes.length);
                    }
                }

                // ===== CHECK "et al." USAGE =====
                if (hasEtAl) {
                    issues.push(`Note: You used 'et al.', please verify if your citation style allows it`);
                }

                // ===== 3. JOURNAL from CrossRef — PREPRINT AWARE =====
                if (getCrossrefVenues(item).all.length > 0) {
                    const venueMatch = queryContainsVenue(validationQuery, item);
                    if (venueMatch.matched) {
                        resultJournal = venueMatch.matchedJournal;
                        journalSim = 100;
                    } else if (isPreprint(resultJournal)) {
                        // CrossRef returned a preprint venue — the user might have the published version
                        journalSim = 60;
                        if (titleSim > 70) {
                            issues.push(`Note: CrossRef returned preprint venue "${resultJournal}"`);
                        }
                    } else {
                        journalSim = 0;
                        if (titleSim > 70 && resultJournal.length > 3) {
                            issues.push(`Journal Mismatch: actual is "${resultJournal}"`);
                        }
                    }
                } else {
                    journalSim = 50; // CrossRef has no journal info
                }

                // ===== 4. YEAR from CrossRef — PREPRINT AWARE =====
                if (resultYear && resultYear.length === 4) {
                    const yearsInQuery: string[] = validationQuery.match(/\b(19|20)\d{2}\b/g) || [];

                    // Check if ANY date field matches the user's year
                    if (yearsInQuery.includes(resultYear) || yearsInQuery.some(y => resultAllYears.includes(y))) {
                        // Year matches one of the CrossRef date fields - good!
                    } else if (yearsInQuery.length > 0) {
                        const yearDiff = Math.abs(parseInt(yearsInQuery[0]) - parseInt(resultYear));
                        const resultIsPreprint = isPreprint(resultJournal);

                        if (yearDiff <= 2 && resultIsPreprint) {
                            issues.push(`Note: year ${yearsInQuery[0]} vs ${resultYear} (preprint/published version difference)`);
                            yearPenalty = 5;
                        } else if (yearDiff <= 2 && titleSim > 80) {
                            // Online-first vs print, common 1-2 year gap
                            issues.push(`Note: year ${yearsInQuery[0]} vs ${resultYear} (likely online-first vs print date)`);
                            yearPenalty = 5;
                        } else if (yearDiff === 1 && titleSim > 70) {
                            issues.push(`Year differs by 1: you wrote ${yearsInQuery[0]}, actual is ${resultYear} (possible version difference)`);
                            yearPenalty = 10;
                        } else {
                            issues.push(`Year Mismatch: you wrote ${yearsInQuery[0]}, actual is ${resultYear}`);
                            yearPenalty = 25;
                        }
                    }
                }

                // Overall Score Calculation
                if (titleSim > 80) {
                    if (authorSim >= 90) {
                        overallSim = titleSim;
                    } else {
                        overallSim = titleSim - (100 - authorSim) * 0.5;
                    }
                } else {
                    overallSim = (titleSim + authorSim) / 2;
                }

                // Apply journal penalty for Quick Check mode
                if (journalSim === 0 && titleSim > 60) {
                    overallSim -= 15;
                }

                overallSim -= yearPenalty;

                // Floor at 0
                overallSim = Math.max(0, overallSim);
            }

            let confidence = overallSim;

            // Heuristics for issues
            if (titleSim < 70) {
                issues.push("Title mismatch");
                confidence -= 20;
            }

            // Batch mode specific mismatch
            if (expected?.authors && authorSim < 50) {
                issues.push("Authors mismatch");
                confidence -= 20;
            }

            // Journal mismatch (Batch mode)
            if (expected?.journal && journalSim < 70) {
                if (journalSim < 40) {
                    issues.push(`Journal mismatch: "${expected.journal}" vs "${resultJournal}"`);
                    confidence -= 20;
                } else {
                    issues.push(`Journal differs: "${expected.journal}" vs "${resultJournal}"`);
                    confidence -= 10;
                }
            }


            if (confidence > 100) confidence = 100;
            if (confidence < 0) confidence = 0;

            // ===== REJECT LOW-CONFIDENCE RESULTS =====
            // If too many things don't match, this is probably the wrong paper entirely
            // (e.g., a book review instead of the book, a different paper with similar title)
            // However, if title and authors match very well, it's the right paper with wrong metadata!
            const isDefiniteMatch = titleSim > 85 && authorSim > 80;

            if (isDefiniteMatch && confidence <= 80) {
                // It's the same paper, but with metadata differences (e.g., preprint vs published version).
                // Ensure it falls into the "Partial Match" category (>50) rather than "Mismatch" (<50)
                confidence = Math.max(65, confidence);
            }
            
            if (!isDefiniteMatch && (confidence < 40 || issues.length >= 3)) {
                return {
                    exists: false,
                    source: 'NotFound',
                    matchConfidence: 0,
                    titleMatchScore: titleSim,
                    authorMatchScore: authorSim,
                    journalMatchScore: journalSim,
                    issues: ['Result rejected — too many mismatches (likely wrong paper found)'],
                    sourceStatuses: { CrossRef: { status: 'not_found', httpStatus: response.status } }
                };
            }

            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const isRetracted = nResultTitle.includes('retract') || nResultTitle.includes('withdraw') || 
                (item['update-to'] && Array.isArray(item['update-to']) && item['update-to'].some((u: any) => u.type === 'retraction'));
            
            if (isRetracted && !issues.some(i => i.includes('RETRACTED'))) {
                issues.push('🚨 WARNING: This article has been RETRACTED or WITHDRAWN.');
            }

            return {
                exists: true,
                title: resultTitle,
                authors: resultAuthors,
                year: resultYear,
                journal: resultJournal,
                url: item.URL,
                doi: item.DOI,
                score: item.score,
                citations: item['is-referenced-by-count'] || 0,
                retracted: isRetracted,
                apa: formatAPA(item),
                mla: formatMLA(item),
                iso690: formatISO690(item),
                bibtex: generateBibTeX(item),
                source: 'CrossRef',
                matchConfidence: Math.round(confidence),
                titleMatchScore: titleSim,
                authorMatchScore: authorSim,
                journalMatchScore: journalSim,
                issues: issues,
                sourceStatuses: { CrossRef: { status: 'ok', httpStatus: response.status } },
                authorList: crossrefAuthors(item)
            };
        }

        return {
            exists: false,
            source: 'NotFound',
            matchConfidence: 0,
            titleMatchScore: 0,
            authorMatchScore: 0,
            journalMatchScore: 0,
            issues: [],
            sourceStatuses: { CrossRef: { status: 'not_found', httpStatus: response.status } }
        };
    } catch (error) {
        console.error("Search failed", error);
        return {
            exists: false,
            source: 'NotFound',
            matchConfidence: 0,
            titleMatchScore: 0,
            authorMatchScore: 0,
            journalMatchScore: 0,
            issues: [],
            sourceStatuses: {
                CrossRef: {
                    status: 'error',
                    message: error instanceof Error ? error.message : 'Network error'
                }
            },
            unavailableSources: ['CrossRef']
        };
    }
};

/**
 * Score a candidate result from any source. Higher = better.
 * Considers title similarity, year match, and journal match.
 */
const scoreCandidateResult = (titleSim: number, authorSim: number, resultYear: string | undefined, resultJournal: string | undefined, expectedYear?: string, expectedJournal?: string): number => {
    let score = (titleSim * 2 + authorSim) / 3; // Weight title heavily, but authors still matter

    if (expectedYear && resultYear) {
        if (resultYear === expectedYear) {
            score += 40;
        } else if (Math.abs(parseInt(expectedYear) - parseInt(resultYear)) <= 1) {
            score += 15;
        } else if (Math.abs(parseInt(expectedYear) - parseInt(resultYear)) <= 2) {
            score += 5;
        }
    }

    if (expectedJournal && resultJournal) {
        const jSim = scoreVenueSimilarity(expectedJournal, resultJournal);
        score += Math.round(jSim * 0.3);
    }

    return score;
};

/**
 * Try to resolve a DOI directly via CrossRef for exact match.
 * Returns a CheckResult with 100% confidence if found.
 */
const resolveByDOI = async (doi: string, expected?: ExpectedMetadata, query?: string): Promise<CheckResult | null> => {
    try {
        const cleanDoi = doi.replace(/^https?:\/\/doi\.org\//i, '').trim();
        const response = await fetch(`https://api.crossref.org/works/${encodeURIComponent(cleanDoi)}`);
        // Crossref registers only its own DOIs; datasets, software and Zenodo
        // records are registered with DataCite
        if (!response.ok) return resolveByDataCite(cleanDoi, expected, query);
        const data = await response.json();
        const item = data.message;
        if (!item) return null;

        const resultTitle = crossrefTitle(item);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const resultAuthors = (item.author || []).map((a: any) => a.family).join(', ');
        const resultYear = item['published-print']?.['date-parts']?.[0]?.[0]?.toString()
            || item.published?.['date-parts']?.[0]?.[0]?.toString()
            || item.issued?.['date-parts']?.[0]?.[0]?.toString()
            || '';
        const resultJournal = expected?.journal
            ? (evaluateJournalMatch(expected.journal, item).matchedJournal || item['container-title']?.[0] || '')
            : (item['container-title']?.[0] || '');

        // Check for retraction
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const isRetracted = Boolean(item['update-to']?.some?.((u: any) => u.type === 'retraction') ||
            item['relation']?.['is-retracted-by']?.length > 0);

        const issues: string[] = [];
        if (isRetracted) {
            issues.push('⚠️ This paper has been RETRACTED');
        }

        // Validate if the DOI actually matches the user's query text
        const titleSim = computeTitleSim(expected?.title || query || '', resultTitle);
        let matchConfidence = 100;
        
        if (titleSim < 70) {
            matchConfidence = 50; // High penalty, likely wrong DOI for this reference
            issues.push(`⚠️ Title mismatch with DOI metadata. Found: "${resultTitle}"`);
        } else if (titleSim < 85) {
            matchConfidence = 80; // Partial match, slight difference
            issues.push(`Note: Title from DOI slightly differs from input.`);
        }

        return {
            exists: true,
            title: resultTitle,
            authors: resultAuthors,
            year: resultYear,
            journal: resultJournal,
            url: item.URL,
            doi: item.DOI,
            score: 100,
            retracted: isRetracted,
            apa: formatAPA(item),
            bibtex: generateBibTeX(item),
            source: 'CrossRef',
            matchConfidence: matchConfidence,
            titleMatchScore: titleSim,
            authorMatchScore: 100, // author agreement is checked afterwards, against authorList
            journalMatchScore: 100,
            issues,
            authorList: crossrefAuthors(item)
        };
    } catch {
        return null;
    }
};

const resolveByDataCite = async (doi: string, expected?: ExpectedMetadata, query?: string): Promise<CheckResult | null> => {
    try {
        const response = await fetch(`https://api.datacite.org/dois/${encodeURIComponent(doi)}`);
        if (!response.ok) return null;
        const a = (await response.json())?.data?.attributes;
        if (!a) return null;
        const resultTitle: string = a.titles?.[0]?.title || '';
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const authorList: string[] = (a.creators || []).map((c: any) =>
            c.givenName && c.familyName ? `${c.givenName} ${c.familyName}` : (c.name || '')).filter(Boolean);
        const publisher = typeof a.publisher === 'string' ? a.publisher : a.publisher?.name;
        const titleSim = computeTitleSim(expected?.title || query || '', resultTitle);
        const issues: string[] = [];
        let matchConfidence = 100;
        if (titleSim < 70) {
            matchConfidence = 50;
            issues.push(`⚠️ Title mismatch with DOI metadata. Found: "${resultTitle}"`);
        } else if (titleSim < 85) {
            matchConfidence = 80;
            issues.push(`Note: Title from DOI slightly differs from input.`);
        }
        return {
            exists: true,
            title: resultTitle,
            authors: authorList.join(', '),
            year: a.publicationYear ? String(a.publicationYear) : '',
            journal: a.container?.title || publisher || '',
            url: a.url || `https://doi.org/${doi}`,
            doi,
            source: 'DataCite',
            matchConfidence,
            titleMatchScore: titleSim,
            authorMatchScore: 100,
            journalMatchScore: 100,
            issues,
            authorList,
        };
    } catch {
        return null;
    }
};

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
 * Extract DOI from a query string
 */
const extractDOI = (text: string): string | null => {
    const patterns = [
        /(?:DOI\s*[：:=]\s*[{"]?)(10\.\d{4,9}\/[^\s,;{}[\]<>"']+)/i,
        /(?:https?:\/\/(?:dx\.)?doi\.org\/)(10\.\d{4,9}\/[^\s,;{}[\]<>"']+)/i,
        /\b(10\.\d{4,9}\/[^\s,;{}[\]<>"']+)/
    ];
    for (const pattern of patterns) {
        const match = text.match(pattern);
        if (match) return cleanExtractedDoi(match[1]);
    }
    return null;
};

/**
 * Extract arXiv ID from a query string.
 * Matches: arXiv:2301.12345, arxiv.org/abs/2301.12345, 10.48550/arXiv.2301.12345
 */
const extractArxivId = (text: string): string | null => {
    const patterns = [
        /\barXiv[:\s]+([\d.]+(?:v\d+)?)/i,                          // arXiv:2301.12345 or arXiv: 2301.12345
        /arxiv\.org\/(?:abs|pdf)\/([\d.]+(?:v\d+)?)/i,              // arxiv.org/abs/2301.12345
        /10\.48550\/arXiv\.([\d.]+(?:v\d+)?)/i,                     // 10.48550/arXiv.2301.12345
        /\b(\d{4}\.\d{4,5}(?:v\d+)?)\b/                             // Bare ID: 2301.12345
    ];
    for (const pattern of patterns) {
        const match = text.match(pattern);
        if (match) return match[1].replace(/v\d+$/, '').replace(/[.\s]+$/, ''); // Strip version suffix and trailing dots
    }
    return null;
};

const safeStatusCall = <T,>(
    promise: Promise<ServiceSearchOutcome<T>>
): Promise<ServiceSearchOutcome<T>> =>
    promise.catch((error: unknown) => ({
        data: null,
        status: {
            status: 'error',
            message: error instanceof Error ? error.message : 'Unexpected error'
        }
    }));

const attachSourceStatuses = (result: CheckResult, sourceStatuses: SourceStatusMap): CheckResult => {
    const unavailableSources = getUnavailableSourceNames(sourceStatuses);
    return {
        ...result,
        sourceStatuses,
        unavailableSources: unavailableSources.length > 0 ? unavailableSources : undefined
    };
};

const buildNotFoundIssue = (sourceStatuses: SourceStatusMap): string => {
    if (areAllQueriedSourcesUnavailable(sourceStatuses)) {
        return `Verification incomplete — all queried sources were unavailable: ${formatUnavailableSourcesSummary(sourceStatuses)}`;
    }
    const unavailableSummary = formatUnavailableSourcesSummary(sourceStatuses);
    if (unavailableSummary) {
        const checkedSources = SOURCE_ORDER.filter(
            s => sourceStatuses[s] && !isSourceUnavailable(sourceStatuses[s]) && sourceStatuses[s]?.status !== 'skipped'
        );
        return `Not found in ${checkedSources.join(', ')}; unavailable sources: ${unavailableSummary}`;
    }
    return 'Title not found in any source (CrossRef, OpenAlex, Semantic Scholar, arXiv, OpenReview, PubMed, Open Library, DBLP)';
};

/**
 * Check reference against ALL sources simultaneously (CrossRef, Semantic Scholar, OpenAlex, arXiv, DBLP).
 * If a DOI or arXiv ID is present, resolves directly for 100% accuracy.
 * Picks the best result across all sources using a unified scoring function.
 */
const _checkWithFallback = async (query: string, expected?: ExpectedMetadata, originalQuery?: string): Promise<CheckResult> => {
    // Auto-parse structured plain-text references when expected metadata is not explicitly provided
    let effectiveExpected = expected;
    let autoParsedExpected: ExpectedMetadata | undefined;
    if (!effectiveExpected?.title && !originalQuery) {
        const autoParsed = parsePlainTextRef(query);
        if (autoParsed.title && autoParsed.title.length > 5 && autoParsed.title.length < query.length * 0.92) {
            autoParsedExpected = {
                title: autoParsed.title,
                // The parser can cut an author list short ("P. Simard, B. Victorri,
                // Y. LeCun, and J. Denker" becomes "Simard, B"), and the author
                // checks would then flag a correct reference. Authors of a raw
                // string are compared on the whole string, as before the parse.
                authors: undefined,
                journal: autoParsed.journal,
                year: autoParsed.year,
                doi: autoParsed.doi
            };
        }
    }

    const domesticFlags = detectDomesticReferenceHeuristics(originalQuery || query, effectiveExpected || autoParsedExpected);

    // The parse came with the checks for domestic (Chinese) references, which
    // need the cited journal. On other raw strings it can also cut the title
    // short ("Are we ready for Autonomous Driving? The KITTI Vision Benchmark
    // Suite" becomes "The KITTI Vision Benchmark Suite, Computer Vision and
    // Pattern Recognition)"), and the record the sources return is then
    // rejected. Those strings are compared whole, as before the parse.
    if (autoParsedExpected && domesticFlags.isSuspectedChineseOrDomestic) {
        effectiveExpected = autoParsedExpected;
    }

    // ===== DOI DIRECT LOOKUP =====
    // If the query or expected metadata contains a DOI, try direct resolution first
    const queryDOI = (effectiveExpected?.doi ? extractDOI(effectiveExpected.doi) : null) || extractDOI(originalQuery || query);
    let invalidDoiIssue = '';

    // A resolved identifier establishes which paper it points to, not that the
    // cited title is that paper's: the title is compared, as on the DOI path.
    const citedText = originalQuery || query;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const fromArxivRecord = (r: any, doi?: string): CheckResult => {
        const titleSim = Math.max(
            effectiveExpected?.title ? computeTitleSim(effectiveExpected.title, r.title) : 0,
            computeTitleSim(citedText, r.title)
        );
        const differs = titleSim < MIN_TITLE_SIMILARITY;
        return {
            exists: true,
            title: r.title,
            authors: r.authors.join(', '),
            authorList: r.authors,
            year: r.year?.toString() || '',
            journal: r.category ? `arXiv [${r.category}]` : 'arXiv preprint',
            url: r.url,
            doi: doi || r.doi || undefined,
            apa: formatArxivAPA(r),
            mla: formatArxivMLA(r),
            iso690: formatArxivISO690(r),
            bibtex: generateArxivBibTeX(r),
            source: 'Arxiv',
            matchConfidence: differs ? 50 : Math.min(100, titleSim + 5),
            titleMatchScore: titleSim,
            authorMatchScore: 100,
            journalMatchScore: 100,
            issues: differs ? [`⚠️ The arXiv identifier resolves to a different paper: "${r.title}"`] : []
        };
    };

    if (queryDOI) {
        // Check if this is an arXiv DOI (10.48550/arXiv.XXXX) — resolve via arXiv directly
        // Note: 10.48550/* DOIs are registered with DataCite, NOT CrossRef, so CrossRef works/ API never indexes them.
        const arxivFromDoi = queryDOI.match(/10\.48550\/arXiv\.([\d.]+)/i);
        if (arxivFromDoi) {
            const arxivDirectResult = await resolveArxivById(arxivFromDoi[1]);
            if (arxivDirectResult) {
                return attachSourceStatuses(fromArxivRecord(arxivDirectResult, queryDOI), {
                    CrossRef: { status: 'skipped' },
                    SemanticScholar: { status: 'skipped' },
                    OpenAlex: { status: 'skipped' },
                    Arxiv: { status: 'ok' },
                    DBLP: { status: 'skipped' }
                });
            } else {
                invalidDoiIssue = `⚠️ The provided DOI (${queryDOI}) is invalid or points to an unrelated article.`;
            }
        } else {
            const doiResult = await resolveByDOI(queryDOI, effectiveExpected, originalQuery || query);
            if (doiResult) {
                return attachSourceStatuses(doiResult, {
                    CrossRef: { status: 'ok' },
                    SemanticScholar: { status: 'skipped' },
                    OpenAlex: { status: 'skipped' },
                    Arxiv: { status: 'skipped' },
                    DBLP: { status: 'skipped' }
                });
            } else {
                invalidDoiIssue = `⚠️ The provided DOI (${queryDOI}) is invalid or points to an unrelated article.`;
            }
        }
    }

    // ===== ARXIV ID DIRECT LOOKUP =====
    // If the query contains an arXiv ID (e.g., arXiv:2301.12345), resolve it directly
    const arxivId = extractArxivId(originalQuery || query);
    if (arxivId && !queryDOI) { // Skip if we already tried via DOI
        const arxivDirectResult = await resolveArxivById(arxivId);
        if (arxivDirectResult) {
            return attachSourceStatuses(fromArxivRecord(arxivDirectResult), {
                CrossRef: { status: 'skipped' },
                SemanticScholar: { status: 'skipped' },
                OpenAlex: { status: 'skipped' },
                Arxiv: { status: 'ok' },
                OpenReview: { status: 'skipped' },
                PubMed: { status: 'skipped' },
                OpenLibrary: { status: 'skipped' },
                DBLP: { status: 'skipped' }
            });
        }
    }

    // ===== PUBMED PMID DIRECT LOOKUP =====
    const directPmid = extractPmid(originalQuery || query);
    if (directPmid && !queryDOI) {
        const pmDirect = await resolvePubMedByPmid(directPmid);
        if (pmDirect) {
            const citedTitle = cleanTitleForAPISearch(effectiveExpected?.title || extractLikelyTitle(query) || '');
            const titleSim = citedTitle.length > 5 ? computeTitleSim(citedTitle, pmDirect.title) : 95;
            const differs = citedTitle.length > 5 && titleSim < 60;
            const pmIssues: string[] = [];
            if (differs) pmIssues.push(`⚠️ The PMID (${directPmid}) resolves to a different paper: "${pmDirect.title}"`);
            if (pmDirect.isRetracted) pmIssues.push('🚨 RETRACTED: PubMed indexes this publication as retracted');
            if (pmDirect.hasExpressionOfConcern) pmIssues.push('⚠️ Expression of Concern recorded on PubMed');
            if (pmDirect.hasErratum) pmIssues.push('ℹ️ Published Erratum / Correction recorded on PubMed');
            return attachSourceStatuses({
                exists: true,
                title: pmDirect.title,
                authors: pmDirect.authors.join(', '),
                authorList: pmDirect.authors,
                year: pmDirect.year?.toString() || '',
                journal: pmDirect.journal,
                url: pmDirect.url,
                doi: pmDirect.doi,
                retracted: pmDirect.isRetracted,
                expressionOfConcern: pmDirect.hasExpressionOfConcern,
                hasErratum: pmDirect.hasErratum,
                editorialNotices: pmDirect.editorialNotices,
                apa: formatPubMedAPA(pmDirect),
                mla: formatPubMedMLA(pmDirect),
                iso690: formatPubMedISO690(pmDirect),
                bibtex: generatePubMedBibTeX(pmDirect),
                source: 'PubMed',
                matchConfidence: differs ? 50 : Math.min(100, titleSim + 5),
                titleMatchScore: titleSim,
                authorMatchScore: 100,
                journalMatchScore: 100,
                issues: pmIssues
            }, {
                CrossRef: { status: 'skipped' },
                SemanticScholar: { status: 'skipped' },
                OpenAlex: { status: 'skipped' },
                Arxiv: { status: 'skipped' },
                OpenReview: { status: 'skipped' },
                PubMed: { status: 'ok' },
                OpenLibrary: { status: 'skipped' },
                DBLP: { status: 'skipped' }
            });
        }
    }

    // ===== ISBN DIRECT BOOK LOOKUP =====
    const directIsbn = extractIsbn(originalQuery || query);
    if (directIsbn && !queryDOI) {
        const citedTitle = cleanTitleForAPISearch(effectiveExpected?.title || extractLikelyTitle(query) || '');
        const bookDirect = await resolveBookByIsbn(directIsbn, effectiveExpected?.year);
        if (bookDirect) {
            const cleanBookTitle = bookDirect.title
                .replace(/\s*\([^)]*(?:series|statistics|edition|texts|monographs|library|collection|vol\.?|volume)[^)]*\)\s*$/i, '')
                .trim();
            if (citedTitle && computeTitleSim(citedTitle, cleanBookTitle) > computeTitleSim(citedTitle, bookDirect.title)) {
                bookDirect.title = cleanBookTitle;
            }
            const titleSim = citedTitle.length > 5 ? computeTitleSim(citedTitle, bookDirect.title) : 95;
            const differs = citedTitle.length > 5 && titleSim < 55;
            return attachSourceStatuses({
                exists: true,
                title: bookDirect.title,
                authors: bookDirect.authors.join(', '),
                authorList: bookDirect.authors,
                year: bookDirect.year?.toString() || '',
                journal: bookDirect.publisher,
                url: bookDirect.url,
                apa: formatBookAPA(bookDirect),
                mla: formatBookMLA(bookDirect),
                iso690: formatBookISO690(bookDirect),
                bibtex: generateBookBibTeX(bookDirect),
                source: 'OpenLibrary',
                matchConfidence: differs ? 50 : Math.min(100, titleSim + 5),
                titleMatchScore: titleSim,
                authorMatchScore: 100,
                journalMatchScore: 90,
                issues: differs ? [`⚠️ The ISBN (${directIsbn}) resolves to a different book: "${bookDirect.title}"`] : []
            }, {
                CrossRef: { status: 'skipped' },
                SemanticScholar: { status: 'skipped' },
                OpenAlex: { status: 'skipped' },
                Arxiv: { status: 'skipped' },
                OpenReview: { status: 'skipped' },
                PubMed: { status: 'skipped' },
                OpenLibrary: { status: 'ok' },
                DBLP: { status: 'skipped' }
            });
        }
    }

    const title = cleanTitleForAPISearch(effectiveExpected?.title || extractLikelyTitle(query) || query);

    // Extract expected year from query if not explicitly provided
    const extractSource = originalQuery || query;
    const extractedYears = !effectiveExpected?.year ? Array.from(extractSource.match(/\b(19|20)\d{2}\b/g) || []) : [];
    const expectedYear = effectiveExpected?.year || (extractedYears.length > 0 ? String(extractedYears[0]) : undefined);
    const expectedJournal = effectiveExpected?.journal;
    const expectedAuthors = effectiveExpected?.authors;

    // ===== FUTURE YEAR VALIDATION =====
    const currentYear = new Date().getFullYear();
    const futureYearIssues: string[] = [];
    if (expectedYear && parseInt(expectedYear) > currentYear + 1) {
        futureYearIssues.push(`⚠️ Year ${expectedYear} is in the future — verify this is correct`);
    }

    // Determine search title for fallback sources (clean it up for better API results)
    const fallbackSearchTitle = cleanTitleForAPISearch(effectiveExpected?.title || extractLikelyTitle(query) || query);
    
    // For DBLP and ArXiv, using the first author's last name improves precision
    // and prevents them from returning newer unrelated papers with the same title.
    let precisionSearchTitle = fallbackSearchTitle;
    let firstAuthorSurname: string | undefined;
    if (expectedAuthors) {
        const firstAuthor = expectedAuthors.split(/,| and /)[0].trim().split(/\s+/).pop();
        if (firstAuthor && firstAuthor.length > 1) { // > 1 handles 2-letter names like "Ho", "Li", "Wu"
            firstAuthorSurname = firstAuthor;
            precisionSearchTitle = `${fallbackSearchTitle} ${firstAuthor}`;
        }
    }

    // ===== FIRE PRIMARY REQUESTS IN PARALLEL =====
    // Query CrossRef and OpenAlex first (both have generous polite-pool rate limits and full CORS support).
    // Semantic Scholar, arXiv, and DBLP are queried LAZILY only if CrossRef + OpenAlex fail to find
    // a high-confidence match — conserving Semantic Scholar's strict anonymous rate limit, respecting
    // arXiv's 3-second pacing, and avoiding unnecessary DBLP requests on already-verified citations.
    // When no expected metadata is available (Quick Check), use the clean extracted title
    // for CrossRef too — prevents matching on journal/author names in the raw query.
    const crossRefQuery = effectiveExpected ? `${fallbackSearchTitle} ${expectedAuthors || ''}`.trim() : fallbackSearchTitle;
    const crossRefPromise = checkReference(crossRefQuery, effectiveExpected, originalQuery || (effectiveExpected ? undefined : query));
    const oaPromise = safeStatusCall(searchOpenAlexWithStatus(fallbackSearchTitle, expectedYear, expectedAuthors || (originalQuery || query)));

    // Await only CrossRef and OpenAlex first
    const [crossRefResult, oaOutcome] = await Promise.all([crossRefPromise, oaPromise]);
    const oaResult = oaOutcome.data;

    const sourceStatuses: SourceStatusMap = {
        CrossRef: crossRefResult.sourceStatuses?.CrossRef || (crossRefResult.exists ? { status: 'ok' } : { status: 'not_found' }),
        SemanticScholar: { status: 'skipped' },
        OpenAlex: oaOutcome.status,
        Arxiv: { status: 'skipped' },
        OpenReview: { status: 'skipped' },
        PubMed: { status: 'skipped' },
        OpenLibrary: { status: 'skipped' },
        DBLP: { status: 'skipped' }
    };

    // Helper: if a candidate's DOI matches queryDOI, the DOI is valid (e.g. DataCite/arXiv DOI indexed in OpenAlex/SS)
    const doiMatchesCandidate = (candidateDoi?: string): boolean => {
        if (!queryDOI || !candidateDoi) return false;
        const cleanCand = candidateDoi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').trim().toLowerCase();
        return cleanCand === queryDOI.toLowerCase();
    };

    // Helper: check if a candidate conflicts with an explicit domestic/translated Chinese journal
    const isConflictingDomesticVenue = (candidateJournal: string | undefined, titleSim: number, authorSim: number, candidateYear?: string): boolean => {
        if (!domesticFlags.isSuspectedChineseOrDomestic) return false;
        // If explicit [in Chinese] or Chinese university journal is cited, require strong journal or near-exact title+author match
        if ((domesticFlags.hasChineseMarkers || domesticFlags.isTypicalChineseUniversityJournal) && expectedJournal) {
            if (candidateJournal && candidateJournal.trim().length > 0) {
                const jSim = scoreVenueSimilarity(expectedJournal, candidateJournal);
                if (jSim < 50 && (titleSim < 95 || authorSim < 90)) {
                    return true;
                }
            } else if (domesticFlags.hasChineseMarkers && (titleSim < 90 || authorSim < 85)) {
                return true;
            }
        }
        // For GB/T 7714 references (e.g., [J]) with an explicit journal, reject candidates from a completely different venue
        // when the year also mismatches or the title is not an exact match
        if (domesticFlags.hasGBT7714Markers && expectedJournal && candidateJournal && candidateJournal.trim().length > 0) {
            const jSim = scoreVenueSimilarity(expectedJournal, candidateJournal);
            const yearMismatch = Boolean(expectedYear && candidateYear && expectedYear !== candidateYear);
            if (jSim < 45 && (yearMismatch || titleSim < 95 || authorSim < 85)) {
                return true;
            }
        }
        return false;
    };

    // ===== BUILD CANDIDATE LIST =====
    interface Candidate {
        source: 'CrossRef' | 'SemanticScholar' | 'OpenAlex' | 'Arxiv' | 'OpenReview' | 'PubMed' | 'OpenLibrary' | 'DBLP';
        result: CheckResult;
        score: number;
        titleSim: number;
    }

    const candidates: Candidate[] = [];

    // --- CrossRef candidate ---
    // Note: Step 2 specifies that when CrossRef returns Not Found or confidence/similarity < 65% (0.65),
    // we should fall back to OpenAlex.
    if (
        crossRefResult.exists &&
        (!domesticFlags.isSuspectedChineseOrDomestic || crossRefResult.matchConfidence >= OPENALEX_FALLBACK_THRESHOLD) &&
        !isConflictingDomesticVenue(crossRefResult.journal, crossRefResult.titleMatchScore, crossRefResult.authorMatchScore, crossRefResult.year)
    ) {
        candidates.push({
            source: 'CrossRef',
            result: crossRefResult,
            score: scoreCandidateResult(
                crossRefResult.titleMatchScore,
                crossRefResult.authorMatchScore,
                crossRefResult.year,
                crossRefResult.journal,
                expectedYear,
                expectedJournal
            ),
            titleSim: crossRefResult.titleMatchScore
        });
    }

    // --- OpenAlex candidate (Step 2 cascading fallback) ---
    if (oaResult) {
        const oaTitleSim = Math.max(
            computeTitleSim(title, oaResult.title),
            computeOpenAlexTitleSimilarity(title, oaResult.title),
            oaResult.titleSimilarityScore || 0
        );
        const oaAuthorEval = matchOpenAlexAuthors(expectedAuthors || (originalQuery || query), oaResult.authors);
        const oaAuthorSim = oaAuthorEval.authorMatchScore;

        // Accept OpenAlex match when title similarity >= 65% (0.65) AND at least one author matches
        const meetsOpenAlexThreshold =
            (oaTitleSim >= MIN_TITLE_SIMILARITY || (oaTitleSim >= OPENALEX_FALLBACK_THRESHOLD && oaAuthorEval.hasAuthorMatch)) &&
            (!expectedAuthors || oaResult.authors.length === 0 || oaAuthorEval.hasAuthorMatch) &&
            !isConflictingDomesticVenue(oaResult.journal, oaTitleSim, oaAuthorSim, oaResult.year?.toString());

        if (meetsOpenAlexThreshold) {
            let oaScore = scoreCandidateResult(
                oaTitleSim,
                oaAuthorSim,
                oaResult.year?.toString(),
                oaResult.journal,
                expectedYear,
                expectedJournal
            );

            // When domestic/Chinese reference heuristics are triggered and CrossRef failed (or had low confidence),
            // prioritize OpenAlex (which indexes MAG/CNKI records)
            const crossRefAccepted = candidates.some(c => c.source === 'CrossRef');
            if (domesticFlags.isSuspectedChineseOrDomestic && !crossRefAccepted) {
                oaScore += 15;
            }
            
            const confidence = Math.round((oaTitleSim * 2 + oaAuthorSim) / 3);
            const oaIssues: string[] = [];
            if (!crossRefAccepted && domesticFlags.isSuspectedChineseOrDomestic) {
                oaIssues.push('Verified via OpenAlex fallback (non-DOI / domestic record indexed in OpenAlex/MAG)');
            }
            if (oaAuthorSim < 50) {
                oaIssues.push('Author Mismatch in OpenAlex fallback');
            }
            const cleanOaDoi = oaResult.doi ? oaResult.doi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '') : undefined;

            candidates.push({
                source: 'OpenAlex',
                result: {
                    exists: true,
                    title: oaResult.title,
                    authors: oaResult.authors.join(', '),
                    authorList: oaResult.authors,
                    year: oaResult.year?.toString() || '',
                    journal: oaResult.journal,
                    url: oaResult.url,
                    doi: cleanOaDoi || undefined,
                    citations: oaResult.citations,
                    retracted: oaResult.isRetracted,
                    apa: formatOpenAlexAPA(oaResult),
                    mla: formatOpenAlexMLA(oaResult),
                    iso690: formatOpenAlexISO690(oaResult),
                    bibtex: generateOpenAlexBibTeX(oaResult),
                    source: 'OpenAlex',
                    matchConfidence: Math.min(100, confidence),
                    titleMatchScore: oaTitleSim,
                    authorMatchScore: oaAuthorSim,
                    journalMatchScore: oaResult.journal ? 85 : 50,
                    issues: oaIssues
                },
                score: oaScore,
                titleSim: oaTitleSim
            });
        }
    }

    if (invalidDoiIssue && candidates.some(c => c.titleSim >= 85 && doiMatchesCandidate(c.result.doi))) {
        invalidDoiIssue = '';
    }

    // ===== PICK THE BEST CANDIDATE =====
    let primaryBest: Candidate | null = null;
    if (candidates.length > 0) {
        candidates.sort((a, b) => b.score - a.score);
        primaryBest = candidates[0];

        // If CrossRef already has a high-confidence verified match (>= 85%), prefer CrossRef
        // unless another source is substantially better.
        const crossRefCandidate = candidates.find(c => c.source === 'CrossRef');
        if (
            crossRefCandidate &&
            crossRefCandidate.result.matchConfidence >= 85 &&
            crossRefCandidate.result.authorMatchScore >= 80 &&
            crossRefCandidate.titleSim >= 85 &&
            primaryBest.score <= crossRefCandidate.score + 15
        ) {
            primaryBest = crossRefCandidate;
        }
        
        // If the best primary match is very confident, return it immediately without waiting for fallbacks
        if (primaryBest.result.authorMatchScore >= 70 && primaryBest.titleSim >= 85) {
            const winner = primaryBest.result;
            if (futureYearIssues.length > 0) winner.issues = [...winner.issues, ...futureYearIssues];
            if (invalidDoiIssue) winner.issues.push(invalidDoiIssue);
            return attachSourceStatuses(winner, sourceStatuses);
        }
    }

    // ===== LAZY FALLBACK: QUERY SECONDARY REGISTRIES ONLY WHEN PRIMARY SOURCES FAIL =====
    // We arrive here if either neither CrossRef nor OpenAlex found a match, OR the best primary match had a poor author/title score
    const [ssOutcome, arxivOutcome, openReviewOutcome, pubMedOutcome, bookOutcome, dblpOutcome] = await Promise.all([
        safeStatusCall(searchSemanticScholarWithStatus(fallbackSearchTitle, expectedYear)),
        safeStatusCall(searchArxivWithStatus(fallbackSearchTitle, expectedYear, firstAuthorSurname)),
        safeStatusCall(searchOpenReviewWithStatus(fallbackSearchTitle, expectedYear)),
        safeStatusCall(searchPubMedWithStatus(fallbackSearchTitle, expectedYear)),
        safeStatusCall(searchBookWithStatus(fallbackSearchTitle, expectedYear, firstAuthorSurname)),
        safeStatusCall(searchDblpWithStatus(precisionSearchTitle, expectedYear))
    ]);
    const ssResult = ssOutcome.data;
    const arxivResult = arxivOutcome.data;
    const openReviewResult = openReviewOutcome.data;
    const pubMedResult = pubMedOutcome.data;
    const bookResult = bookOutcome.data;
    const dblpResult = dblpOutcome.data;
    sourceStatuses.SemanticScholar = ssOutcome.status;
    sourceStatuses.Arxiv = arxivOutcome.status;
    sourceStatuses.OpenReview = openReviewOutcome.status;
    sourceStatuses.PubMed = pubMedOutcome.status;
    sourceStatuses.OpenLibrary = bookOutcome.status;
    sourceStatuses.DBLP = dblpOutcome.status;
    const fallbackCandidates: Candidate[] = [];

    // --- Semantic Scholar candidate ---
    if (ssResult) {
        const ssTitleSim = computeTitleSim(title, ssResult.title);
        const ssAuthorEval = matchOpenAlexAuthors(expectedAuthors || (originalQuery || query), ssResult.authors);
        const ssAuthorSim = ssAuthorEval.authorMatchScore;

        if (
            ssTitleSim >= MIN_TITLE_SIMILARITY &&
            (!expectedAuthors || ssAuthorEval.hasAuthorMatch) &&
            !isConflictingDomesticVenue(ssResult.venue, ssTitleSim, ssAuthorSim, ssResult.year?.toString())
        ) {
            const ssScore = scoreCandidateResult(
                ssTitleSim,
                ssAuthorSim,
                ssResult.year?.toString(),
                ssResult.venue,
                expectedYear,
                expectedJournal
            );

            // Calculate overall confidence based on multiple fields, penalize if authors are completely wrong
            const confidence = Math.round((ssTitleSim * 2 + ssAuthorSim) / 3);

            fallbackCandidates.push({
                source: 'SemanticScholar',
                result: {
                    exists: true,
                    title: ssResult.title,
                    authors: ssResult.authors.join(', '),
                    authorList: ssResult.authors,
                    year: ssResult.year?.toString() || '',
                    journal: ssResult.venue,
                    url: ssResult.url,
                    doi: ssResult.externalIds?.DOI,
                    citations: ssResult.citationCount,
                    retracted: ssResult.isRetracted,
                    apa: formatSemanticScholarAPA(ssResult),
                    mla: formatSemanticScholarMLA(ssResult),
                    iso690: formatSemanticScholarISO690(ssResult),
                    bibtex: generateSemanticScholarBibTeX(ssResult),
                    source: 'SemanticScholar',
                    matchConfidence: Math.min(100, confidence),
                    titleMatchScore: ssTitleSim,
                    authorMatchScore: ssAuthorSim,
                    journalMatchScore: ssResult.venue ? 90 : 50,
                    issues: [
                        ...(ssAuthorSim < 50 ? ['Author Mismatch in Semantic Scholar fallback'] : []),
                        ...futureYearIssues
                    ]
                },
                score: ssScore,
                titleSim: ssTitleSim
            });
        }
    }

    // --- arXiv candidate ---
    if (arxivResult) {
        const arxivTitleSim = computeTitleSim(title, arxivResult.title);
        const arxivAuthorSim = computeAuthorSim(expectedAuthors || (originalQuery || query), arxivResult.authors);

        if (arxivTitleSim >= MIN_TITLE_SIMILARITY && !isConflictingDomesticVenue(arxivResult.category, arxivTitleSim, arxivAuthorSim)) {
            const arxivScore = scoreCandidateResult(arxivTitleSim, arxivAuthorSim, arxivResult.year?.toString(), arxivResult.category, expectedYear, expectedJournal);
            const confidence = Math.round((arxivTitleSim * 2 + arxivAuthorSim) / 3);
            fallbackCandidates.push({
                source: 'Arxiv',
                result: {
                    exists: true,
                    title: arxivResult.title,
                    authors: arxivResult.authors.join(', '),
                    authorList: arxivResult.authors,
                    year: arxivResult.year?.toString() || '',
                    journal: arxivResult.category ? `arXiv [${arxivResult.category}]` : 'arXiv preprint',
                    url: arxivResult.url,
                    doi: arxivResult.doi || undefined,
                    apa: formatArxivAPA(arxivResult),
                    mla: formatArxivMLA(arxivResult),
                    iso690: formatArxivISO690(arxivResult),
                    bibtex: generateArxivBibTeX(arxivResult),
                    source: 'Arxiv',
                    matchConfidence: Math.min(100, confidence),
                    titleMatchScore: arxivTitleSim,
                    authorMatchScore: arxivAuthorSim,
                    journalMatchScore: arxivResult.category ? 80 : 50,
                    issues: [
                        ...(arxivAuthorSim < 50 ? ['Author Mismatch in arXiv fallback'] : []),
                        ...futureYearIssues
                    ]
                },
                score: arxivScore,
                titleSim: arxivTitleSim
            });
        }
    }

    // --- OpenReview candidate (AI/ML conferences: NeurIPS, ICLR, ICML, TMLR, CVPR, DBLP-synced) ---
    if (openReviewResult) {
        const orTitleSim = computeTitleSim(title, openReviewResult.title);
        const orAuthorEval = matchOpenAlexAuthors(expectedAuthors || (originalQuery || query), openReviewResult.authors);
        const orAuthorSim = openReviewResult.authors.length > 0
            ? orAuthorEval.authorMatchScore
            : computeAuthorSim(expectedAuthors || (originalQuery || query), openReviewResult.authors);

        if (
            orTitleSim >= MIN_TITLE_SIMILARITY &&
            (!expectedAuthors || openReviewResult.authors.length === 0 || orAuthorEval.hasAuthorMatch) &&
            !isConflictingDomesticVenue(openReviewResult.venue, orTitleSim, orAuthorSim, openReviewResult.year?.toString())
        ) {
            const orScore = scoreCandidateResult(orTitleSim, orAuthorSim, openReviewResult.year?.toString(), openReviewResult.venue, expectedYear, expectedJournal);
            const confidence = Math.round((orTitleSim * 2 + orAuthorSim) / 3);
            fallbackCandidates.push({
                source: 'OpenReview',
                result: {
                    exists: true,
                    title: openReviewResult.title,
                    authors: openReviewResult.authors.join(', '),
                    authorList: openReviewResult.authors,
                    year: openReviewResult.year?.toString() || '',
                    journal: openReviewResult.venue,
                    url: openReviewResult.url,
                    apa: formatOpenReviewAPA(openReviewResult),
                    mla: formatOpenReviewMLA(openReviewResult),
                    iso690: formatOpenReviewISO690(openReviewResult),
                    bibtex: generateOpenReviewBibTeX(openReviewResult),
                    source: 'OpenReview',
                    matchConfidence: Math.min(100, confidence),
                    titleMatchScore: orTitleSim,
                    authorMatchScore: orAuthorSim,
                    journalMatchScore: openReviewResult.venue ? 85 : 50,
                    issues: [
                        ...(openReviewResult.authors.length > 0 && orAuthorSim < 50 ? ['Author Mismatch in OpenReview fallback'] : []),
                        ...futureYearIssues
                    ]
                },
                score: orScore,
                titleSim: orTitleSim
            });
        }
    }

    // --- PubMed candidate (Biomedicine & Life Sciences + Retraction/EoC/Erratum alerts) ---
    if (pubMedResult) {
        const pmTitleSim = computeTitleSim(title, pubMedResult.title);
        const pmAuthorEval = matchOpenAlexAuthors(expectedAuthors || (originalQuery || query), pubMedResult.authors);
        const pmAuthorSim = pmAuthorEval.authorMatchScore;

        if (
            pmTitleSim >= MIN_TITLE_SIMILARITY &&
            (!expectedAuthors || pubMedResult.authors.length === 0 || pmAuthorEval.hasAuthorMatch) &&
            !isConflictingDomesticVenue(pubMedResult.journal, pmTitleSim, pmAuthorSim, pubMedResult.year?.toString())
        ) {
            const pmScore = scoreCandidateResult(pmTitleSim, pmAuthorSim, pubMedResult.year?.toString(), pubMedResult.journal, expectedYear, expectedJournal);
            const confidence = Math.round((pmTitleSim * 2 + pmAuthorSim) / 3);
            const pmIssues: string[] = [
                ...(pmAuthorSim < 50 ? ['Author Mismatch in PubMed fallback'] : []),
                ...(pubMedResult.isRetracted ? ['🚨 RETRACTED: PubMed indexes this publication as retracted'] : []),
                ...(pubMedResult.hasExpressionOfConcern ? ['⚠️ Expression of Concern recorded on PubMed'] : []),
                ...(pubMedResult.hasErratum ? ['ℹ️ Published Erratum / Correction recorded on PubMed'] : []),
                ...futureYearIssues
            ];
            fallbackCandidates.push({
                source: 'PubMed',
                result: {
                    exists: true,
                    title: pubMedResult.title,
                    authors: pubMedResult.authors.join(', '),
                    authorList: pubMedResult.authors,
                    year: pubMedResult.year?.toString() || '',
                    journal: pubMedResult.journal,
                    url: pubMedResult.url,
                    doi: pubMedResult.doi,
                    retracted: pubMedResult.isRetracted,
                    expressionOfConcern: pubMedResult.hasExpressionOfConcern,
                    hasErratum: pubMedResult.hasErratum,
                    editorialNotices: pubMedResult.editorialNotices,
                    apa: formatPubMedAPA(pubMedResult),
                    mla: formatPubMedMLA(pubMedResult),
                    iso690: formatPubMedISO690(pubMedResult),
                    bibtex: generatePubMedBibTeX(pubMedResult),
                    source: 'PubMed',
                    matchConfidence: Math.min(100, confidence),
                    titleMatchScore: pmTitleSim,
                    authorMatchScore: pmAuthorSim,
                    journalMatchScore: pubMedResult.journal ? 90 : 50,
                    issues: pmIssues
                },
                score: pmScore,
                titleSim: pmTitleSim
            });
        }
    }

    // --- Open Library candidate (Books, Monographs, Manuals without DOIs) ---
    if (bookResult && bookResult.authors.length > 0) {
        const bookTitleSim = computeTitleSim(title, bookResult.title);
        const bookAuthorEval = matchOpenAlexAuthors(expectedAuthors || (originalQuery || query), bookResult.authors);
        const bookAuthorSim = bookAuthorEval.authorMatchScore;

        // Require stricter title >= 80% + author agreement for books to avoid false-positive short-title collisions
        if (
            bookTitleSim >= Math.max(MIN_TITLE_SIMILARITY, 80) &&
            bookAuthorEval.hasAuthorMatch &&
            bookAuthorSim >= 60 &&
            !isConflictingDomesticVenue(bookResult.publisher, bookTitleSim, bookAuthorSim, bookResult.year?.toString())
        ) {
            const bookScore = scoreCandidateResult(bookTitleSim, bookAuthorSim, bookResult.year?.toString(), bookResult.publisher, expectedYear, expectedJournal);
            const confidence = Math.round((bookTitleSim * 2 + bookAuthorSim) / 3);
            fallbackCandidates.push({
                source: 'OpenLibrary',
                result: {
                    exists: true,
                    title: bookResult.title,
                    authors: bookResult.authors.join(', '),
                    authorList: bookResult.authors,
                    year: bookResult.year?.toString() || '',
                    journal: bookResult.publisher,
                    url: bookResult.url,
                    apa: formatBookAPA(bookResult),
                    mla: formatBookMLA(bookResult),
                    iso690: formatBookISO690(bookResult),
                    bibtex: generateBookBibTeX(bookResult),
                    source: 'OpenLibrary',
                    matchConfidence: Math.min(100, confidence),
                    titleMatchScore: bookTitleSim,
                    authorMatchScore: bookAuthorSim,
                    journalMatchScore: 80,
                    issues: [...futureYearIssues]
                },
                score: bookScore,
                titleSim: bookTitleSim
            });
        }
    }

    // --- DBLP candidate ---
    if (dblpResult) {
        const dblpTitleSim = computeTitleSim(title, dblpResult.title);
        const dblpAuthorSim = computeAuthorSim(expectedAuthors || (originalQuery || query), dblpResult.authors);

        if (dblpTitleSim >= MIN_TITLE_SIMILARITY && !isConflictingDomesticVenue(dblpResult.venue, dblpTitleSim, dblpAuthorSim)) {
            const dblpScore = scoreCandidateResult(dblpTitleSim, dblpAuthorSim, dblpResult.year?.toString(), dblpResult.venue, expectedYear, expectedJournal);
            const confidence = Math.round((dblpTitleSim * 2 + dblpAuthorSim) / 3);
            fallbackCandidates.push({
                source: 'DBLP',
                result: {
                    exists: true,
                    title: dblpResult.title,
                    authors: dblpResult.authors.join(', '),
                    authorList: dblpResult.authors,
                    year: dblpResult.year?.toString() || '',
                    journal: dblpResult.venue,
                    url: dblpResult.eeUrl || dblpResult.url,
                    doi: dblpResult.doi || undefined,
                    apa: formatDblpAPA(dblpResult),
                    mla: formatDblpMLA(dblpResult),
                    iso690: formatDblpISO690(dblpResult),
                    bibtex: generateDblpBibTeX(dblpResult),
                    source: 'DBLP',
                    matchConfidence: Math.min(100, confidence),
                    titleMatchScore: dblpTitleSim,
                    authorMatchScore: dblpAuthorSim,
                    journalMatchScore: dblpResult.venue ? 85 : 50,
                    issues: [
                        ...(dblpAuthorSim < 50 ? ['Author Mismatch in DBLP fallback'] : []),
                        ...futureYearIssues
                    ]
                },
                score: dblpScore,
                titleSim: dblpTitleSim
            });
        }
    }

    // Merge fallback candidates into main pool and re-sort to find the absolute best
    candidates.push(...fallbackCandidates);

    if (invalidDoiIssue && candidates.some(c => c.titleSim >= 85 && doiMatchesCandidate(c.result.doi))) {
        invalidDoiIssue = '';
    }
    
    if (candidates.length > 0) {
        candidates.sort((a, b) => b.score - a.score);
        const best = candidates[0];
        const winner = best.result;

        if (futureYearIssues.length > 0) winner.issues = [...new Set([...winner.issues, ...futureYearIssues])];
        if (invalidDoiIssue) winner.issues.push(invalidDoiIssue);
        
        // If the best match is still below acceptance threshold, return NotFound
        const minThreshold = winner.source === 'OpenAlex' ? OPENALEX_FALLBACK_THRESHOLD : MIN_TITLE_SIMILARITY;
        if (winner.titleMatchScore < minThreshold) {
            return attachSourceStatuses({
                exists: false,
                source: 'NotFound',
                matchConfidence: 0,
                titleMatchScore: 0,
                authorMatchScore: 0,
                journalMatchScore: 0,
                issues: [buildNotFoundIssue(sourceStatuses)]
            }, sourceStatuses);
        }
        return attachSourceStatuses(winner, sourceStatuses);
    }

    // If nothing found in candidates, proceed to retry logic
    // ===== NO CANDIDATES FOUND — RETRY WITH EXTRACTED TITLE =====
    if (!effectiveExpected?.title && !originalQuery) {
        const extractedTitle = extractLikelyTitle(query);
        if (extractedTitle && extractedTitle !== query) {
            console.log(`[Retry] All sources failed, retrying with extracted title: "${extractedTitle}"`);
            const retryResult = await _checkWithFallback(extractedTitle, effectiveExpected, query);
            if (retryResult.exists) {
                if (invalidDoiIssue && !retryResult.issues.includes(invalidDoiIssue)) {
                    retryResult.issues.push(invalidDoiIssue);
                }
                return retryResult;
            }
        }
    }

    if (queryDOI) {
        return attachSourceStatuses({
            exists: true, // Force warning instead of NotFound
            title: effectiveExpected?.title || extractLikelyTitle(query) || "Unknown Title",
            authors: effectiveExpected?.authors || "",
            year: expectedYear || "",
            journal: expectedJournal || "",
            url: `https://doi.org/${queryDOI}`,
            doi: queryDOI,
            score: 0,
            source: 'NotFound',
            matchConfidence: 0, // This will make it a Partial Match (Warning)
            titleMatchScore: 0,
            authorMatchScore: 0,
            journalMatchScore: 0,
            issues: [invalidDoiIssue]
        }, sourceStatuses);
    }

    return attachSourceStatuses({
        exists: false,
        source: 'NotFound',
        matchConfidence: 0,
        titleMatchScore: 0,
        authorMatchScore: 0,
        journalMatchScore: 0,
        issues: [buildNotFoundIssue(sourceStatuses)]
    }, sourceStatuses);
};

/**
 * Assigns the Step 3 granular validation resolution state and UI tooltip
 * based on CrossRef/OpenAlex match status, API availability, and Chinese/domestic heuristic flags.
 */
export const assignGranularResolutionState = (
    result: CheckResult,
    domesticFlags: DomesticSourceFlags
): CheckResult => {
    result.domesticFlags = domesticFlags;

    if (result.exists) {
        if (result.source === 'OpenAlex' || result.fallbackSource === 'OpenAlex') {
            result.resolutionState = 'VERIFIED_OPENALEX';
            result.resolutionTooltip =
                'Matched via OpenAlex Fallback: Verified against OpenAlex/MAG index (common for non-DOI domestic/CNKI records).';
        } else if (result.source === 'CrossRef') {
            result.resolutionState = 'VERIFIED_CROSSREF';
            result.resolutionTooltip = 'Verified via CrossRef international DOI registry.';
        } else {
            result.resolutionState = 'VERIFIED_OTHER_FALLBACK';
            result.resolutionTooltip = `Verified via ${result.source} fallback registry.`;
        }
    } else {
        if (areAllQueriedSourcesUnavailable(result.sourceStatuses)) {
            result.resolutionState = 'SOURCE_UNAVAILABLE';
            const summary = formatUnavailableSourcesSummary(result.sourceStatuses);
            result.resolutionTooltip = summary
                ? `All queried bibliographic APIs were unavailable (${summary}). Retry later before treating as unverified.`
                : SOURCE_UNAVAILABLE_TOOLTIP;
        } else if (domesticFlags.isSuspectedChineseOrDomestic) {
            result.resolutionState = 'WARNING_DOMESTIC_TRANSLATED';
            result.resolutionTooltip = DOMESTIC_TRANSLATED_TOOLTIP;
            const markerNote = `Domestic/Translated markers detected: ${domesticFlags.detectedMarkers.join(', ')}`;
            if (!result.issues.includes(markerNote)) {
                result.issues = [markerNote, ...result.issues];
            }
        } else {
            result.resolutionState = 'UNVERIFIED_HIGH_RISK';
            const unavailableSummary = formatUnavailableSourcesSummary(result.sourceStatuses);
            result.resolutionTooltip = unavailableSummary
                ? `Not found in responding databases, but some sources were unavailable (${unavailableSummary}). Verify manually or retry.`
                : 'Failed on both CrossRef and OpenAlex, and no domestic/translation markers found (high probability of LLM citation hallucination).';
        }
    }

    return result;
};

const extractBibtexKey = (text?: string): string | undefined => {
    if (!text) return undefined;
    const m = text.match(/^\s*@\w+\s*\{\s*([^,\s}]+)\s*,/m);
    return m ? m[1].trim() : undefined;
};

const isVerified = (r: CheckResult): boolean => r.exists && r.matchConfidence > 80;

/**
 * References in styles that give no title (physics, astronomy) cannot be
 * matched on title. Crossref's bibliographic query is run on the full string
 * and a record is accepted only on agreement of first author, volume, first
 * page or article number, and year.
 */
const rescueByMetadata = async (text: string): Promise<CheckResult | null> => {
    try {
        const response = await fetch(`https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(text)}&rows=5`);
        if (!response.ok) return null;
        const items = (await response.json())?.message?.items || [];
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const item = items.find((it: any) => metadataAgreement(text, it));
        if (!item) return null;
        const year = item['published-print']?.['date-parts']?.[0]?.[0]?.toString()
            || item.published?.['date-parts']?.[0]?.[0]?.toString()
            || item.issued?.['date-parts']?.[0]?.[0]?.toString() || '';
        return {
            exists: true,
            title: crossrefTitle(item),
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            authors: (item.author || []).map((a: any) => a.family).join(', '),
            authorList: crossrefAuthors(item),
            year,
            journal: item['container-title']?.[0] || '',
            url: item.URL,
            doi: item.DOI,
            apa: formatAPA(item),
            mla: formatMLA(item),
            iso690: formatISO690(item),
            bibtex: generateBibTeX(item),
            source: 'CrossRef',
            matchConfidence: 90,
            titleMatchScore: 0,
            authorMatchScore: 100,
            journalMatchScore: 100,
            issues: ['Confirmed by first author, volume, page and year'],
            reason: 'metadata_match',
        };
    } catch {
        return null;
    }
};

const rescueRepository = async (text: string): Promise<CheckResult | null> => {
    const repo = await checkRepository(text);
    if (!repo) return null;
    return {
        exists: true,
        title: repo.name,
        url: repo.url,
        source: 'Web',
        matchConfidence: 85,
        titleMatchScore: 0,
        authorMatchScore: 0,
        journalMatchScore: 0,
        issues: ['Repository exists at the cited URL. Bibliographic databases do not index software or data repositories; confirm it is the work cited.'],
        reason: 'repository',
    };
};

/**
 * Three checks on the record the search selected. Each can only lower the
 * confidence: a verified record whose title the citation extends, whose
 * authors the citation does not match, or whose year the citation misstates
 * is shown as a partial match for the user to inspect.
 */
const applyAgreementChecks = (result: CheckResult, citedRaw: string | undefined, query: string, expected?: ExpectedMetadata): void => {
    const cap = (value: number, issue: string) => {
        result.matchConfidence = Math.min(result.matchConfidence, value);
        result.issues = [...(result.issues || []), issue];
    };
    const recordTitle = result.title || '';

    const surplus = titleSurplus(expected?.title || citedRaw || query, recordTitle);
    if (surplus.length >= 3) {
        cap(75, `Cited title adds words not in the record: "${surplus.join(' ')}"`);
    }

    const authorText = (citedRaw && segmentBeforeTitle(citedRaw, recordTitle)) || expected?.authors || null;
    const authors = authorAgreement(authorText, result.authorList);
    // Sources sometimes return incomplete author lists. When the record names
    // fewer authors than the citation, missing names are weak evidence, and
    // the check fires only if no cited name appears in the record at all.
    const recordShorter = (result.authorList?.length ?? 0) < authors.citedCount;
    if (authors.foreign.length >= 2 && (!recordShorter || authors.matched === 0)) {
        cap(70, `Cited authors not found in the record: ${authors.foreign.join(', ')}`);
    }

    // Years are read from the text as supplied when it is available: the
    // plain-text parser can take the year from an arXiv identifier (1904.09751).
    const gap = yearGap(citedRaw || expected?.year || query, result.year);
    const preprint = /arxiv|preprint|biorxiv|medrxiv|ssrn|\bcorr\b/i.test(result.journal || '');
    if (gap !== null && gap > (preprint ? 3 : 2)) {
        cap(70, `Cited year differs from the record's (${result.year}) by ${gap} years`);
    }
};

export const checkWithFallback = async (query: string, expected?: ExpectedMetadata, originalQuery?: string): Promise<CheckResult> => {
    // Compatibility composition turns typographic ligatures and full-width
    // forms into plain characters before anything is sent to a search API,
    // while keeping accented letters composed. A ligature left in the query
    // makes the APIs miss the paper even when the comparison would match it.
    // Line-break hyphenation carried over from PDF text ("interpretabil- ity")
    // is repaired at the same point: it is present in about a fifth of the
    // reference strings extracted from PDFs, and it defeats any comparison
    // of the cited title with the record's. Accents that the extraction has
    // separated from their letters ("R¨ost") are dropped before NFKC,
    // which would otherwise turn them into a space inside the word.
    const clean = (s: string) => dropSpacingAccents(s).normalize('NFKC').replace(/(\p{Ll})-\s+(\p{Ll})/gu, '$1$2');
    query = clean(query);
    if (originalQuery) originalQuery = clean(originalQuery);
    if (expected) {
        expected = {
            ...expected,
            title: expected.title ? clean(expected.title) : expected.title,
            authors: expected.authors ? clean(expected.authors) : expected.authors,
            journal: expected.journal ? clean(expected.journal) : expected.journal,
        };
    }

    // Check 24-hour local browser cache first (instant <1ms hit on reloads / revised manuscript re-runs)
    const cacheKey = buildResultCacheKey(query, expected, originalQuery);
    const cachedResult = getCachedCheckResult(cacheKey);
    if (cachedResult) {
        return { ...cachedResult, fromCache: true };
    }

    // The text as the user supplied it. When the caller passes only parsed
    // fields, the raw text is unknown and the checks that need it are skipped.
    const citedRaw = originalQuery ?? (expected ? undefined : query);
    const entry = citedRaw ? classifyEntry(citedRaw) : null;

    const rawRefForHeuristics = originalQuery || query;
    const autoParsed = !expected?.title ? parsePlainTextRef(rawRefForHeuristics) : undefined;
    const domesticFlags = detectDomesticReferenceHeuristics(rawRefForHeuristics, {
        title: expected?.title || autoParsed?.title,
        authors: expected?.authors || autoParsed?.authors,
        journal: expected?.journal || autoParsed?.journal,
        year: expected?.year || autoParsed?.year
    });

    let result = await _checkWithFallback(query, expected, originalQuery);

    if (!isVerified(result) && citedRaw && !entry) {
        const rescued = (await rescueByMetadata(citedRaw)) || (await rescueRepository(citedRaw));
        if (rescued) result = rescued;
    }

    if (result.exists && result.reason !== 'repository' && result.reason !== 'metadata_match') {
        applyAgreementChecks(result, citedRaw, query, expected);
    }

    // The metadata rescue accepts a record whose title words all appear in the
    // citation, which a real title followed by invented words satisfies. The
    // title-extension check applies to it as to any other match.
    if (result.exists && result.reason === 'metadata_match') {
        const surplus = titleSurplus(expected?.title || citedRaw || query, result.title || '');
        if (surplus.length >= 3) {
            result.matchConfidence = Math.min(result.matchConfidence, 75);
            result.issues = [...(result.issues || []), `Cited title adds words not in the record: "${surplus.join(' ')}"`];
        }
    }

    if (!isVerified(result) && citedRaw) {
        if (entry) {
            return {
                exists: false,
                source: 'NotFound',
                matchConfidence: 0,
                titleMatchScore: 0,
                authorMatchScore: 0,
                journalMatchScore: 0,
                reason: entry,
                sourceStatuses: result.sourceStatuses,
                unavailableSources: result.unavailableSources,
                issues: [entry === 'merged_entries'
                    ? 'This entry appears to contain several references run together, probably by PDF extraction. Split it and check each reference.'
                    : 'This entry does not look like a bibliographic reference (running text, a formula or a table), probably picked up by PDF extraction.'],
            };
        }
        if (!result.exists && hasWebLink(citedRaw)) {
            result.reason = 'web_resource';
            result.issues = ['Web resource: bibliographic databases do not index web pages. Follow the cited link to confirm it.'];
        }
    }

    const journalToCheck = result.journal || expected?.journal || autoParsed?.journal;
    if (journalToCheck) {
        if (isPredatory(journalToCheck)) {
            result.predatory = true;
        }
    }

    // Detect if a cited preprint (arXiv, bioRxiv, medRxiv, SSRN) now has a peer-reviewed journal/conference publication
    if (result.exists && !result.publishedVersion) {
        const upgrade = await detectPublishedVersionUpgrade(result, rawRefForHeuristics);
        if (upgrade) {
            result.publishedVersion = upgrade;
        }
    }

    // Preserve user's original BibTeX citation key (e.g., abbonato2026) if input was BibTeX
    const userCitationKey = expected?.citationKey || extractBibtexKey(originalQuery) || extractBibtexKey(query);
    if (userCitationKey) {
        if (result.bibtex) {
            result.bibtex = result.bibtex.replace(/^(@\w+\s*\{\s*)[^,\s]+(\s*,)/, `$1${userCitationKey}$2`);
        }
        if (result.correctedBibtex) {
            result.correctedBibtex = result.correctedBibtex.replace(/^(@\w+\s*\{\s*)[^,\s]+(\s*,)/, `$1${userCitationKey}$2`);
        }
        if (result.publishedVersion?.bibtex) {
            result.publishedVersion.bibtex = result.publishedVersion.bibtex.replace(
                /^(@\w+\s*\{\s*)[^,\s]+(\s*,)/,
                `$1${userCitationKey}$2`
            );
        }
    }

    const finalResult = assignGranularResolutionState(result, domesticFlags);
    setCachedCheckResult(cacheKey, finalResult);
    return finalResult;
};
