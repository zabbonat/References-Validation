import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { parseBibTex } from './services/BibTexService';
import { parsePlainTextRefs, parsePlainTextRef, detectDuplicates } from './services/PlainTextParser';
import { checkWithFallback, DOMESTIC_TRANSLATED_TOOLTIP, SOURCE_UNAVAILABLE_TOOLTIP, type CheckResult } from './services/SearchService';
import { generateBibFileContent, generateAPAFileContent, generateMLAFileContent, generateISO690FileContent, generateRISFileContent, downloadFile, downloadBibFile, copyToClipboard } from './services/BibExportService';
import { runConcurrentBatch } from './services/ResultCacheService';
import { generateRefereeReportParagraph } from './services/RefereeReportService';
import { CheckResultCard } from './components/CheckResultCard';
import { ReportView } from './components/ReportView';
import { BunchPdfView } from './components/BunchPdfView';
import { SettingsModal } from './components/SettingsModal';
import { Search, ClipboardList, Download, Copy, Check, Quote, Lightbulb, Filter, FileText, Sun, Moon, Upload, X, BookOpen, Settings } from 'lucide-react';

const QUICK_CHECK_EXAMPLE = `Silver, D., Huang, A., Maddison, C. J., Guez, A., Sifre, L., Van Den Driessche, G., ... & Hassabis, D. (2016). Mastering the game of Go with deep neural networks and tree search. Nature, 529(7587), 484-489.`;

const BATCH_CHECK_EXAMPLE = `@article{lecun2015deep,
  title={Deep Learning},
  author={LeCun, Yann and Bengio, Yoshua and Hinton, Geoffrey},
  journal={Nature},
  year={2015}
}

@article{goodfellow2014generative,
  title={Generative Adversarial Nets},
  author={Goodfellow, Ian and Pouget-Abadie, Jean and Mirza, Mehdi and Xu, Bing and Warde-Farley, David and Ozair, Sherjil and Courville, Aaron and Bengio, Yoshua},
  journal={Nature},
  year={2016}
}
% NOTE: This entry is intentionally wrong (wrong year and journal) to demonstrate error detection

@article{krizhevsky2012imagenet,
  title={ImageNet Classification with Deep Convolutional Neural Networks},
  author={Krizhevsky, Alex and Sutskever, Ilya and Hinton, Geoffrey E.},
  journal={Advances in Neural Information Processing Systems},
  year={2012}
}

@article{he2016deep,
  title={Deep Residual Learning for Image Recognition},
  author={He, Kaiming and Zhang, Xiangyu and Ren, Shaoqing and Sun, Jian},
  journal={Proceedings of the IEEE Conference on Computer Vision and Pattern Recognition},
  year={2016}
}

@article{obokata2014stap,
  title={Stimulus-triggered fate conversion of somatic cells into pluripotency},
  author={Obokata, Haruko and Wakayama, Teruhiko and Sasai, Yoshiki and Kojima, Koji and Vacanti, Martin P and Niwa, Hitoshi and Yamato, Masayuki and Vacanti, Charles A},
  journal={Nature},
  volume={505},
  year={2014}
}
% NOTE: This is a highly cited biology/medical paper that was RETRACTED

@article{sharma2017study,
  title={A Study on the Effectiveness of Co-operative Learning in Mathematics},
  author={Sharma, S. N.},
  journal={International Journal of Advanced Research},
  volume={5},
  number={3},
  pages={120--125},
  year={2017}
}
% NOTE: This paper is published in a known predatory journal

@article{wu2021enterprise,
  title={Enterprise Digital Transformation and Capital Market Performance: Empirical Evidence from Stock Liquidity [J]},
  author={Wu, Fei and Hu, Huizhi and Lin, Huiyan and Ren, Xiaoyi},
  journal={Management World},
  volume={37},
  number={7},
  pages={130--144},
  year={2021},
  note={[in Chinese]}
}
% NOTE: Translated Chinese domestic reference (CNKI/GB-T 7714) without international DOI`;

// Electron IPC (mocked for web if not present)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ipcRenderer = (window as any).require ? (window as any).require('electron').ipcRenderer : null;

/**
 * Clean LaTeX commands from input text
 * Removes lines containing common LaTeX formatting commands that users might accidentally paste
 */
const cleanLatexInput = (text: string): string => {
  // Common LaTeX commands to filter out (lines containing these will be removed)
  const latexCommands = [
    '\\vspace', '\\hspace', '\\newpage', '\\pagebreak', '\\clearpage',
    '\\noindent', '\\indent', '\\bigskip', '\\medskip', '\\smallskip',
    '\\vfill', '\\hfill', '\\linebreak', '\\newline', '\\par',
    '\\begin{', '\\end{', '\\setlength', '\\addtolength',
    '\\documentclass', '\\usepackage', '\\input', '\\include'
  ];

  return text
    .split('\n')
    .filter(line => {
      const trimmed = line.trim();
      // Skip empty lines
      if (!trimmed) return false;
      // Skip lines that are just LaTeX commands
      return !latexCommands.some(cmd => trimmed.startsWith(cmd));
    })
    .join('\n');
};

type FilterType = 'all' | 'verified' | 'partial' | 'mismatch' | 'domestic' | 'notfound' | 'issues';

interface BatchItem {
  ref: string;
  rawRef?: string;
  result?: CheckResult;
  loading: boolean;
  duplicateOf?: number;
}

