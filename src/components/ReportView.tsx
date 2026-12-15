import React, { useState, useMemo } from 'react';
import {
    DOMESTIC_TRANSLATED_TOOLTIP,
    SOURCE_UNAVAILABLE_TOOLTIP,
    formatUnavailableSourcesSummary,
    type CheckResult
} from '../services/SearchService';
import { generateBibFileContent, generateAPAFileContent, generateRISFileContent, downloadBibFile, downloadFile, copyToClipboard, downloadExcelFile } from '../services/BibExportService';
import { generateRefereeReportParagraph } from '../services/RefereeReportService';
import { CheckCircle, XCircle, AlertTriangle, ExternalLink, Search, Copy, Check, FileText, ArrowLeft, Download, Printer, Filter, FileSpreadsheet, Mail, BookOpen, Calendar } from 'lucide-react';

type FilterType = 'all' | 'verified' | 'partial' | 'mismatch' | 'domestic' | 'notfound' | 'issues';

interface ReportItem {
    ref: string;
    result?: CheckResult;
    duplicateOf?: number;
}

interface ReportViewProps {
    items: ReportItem[];
    onBack: () => void;
}

/**
 * Build a Google Scholar search URL from a reference string
 */
const getGoogleScholarUrl = (reference: string): string => {
    const cleaned = reference
        .replace(/https?:\/\/[^\s]+/gi, '')              // Remove URLs
        .replace(/\b10\.\d{4,9}\/[-._;()/:A-Z0-9]+\b/gi, '') // Remove bare DOIs
        .replace(/doi:\s*/gi, '')                        // Remove dangling "doi:" text
        .replace(/[@{}]/g, '')                           // Remove BibTeX artifacts
        .replace(/\s{2,}/g, ' ')                         // Collapse multiple spaces
        .trim()
        .slice(0, 200);                                  // Google Scholar has query length limits
    return `https://scholar.google.com/scholar?q=${encodeURIComponent(cleaned)}`;
};

