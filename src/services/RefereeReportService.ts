/**
 * Referee Report Paragraph Generator
 *
 * Produces a neutral, concise, publication-grade summary paragraph in formal academic English
 * ready for peer reviewers and associate editors to paste directly into review forms.
 */

import type { CheckResult } from './SearchService';
import type { InTextCrossCheckReport } from './InTextCitationService';

export interface RefereeReportItem {
    ref: string;
    result?: CheckResult;
    duplicateOf?: number;
}

const shortRefPreview = (raw: string, result?: CheckResult): string => {
    if (result?.title) {
        const firstAuthor = result.authors?.split(',')[0]?.trim();
        const year = result.year ? ` (${result.year})` : '';
        const shortTitle = result.title.length > 55 ? `${result.title.slice(0, 52)}...` : result.title;
        return firstAuthor ? `${firstAuthor}${year} "${shortTitle}"` : `"${shortTitle}"${year}`;
    }
    const clean = raw.replace(/\s+/g, ' ').trim();
    return clean.length > 75 ? `"${clean.slice(0, 72)}..."` : `"${clean}"`;
};

export const generateRefereeReportParagraph = (
    items: readonly RefereeReportItem[],
    inTextReport?: InTextCrossCheckReport | null
): string => {
    const checked = items
        .map((item, idx) => ({ index: idx + 1, item, result: item.result }))
        .filter((x): x is { index: number; item: RefereeReportItem; result: CheckResult } => Boolean(x.result));

    if (checked.length === 0) {
        return 'No references have been verified yet.';
    }

    const verified = checked.filter(x => x.result.exists && x.result.matchConfidence > 80 && !x.result.retracted && !x.result.predatory);
    const retracted = checked.filter(x => Boolean(x.result.retracted));
    const concerns = checked.filter(x => Boolean(x.result.expressionOfConcern));
    const predatory = checked.filter(x => Boolean(x.result.predatory));
    const discrepancies = checked.filter(
        x => x.result.exists && x.result.matchConfidence <= 80 && !x.result.retracted
    );
    const domestic = checked.filter(
        x => !x.result.exists && (x.result.resolutionState === 'WARNING_DOMESTIC_TRANSLATED' || Boolean(x.result.domesticFlags?.isSuspectedChineseOrDomestic))
    );
    const unlocated = checked.filter(
        x =>
            !x.result.exists &&
            x.result.resolutionState !== 'SOURCE_UNAVAILABLE' &&
            x.result.resolutionState !== 'WARNING_DOMESTIC_TRANSLATED' &&
            !x.result.domesticFlags?.isSuspectedChineseOrDomestic &&
            x.result.reason !== 'web_resource'
    );
    const preprintUpgrades = checked.filter(x => Boolean(x.result.publishedVersion));
    const duplicates = checked.filter(x => x.item.duplicateOf !== undefined);

    const sentences: string[] = [];

    sentences.push(
        `Bibliographic verification was conducted across ${checked.length} reference${checked.length === 1 ? '' : 's'} against Crossref, OpenAlex, Semantic Scholar, arXiv, OpenReview, PubMed, and Open Library: ${verified.length} of ${checked.length} entries were confirmed without metadata issues.`
    );

    if (retracted.length > 0) {
        const list = retracted
            .map(x => `Ref. #${x.index} (${shortRefPreview(x.item.ref, x.result)})`)
            .join('; ');
        sentences.push(
            `CRITICAL — ${retracted.length} cited work${retracted.length === 1 ? ' is' : 's are'} indexed as RETRACTED: ${list}. Please review whether citing retracted findings remains appropriate and explicitly note the retraction status if retained.`
        );
    }

    if (concerns.length > 0) {
        const list = concerns.map(x => `Ref. #${x.index} (${shortRefPreview(x.item.ref, x.result)})`).join('; ');
        sentences.push(
            `Editorial notice: ${concerns.length} entry carries an Expression of Concern on PubMed (${list}).`
        );
    }

    if (predatory.length > 0) {
        const list = predatory.map(x => `Ref. #${x.index} (${x.result.journal || shortRefPreview(x.item.ref, x.result)})`).join('; ');
        sentences.push(
            `Venue quality note: ${predatory.length} entry appears in a venue flagged on predatory-journal watchlists (${list}); please verify editorial rigor.`
        );
    }

    if (discrepancies.length > 0) {
        const list = discrepancies
            .slice(0, 12)
            .map(x => {
                const detail = x.result.issues?.[0]?.replace(/^(?:⚠️?|🚨|ℹ️?|•|\s)+/u, '') || `confidence ${x.result.matchConfidence}%`;
                return `Ref. #${x.index} (${detail})`;
            })
            .join('; ');
        const more = discrepancies.length > 12 ? ` (+${discrepancies.length - 12} more)` : '';
        sentences.push(
            `${discrepancies.length} reference${discrepancies.length === 1 ? ' exhibits' : 's exhibit'} metadata discrepancies requiring correction (author list, publication year, venue, or DOI): ${list}${more}.`
        );
    }

    if (unlocated.length > 0) {
        const list = unlocated
            .slice(0, 12)
            .map(x => `Ref. #${x.index} (${shortRefPreview(x.item.ref)})`)
            .join('; ');
        const more = unlocated.length > 12 ? ` (+${unlocated.length - 12} more)` : '';
        sentences.push(
            `${unlocated.length} reference${unlocated.length === 1 ? '' : 's'} could not be located in any queried bibliographic database and should be verified by the authors against primary sources (or supplied with valid DOIs/URLs): ${list}${more}.`
        );
    }

    if (domestic.length > 0) {
        const refs = domestic.map(x => `#${x.index}`).join(', ');
        sentences.push(
            `${domestic.length} non-DOI domestic/translated entry (${refs}) could not be confirmed in international registries and should be checked directly in its domestic index (e.g., CNKI/Wanfang).`
        );
    }

    if (preprintUpgrades.length > 0) {
        const list = preprintUpgrades
            .slice(0, 6)
            .map(x => `Ref. #${x.index} -> ${x.result.publishedVersion!.venue} (${x.result.publishedVersion!.year})`)
            .join('; ');
        sentences.push(
            `Note: ${preprintUpgrades.length} cited preprint${preprintUpgrades.length === 1 ? ' now has' : 's now have'} a formal peer-reviewed version available (${list}).`
        );
    }

    if (duplicates.length > 0) {
        const list = duplicates.map(x => `#${x.index} (duplicate of #${x.item.duplicateOf})`).join(', ');
        sentences.push(`Duplicate bibliography entries detected: ${list}.`);
    }

    if (inTextReport) {
        const crossParts: string[] = [];
        if (inTextReport.missingFromBibliography.length > 0) {
            const labels = inTextReport.missingFromBibliography.slice(0, 8).map(m => m.label).join(', ');
            crossParts.push(
                `${inTextReport.missingFromBibliography.length} in-text citation${inTextReport.missingFromBibliography.length === 1 ? '' : 's'} without a corresponding bibliography entry (${labels})`
            );
        }
        if (inTextReport.uncitedInBody.length > 0) {
            const labels = inTextReport.uncitedInBody.slice(0, 8).map(u => `#${u.index} ${u.label}`).join(', ');
            crossParts.push(
                `${inTextReport.uncitedInBody.length} bibliography entr${inTextReport.uncitedInBody.length === 1 ? 'y' : 'ies'} not matched in the manuscript body (${labels})`
            );
        }
        if (crossParts.length > 0) {
            sentences.push(`In-text vs. bibliography cross-check identified ${crossParts.join(' and ')}.`);
        }
    }

    return sentences.join(' ');
};
