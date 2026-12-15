import React, { useState } from 'react';
import { X, Key, Zap, Database, Trash2, Check, Globe, Mail } from 'lucide-react';
import { S2_API_KEY_STORAGE_KEY } from '../services/SemanticScholarService';
import { OPENALEX_API_KEY_STORAGE_KEY } from '../services/OpenAlexService';
import { CORS_PROXY_STORAGE_KEY, DEFAULT_CORS_PROXY_URL } from '../services/ProxyConfig';
import {
    POLITE_EMAIL_STORAGE_KEY,
    getBatchConcurrency,
    setBatchConcurrency,
    getResultCacheStats,
    clearResultCache
} from '../services/ResultCacheService';

interface SettingsModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSaved?: (message: string) => void;
}

const readStorageSafe = (key: string): string => {
    try {
        return localStorage.getItem(key) || '';
    } catch {
        return '';
    }
};

const SettingsModalBody: React.FC<Omit<SettingsModalProps, 'isOpen'>> = ({ onClose, onSaved }) => {
    const [s2Key, setS2Key] = useState(() => readStorageSafe(S2_API_KEY_STORAGE_KEY));
    const [openAlexKey, setOpenAlexKey] = useState(() => readStorageSafe(OPENALEX_API_KEY_STORAGE_KEY));
    const [politeEmail, setPoliteEmail] = useState(() => readStorageSafe(POLITE_EMAIL_STORAGE_KEY));
    const [proxyUrl, setProxyUrl] = useState(() => readStorageSafe(CORS_PROXY_STORAGE_KEY));
    const [concurrency, setConcurrency] = useState(() => getBatchConcurrency());
    const [cacheCount, setCacheCount] = useState(() => getResultCacheStats().count);
    const [cacheCleared, setCacheCleared] = useState(false);

    const handleSave = (e: React.FormEvent) => {
        e.preventDefault();
        try {
            if (s2Key.trim()) localStorage.setItem(S2_API_KEY_STORAGE_KEY, s2Key.trim());
            else localStorage.removeItem(S2_API_KEY_STORAGE_KEY);

            if (openAlexKey.trim()) localStorage.setItem(OPENALEX_API_KEY_STORAGE_KEY, openAlexKey.trim());
            else localStorage.removeItem(OPENALEX_API_KEY_STORAGE_KEY);

            if (politeEmail.trim()) localStorage.setItem(POLITE_EMAIL_STORAGE_KEY, politeEmail.trim());
            else localStorage.removeItem(POLITE_EMAIL_STORAGE_KEY);

            if (proxyUrl.trim()) localStorage.setItem(CORS_PROXY_STORAGE_KEY, proxyUrl.trim());
            else localStorage.removeItem(CORS_PROXY_STORAGE_KEY);

            setBatchConcurrency(concurrency);
        } catch {
            // Ignore storage errors
        }
        onSaved?.('Settings saved locally in your browser.');
        onClose();
    };

    const handleClearCache = () => {
        clearResultCache();
        setCacheCount(0);
        setCacheCleared(true);
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
            onClick={onClose}
        >
            <div
                className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden"
                onClick={e => e.stopPropagation()}
            >
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                        <Key size={18} className="text-blue-600 dark:text-blue-400" />
                        <h2 className="font-bold text-base text-slate-800 dark:text-slate-100">
                            Verification &amp; API Settings
                        </h2>
                    </div>
                    <button
                        onClick={onClose}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                    >
                        <X size={18} />
                    </button>
                </div>

                <form onSubmit={handleSave} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        Keys are stored <strong>only in your browser&apos;s localStorage</strong> and never leave your device except when authenticating directly with the respective academic API.
                    </p>

                    {/* Batch Speed / Concurrency */}
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700/60 space-y-2">
                        <div className="flex items-center justify-between">
                            <label className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center space-x-1.5">
                                <Zap size={14} className="text-amber-500" />
                                <span>Parallel Batch Checks</span>
                            </label>
                            <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300">
                                {concurrency}× parallel
                            </span>
                        </div>
                        <input
                            type="range"
                            min={1}
                            max={5}
                            value={concurrency}
                            onChange={e => setConcurrency(parseInt(e.target.value, 10))}
                            className="w-full accent-blue-600 cursor-pointer"
                        />
                        <div className="flex justify-between text-[11px] text-slate-400">
                            <span>1× (Sequential)</span>
                            <span>3× (Recommended)</span>
                            <span>5× (Fastest)</span>
                        </div>
                    </div>

                    {/* 24h Cache */}
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700/60 flex items-center justify-between">
                        <div>
                            <div className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center space-x-1.5">
                                <Database size={14} className="text-emerald-500" />
                                <span>24-Hour Verification Cache</span>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                {cacheCount} verified reference{cacheCount === 1 ? '' : 's'} cached locally for instant re-checks
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={handleClearCache}
                            disabled={cacheCount === 0 && !cacheCleared}
                            className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300 hover:bg-red-50 hover:text-red-600 hover:border-red-200 dark:hover:bg-rose-500/15 dark:hover:text-rose-300 disabled:opacity-40 transition-colors flex items-center space-x-1"
                        >
                            {cacheCleared ? <Check size={13} /> : <Trash2 size={13} />}
                            <span>{cacheCleared ? 'Cleared' : 'Clear Cache'}</span>
                        </button>
                    </div>

                    {/* Semantic Scholar API Key */}
                    <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                            Semantic Scholar API Key <span className="font-normal text-slate-400">(optional, avoids HTTP 429)</span>
                        </label>
                        <input
                            type="password"
                            value={s2Key}
                            onChange={e => setS2Key(e.target.value)}
                            placeholder="Paste x-api-key..."
                            className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B1120] text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-blue-500 outline-none"
                        />
                    </div>

                    {/* OpenAlex API Key */}
                    <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                            OpenAlex API Key <span className="font-normal text-slate-400">(optional, higher daily quota)</span>
                        </label>
                        <input
                            type="password"
                            value={openAlexKey}
                            onChange={e => setOpenAlexKey(e.target.value)}
                            placeholder="Paste OpenAlex api_key..."
                            className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B1120] text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-blue-500 outline-none"
                        />
                    </div>

                    {/* Polite Pool Email */}
                    <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1 flex items-center space-x-1">
                            <Mail size={13} className="text-slate-400" />
                            <span>Polite-Pool Email <span className="font-normal text-slate-400">(optional, for Crossref &amp; OpenAlex)</span></span>
                        </label>
                        <input
                            type="email"
                            value={politeEmail}
                            onChange={e => setPoliteEmail(e.target.value)}
                            placeholder="researcher@university.edu"
                            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B1120] text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-blue-500 outline-none"
                        />
                    </div>

                    {/* Custom CORS Proxy Worker */}
                    <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1 flex items-center space-x-1">
                            <Globe size={13} className="text-slate-400" />
                            <span>Cloudflare CORS Proxy URL <span className="font-normal text-slate-400">(leave blank for default)</span></span>
                        </label>
                        <input
                            type="url"
                            value={proxyUrl}
                            onChange={e => setProxyUrl(e.target.value)}
                            placeholder={DEFAULT_CORS_PROXY_URL}
                            className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B1120] text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-blue-500 outline-none"
                        />
                    </div>

                    <div className="pt-2 flex items-center justify-end space-x-2 border-t border-slate-200 dark:border-slate-700">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition-colors"
                        >
                            Save Settings
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose, onSaved }) => {
    if (!isOpen) return null;
    return <SettingsModalBody onClose={onClose} onSaved={onSaved} />;
};