const getBaiduScholarUrl = (reference: string): string => {
    let titleCandidate = reference;

    const bibTitleMatch = reference.match(/title\s*=\s*[{"]([^}"]+)[}"]/i);
    if (bibTitleMatch) {
        titleCandidate = bibTitleMatch[1];
    } else {
        const gbtSplit = reference.split(/\[\s*(?:J|M|D|C|R|S|P|N|Z|EB\/OL)\s*\]/i);
        if (gbtSplit.length > 1 && gbtSplit[0].trim().length > 8) {
            const beforeGbt = gbtSplit[0].trim();
            const afterYear = beforeGbt.replace(/^.*?\(\d{4}[a-z]?\)\.\s*/i, '');
            if (afterYear !== beforeGbt && afterYear.trim().length > 8) {
                titleCandidate = afterYear.trim();
            } else {
                const parts = beforeGbt.split(/\.\s+/);
                titleCandidate = parts[parts.length - 1].trim();
            }
        }
    }

    const cleaned = titleCandidate
        .replace(/\[\s*(?:J|M|D|C|R|S|P|N|Z|EB\/OL)\s*\]/gi, '')
        .replace(/\[(in\s+)?chinese\]|\((in\s+)?chinese\)/gi, '')
        .replace(/https?:\/\/[^\s]+/gi, '')
        .replace(/[@{}]/g, '')
        .replace(/\s{2,}/g, ' ')
        .trim()
        .slice(0, 160);
    return `https://xueshu.baidu.com/s?wd=${encodeURIComponent(cleaned)}`;
};

/**
 * Small copy button with feedback
 */
const CopyBtn: React.FC<{ text: string; label: string; className?: string }> = ({ text, label, className = '' }) => {
    const [copied, setCopied] = useState(false);

    const handleCopy = async () => {
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch { /* ignore */ }
    };

    return (
        <button
            onClick={handleCopy}
            className={`inline-flex items-center space-x-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-all duration-200 ${className}`}
        >
            {copied ? <Check size={12} className="text-green-600 dark:text-emerald-400" /> : <Copy size={12} />}
            <span>{copied ? 'Copied!' : label}</span>
        </button>
    );
};

/**
 * Status icon + label
 */
const StatusBadge: React.FC<{ result: CheckResult }> = ({ result }) => {
    if (result.retracted) {
        return (
            <span className="inline-flex items-center space-x-1 px-2.5 py-1 bg-red-100 dark:bg-rose-500/15 text-red-700 dark:text-rose-400 rounded-full text-xs font-bold">
                <AlertTriangle size={12} />
                <span>RETRACTED</span>
            </span>
        );
    }
    if (!result.exists) {
        if (result.resolutionState === 'SOURCE_UNAVAILABLE') {
            return (
                <span
                    className="inline-flex items-center space-x-1 px-2.5 py-1 bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-500/30 rounded-full text-xs font-bold cursor-help"
                    title={result.resolutionTooltip || SOURCE_UNAVAILABLE_TOOLTIP}
                >
                    <AlertTriangle size={12} />
                    <span>Source Unavailable</span>
                </span>
            );
        }
        if (result.resolutionState === 'WARNING_DOMESTIC_TRANSLATED' || result.domesticFlags?.isSuspectedChineseOrDomestic) {
            return (
                <span
                    className="inline-flex items-center space-x-1 px-2.5 py-1 bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-500/30 rounded-full text-xs font-bold cursor-help"
                    title={result.resolutionTooltip || DOMESTIC_TRANSLATED_TOOLTIP}
                >
                    <AlertTriangle size={12} />
                    <span>WARNING_DOMESTIC_TRANSLATED</span>
                </span>
            );
        }
        return (
            <span className="inline-flex items-center space-x-1 px-2.5 py-1 bg-red-100 dark:bg-rose-500/15 text-red-700 dark:text-rose-400 rounded-full text-xs font-bold">
                <XCircle size={12} />
                <span>Not Found</span>
            </span>
        );
    }
    if (result.matchConfidence > 80) {
        return (
            <span className="inline-flex items-center space-x-1 px-2.5 py-1 bg-green-100 text-green-700 rounded-full text-xs font-bold">
                <CheckCircle size={12} />
                <span>Verified ({result.matchConfidence}%)</span>
            </span>
        );
    }
    if (result.matchConfidence > 50) {
        return (
            <span className="inline-flex items-center space-x-1 px-2.5 py-1 bg-yellow-100 text-yellow-700 rounded-full text-xs font-bold">
                <AlertTriangle size={12} />
                <span>Partial Match ({result.matchConfidence}%)</span>
            </span>
        );
    }
    return (
        <span className="inline-flex items-center space-x-1 px-2.5 py-1 bg-orange-100 text-orange-700 rounded-full text-xs font-bold">
            <AlertTriangle size={12} />
            <span>Mismatch / Error</span>
        </span>
    );
};

export const ReportView: React.FC<ReportViewProps> = ({ items, onBack }) => {
    const [copyAllSuccess, setCopyAllSuccess] = useState(false);
    const [copyRefereeSuccess, setCopyRefereeSuccess] = useState(false);
    const [showRefereePreview, setShowRefereePreview] = useState(false);
    const [filter, setFilter] = useState<FilterType>('all');

    const results = useMemo(() => items.filter(i => i.result), [items]);
    const stats = useMemo(() => {
        const verified = results.filter(r => r.result!.exists && r.result!.matchConfidence > 80).length;
        const verifiedOpenAlex = results.filter(r => r.result!.exists && (r.result!.resolutionState === 'VERIFIED_OPENALEX' || r.result!.source === 'OpenAlex')).length;
        const partial = results.filter(r => r.result!.exists && r.result!.matchConfidence > 50 && r.result!.matchConfidence <= 80).length;
        const mismatch = results.filter(r => r.result!.exists && r.result!.matchConfidence <= 50).length;
        const domestic = results.filter(r => !r.result!.exists && (r.result!.resolutionState === 'WARNING_DOMESTIC_TRANSLATED' || r.result!.domesticFlags?.isSuspectedChineseOrDomestic)).length;
        const sourceUnavailable = results.filter(r => !r.result!.exists && r.result!.resolutionState === 'SOURCE_UNAVAILABLE').length;
        const withUnavailableSources = results.filter(r => !r.result!.exists && (r.result!.unavailableSources?.length || 0) > 0).length;
        const notFound = results.filter(r => !r.result!.exists && r.result!.resolutionState !== 'SOURCE_UNAVAILABLE').length;
        const withIssues = results.filter(r => r.result!.issues.length > 0).length;
        const retracted = results.filter(r => r.result!.retracted).length;
        return { verified, verifiedOpenAlex, partial, mismatch, domestic, sourceUnavailable, withUnavailableSources, notFound, withIssues, retracted, total: results.length };
    }, [results]);

    // Temporal distribution stats
    const temporalStats = useMemo(() => {
        const years = results
            .filter(r => r.result?.exists && r.result?.year)
            .map(r => parseInt(r.result!.year!))
            .filter(y => !isNaN(y) && y > 1800 && y < 2100);
        
        if (years.length === 0) return null;

        const oldest = Math.min(...years);
        const newest = Math.max(...years);
        const avgYear = Math.round(years.reduce((a, b) => a + b, 0) / years.length);
        
        // Citation stats
        const citations = results
            .filter(r => r.result?.exists && r.result?.citations !== undefined)
            .map(r => r.result!.citations!);
        const totalCitations = citations.reduce((a, b) => a + b, 0);
        const avgCitations = citations.length > 0 ? Math.round(totalCitations / citations.length) : null;

        return { oldest, newest, avgYear, span: newest - oldest, totalCitations, avgCitations, yearCount: years.length };
    }, [results]);

    const filteredItems = useMemo(() => {
        if (filter === 'all') return items;
        return items.filter(r => {
            if (!r.result) return true;
            switch (filter) {
                case 'verified': return r.result.exists && r.result.matchConfidence > 80;
                case 'partial': return r.result.exists && r.result.matchConfidence > 50 && r.result.matchConfidence <= 80;
                case 'mismatch': return r.result.exists && r.result.matchConfidence <= 50;
                case 'domestic': return !r.result.exists && (r.result.resolutionState === 'WARNING_DOMESTIC_TRANSLATED' || Boolean(r.result.domesticFlags?.isSuspectedChineseOrDomestic));
                case 'notfound': return !r.result.exists;
                case 'issues': return r.result.issues.length > 0;
                default: return true;
            }
        });
    }, [items, filter]);

    const refereeParagraph = useMemo(() => generateRefereeReportParagraph(items), [items]);

    const handleCopyRefereeReport = async () => {
        const success = await copyToClipboard(refereeParagraph);
        if (success) {
            setCopyRefereeSuccess(true);
            setTimeout(() => setCopyRefereeSuccess(false), 2200);
        }
    };

    const handleCopyAllBib = async () => {
        const allResults = items.map(i => i.result).filter((r): r is CheckResult => !!r);
        const bibContent = generateBibFileContent(allResults);
        const success = await copyToClipboard(bibContent);
        if (success) {
            setCopyAllSuccess(true);
            setTimeout(() => setCopyAllSuccess(false), 2000);
        }
    };

    const handlePrint = () => {
        window.print();
    };

    const handleExportExcel = async () => {
        await downloadExcelFile(items, 'Validation_Report.xlsx');
    };

    const handleEmailReport = () => {
        const statsStr = `Total: ${items.length}\nVerified: ${stats.verified}\nPartial: ${stats.partial}\nMismatch: ${stats.mismatch}\nDomestic/Translated Warning: ${stats.domestic}\nNot Found: ${stats.notFound}\nIssues: ${stats.withIssues}`;
        const subject = encodeURIComponent('Reference Validation Report');
        const body = encodeURIComponent(`Here is the summary of the validation report:\n\n${statsStr}\n\nPlease find the detailed Excel report attached (you need to download it first and attach it manually).`);
        window.location.href = `mailto:?subject=${subject}&body=${body}`;
    };

    return (
        <div className="bg-slate-50 dark:bg-[#0B1120] min-h-screen flex flex-col font-sans">
            {/* Header — hidden when printing */}
            <header className="bg-white dark:bg-slate-800/80 border-b dark:border-slate-700/50 px-4 py-3 shadow-sm sticky top-0 z-10 print:hidden">
                <div className="max-w-5xl mx-auto flex items-center justify-between">
                    <div className="flex items-center space-x-3">
                        <FileText className="text-indigo-600" size={20} />
                        <h1 className="font-bold text-lg text-slate-800 dark:text-slate-300/90">Validation Report</h1>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            onClick={handleCopyRefereeReport}
                            title="Copy formal neutral summary paragraph for journal peer review"
                            className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white dark:bg-amber-500/20 dark:text-amber-300 dark:hover:bg-amber-500/30 font-medium rounded-lg transition-colors flex items-center space-x-1.5 text-sm"
                        >
                            {copyRefereeSuccess ? <Check size={14} /> : <Copy size={14} />}
                            <span>{copyRefereeSuccess ? 'Referee Report Copied!' : 'Copy Referee Paragraph'}</span>
                        </button>
                        <button
                            onClick={handleCopyAllBib}
                            className="px-3 py-1.5 bg-slate-600 hover:bg-slate-700 text-white dark:bg-slate-500/20 dark:text-slate-300 dark:hover:bg-slate-500/30 font-medium rounded-lg transition-colors flex items-center space-x-1.5 text-sm"
                        >
                            {copyAllSuccess ? <Check size={14} /> : <Copy size={14} />}
                            <span>{copyAllSuccess ? 'Copied!' : 'Copy All .bib'}</span>
                        </button>
                        <button
                            onClick={() => {
                                const allResults = items.map(i => i.result).filter((r): r is CheckResult => !!r);
                                downloadBibFile(generateBibFileContent(allResults), 'report_references.bib');
                            }}
                            className="px-3 py-1.5 bg-green-600 hover:bg-green-700 text-white dark:bg-emerald-500/10 dark:text-emerald-400 dark:hover:bg-emerald-500/20 font-medium rounded-lg transition-colors flex items-center space-x-1.5 text-sm"
                        >
                            <Download size={14} />
                            <span>Download .bib</span>
                        </button>
                        <button
                            onClick={() => {
                                const allResults = items.map(i => i.result).filter((r): r is CheckResult => !!r);
                                downloadFile(generateAPAFileContent(allResults), 'report_references_APA.txt');
                            }}
                            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white dark:bg-blue-500/10 dark:text-blue-400 dark:hover:bg-blue-500/20 font-medium rounded-lg transition-colors flex items-center space-x-1.5 text-sm"
                        >
                            <Download size={14} />
                            <span>Download APA</span>
                        </button>
                        <button
                            onClick={handleExportExcel}
                            className="px-3 py-1.5 bg-green-600 hover:bg-green-700 text-white dark:bg-emerald-500/10 dark:text-emerald-400 dark:hover:bg-emerald-500/20 font-medium rounded-lg transition-colors flex items-center space-x-1.5 text-sm"
                            title="Export to Excel (.xlsx)"
                        >
                            <FileSpreadsheet size={14} />
                            <span className="hidden sm:inline">Excel</span>
                        </button>
                        <button
                            onClick={handleEmailReport}
                            className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white dark:bg-indigo-500/10 dark:text-indigo-400 dark:hover:bg-indigo-500/20 font-medium rounded-lg transition-colors flex items-center space-x-1.5 text-sm"
                            title="Share via Email"
                        >
                            <Mail size={14} />
                            <span className="hidden sm:inline">Email</span>
                        </button>
                        <button
                            onClick={() => {
                                const allResults = items.map(i => i.result).filter((r): r is CheckResult => !!r);
                                const risContent = generateRISFileContent(allResults);
                                downloadFile(risContent, 'references_zotero.ris');
                            }}
                            className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white dark:bg-rose-500/10 dark:text-rose-400 dark:hover:bg-rose-500/20 font-medium rounded-lg transition-colors flex items-center space-x-1.5 text-sm"
                            title="Download RIS (Zotero, Mendeley, EndNote)"
                        >
                            <BookOpen size={14} />
                            <span className="hidden sm:inline">Zotero/RIS</span>
                        </button>
                        <button
                            onClick={handlePrint}
                            className="px-3 py-1.5 bg-slate-500 hover:bg-slate-600 text-white dark:bg-slate-500/10 dark:text-slate-400 dark:hover:bg-slate-500/20 font-medium rounded-lg transition-colors flex items-center space-x-1.5 text-sm"
                        >
                            <Printer size={14} />
                            <span>Print</span>
                        </button>
                        <button
                            onClick={onBack}
                            className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 dark:bg-slate-700/50 dark:hover:bg-slate-700 dark:text-slate-300 font-medium rounded-lg transition-colors flex items-center space-x-1.5"
                        >
                            <ArrowLeft size={14} />
                            <span>Back</span>
                        </button>
                    </div>
                </div>
            </header>

            <main className="flex-1 p-4 overflow-auto">
                <div className="max-w-5xl mx-auto">
                    {/* Report Title (visible when printing) */}
                    <div className="hidden print:block text-center mb-6">
                        <h1 className="text-2xl font-bold text-slate-800 dark:text-slate-300/90">Reference Validation Report</h1>
                        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Generated on {new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</p>
                    </div>

                    {/* Summary Card */}
                    <div className="bg-white dark:bg-slate-800/80 rounded-xl shadow-sm border p-5 mb-6">
                        <h2 className="text-sm font-bold text-slate-500 dark:text-slate-400 uppercase mb-3">Summary</h2>
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                            <div className="bg-slate-50 dark:bg-[#0B1120] rounded-lg p-3 text-center">
                                <div className="text-2xl font-bold text-slate-800 dark:text-slate-300/90">{stats.total}</div>
                                <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">Total</div>
                            </div>
                            <div className="bg-green-50 dark:bg-emerald-500/10 rounded-lg p-3 text-center">
                                <div className="text-2xl font-bold text-green-700">{stats.verified}</div>
                                <div className="text-xs text-green-600 dark:text-emerald-400 font-medium">Verified</div>
                            </div>
                            <div className="bg-yellow-50 dark:bg-amber-500/10 rounded-lg p-3 text-center">
                                <div className="text-2xl font-bold text-yellow-700">{stats.partial}</div>
                                <div className="text-xs text-yellow-600 dark:text-amber-400 font-medium">Partial</div>
                            </div>
                            <div className="bg-orange-50 dark:bg-orange-500/10 rounded-lg p-3 text-center">
                                <div className="text-2xl font-bold text-orange-700">{stats.mismatch}</div>
                                <div className="text-xs text-orange-600 dark:text-orange-400 font-medium">Mismatch</div>
                            </div>
                            <div className="bg-red-50 dark:bg-rose-500/10 rounded-lg p-3 text-center">
                                <div className="text-2xl font-bold text-red-700 dark:text-rose-400">{stats.notFound}</div>
                                <div className="text-xs text-red-600 dark:text-rose-400 font-medium">Not Found</div>
                            </div>
                        </div>
                        {stats.retracted > 0 && (
                            <div className="mt-3 px-3 py-2 bg-red-100 dark:bg-rose-500/15 border border-red-300 rounded-lg flex items-center space-x-2">
                                <AlertTriangle size={16} className="text-red-700 dark:text-rose-400" />
                                <span className="text-sm font-bold text-red-700 dark:text-rose-400">⚠ {stats.retracted} retracted paper(s) detected!</span>
                            </div>
                        )}
                        {stats.withUnavailableSources > 0 && (
                            <div className="mt-3 px-3 py-2 bg-amber-100 dark:bg-amber-500/15 border border-amber-300 dark:border-amber-500/30 rounded-lg flex items-center space-x-2">
                                <AlertTriangle size={16} className="text-amber-700 dark:text-amber-400 shrink-0" />
                                <span className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                                    {stats.sourceUnavailable > 0
                                        ? `${stats.sourceUnavailable} reference(s) could not be checked because all queried APIs were unavailable, and ${stats.withUnavailableSources} check(s) total had at least one unavailable/rate-limited source.`
                                        : `${stats.withUnavailableSources} reference check(s) encountered at least one unavailable or rate-limited API source (recorded per item below).`}
                                </span>
                            </div>
                        )}

                        {/* Referee Report Snippet Box */}
                        <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-700/50 print:hidden">
                            <div className="flex items-center justify-between">
                                <button
                                    type="button"
                                    onClick={() => setShowRefereePreview(!showRefereePreview)}
                                    className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center space-x-1"
                                >
                                    <span>{showRefereePreview ? '▾ Hide Referee Report Paragraph' : '▸ Preview Formal Referee Report Paragraph'}</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={handleCopyRefereeReport}
                                    className="text-xs font-semibold px-2.5 py-1 rounded-md bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 transition-colors"
                                >
                                    {copyRefereeSuccess ? '✓ Copied' : 'Copy Paragraph'}
                                </button>
                            </div>
                            {showRefereePreview && (
                                <p className="mt-2 p-3 rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 leading-relaxed select-all">
                                    {refereeParagraph}
                                </p>
                            )}
                        </div>

                        {/* Temporal Distribution */}
                        {temporalStats && (
                            <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-700/50">
                                <div className="flex items-center space-x-2 mb-2">
                                    <Calendar size={14} className="text-slate-400" />
                                    <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase">Temporal Distribution</span>
                                </div>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                    <div className="bg-blue-50 dark:bg-blue-500/10 rounded-lg px-3 py-2 text-center">
                                        <div className="text-lg font-bold text-blue-700 dark:text-blue-400">{temporalStats.oldest}</div>
                                        <div className="text-xs text-blue-600 dark:text-blue-400/80 font-medium">Oldest</div>
                                    </div>
                                    <div className="bg-blue-50 dark:bg-blue-500/10 rounded-lg px-3 py-2 text-center">
                                        <div className="text-lg font-bold text-blue-700 dark:text-blue-400">{temporalStats.newest}</div>
                                        <div className="text-xs text-blue-600 dark:text-blue-400/80 font-medium">Newest</div>
                                    </div>
                                    <div className="bg-indigo-50 dark:bg-indigo-500/10 rounded-lg px-3 py-2 text-center">
                                        <div className="text-lg font-bold text-indigo-700 dark:text-indigo-400">{temporalStats.span} yrs</div>
                                        <div className="text-xs text-indigo-600 dark:text-indigo-400/80 font-medium">Span</div>
                                    </div>
                                    {temporalStats.avgCitations !== null && (
                                        <div className="bg-purple-50 dark:bg-purple-500/10 rounded-lg px-3 py-2 text-center">
                                            <div className="text-lg font-bold text-purple-700 dark:text-purple-400">{temporalStats.avgCitations}</div>
                                            <div className="text-xs text-purple-600 dark:text-purple-400/80 font-medium">Avg Citations</div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Filter bar (hidden when printing) */}
                    <div className="flex flex-wrap items-center gap-2 mb-4 print:hidden">
                        <Filter size={14} className="text-slate-400" />
                        {(['all', 'verified', 'partial', 'mismatch', 'domestic', 'notfound', 'issues'] as FilterType[]).map(f => (
                            <button
                                key={f}
                                onClick={() => setFilter(f)}
                                className={`px-2.5 py-1 text-xs rounded-full font-medium transition-colors ${
                                    filter === f 
                                    ? 'bg-blue-600 text-white' 
                                    : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300/90 hover:bg-slate-200 dark:hover:bg-slate-600'
                                }`}
                            >
                                {f === 'all' ? `All (${items.length})` :
                                 f === 'verified' ? `Verified (${stats.verified})` :
                                 f === 'partial' ? `Partial (${stats.partial})` :
                                 f === 'mismatch' ? `Mismatch (${stats.mismatch})` :
                                 f === 'domestic' ? `Domestic Warning (${stats.domestic})` :
                                 f === 'notfound' ? `Not Found (${stats.notFound})` :
                                 `Issues (${stats.withIssues})`}
                            </button>
                        ))}
                    </div>

                    {/* References List */}
                    <div className="space-y-3">
                        {filteredItems.map((item, idx) => {
                            const result = item.result;
                            if (!result) return null;

                            const isVerified = result.exists && result.matchConfidence > 80;
                            const isPartial = result.exists && result.matchConfidence <= 80;
                            const isSourceUnavailable = !result.exists && result.resolutionState === 'SOURCE_UNAVAILABLE';
                            const isDomestic = !result.exists && !isSourceUnavailable && (result.resolutionState === 'WARNING_DOMESTIC_TRANSLATED' || Boolean(result.domesticFlags?.isSuspectedChineseOrDomestic));
                            const isNotFound = !result.exists;
                            const unavailableSummary = formatUnavailableSourcesSummary(result.sourceStatuses);

                            return (
                                <div
                                    key={idx}
                                    className={`bg-white dark:bg-slate-800/80 rounded-xl shadow-sm border overflow-hidden print:break-inside-avoid ${
                                        result.retracted ? 'border-red-400 border-2 dark:border-rose-500/30' :
                                        isDomestic || isSourceUnavailable ? 'border-amber-400 border-2 dark:border-amber-500/40' : ''
                                    }`}
                                >
                                    {/* Reference header */}
                                    <div className={`px-4 py-2.5 flex items-center justify-between ${
                                        isVerified ? 'bg-green-50 dark:bg-emerald-500/10 border-b dark:border-slate-700/50 border-green-100 dark:border-emerald-500/10' :
                                        isPartial ? 'bg-yellow-50 dark:bg-amber-500/10 border-b dark:border-slate-700/50 border-yellow-100 dark:border-amber-500/10' :
                                        isDomestic || isSourceUnavailable ? 'bg-amber-50 dark:bg-amber-500/15 border-b dark:border-slate-700/50 border-amber-200 dark:border-amber-500/20' :
                                        'bg-red-50 dark:bg-rose-500/10 border-b dark:border-slate-700/50 border-red-100 dark:border-rose-500/10'
                                    }`}>
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="text-xs font-bold text-slate-400 bg-slate-100 dark:bg-slate-800/80 px-2 py-0.5 rounded-full">#{idx + 1}</span>
                                            <StatusBadge result={result} />
                                            {item.duplicateOf !== undefined && (
                                                <span className="px-2 py-0.5 bg-yellow-100 text-yellow-700 text-xs font-bold rounded-full">
                                                    ⚠ Duplicate of #{item.duplicateOf}
                                                </span>
                                            )}
                                        </div>
                                        <div className="flex items-center space-x-2">
                                            {result.source !== 'NotFound' && (
                                                <span className="text-xs px-2 py-0.5 bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300/90 rounded-full font-medium">
                                                    {result.source}
                                                    {result.fallbackSource ? ` + ${result.fallbackSource}` : ''}
                                                </span>
                                            )}
                                            {result.url && (
                                                <a href={result.url} target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:text-blue-700 print:hidden">
                                                    <ExternalLink size={14} />
                                                </a>
                                            )}
                                        </div>
                                    </div>

                                    <div className="p-4 space-y-3">
                                        {/* User's input */}
                                        <div>
                                            <div className="text-xs font-semibold text-slate-400 uppercase mb-1">Your Input</div>
                                            <div className="text-sm text-slate-700 dark:text-slate-300/90 whitespace-pre-wrap break-words leading-relaxed bg-slate-50 dark:bg-[#0B1120] rounded-lg px-3 py-2">
                                                {item.ref}
                                            </div>
                                        </div>

                                        {/* Source Unavailable Notice (shown only when reference was not found) */}
                                        {!result.exists && unavailableSummary && (
                                            <div className="p-2.5 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-600/50 rounded-lg text-xs text-amber-900 dark:text-amber-200">
                                                <strong>Source(s) Unavailable:</strong> {unavailableSummary}
                                            </div>
                                        )}

                                        {/* Domestic Warning Banner */}
                                        {isDomestic && (
                                            <div className="p-3 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-600/50 rounded-lg text-xs text-amber-900 dark:text-amber-200">
                                                <strong>Amber Warning:</strong> {result.resolutionTooltip || DOMESTIC_TRANSLATED_TOOLTIP}
                                            </div>
                                        )}

                                        {/* Found result */}
                                        {result.exists && (
                                            <div>
                                                {result.publishedVersion && (
                                                    <div className="p-2.5 mb-2 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-500/40 rounded-lg text-xs text-indigo-900 dark:text-indigo-200">
                                                        <strong>💡 Peer-reviewed version published:</strong> {result.publishedVersion.venue} ({result.publishedVersion.year})
                                                        {result.publishedVersion.doi ? ` — https://doi.org/${result.publishedVersion.doi}` : ''}
                                                    </div>
                                                )}
                                                <div className="text-xs font-semibold text-slate-400 uppercase mb-1">Found Reference</div>
                                                {/* Corrected APA */}
                                                {result.correctedApa && (
                                                    <div className="p-2.5 bg-green-50 dark:bg-emerald-500/10 border border-green-200 dark:border-emerald-500/20 rounded-lg text-sm text-slate-800 dark:text-slate-300/90 mb-2">
                                                        <span className="font-bold text-xs text-green-600 dark:text-emerald-400 block mb-1">✓ Corrected (APA):</span>
                                                        {result.correctedApa}
                                                    </div>
                                                )}
                                                {/* Original APA */}
                                                {result.apa && (
                                                    <div className="p-2.5 bg-white dark:bg-slate-800/80 border rounded-lg text-sm text-slate-800 dark:text-slate-300/90">
                                                        <span className="font-bold text-xs text-blue-600 block mb-1">APA Style:</span>
                                                        {result.apa}
                                                    </div>
                                                )}
                                                {/* Metadata row */}
                                                <div className="flex flex-wrap gap-2 mt-2 text-xs text-slate-500 dark:text-slate-400">
                                                    {result.journal && <span className="bg-slate-100 dark:bg-slate-800/80 px-2 py-0.5 rounded">{result.journal}</span>}
                                                    {result.year && <span className="bg-slate-100 dark:bg-slate-800/80 px-2 py-0.5 rounded">{result.year}</span>}
                                                    {result.doi && <span className="bg-slate-100 dark:bg-slate-800/80 px-2 py-0.5 rounded">DOI: {result.doi}</span>}
                                                </div>
                                            </div>
                                        )}

                                        {/* Issues */}
                                        {result.issues && result.issues.length > 0 && (
                                            <div className="space-y-1 border-t dark:border-slate-700/50 pt-2 border-slate-200">
                                                {result.issues.map((issue, i) => (
                                                    <div key={i} className={`text-xs font-semibold ${issue.includes('RETRACTED') ? 'text-red-700 dark:text-rose-400' : 'text-orange-600 dark:text-amber-400'}`}>
                                                        • {issue}
                                                    </div>
                                                ))}
                                            </div>
                                        )}

                                        {/* Action buttons */}
                                        <div className="flex flex-wrap gap-2 print:hidden">
                                            {/* Copy BibTeX */}
                                            {(result.correctedBibtex || result.bibtex) && (
                                                <CopyBtn
                                                    text={result.correctedBibtex || result.bibtex || ''}
                                                    label={result.correctedBibtex ? 'Copy BibTeX (Corrected)' : 'Copy BibTeX'}
                                                    className="bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-300/90"
                                                />
                                            )}
                                            {/* Copy APA */}
                                            {result.apa && (
                                                <CopyBtn
                                                    text={result.correctedApa || result.apa}
                                                    label={result.correctedApa ? 'Copy APA (Corrected)' : 'Copy APA'}
                                                    className="bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-300/90"
                                                />
                                            )}
                                            {/* Google Scholar — for not found or partial matches */}
                                            {(isNotFound || isPartial) && (
                                                <a
                                                    href={getGoogleScholarUrl(item.ref)}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="inline-flex items-center space-x-1.5 px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white dark:bg-blue-500/10 dark:text-blue-400 dark:hover:bg-blue-500/20 text-xs font-medium rounded-md transition-colors"
                                                >
                                                    <Search size={12} />
                                                    <span>{result.matchConfidence <= 50 ? 'Search on Google Scholar (without DOI)' : 'Search on Google Scholar'}</span>
                                                </a>
                                            )}
                                            {isDomestic && (
                                                <a
                                                    href={getBaiduScholarUrl(item.ref)}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="inline-flex items-center space-x-1.5 px-2.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white dark:bg-amber-500/20 dark:text-amber-300 dark:hover:bg-amber-500/30 text-xs font-medium rounded-md transition-colors"
                                                >
                                                    <Search size={12} />
                                                    <span>Check CNKI / Baidu Scholar</span>
                                                </a>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    {/* Footer */}
                    <div className="text-center text-xs text-slate-400 mt-8 mb-4">
                        Generated by CheckIfExist — Reference Validation Tool
                    </div>
                </div>
            </main>
        </div>
    );
};
