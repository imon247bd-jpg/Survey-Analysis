import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  Globe,
  Layers,
  Sparkles,
} from 'lucide-react';
import {
  extractBatchUrls,
  formatBatchExtractionCsv,
} from '../lib/s2sLedger';

interface BatchUrlExtractorPanelProps {
  onCopyText: (text: string) => void;
}

const SAMPLE_BATCH_URLS = [
  'https://notch.insights.supply/cb?token=DEMO1&pid=10945&psid=PS_88210&rid=R_4412&transaction_id=TX_CINT_901',
  'https://samplicio.us/router/ClientCallBack.aspx?RISN=RS_55921&psid=PS_11902&hash=a1b2c3d4',
  'https://spectrumsurveys.com/start?psid=SPEC_771&rid=R_772&transaction_id=TX_SPEC_302',
].join('\n');

export function BatchUrlExtractorPanel({ onCopyText }: BatchUrlExtractorPanelProps) {
  const defaultOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://redirect.local';
  const [rawInput, setRawInput] = useState('');
  const [callbackOrigin, setCallbackOrigin] = useState(defaultOrigin);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const rows = useMemo(
    () => extractBatchUrls(rawInput, callbackOrigin || defaultOrigin),
    [rawInput, callbackOrigin, defaultOrigin]
  );

  const validCount = rows.filter((r) => r.valid).length;

  const copyCell = (key: string, val: string) => {
    onCopyText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1600);
  };

  const handleDownloadCsv = () => {
    if (rows.length === 0) return;
    const csv = formatBatchExtractionCsv(rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `batch-extracted-jumpers-${rows.length}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="bg-[#0c1220] border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-violet-400" />
              <h2 className="font-display text-base font-bold text-white">
                Batch Study URL Extractor &amp; Callback Builder
              </h2>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Paste multiple respondent URLs (one per line, up to 100) to auto-detect providers, extract all tracking tokens, generate Complete/Terminate/Quotafull S2S URLs, and export CSV.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setRawInput(SAMPLE_BATCH_URLS)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-violet-600/20 border border-violet-500/40 text-violet-200 hover:bg-violet-600/30 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Load 3 Sample URLs</span>
            </button>
            <button
              type="button"
              disabled={rows.length === 0}
              onClick={handleDownloadCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-40 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV ({rows.length})</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8">
            <label
              htmlFor="batch-url-textarea"
              className="block text-[11px] font-mono uppercase tracking-wider text-slate-400 mb-1.5"
            >
              Study URLs (1 per line)
            </label>
            <textarea
              id="batch-url-textarea"
              rows={5}
              value={rawInput}
              onChange={(e) => setRawInput(e.target.value)}
              placeholder="Paste up to 100 study URLs here..."
              className="w-full px-3.5 py-2.5 text-xs font-mono bg-[#070b14] border border-slate-800 rounded-lg text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-violet-500"
            />
          </div>

          <div className="lg:col-span-4 space-y-3">
            <div>
              <label
                htmlFor="batch-callback-domain"
                className="block text-[11px] font-mono uppercase tracking-wider text-slate-400 mb-1.5"
              >
                Custom Callback / Branding Origin
              </label>
              <div className="relative">
                <Globe className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="batch-callback-domain"
                  type="url"
                  value={callbackOrigin}
                  onChange={(e) => setCallbackOrigin(e.target.value)}
                  placeholder="https://surveys.yourdomain.com"
                  className="w-full pl-8 pr-3 py-2 text-xs font-mono bg-[#070b14] border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-violet-500"
                />
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                Used as the base domain for generated Complete, Terminate, and Quotafull S2S callbacks.
              </p>
            </div>

            <div className="bg-[#070b14] border border-slate-800 rounded-lg p-3 flex items-center justify-between text-xs">
              <span className="text-slate-400">Parsed Studies</span>
              <span className="font-mono font-bold text-white tabular-nums">
                {validCount} valid / {rows.length} lines
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Results Table */}
      <div className="bg-[#0c1220] border border-slate-800 rounded-xl overflow-hidden">
        {rows.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <FileSpreadsheet className="w-7 h-7 text-slate-600 mx-auto" />
            <p className="text-xs text-slate-400">
              Paste one or more router/study URLs above to extract tracking tokens and build S2S callbacks in bulk.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-[#080d19] text-[11px] font-mono text-slate-400">
                  <th className="py-2.5 px-4">#</th>
                  <th className="py-2.5 px-4">Provider / Host</th>
                  <th className="py-2.5 px-4">Extracted Tokens</th>
                  <th className="py-2.5 px-4 text-right">Generated Exit Callbacks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {rows.map((r) => (
                  <tr key={`${r.lineNumber}-${r.rawUrl}`} className="hover:bg-slate-900/50">
                    <td className="py-3 px-4 font-mono text-slate-500 tabular-nums">
                      {r.lineNumber}
                    </td>
                    <td className="py-3 px-4">
                      <p className={`font-semibold ${r.valid ? 'text-white' : 'text-rose-400'}`}>
                        {r.detectedProvider}
                      </p>
                      <p className="text-[11px] font-mono text-slate-400 truncate max-w-[220px]">
                        {r.host}
                      </p>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-300">
                      {r.valid ? (
                        <div className="flex flex-wrap gap-1.5">
                          {r.pid && <span className="px-1.5 py-0.5 rounded bg-slate-800">pid={r.pid}</span>}
                          {r.psid && <span className="px-1.5 py-0.5 rounded bg-slate-800">psid={r.psid}</span>}
                          {r.rid && <span className="px-1.5 py-0.5 rounded bg-slate-800">rid={r.rid}</span>}
                          {r.transactionId && (
                            <span className="px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-200">
                              tx={r.transactionId}
                            </span>
                          )}
                          {r.risn && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200">
                              RISN={r.risn}
                            </span>
                          )}
                          {r.hash && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200">
                              hash={r.hash}
                            </span>
                          )}
                          {!r.pid && !r.psid && !r.rid && !r.transactionId && !r.risn && (
                            <span className="text-slate-500">No standard tokens detected</span>
                          )}
                        </div>
                      ) : (
                        <span className="text-rose-400">Invalid HTTP/HTTPS URL</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {r.valid && (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => copyCell(`c-${r.lineNumber}`, r.completeRedirectUrl)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                          >
                            {copiedKey === `c-${r.lineNumber}` ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>Complete</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => copyCell(`t-${r.lineNumber}`, r.terminateRedirectUrl)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-rose-500/15 border border-rose-500/35 text-rose-300 hover:bg-rose-500/25 cursor-pointer"
                          >
                            {copiedKey === `t-${r.lineNumber}` ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>Term</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => copyCell(`q-${r.lineNumber}`, r.quotafullRedirectUrl)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 hover:bg-amber-500/25 cursor-pointer"
                          >
                            {copiedKey === `q-${r.lineNumber}` ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>Quota</span>
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
