import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Download,
  FileJson,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import { BAUL_ROUTER_MODULES } from '../data/baulRoutersData';
import {
  buildWorkspaceConfigBundle,
  downloadJsonBundle,
  exportCatalogToCsvTables,
  parseAndValidateConfigBundle,
  type CsvExportTableType,
} from '../lib/configExporter';
import type { DataSourceDoc, SurveyDoc, WebhookConfig } from '../types/survey';

interface ExportConfigsModalProps {
  userEmail: string;
  dataSources: DataSourceDoc[];
  surveys: SurveyDoc[];
  webhooks: WebhookConfig[];
  onRestoreImport: (payload: ReturnType<typeof parseAndValidateConfigBundle>) => Promise<{
    sourcesCreated: number;
    sourcesSkipped: number;
    surveysCreated: number;
  }>;
  onClose: () => void;
}

export function ExportConfigsModal({
  userEmail,
  dataSources,
  surveys,
  webhooks,
  onRestoreImport,
  onClose,
}: ExportConfigsModalProps) {
  const [activeTab, setActiveTab] = useState<'export' | 'import'>('export');
  const [includeRouters, setIncludeRouters] = useState(true);
  const [includeSources, setIncludeSources] = useState(true);
  const [includeSurveys, setIncludeSurveys] = useState(true);
  const [includeWebhooks, setIncludeWebhooks] = useState(true);

  const [rawImportText, setRawImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const bundlePreview = useMemo(() => {
    return buildWorkspaceConfigBundle({
      exportedBy: userEmail || 'admin',
      dataSources: includeSources ? dataSources : [],
      surveys: includeSurveys ? surveys : [],
      webhooks: includeWebhooks ? webhooks : [],
      routers: includeRouters ? BAUL_ROUTER_MODULES : [],
    });
  }, [
    userEmail,
    dataSources,
    surveys,
    webhooks,
    includeRouters,
    includeSources,
    includeSurveys,
    includeWebhooks,
  ]);

  const totalSubModules = useMemo(
    () =>
      bundlePreview.routerCatalog.reduce((sum, r) => sum + r.modules.length, 0),
    [bundlePreview]
  );

  const handleDownloadJson = () => {
    downloadJsonBundle(bundlePreview);
  };

  const handleDownloadCsv = (table: CsvExportTableType) => {
    exportCatalogToCsvTables({
      table,
      dataSources,
      surveys,
      webhooks,
    });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setRawImportText(text);
      setImportError(null);
      setImportSuccess(null);
    } catch {
      setImportError('Unable to read the selected file.');
    }
  };

  const handleExecuteImport = async () => {
    setImportError(null);
    setImportSuccess(null);
    if (!rawImportText.trim()) {
      setImportError('Paste or upload a valid SurveySource JSON configuration bundle first.');
      return;
    }

    let parsed: ReturnType<typeof parseAndValidateConfigBundle>;
    try {
      parsed = parseAndValidateConfigBundle(rawImportText);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Invalid JSON configuration bundle.');
      return;
    }

    setImporting(true);
    try {
      const res = await onRestoreImport(parsed);
      setImportSuccess(
        `Restored ${res.sourcesCreated} data source(s)${
          res.sourcesSkipped > 0 ? ` (${res.sourcesSkipped} skipped)` : ''
        } and ${res.surveysCreated} survey(s) to synced Firestore.`
      );
      setRawImportText('');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to import configuration bundle.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
              <FileJson className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Export &amp; Restore Workspace Configurations
              </h2>
              <p className="text-xs text-slate-500">
                Export structured JSON bundles, normalized CSV tables, or restore configs to Firestore
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-200/60 cursor-pointer"
            aria-label="Close Export Configs modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 pt-3 border-b border-slate-200 flex gap-2 bg-white">
          <button
            type="button"
            onClick={() => setActiveTab('export')}
            className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'export'
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Export JSON &amp; CSV
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('import')}
            className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'import'
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Import / Restore JSON Bundle
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 text-sm">
          {activeTab === 'export' ? (
            <>
              {/* Section 1: Unified JSON Bundle */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-slate-900 flex items-center gap-2">
                      <FileJson className="w-4 h-4 text-indigo-600" />
                      <span>1. Structured JSON Configuration Bundle</span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Versioned schema ({bundlePreview.schemaVersion}) with router catalog, custom
                      jumpers, surveys, and webhook rules.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadJson}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download JSON Bundle</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                  <label className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeRouters}
                      onChange={(e) => setIncludeRouters(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span className="truncate">
                      Routers ({bundlePreview.routerCatalog.length})
                    </span>
                  </label>
                  <label className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeSources}
                      onChange={(e) => setIncludeSources(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span className="truncate">Sources ({dataSources.length})</span>
                  </label>
                  <label className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeSurveys}
                      onChange={(e) => setIncludeSurveys(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span className="truncate">Surveys ({surveys.length})</span>
                  </label>
                  <label className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeWebhooks}
                      onChange={(e) => setIncludeWebhooks(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span className="truncate">Webhooks ({webhooks.length})</span>
                  </label>
                </div>

                <div className="text-[11px] font-mono text-slate-500 flex flex-wrap gap-3">
                  <span>{bundlePreview.routerCatalog.length} routers</span>
                  <span>{totalSubModules} sub-modules</span>
                  <span>{bundlePreview.dataSources.length} saved data sources</span>
                  <span>{bundlePreview.surveys.length} surveys</span>
                </div>
              </div>

              {/* Section 2: Normalized CSV Spreadsheet Tables */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                <div>
                  <h3 className="font-semibold text-slate-900 flex items-center gap-2">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                    <span>2. Normalized CSV Spreadsheet Exports</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    RFC-4180 escaped with UTF-8 BOM and spreadsheet formula injection protection.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleDownloadCsv('router_catalog')}
                    className="flex items-center justify-between px-3.5 py-2.5 rounded-lg border border-slate-200 hover:border-slate-400 hover:bg-slate-50 text-left cursor-pointer transition-colors"
                  >
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        Router &amp; Sub-Module Catalog CSV
                      </div>
                      <div className="text-[11px] text-slate-500">
                        All {BAUL_ROUTER_MODULES.length} routers &amp; K1–K37 presets
                      </div>
                    </div>
                    <Download className="w-4 h-4 text-slate-500 shrink-0" />
                  </button>

                  <button
                    type="button"
                    disabled={dataSources.length === 0}
                    onClick={() => handleDownloadCsv('data_sources')}
                    className="flex items-center justify-between px-3.5 py-2.5 rounded-lg border border-slate-200 hover:border-slate-400 hover:bg-slate-50 text-left cursor-pointer transition-colors disabled:opacity-45"
                  >
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        Saved Data Sources &amp; Jumpers CSV
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {dataSources.length} synced Firestore module(s)
                      </div>
                    </div>
                    <Download className="w-4 h-4 text-slate-500 shrink-0" />
                  </button>

                  <button
                    type="button"
                    disabled={surveys.length === 0}
                    onClick={() => handleDownloadCsv('surveys')}
                    className="flex items-center justify-between px-3.5 py-2.5 rounded-lg border border-slate-200 hover:border-slate-400 hover:bg-slate-50 text-left cursor-pointer transition-colors disabled:opacity-45"
                  >
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        Surveys Directory CSV
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {surveys.length} survey(s) &amp; links
                      </div>
                    </div>
                    <Download className="w-4 h-4 text-slate-500 shrink-0" />
                  </button>

                  <button
                    type="button"
                    disabled={webhooks.length === 0}
                    onClick={() => handleDownloadCsv('webhooks')}
                    className="flex items-center justify-between px-3.5 py-2.5 rounded-lg border border-slate-200 hover:border-slate-400 hover:bg-slate-50 text-left cursor-pointer transition-colors disabled:opacity-45"
                  >
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        Webhook Endpoints &amp; Quotas CSV
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {webhooks.length} endpoint(s)
                      </div>
                    </div>
                    <Download className="w-4 h-4 text-slate-500 shrink-0" />
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800 flex items-center gap-2">
                    <Database className="w-4 h-4 text-indigo-600" />
                    Restore Data Sources, Custom Jumpers &amp; Surveys from JSON
                  </span>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-medium text-slate-800 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Choose .json File</span>
                  </button>
                </div>

                <textarea
                  rows={8}
                  value={rawImportText}
                  onChange={(e) => setRawImportText(e.target.value)}
                  placeholder='Paste exported JSON bundle (e.g. {"schemaVersion":"1.0","dataSources":[...],"surveys":[...]})'
                  className="w-full rounded-lg border border-slate-200 bg-white p-3 font-mono text-xs text-slate-800 focus:outline-none focus:border-slate-400"
                />

                {importError && (
                  <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{importError}</span>
                  </div>
                )}

                {importSuccess && (
                  <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{importSuccess}</span>
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={importing || !rawImportText.trim()}
                    onClick={handleExecuteImport}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{importing ? 'Restoring to Firestore...' : 'Import & Sync to Firestore'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