const loadSession = () => {
  try {
    const saved = localStorage.getItem('checkifexist_session');
    if (saved) {
      return JSON.parse(saved);
    }
  } catch (e) {
    console.error('Failed to parse session from local storage', e);
  }
  return null;
};

function App() {
  const session = useMemo(() => loadSession(), []);

  // Unified input
  const [input, setInput] = useState(session?.input || '');
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  // Quick Check State
  const [quickResult, setQuickResult] = useState<CheckResult | null>(null);
  const [loadingQuick, setLoadingQuick] = useState(false);

  // Batch State
  const [batchResults, setBatchResults] = useState<BatchItem[]>(session?.batchResults || []);
  const [showBatchView, setShowBatchView] = useState(session?.showBatchView || false);
  const [copySuccess, setCopySuccess] = useState(false);
  const [copyRefereeSuccess, setCopyRefereeSuccess] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [filter, setFilter] = useState<FilterType>(session?.filter || 'all');
  const [batchProgress, setBatchProgress] = useState(session?.batchProgress || { current: 0, total: 0 });
  const [showReport, setShowReport] = useState(session?.showReport || false);

  // Drag & Drop State
  const [isDragging, setIsDragging] = useState(false);
  const dragCounter = useRef(0);

  // Toast Notification State
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'info' | 'error'; visible: boolean } | null>(null);
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Batch Cancellation
  const batchCancelledRef = useRef(false);

  // PDF Bunch View
  const [showBunchPdf, setShowBunchPdf] = useState(false);

  // Hash Routing
  useEffect(() => {
    const handleHashChange = () => {
      setShowBunchPdf(window.location.hash === '#/pdf-checker');
    };
    
    // Check initial hash
    handleHashChange();
    
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // Dark Mode State
  const [darkMode, setDarkMode] = useState(() => {
    return localStorage.getItem('checkifexist_theme') === 'dark' || 
      (!localStorage.getItem('checkifexist_theme') && window.matchMedia('(prefers-color-scheme: dark)').matches);
  });

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('checkifexist_theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('checkifexist_theme', 'light');
    }
  }, [darkMode]);

  // Auto-save session
  useEffect(() => {
    localStorage.setItem('checkifexist_session', JSON.stringify({
      input,
      batchResults,
      showBatchView,
      filter,
      batchProgress,
      showReport
    }));
  }, [input, batchResults, showBatchView, filter, batchProgress, showReport]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const extension = file.name.split('.').pop()?.toLowerCase();
    
    try {
      let text = '';
      if (extension === 'docx') {
        // @ts-ignore
        const mammoth = await import('mammoth/mammoth.browser');
        const arrayBuffer = await file.arrayBuffer();
        const result = await mammoth.extractRawText({ arrayBuffer });
        text = result.value;
      } else {
        text = await file.text();
      }
      
      // If we already have input, append it, otherwise replace it
      setInput((prev: string) => prev ? prev + '\n\n' + text : text);
      
    } catch (error) {
      console.error("Error reading file:", error);
      alert("Failed to read the file. Ensure it is a valid .txt, .bib, or .docx file.");
    } finally {
      // Reset input value so the same file can be uploaded again if needed
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Toast helper
  const showToast = useCallback((message: string, type: 'success' | 'info' | 'error' = 'info') => {
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    setToast({ message, type: true && type, visible: true });
    toastTimeoutRef.current = setTimeout(() => {
      setToast(prev => prev ? { ...prev, visible: false } : null);
      setTimeout(() => setToast(null), 300);
    }, 4000);
  }, []);

  // Drag & Drop handlers
  const processDroppedFile = async (file: File) => {
    const extension = file.name.split('.').pop()?.toLowerCase();
    const allowed = ['txt', 'bib', 'docx'];
    if (!extension || !allowed.includes(extension)) {
      showToast('Unsupported file type. Use .txt, .bib, or .docx', 'error');
      return;
    }
    try {
      let text = '';
      if (extension === 'docx') {
        // @ts-ignore
        const mammoth = await import('mammoth/mammoth.browser');
        const arrayBuffer = await file.arrayBuffer();
        const result = await mammoth.extractRawText({ arrayBuffer });
        text = result.value;
      } else {
        text = await file.text();
      }
      setInput((prev: string) => prev ? prev + '\n\n' + text : text);
      showToast(`Loaded ${file.name} successfully!`, 'success');
    } catch (error) {
      console.error('Error reading dropped file:', error);
      showToast('Failed to read the file.', 'error');
    }
  };

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current++;
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current--;
    if (dragCounter.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    dragCounter.current = 0;
    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      processDroppedFile(files[0]);
    }
  };

  const handleCancelBatch = () => {
    batchCancelledRef.current = true;
    showToast('Batch check cancelled.', 'info');
  };

  async function handleQuickCheck(text: string) {
    if (!text) return;
    const cleanedText = cleanLatexInput(text);
    if (!cleanedText) return;

    setShowBatchView(false);
    setBatchResults([]);
    setLoadingQuick(true);
    setQuickResult(null);

    // Detect BibTeX input and parse it into structured metadata
    const trimmed = cleanedText.trim();
    let result;
    if (trimmed.startsWith('@')) {
      const parsed = parseBibTex(trimmed);
      if (parsed.length > 0 && parsed[0].entryTags.title) {
        const p = parsed[0];
        const searchQuery = `${p.entryTags.title} ${p.entryTags.author || ''}`;
        result = await checkWithFallback(searchQuery, {
          title: p.entryTags.title,
          authors: p.entryTags.author,
          journal: p.entryTags.journal || p.entryTags.booktitle,
          year: p.entryTags.year,
          doi: p.entryTags.doi,
          citationKey: p.citationKey
        }, cleanedText);
      } else {
        const parsedText = parsePlainTextRef(cleanedText);
        const searchQuery = `${parsedText.title || ''} ${parsedText.authors || ''}`.trim() || cleanedText;
        result = await checkWithFallback(searchQuery, {
          title: parsedText.title,
          authors: parsedText.authors,
          journal: parsedText.journal,
          year: parsedText.year,
          doi: parsedText.doi
        }, cleanedText);
      }
    } else {
      const parsedText = parsePlainTextRef(cleanedText);
      const searchQuery = `${parsedText.title || ''} ${parsedText.authors || ''}`.trim() || cleanedText;
      result = await checkWithFallback(searchQuery, {
        title: parsedText.title,
        authors: parsedText.authors,
        journal: parsedText.journal,
        year: parsedText.year,
        doi: parsedText.doi
      }, cleanedText);
    }

    setQuickResult(result);
    setLoadingQuick(false);
  }

  useEffect(() => {
    if (ipcRenderer) {
      ipcRenderer.on('trigger-check', () => {
        navigator.clipboard.readText().then(text => {
          if (text) {
            setInput(text);
            handleQuickCheck(text);
          }
        });
      });
    }
    return () => {
      if (ipcRenderer) {
        ipcRenderer.removeAllListeners('trigger-check');
      }
    };
  }, []);

  async function handleBatchCheck(text?: string) {
    const source = text || input;
    if (!source) return;
    const cleanedInput = cleanLatexInput(source);
    if (!cleanedInput) return;

    setQuickResult(null);
    setShowBatchView(true);
    setFilter('all');
    batchCancelledRef.current = false;

    const parsed = parseBibTex(cleanedInput);

    if (parsed.length > 0) {
      // BibTeX input
      const initialResults: BatchItem[] = parsed.map(p => {
        const title = p.entryTags.title || p.citationKey;
        const author = p.entryTags.author ? ` ${p.entryTags.author}.` : '';
        const journal = p.entryTags.journal ? ` ${p.entryTags.journal}.` : '';
        const year = p.entryTags.year ? ` (${p.entryTags.year})` : '';

        const escapedKey = p.citationKey ? p.citationKey.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&') : '';
        let rawRef = '';
        if (escapedKey) {
          const regex = new RegExp(`@[a-zA-Z]+\\s*\\{\\s*${escapedKey}\\s*,[\\s\\S]*?(?=\\n[ \\t]*@|$)`, 'i');
          const match = cleanedInput.match(regex);
          if (match) {
            rawRef = match[0].trim();
          }
        }

        return {
          ref: `${title}.${author}${journal}${year}`,
          rawRef: rawRef,
          loading: true
        };
      });
      setBatchResults(initialResults);
      setBatchProgress({ current: 0, total: parsed.length });

      const newResults = [...initialResults];
      await runConcurrentBatch(
        parsed,
        async (p, i) => {
          const searchQuery = `${p.entryTags.title} ${p.entryTags.author || ""}`;
          const res = await checkWithFallback(searchQuery, {
            title: p.entryTags.title,
            authors: p.entryTags.author,
            journal: p.entryTags.journal || p.entryTags.booktitle,
            year: p.entryTags.year,
            doi: p.entryTags.doi,
            citationKey: p.citationKey
          }, newResults[i].rawRef || newResults[i].ref);

          newResults[i] = { ...newResults[i], result: res, loading: false };
          setBatchResults([...newResults]);
          return Boolean(res.fromCache);
        },
        {
          isCancelled: () => batchCancelledRef.current,
          onProgress: (completed, total) => setBatchProgress({ current: completed, total })
        }
      );
      if (batchCancelledRef.current) {
        for (let j = 0; j < newResults.length; j++) {
          if (newResults[j].loading) newResults[j] = { ...newResults[j], loading: false };
        }
        setBatchResults([...newResults]);
      } else {
        showToast(`✓ Batch complete! ${parsed.length} references checked.`, 'success');
      }
    } else {
      // Plain-text input — use smart parser
      const plainRefs = parsePlainTextRefs(cleanedInput);
      
      // Detect duplicates
      const duplicateMap = detectDuplicates(plainRefs);
      // Build a reverse map: duplicateIdx -> originalIdx+1 (for display)
      const duplicateOfMap = new Map<number, number>();
      for (const [origIdx, dupIndices] of duplicateMap.entries()) {
        for (const dupIdx of dupIndices) {
          duplicateOfMap.set(dupIdx, (plainRefs[origIdx].refNumber || origIdx + 1));
        }
      }

      const initialResults: BatchItem[] = plainRefs.map((r, i) => ({
        ref: r.raw,
        rawRef: r.raw,
        loading: true,
        duplicateOf: duplicateOfMap.get(i)
      }));
      setBatchResults(initialResults);
      setBatchProgress({ current: 0, total: plainRefs.length });

      const newResults = [...initialResults];
      await runConcurrentBatch(
        plainRefs,
        async (pRef, i) => {
          const hasStructured = pRef.title && pRef.title.length > 5;
          let res: CheckResult;
          if (hasStructured) {
            const searchQuery = `${pRef.title} ${pRef.authors || ''}`;
            res = await checkWithFallback(searchQuery, {
              title: pRef.title,
              authors: pRef.authors,
              journal: pRef.journal,
              year: pRef.year
            }, pRef.raw);
          } else {
            res = await checkWithFallback(pRef.raw);
          }

          newResults[i] = { ...newResults[i], result: res, loading: false };
          setBatchResults([...newResults]);
          return Boolean(res.fromCache);
        },
        {
          isCancelled: () => batchCancelledRef.current,
          onProgress: (completed, total) => setBatchProgress({ current: completed, total })
        }
      );
      if (batchCancelledRef.current) {
        for (let j = 0; j < newResults.length; j++) {
          if (newResults[j].loading) newResults[j] = { ...newResults[j], loading: false };
        }
        setBatchResults([...newResults]);
      } else {
        showToast(`✓ Batch complete! ${plainRefs.length} references checked.`, 'success');
      }
    }
  }

  const clearSession = () => {
    if (confirm('Are you sure you want to clear your current session? This will remove all loaded results.')) {
      setInput('');
      setBatchResults([]);
      setShowBatchView(false);
      setShowReport(false);
      setQuickResult(null);
      localStorage.removeItem('checkifexist_session');
    }
  };

  const allBatchDone = batchResults.length > 0 && !batchResults.some(r => r.loading);
  
  // Compute summary stats
  const stats = useMemo(() => {
    if (!allBatchDone) return null;
    const results = batchResults.filter(r => r.result);
    const verified = results.filter(r => r.result!.exists && r.result!.matchConfidence > 80).length;
    const verifiedOpenAlex = results.filter(r => r.result!.exists && (r.result!.resolutionState === 'VERIFIED_OPENALEX' || r.result!.source === 'OpenAlex')).length;
    const partial = results.filter(r => r.result!.exists && r.result!.matchConfidence > 50 && r.result!.matchConfidence <= 80).length;
    const mismatch = results.filter(r => r.result!.exists && r.result!.matchConfidence <= 50).length;
    const domestic = results.filter(r => !r.result!.exists && (r.result!.resolutionState === 'WARNING_DOMESTIC_TRANSLATED' || Boolean(r.result!.domesticFlags?.isSuspectedChineseOrDomestic))).length;
    const sourceUnavailable = results.filter(r => !r.result!.exists && r.result!.resolutionState === 'SOURCE_UNAVAILABLE').length;
    const withUnavailableSources = results.filter(r => !r.result!.exists && (r.result!.unavailableSources?.length || 0) > 0).length;
    const notFound = results.filter(r => !r.result!.exists && r.result!.resolutionState !== 'SOURCE_UNAVAILABLE').length;
    const withIssues = results.filter(r => r.result!.issues.length > 0).length;
    const retracted = results.filter(r => r.result!.retracted).length;
    const predatory = results.filter(r => r.result!.predatory).length;
    return { verified, verifiedOpenAlex, partial, mismatch, domestic, sourceUnavailable, withUnavailableSources, notFound, withIssues, retracted, predatory, total: results.length };
  }, [allBatchDone, batchResults]);

  // Filter batch results
  const filteredBatchResults = useMemo(() => {
    if (filter === 'all') return batchResults;
    return batchResults.filter(r => {
      if (!r.result) return true; // show loading items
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
  }, [batchResults, filter]);

  // PDF Bunch View
  if (showBunchPdf) {
    return <BunchPdfView onBack={() => { window.location.hash = ''; }} darkMode={darkMode} />;
  }

  // Report View — full report of all results without filtering
  if (showBatchView && showReport && allBatchDone) {
    return (
      <ReportView
        items={batchResults.map(item => ({
          ref: item.ref,
          result: item.result,
          duplicateOf: item.duplicateOf
        }))}
        onBack={() => setShowReport(false)}
      />
    );
  }

  // Check if we should show batch view (dedicated page)
  if (showBatchView) {
    const progressPct = batchProgress.total > 0 ? Math.round((batchProgress.current / batchProgress.total) * 100) : 0;

    return (
      <div className="bg-slate-50 dark:bg-[#0B1120] min-h-screen flex flex-col font-sans">
        <header className="bg-white dark:bg-slate-800/80 border-b dark:border-slate-700/50 px-4 py-3 shadow-sm sticky top-0 z-10 w-full backdrop-blur-md bg-opacity-70">
          {/* Top row: title + buttons */}
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center space-x-3">
              <ClipboardList className="text-blue-600" size={20} />
              <h1 className="font-bold text-lg text-slate-800 dark:text-slate-300/90">Batch Check Results</h1>
              {allBatchDone && (
                <button
                  onClick={async () => {
                    const results = batchResults.map(r => r.result).filter((r): r is CheckResult => !!r);
                    const bibContent = generateBibFileContent(results);
                    const success = await copyToClipboard(bibContent);
                    if (success) {
                      setCopySuccess(true);
                      setTimeout(() => setCopySuccess(false), 2000);
                    }
                  }}
                  className="px-3 py-1.5 bg-slate-600 hover:bg-slate-700 text-white font-medium rounded-lg transition-colors flex items-center space-x-1.5 text-sm"
                >
                  {copySuccess ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copySuccess ? 'Copied!' : 'Copy .bib'}</span>
                </button>
              )}
            </div>
            <div className="flex items-center space-x-2">
              {allBatchDone && (
                <>
                  <button
                    onClick={async () => {
                      const text = generateRefereeReportParagraph(batchResults);
                      const ok = await copyToClipboard(text);
                      if (ok) {
                        setCopyRefereeSuccess(true);
                        setTimeout(() => setCopyRefereeSuccess(false), 2200);
                      }
                    }}
                    title="Copy formal neutral summary paragraph for peer review"
                    className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white dark:bg-amber-500/20 dark:text-amber-300 dark:hover:bg-amber-500/30 font-medium rounded-lg transition-colors flex items-center space-x-1.5 text-sm"
                  >
                    {copyRefereeSuccess ? <Check size={14} /> : <Copy size={14} />}
                    <span>{copyRefereeSuccess ? 'Referee Report Copied!' : 'Referee Report'}</span>
                  </button>
                  <button
                    onClick={() => setShowReport(true)}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white dark:bg-indigo-500/10 dark:text-indigo-400 dark:hover:bg-indigo-500/20 font-medium rounded-lg transition-colors flex items-center space-x-1.5 text-sm"
                  >
                    <FileText size={14} />
                    <span>Report</span>
                  </button>
                </>
              )}
              {allBatchDone && (
                <>
                  <button
                    onClick={() => {
                      const results = batchResults.map(r => r.result).filter((r): r is CheckResult => !!r);
                      const bibContent = generateBibFileContent(results);
                      downloadBibFile(bibContent, 'corrected_references.bib');
                    }}
                    className="px-3 py-1.5 bg-green-600 hover:bg-green-700 text-white font-medium rounded-lg transition-colors flex items-center space-x-1.5 text-sm"
                  >
                    <Download size={14} />
                    <span>Download .bib</span>
                  </button>
                  <button
                    onClick={() => {
                      const results = batchResults.map(r => r.result).filter((r): r is CheckResult => !!r);
                      const apaContent = generateAPAFileContent(results);
                      downloadFile(apaContent, 'corrected_references_APA.txt');
                    }}
                    className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white dark:bg-blue-500/10 dark:text-blue-400 dark:hover:bg-blue-500/20 font-medium rounded-lg transition-colors flex items-center space-x-1.5 text-sm"
                  >
                    <Download size={14} />
                    <span>Download APA</span>
                  </button>
                  <button
                    onClick={() => {
                      const results = batchResults.map(r => r.result).filter((r): r is CheckResult => !!r);
                      const mlaContent = generateMLAFileContent(results);
                      downloadFile(mlaContent, 'corrected_references_MLA.txt');
                    }}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white dark:bg-indigo-500/10 dark:text-indigo-400 dark:hover:bg-indigo-500/20 font-medium rounded-lg transition-colors flex items-center space-x-1.5 text-sm"
                  >
                    <Download size={14} />
                    <span>Download MLA</span>
                  </button>
                  <button
                    onClick={() => {
                      const results = batchResults.map(r => r.result).filter((r): r is CheckResult => !!r);
                      const isoContent = generateISO690FileContent(results);
                      downloadFile(isoContent, 'corrected_references_ISO690.txt');
                    }}
                    className="px-3 py-1.5 bg-sky-600 hover:bg-sky-700 text-white dark:bg-sky-500/10 dark:text-sky-400 dark:hover:bg-sky-500/20 font-medium rounded-lg transition-colors flex items-center space-x-1.5 text-sm"
                  >
                    <Download size={14} />
                    <span>Download ISO 690</span>
                  </button>
                  <button
                    onClick={() => {
                      const results = batchResults.map(r => r.result).filter((r): r is CheckResult => !!r);
                      const risContent = generateRISFileContent(results);
                      downloadFile(risContent, 'references_zotero.ris');
                    }}
                    className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white dark:bg-rose-500/10 dark:text-rose-400 dark:hover:bg-rose-500/20 font-medium rounded-lg transition-colors flex items-center space-x-1.5 text-sm"
                    title="Download RIS (Zotero, Mendeley, EndNote)"
                  >
                    <BookOpen size={14} />
                    <span>Zotero/RIS</span>
                  </button>
                </>
              )}
              <button
                onClick={() => {
                  setShowBatchView(false);
                  setBatchResults([]);
                  setBatchProgress({ current: 0, total: 0 });
                }}
                className="px-4 py-2 bg-slate-200 dark:bg-slate-600 hover:bg-slate-300 dark:hover:bg-slate-500 text-slate-700 dark:text-slate-300/90 font-medium rounded-lg transition-colors"
              >
                ← Back
              </button>
              <div className="border-l border-slate-300 dark:border-slate-600 h-6 mx-2"></div>
              <a 
                href="https://github.com/zabbonat/References-Validation"
                target="_blank"
                rel="noopener noreferrer"
                className="hidden sm:flex items-center hover:opacity-80 transition-opacity"
                title="Star on GitHub"
              >
                <img src="https://img.shields.io/github/stars/zabbonat/References-Validation?style=social&label=Leave%20a%20star" alt="GitHub stars" />
              </a>
              <button
                onClick={() => setShowSettings(true)}
                className="p-2 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:bg-slate-800/80 dark:hover:bg-slate-800 rounded-lg transition-colors"
                title="API Keys, Parallel Speed & Cache Settings"
              >
                <Settings size={18} />
              </button>
              <button
                onClick={() => setDarkMode(!darkMode)}
                className="p-2 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:bg-slate-800/80 dark:hover:bg-slate-800 dark:text-slate-400 rounded-lg transition-colors"
                title="Toggle Dark Mode"
              >
                {darkMode ? <Sun size={18} /> : <Moon size={18} />}
              </button>
              <button
                onClick={clearSession}
                className="px-3 py-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-lg transition-colors border border-transparent hover:border-red-200 dark:border-rose-500/20"
              >
                Clear Session
              </button>
            </div>
          </div>

          {/* Progress bar */}
          {!allBatchDone && batchProgress.total > 0 && (
            <div className="mb-2">
              <div className="flex justify-between items-center text-xs text-slate-500 dark:text-slate-400 mb-1">
                <span>Checking references...</span>
                <div className="flex items-center space-x-2">
                  <span>{batchProgress.current} / {batchProgress.total} ({progressPct}%)</span>
                  <button
                    onClick={handleCancelBatch}
                    className="px-2 py-0.5 bg-red-100 hover:bg-red-200 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 text-red-700 dark:text-rose-400 rounded-md font-semibold transition-colors flex items-center space-x-1"
                  >
                    <X size={12} />
                    <span>Cancel</span>
                  </button>
                </div>
              </div>
              <div className="w-full bg-slate-200 dark:bg-slate-600 rounded-full h-2">
                <div 
                  className="bg-blue-600 h-2 rounded-full transition-all duration-300" 
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          {/* Summary stats (shown when done) */}
          {allBatchDone && stats && (
            <div className="flex flex-wrap items-center gap-2 text-xs mb-2">
              <span className="flex items-center space-x-1 px-2.5 py-1 bg-green-100 text-green-700 rounded-full font-semibold">
                <span>✓ {stats.verified} Verified</span>
              </span>
              {stats.partial > 0 && (
                <span className="flex items-center space-x-1 px-2.5 py-1 bg-yellow-100 text-yellow-700 rounded-full font-semibold">
                  <span>⚠ {stats.partial} Partial</span>
                </span>
              )}
              {stats.mismatch > 0 && (
                <span className="flex items-center space-x-1 px-2.5 py-1 bg-orange-100 text-orange-700 rounded-full font-semibold">
                  <span>⚠ {stats.mismatch} Mismatch</span>
                </span>
              )}
              {stats.domestic > 0 && (
                <span
                  className="flex items-center space-x-1 px-2.5 py-1 bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 rounded-full font-semibold cursor-help"
                  title={DOMESTIC_TRANSLATED_TOOLTIP}
                >
                  <span>⚠ {stats.domestic} Domestic/Translated</span>
                </span>
              )}
              {stats.withUnavailableSources > 0 && (
                <span
                  className="flex items-center space-x-1 px-2.5 py-1 bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 rounded-full font-semibold cursor-help"
                  title={SOURCE_UNAVAILABLE_TOOLTIP}
                >
                  <span>
                    ⚠ {stats.sourceUnavailable > 0
                      ? `${stats.sourceUnavailable} Source Unavailable`
                      : `${stats.withUnavailableSources} Partial API Unavailable`}
                  </span>
                </span>
              )}
              {stats.notFound > 0 && (
                <span className="flex items-center space-x-1 px-2.5 py-1 bg-red-100 dark:bg-rose-500/15 text-red-700 dark:text-rose-400 rounded-full font-semibold">
                  <span>✗ {stats.notFound} Not Found</span>
                </span>
              )}
              {stats.withIssues > 0 && (
                <span className="flex items-center space-x-1 px-2.5 py-1 bg-orange-100 text-orange-700 rounded-full font-semibold">
                  <span>! {stats.withIssues} With Issues</span>
                </span>
              )}
              {stats.retracted > 0 && (
                <span className="flex items-center space-x-1 px-2.5 py-1 bg-red-200 text-red-800 dark:text-rose-400 rounded-full font-bold">
                  <span>⚠ {stats.retracted} Retracted</span>
                </span>
              )}
              {stats.predatory > 0 && (
                <span className="flex items-center space-x-1 px-2.5 py-1 bg-orange-200 text-orange-800 dark:text-orange-400 rounded-full font-bold">
                  <span>⚠ {stats.predatory} Predatory</span>
                </span>
              )}
              <span className="text-slate-400">Total: {stats.total}</span>
            </div>
          )}

          {/* Filter bar (shown when done) */}
          {allBatchDone && (
            <div className="flex flex-wrap items-center gap-2">
              <Filter size={14} className="text-slate-400" />
              {(['all', 'verified', 'partial', 'mismatch', 'domestic', 'notfound', 'issues'] as FilterType[]).map(f => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`px-2.5 py-1 text-xs rounded-full font-medium transition-colors ${
                    filter === f 
                      ? 'bg-blue-600 text-white' 
                      : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300/90 hover:bg-slate-200 dark:hover:bg-slate-600 dark:bg-slate-600'
                  }`}
                >
                  {f === 'all' ? `All (${batchResults.length})` :
                   f === 'verified' ? `Verified (${stats?.verified || 0})` :
                   f === 'partial' ? `Partial (${stats?.partial || 0})` :
                   f === 'mismatch' ? `Mismatch (${stats?.mismatch || 0})` :
                   f === 'domestic' ? `Domestic Warning (${stats?.domestic || 0})` :
                   f === 'notfound' ? `Not Found (${stats?.notFound || 0})` :
                   `Issues (${stats?.withIssues || 0})`}
                </button>
              ))}
            </div>
          )}
        </header>

        <main className="flex-1 p-4 overflow-auto">
          <div className="max-w-5xl mx-auto space-y-3">
            {filteredBatchResults.map((item, i) => (
              <CheckResultCard 
                key={i} 
                reference={item.ref} 
                rawRef={item.rawRef}
                result={item.result} 
                loading={item.loading}
                duplicateOf={item.duplicateOf}
                onUpdateResult={(updated) => {
                  setBatchResults(prev => {
                    const newResults = [...prev];
                    const idx = newResults.findIndex(r => r.ref === item.ref);
                    if (idx !== -1) {
                      newResults[idx] = { ...newResults[idx], result: updated };
                    }
                    return newResults;
                  });
                }}
              />
            ))}
            {filteredBatchResults.length === 0 && allBatchDone && (
              <div className="text-center text-slate-400 py-12">
                No results match the selected filter.
              </div>
            )}
          </div>
        </main>
        <SettingsModal
          isOpen={showSettings}
          onClose={() => setShowSettings(false)}
          onSaved={(msg) => showToast(msg, 'success')}
        />
      </div>
    );
  }

  // Main unified view
  return (
    <div className="bg-slate-50 dark:bg-[#0B1120] min-h-screen flex flex-col font-sans">
      <header className="bg-white dark:bg-slate-800/80 border-b dark:border-slate-700/50 px-4 py-3 flex items-center justify-between shadow-sm sticky top-0 z-10 w-full backdrop-blur-md bg-opacity-70">
        <div className="flex items-center space-x-6">
          <a 
            href="https://github.com/zabbonat/References-Validation" 
            target="_blank" 
            rel="noopener noreferrer"
            className="flex items-center space-x-2 hover:opacity-80 transition-opacity"
          >
            <Search className="text-blue-600" size={20} />
            <h1 className="font-bold text-lg text-slate-800 dark:text-slate-300/90">CheckIfExist</h1>
          </a>
          
          <button
            onClick={() => { window.location.hash = '#/pdf-checker'; }}
            className="hidden sm:flex items-center space-x-1.5 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white font-medium py-1.5 px-3 rounded-lg shadow-sm hover:shadow transition-all duration-200 text-sm group"
          >
            <FileText size={14} className="group-hover:-translate-y-0.5 transition-transform" />
            <span>Auto-Extract from PDF/DOCX</span>
          </button>
        </div>
        <div className="flex items-center space-x-2">
          <a 
            href="https://github.com/zabbonat/References-Validation"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden sm:flex items-center hover:opacity-80 transition-opacity"
            title="Star on GitHub"
          >
            <img src="https://img.shields.io/github/stars/zabbonat/References-Validation?style=social&label=Leave%20a%20star" alt="GitHub stars" />
          </a>
          <div className="hidden sm:block border-l border-slate-300 dark:border-slate-600 h-6 mx-2"></div>
          <button
            onClick={() => setDarkMode(!darkMode)}
            className="p-2 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:bg-slate-800/80 dark:hover:bg-slate-800 dark:text-slate-400 rounded-lg transition-colors"
            title="Toggle Dark Mode"
          >
            {darkMode ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <button
            onClick={clearSession}
            className="px-3 py-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-lg transition-colors border border-transparent hover:border-red-200 dark:border-rose-500/20"
          >
            Clear Session
          </button>
        </div>
      </header>

      <main className="flex-1 p-4 overflow-auto">
        <div className="max-w-4xl mx-auto space-y-4">
          {/* Unified Input Card */}
          <div className="bg-white dark:bg-slate-800/80 p-5 rounded-xl shadow-sm border">
            <div className="flex items-center justify-between mb-2">
              <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase">
                Paste Reference(s)
              </label>
              
              <input 
                type="file" 
                ref={fileInputRef} 
                onChange={handleFileUpload} 
                accept=".txt,.bib,.docx" 
                className="hidden" 
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center space-x-1.5 text-xs font-medium px-2.5 py-1.5 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-300 rounded transition-colors"
              >
                <Upload size={14} />
                <span>Upload References</span>
              </button>
            </div>
            <div 
              className="relative"
              onDragEnter={handleDragEnter}
              onDragLeave={handleDragLeave}
              onDragOver={handleDragOver}
              onDrop={handleDrop}
            >
              {isDragging && (
                <div className="drop-overlay">
                  <div className="text-center">
                    <Upload size={32} className="mx-auto mb-2 text-indigo-500 dark:text-indigo-400" />
                    <p className="text-sm font-semibold text-indigo-600 dark:text-indigo-400">Drop it like it's hot 🔥</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">.txt, .bib, or .docx</p>
                  </div>
                </div>
              )}
              <textarea
                className="w-full h-64 p-3 border border-slate-300 dark:border-slate-500 dark:bg-[#0B1120] dark:text-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none resize-y text-sm font-mono"
                placeholder={`Single reference for Quick Check, or multiple BibTeX / plain-text entries for Batch Check...

Example BibTeX:
@article{key, title={...}, author={...}, year={2024}}

Or APA/plain text:
Smith, J. (2024). Title of article. Journal Name.

Or GB/T 7714 / Chinese domestic reference:
[1] Zhang, L., & Wang, Y. (2023). Digital transformation and enterprise innovation performance [J]. Journal of Peking University (Philosophy and Social Sciences Edition), 60(4), 112-125. [in Chinese]`}
                value={input}
                onChange={(e) => setInput(e.target.value)}
              />
              {!input && !isDragging && (
                <div className="absolute bottom-3 left-0 right-0 text-center pointer-events-none drop-hint">
                  <p className="text-xs text-slate-400 dark:text-slate-500 italic">or drop it like it's hot 🔥 (.txt, .bib, .docx)</p>
                </div>
              )}
            </div>

            {/* Action Buttons and Examples */}
            <div className="mt-4 flex space-x-3">
              {/* Quick Check Column */}
              <div className="flex-1 flex flex-col items-center">
                <button
                  onClick={() => handleQuickCheck(input)}
                  disabled={loadingQuick || !input}
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white dark:bg-blue-600 dark:hover:bg-blue-500 border border-blue-700 dark:border-blue-400 font-medium py-3 rounded-lg transition-colors disabled:opacity-50 flex items-center justify-center space-x-2"
                >
                  <Search size={18} />
                  <span>{loadingQuick ? 'Verifying...' : 'Quick Check'}</span>
                </button>
                <button
                  onClick={() => setInput(QUICK_CHECK_EXAMPLE)}
                  disabled={loadingQuick}
                  className="mt-2 text-xs text-blue-500 hover:text-blue-700 transition-colors flex items-center space-x-1 disabled:opacity-50"
                >
                  <Lightbulb size={12} />
                  <span>Try Quick Check example</span>
                </button>
              </div>

              {/* Batch Check Column */}
              <div className="flex-1 flex flex-col items-center">
                <button
                  onClick={() => handleBatchCheck()}
                  disabled={!input || batchResults.some(r => r.loading)}
                  className="w-full bg-purple-600 hover:bg-purple-700 text-white dark:bg-purple-600 dark:hover:bg-purple-500 border border-purple-700 dark:border-purple-400 font-medium py-3 rounded-lg transition-colors disabled:opacity-50 flex items-center justify-center space-x-2"
                >
                  <ClipboardList size={18} />
                  <span>Batch Check</span>
                </button>
                <button
                  onClick={() => setInput(BATCH_CHECK_EXAMPLE)}
                  disabled={batchResults.some(r => r.loading)}
                  className="mt-2 text-xs text-purple-500 hover:text-purple-700 transition-colors flex items-center space-x-1 disabled:opacity-50"
                >
                  <Lightbulb size={12} />
                  <span>Try Batch Check example</span>
                </button>
              </div>
            </div>
          </div>

          {/* Disclaimer */}
          <div className="text-center px-4">
            <p className="text-xs text-slate-500 dark:text-slate-400 italic">
              The tool may occasionally misclassify authentic references, so always double-check flagged items manually.
            </p>
          </div>

          {/* Quick Check Result - stays on same page */}
          {(quickResult || loadingQuick) && (
            <div className="animate-in fade-in slide-in-from-bottom-4 duration-300">
              <CheckResultCard 
                reference={input} 
                result={quickResult || undefined} 
                loading={loadingQuick}
                onUpdateResult={(updated) => setQuickResult(updated)} 
              />
            </div>
          )}
        </div>
      </main>

      {/* Visitor Counter & Cite - bottom left */}
      <div className="fixed bottom-4 left-4 flex items-center space-x-2">
        <img
          src="https://api.visitorbadge.io/api/visitors?path=zabbonat.checkifexist&countColor=%23263759"
          alt="Visitors"
          className="h-6"
        />
        <a
          href="https://scholar.google.com/citations?view_op=view_citation&hl=en&user=no8pRaUAAAAJ&citation_for_view=no8pRaUAAAAJ:kNdYIx-mwKoC"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center space-x-1 px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white dark:bg-blue-500/10 dark:text-blue-400 dark:hover:bg-blue-500/20 text-xs font-medium rounded-full transition-colors shadow-sm"
        >
          <Quote size={12} />
          <span>Cite</span>
        </a>
      </div>
      {/* License Footer - bottom right */}
      <div className="fixed bottom-4 right-4 text-xs text-slate-400">
        <a
          href="https://github.com/zabbonat/References-Validation/blob/main/LICENSE"
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-slate-600 dark:text-slate-300/90 transition-colors"
        >
          MIT License © 2026 Diletta Abbonato
        </a>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div className={`fixed top-6 left-1/2 z-50 ${toast.visible ? 'toast-enter' : 'toast-exit'}`}>
          <div className={`flex items-center space-x-2 px-4 py-3 rounded-xl shadow-lg border backdrop-blur-md text-sm font-medium ${
            toast.type === 'success' ? 'bg-green-50/95 dark:bg-emerald-900/80 text-green-800 dark:text-emerald-300 border-green-200 dark:border-emerald-700/50' :
            toast.type === 'error' ? 'bg-red-50/95 dark:bg-rose-900/80 text-red-800 dark:text-rose-300 border-red-200 dark:border-rose-700/50' :
            'bg-blue-50/95 dark:bg-blue-900/80 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-700/50'
          }`}>
            <span>{toast.type === 'success' ? '✓' : toast.type === 'error' ? '✗' : 'ℹ'}</span>
            <span>{toast.message}</span>
          </div>
        </div>
      )}
      <SettingsModal
        isOpen={showSettings}
        onClose={() => setShowSettings(false)}
        onSaved={(msg) => showToast(msg, 'success')}
      />
    </div>
  );
}

export default App;
