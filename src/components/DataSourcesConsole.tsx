import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  Server,
  X,
  Zap,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  ROLE_DEFINITIONS,
  SCHEMA_LIMITS,
  type DataSourceDoc,
  type DataSourceStatus,
  type ProviderType,
  type SurveyDoc,
  type UserRole,
} from '../types/survey';
import { isAdminEmail, PRIMARY_ADMIN_EMAIL, type BatchDataSourceInput } from '../lib/firestoreService';
import {
  buildWorkspaceConfigBundle,
  downloadJsonBundle,
  exportCatalogToCsvTables,
} from '../lib/configExporter';
import { buildTrackedSurveyUrl, parseSurveyUrl } from '../lib/urlRouter';
import { ApiKeyRotationModal } from './ApiKeyRotationModal';
import { FtpDeploymentModal } from './FtpDeploymentModal';
import { BulkActionBar } from './BulkActionBar';

interface DataSourcesConsoleProps {
  dataSources: DataSourceDoc[];
  surveys: SurveyDoc[];
  loading: boolean;
  user?: User | null;
  userRole?: UserRole;
  onOpenJumperHub?: () => void;
  onOpenProviderSurveys?: () => void;
  onOpenExportConfigs?: () => void;
  onBatchImportSources?: (
    sources: BatchDataSourceInput[]
  ) => Promise<{ createdCount: number; skippedCount: number }>;
  onBatchUpdateSources?: (
    sourceIds: string[],
    patch: {
      status?: DataSourceStatus;
      providerType?: ProviderType;
      notes?: string;
      trackedParams?: string[];
      trackedParamsMode?: 'replace' | 'append';
      redirectCompleteUrl?: string;
      redirectTerminateUrl?: string;
      redirectQuotafullUrl?: string;
      callbackUrl?: string;
      customFaulStatus?: 'operational' | 'maintenance';
    }
  ) => Promise<void>;
  onBatchDeleteSources?: (sourceIds: string[]) => Promise<void>;
  onSaveSource: (payload: {
    id?: string;
    createdAt?: unknown;
    name: string;
    providerType: ProviderType;
    baseUrl: string;
    trackedParams: string[];
    defaultParams: Record<string, string>;
    redirectCompleteUrl: string;
    redirectTerminateUrl: string;
    redirectQuotafullUrl: string;
    callbackUrl: string;
    status: DataSourceStatus;
    notes: string;
  }) => Promise<DataSourceDoc>;
  onDeleteSource: (sourceId: string) => Promise<void>;
  onCopyLink: (url: string) => void;
}

interface SourceProbeState {
  checking?: boolean;
  status?: string;
  httpStatus?: number;
  latencyMs?: number;
  verified?: boolean;
  error?: string;
}

interface LiveInspectResponse {
  probe: {
    status: string;
    httpStatus: number;
    latencyMs: number;
    finalUrl: string;
    redirectChain: string[];
    verified: boolean;
    error?: string;
  };
  discoveredExitUrls: string[];
  discoveredBodyTokens: string[];
  error?: string;
}

const PROVIDERS: ProviderType[] = [
  'Cint',
  'Samplicio',
  'Spectrum',
  'Qualtrics',
  'Dynata',
  'Custom',
];

const SAMPLE_RAW_URL =
  'https://www.samplicio.us/s/ClientCallBack.aspx?RIS=10&pid=LUD-4920&psid={psid}&mid=[#MID#]&sid=W12&hash=8f2a9c41';

export function DataSourcesConsole({
  dataSources,
  surveys,
  loading,
  user,
  userRole = 'regular_user',
  onOpenJumperHub,
  onOpenProviderSurveys,
  onOpenExportConfigs,
  onBatchImportSources,
  onBatchUpdateSources,
  onBatchDeleteSources,
  onSaveSource,
  onDeleteSource,
  onCopyLink,
}: DataSourcesConsoleProps) {
  const [activeView, setActiveView] = useState<'modules' | 'parser'>('modules');
  const [editingSource, setEditingSource] = useState<DataSourceDoc | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchUrlsText, setBatchUrlsText] = useState('');
  const [batchImporting, setBatchImporting] = useState(false);
  const [batchNotice, setBatchNotice] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [syncing, setSyncing] = useState(false);

  // Per-module live HTTP probe state
  const [sourceProbes, setSourceProbes] = useState<Record<string, SourceProbeState>>({});
  const [probingAllSources, setProbingAllSources] = useState(false);

  // Multi-select bulk actions state
  const [selectedSourceIds, setSelectedSourceIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkProvider, setBulkProvider] = useState<ProviderType | ''>('');
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(false);
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkEditStatus, setBulkEditStatus] = useState<'skip' | DataSourceStatus>('skip');
  const [bulkEditProvider, setBulkEditProvider] = useState<'' | ProviderType>('');
  const [bulkEditParamsMode, setBulkEditParamsMode] = useState<'skip' | 'append' | 'replace'>('skip');
  const [bulkEditParamsText, setBulkEditParamsText] = useState('');
  const [bulkEditCompleteUrl, setBulkEditCompleteUrl] = useState('');
  const [bulkEditTermUrl, setBulkEditTermUrl] = useState('');
  const [bulkEditQfUrl, setBulkEditQfUrl] = useState('');
  const [bulkEditCallbackUrl, setBulkEditCallbackUrl] = useState('');
  const [bulkEditNotes, setBulkEditNotes] = useState('');

  // Admin Zero-Downtime API Key Rotation Modal
  const [keyRotationOpen, setKeyRotationOpen] = useState(false);
  const [keyRotationSource, setKeyRotationSource] = useState<DataSourceDoc | null>(null);
  const [ftpModalOpen, setFtpModalOpen] = useState(true);

  const isAdmin = isAdminEmail(user?.email) || userRole === 'admin';
  const canManageSources = ROLE_DEFINITIONS[userRole]?.canManageDataSources ?? true;

  // Module form state
  const [name, setName] = useState('');
  const [providerType, setProviderType] = useState<ProviderType>('Cint');
  const [baseUrl, setBaseUrl] = useState('');
  const [trackedParamsText, setTrackedParamsText] = useState('pid, psid, mid, sid, hash');
  const [defaultPid, setDefaultPid] = useState('');
  const [defaultPsid, setDefaultPsid] = useState('');
  const [defaultMid, setDefaultMid] = useState('');
  const [defaultSid, setDefaultSid] = useState('');
  const [redirectCompleteUrl, setRedirectCompleteUrl] = useState('');
  const [redirectTerminateUrl, setRedirectTerminateUrl] = useState('');
  const [redirectQuotafullUrl, setRedirectQuotafullUrl] = useState('');
  const [callbackUrl, setCallbackUrl] = useState('');
  const [status, setStatus] = useState<DataSourceStatus>('active');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    const valid = new Set(dataSources.map((s) => s.id));
    setSelectedSourceIds((prev) => {
      const next = new Set(Array.from(prev).filter((id) => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [dataSources]);

  // URL Parser, Auto-Extractor & Live Probe state
  const [rawUrlInput, setRawUrlInput] = useState(SAMPLE_RAW_URL);
  const [probingUrl, setProbingUrl] = useState(false);
  const [liveInspect, setLiveInspect] = useState<LiveInspectResponse | null>(null);
  const [liveInspectError, setLiveInspectError] = useState<string | null>(null);

  // Tracked Link Builder & WebCrypto HMAC state
  const [selectedSurveyId, setSelectedSurveyId] = useState<string>('');
  const [selectedSourceId, setSelectedSourceId] = useState<string>('');
  const [overridePid, setOverridePid] = useState('PID-1042');
  const [overridePsid, setOverridePsid] = useState('ps_test_881');
  const [overrideMid, setOverrideMid] = useState('US');
  const [overrideSid, setOverrideSid] = useState('S01');
  const [hmacSecret, setHmacSecret] = useState('');
  const [hmacAlg, setHmacAlg] = useState<'SHA-256' | 'SHA-1'>('SHA-256');
  const [includeHmacInLink, setIncludeHmacInLink] = useState(true);
  const [computedHash, setComputedHash] = useState('');

  useEffect(() => {
    let cancelled = false;
    async function computeHmac() {
      const secret = hmacSecret.trim();
      if (!secret || typeof window === 'undefined' || !window.crypto?.subtle) {
        setComputedHash('');
        return;
      }
      try {
        const enc = new TextEncoder();
        const key = await window.crypto.subtle.importKey(
          'raw',
          enc.encode(secret),
          { name: 'HMAC', hash: { name: hmacAlg } },
          false,
          ['sign']
        );
        const payload = `${overridePid.trim()}:${overridePsid.trim()}`;
        const sig = await window.crypto.subtle.sign('HMAC', key, enc.encode(payload));
        const hex = Array.from(new Uint8Array(sig))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
        if (!cancelled) setComputedHash(hex);
      } catch {
        if (!cancelled) setComputedHash('');
      }
    }
    void computeHmac();
    return () => {
      cancelled = true;
    };
  }, [hmacSecret, hmacAlg, overridePid, overridePsid]);

  const parsedUrl = useMemo(() => parseSurveyUrl(rawUrlInput), [rawUrlInput]);

  const parsedBatchLines = useMemo(() => {
    const lines = batchUrlsText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    return lines.map((line) => ({ raw: line, parsed: parseSurveyUrl(line) }));
  }, [batchUrlsText]);

  const publishedSurveys = useMemo(
    () => surveys.filter((s) => s.status === 'published'),
    [surveys]
  );

  const effectiveSurveyId =
    selectedSurveyId || publishedSurveys[0]?.id || surveys[0]?.id || '';
  const selectedSource =
    dataSources.find((s) => s.id === selectedSourceId) || dataSources[0] || null;

  const builtTestLink = useMemo(() => {
    if (!effectiveSurveyId) return '';
    const overrides: Record<string, string> = {
      pid: overridePid,
      psid: overridePsid,
      mid: overrideMid,
      sid: overrideSid,
    };
    if (includeHmacInLink && computedHash) {
      overrides.hash = computedHash.slice(0, 32);
    }
    return buildTrackedSurveyUrl(effectiveSurveyId, selectedSource, overrides);
  }, [
    effectiveSurveyId,
    selectedSource,
    overridePid,
    overridePsid,
    overrideMid,
    overrideSid,
    includeHmacInLink,
    computedHash,
  ]);

  const openCreateModal = (prefill?: {
    name?: string;
    providerType?: ProviderType;
    baseUrl?: string;
    trackedParams?: string[];
    defaultParams?: Record<string, string>;
    redirectCompleteUrl?: string;
    redirectTerminateUrl?: string;
    redirectQuotafullUrl?: string;
    notes?: string;
  }) => {
    setEditingSource(null);
    setFormError(null);
    setName(prefill?.name || '');
    setProviderType(prefill?.providerType || 'Custom');
    setBaseUrl(prefill?.baseUrl || '');
    setTrackedParamsText(
      (prefill?.trackedParams && prefill.trackedParams.length > 0
        ? prefill.trackedParams
        : ['pid', 'psid', 'mid', 'sid', 'hash']
      ).join(', ')
    );
    setDefaultPid(prefill?.defaultParams?.pid || '');
    setDefaultPsid(prefill?.defaultParams?.psid || '');
    setDefaultMid(prefill?.defaultParams?.mid || '');
    setDefaultSid(prefill?.defaultParams?.sid || '');
    setRedirectCompleteUrl(prefill?.redirectCompleteUrl || '');
    setRedirectTerminateUrl(prefill?.redirectTerminateUrl || '');
    setRedirectQuotafullUrl(prefill?.redirectQuotafullUrl || '');
    setCallbackUrl('');
    setStatus('active');
    setNotes(prefill?.notes || '');
    setModalOpen(true);
  };

  const openEditModal = (src: DataSourceDoc) => {
    setEditingSource(src);
    setFormError(null);
    setName(src.name);
    setProviderType(src.providerType);
    setBaseUrl(src.baseUrl);
    setTrackedParamsText(src.trackedParams.join(', '));
    setDefaultPid(src.defaultParams?.pid || '');
    setDefaultPsid(src.defaultParams?.psid || '');
    setDefaultMid(src.defaultParams?.mid || '');
    setDefaultSid(src.defaultParams?.sid || '');
    setRedirectCompleteUrl(src.redirectCompleteUrl);
    setRedirectTerminateUrl(src.redirectTerminateUrl);
    setRedirectQuotafullUrl(src.redirectQuotafullUrl);
    setCallbackUrl(src.callbackUrl);
    setStatus(src.status);
    setNotes(src.notes);
    setModalOpen(true);
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!name.trim()) {
      setFormError('Data source name is required.');
      return;
    }

    const trackedParams = trackedParamsText
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, SCHEMA_LIMITS.MAX_TRACKED_PARAMS);

    const defaultParams: Record<string, string> = {};
    if (defaultPid.trim()) defaultParams.pid = defaultPid.trim();
    if (defaultPsid.trim()) defaultParams.psid = defaultPsid.trim();
    if (defaultMid.trim()) defaultParams.mid = defaultMid.trim();
    if (defaultSid.trim()) defaultParams.sid = defaultSid.trim();

    setSaving(true);
    try {
      await onSaveSource({
        id: editingSource?.id,
        createdAt: editingSource?.createdAt,
        name,
        providerType,
        baseUrl,
        trackedParams,
        defaultParams,
        redirectCompleteUrl,
        redirectTerminateUrl,
        redirectQuotafullUrl,
        callbackUrl,
        status,
        notes,
      });
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save data source.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveParsedAsModule = () => {
    if (!parsedUrl.valid || !parsedUrl.extracted) return;
    const ext = parsedUrl.extracted;
    openCreateModal({
      name: ext.suggestedName,
      providerType: ext.suggestedProvider,
      baseUrl: ext.baseUrl,
      trackedParams: ext.trackedParams,
      defaultParams: ext.defaultParams,
      redirectCompleteUrl: ext.inferredRedirects.complete || '',
      redirectTerminateUrl: ext.inferredRedirects.terminate || '',
      redirectQuotafullUrl: ext.inferredRedirects.quotafull || '',
      notes: ext.exitCodes.length > 0
        ? `Auto-extracted exit codes: ${ext.exitCodes.map((c) => `${c.param}=${c.value} (${c.inferredOutcome})`).join(', ')}`
        : '',
    });
  };

  const handleProbeCustomUrl = async () => {
    if (!parsedUrl.valid) return;
    setProbingUrl(true);
    setLiveInspect(null);
    setLiveInspectError(null);
    try {
      const target = /^https?:\/\//i.test(rawUrlInput.trim())
        ? rawUrlInput.trim()
        : `https://${rawUrlInput.trim()}`;
      const resp = await fetch('/api/routers/inspect-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: target }),
      });
      const data = await resp.json();
      if (!resp.ok && data.error) {
        setLiveInspectError(data.error);
      } else {
        setLiveInspect(data);
      }
    } catch (err) {
      setLiveInspectError(err instanceof Error ? err.message : 'Live URL probe failed.');
    } finally {
      setProbingUrl(false);
    }
  };

  const handleProbeSingleSource = async (src: DataSourceDoc) => {
    if (!src.baseUrl || !/^https?:\/\//i.test(src.baseUrl)) return;
    setSourceProbes((prev) => ({ ...prev, [src.id]: { checking: true } }));
    try {
      const resp = await fetch('/api/baul/check-endpoint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: src.baseUrl, id: src.id }),
      });
      const data = await resp.json();
      setSourceProbes((prev) => ({
        ...prev,
        [src.id]: {
          checking: false,
          status: data.status,
          httpStatus: data.httpStatus,
          latencyMs: data.latencyMs,
          verified: Boolean(data.verified),
          error: data.error,
        },
      }));
    } catch (err) {
      setSourceProbes((prev) => ({
        ...prev,
        [src.id]: {
          checking: false,
          status: 'unreachable',
          httpStatus: 0,
          verified: false,
          error: err instanceof Error ? err.message : 'Probe failed',
        },
      }));
    }
  };

  const handleProbeAllSources = async () => {
    const candidates = dataSources.filter((s) => /^https?:\/\//i.test(s.baseUrl));
    if (candidates.length === 0) return;
    setProbingAllSources(true);
    try {
      const resp = await fetch('/api/baul/check-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpoints: candidates.map((s) => ({ id: s.id, url: s.baseUrl })),
        }),
      });
      const data = await resp.json();
      if (Array.isArray(data.results)) {
        const next: Record<string, SourceProbeState> = {};
        data.results.forEach((r: SourceProbeState & { id?: string }) => {
          if (r.id) {
            next[r.id] = {
              checking: false,
              status: r.status,
              httpStatus: r.httpStatus,
              latencyMs: r.latencyMs,
              verified: Boolean(r.verified),
              error: r.error,
            };
          }
        });
        setSourceProbes((prev) => ({ ...prev, ...next }));
      }
    } finally {
      setProbingAllSources(false);
    }
  };

  const handleBatchUrlImport = async () => {
    const validItems = parsedBatchLines.filter((item) => item.parsed.valid && item.parsed.extracted);
    if (validItems.length === 0) return;
    setBatchImporting(true);
    setBatchNotice(null);
    try {
      const inputs: BatchDataSourceInput[] = validItems.map(({ parsed }) => {
        const ext = parsed.extracted!;
        return {
          name: ext.suggestedName,
          providerType: ext.suggestedProvider,
          baseUrl: ext.baseUrl,
          trackedParams: ext.trackedParams,
          defaultParams: ext.defaultParams,
          redirectCompleteUrl: ext.inferredRedirects.complete || '',
          redirectTerminateUrl: ext.inferredRedirects.terminate || '',
          redirectQuotafullUrl: ext.inferredRedirects.quotafull || '',
          callbackUrl: '',
          status: 'active',
          notes:
            ext.exitCodes.length > 0
              ? `Batch extracted exit codes: ${ext.exitCodes.map((c) => `${c.param}=${c.value} (${c.inferredOutcome})`).join(', ')}`
              : 'Batch imported from router URL list.',
        };
      });
      if (onBatchImportSources) {
        const res = await onBatchImportSources(inputs);
        setBatchNotice(
          `Imported ${res.createdCount} router module(s)${res.skippedCount > 0 ? `, ${res.skippedCount} duplicate(s) skipped` : ''}.`
        );
      } else {
        for (const item of inputs) {
          await onSaveSource(item);
        }
        setBatchNotice(`Imported ${inputs.length} router module(s).`);
      }
      setBatchUrlsText('');
    } finally {
      setBatchImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            Data Sources & Router Console
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Configure sample provider modules, probe router health, auto-extract tokens, and generate HMAC-signed tracked survey links.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenExportConfigs && (
            <button
              type="button"
              onClick={onOpenExportConfigs}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-4 h-4 text-slate-600" />
              <span>Export Configs</span>
            </button>
          )}
          {canManageSources && onOpenProviderSurveys && (
            <button
              type="button"
              onClick={onOpenProviderSurveys}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-4 h-4 text-slate-600" />
              <span>Import Provider Surveys</span>
            </button>
          )}
          {onOpenJumperHub && (
            <button
              type="button"
              onClick={onOpenJumperHub}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-semibold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Zap className="w-4 h-4 text-emerald-600" />
              <span>{isAdmin ? 'Explore Baul Jumper Hub' : 'Open Router Hub'}</span>
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setKeyRotationSource(null);
                setKeyRotationOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <KeyRound className="w-4 h-4 text-slate-600" />
              <span>Rotate API Keys</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setFtpModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Server className="w-4 h-4 text-blue-600" />
            <span>cPanel FTP Deploy</span>
          </button>
          {canManageSources && (
            <>
              <button
                type="button"
                onClick={() => {
                  setBatchNotice(null);
                  setBatchModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="w-4 h-4 text-slate-500" />
                <span>Batch Import URLs</span>
              </button>
              <button
                type="button"
                onClick={() => openCreateModal()}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Data Source</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Baul.app Realtime Connection Bridge (Strictly Primary Admin Only) */}
      {isAdmin && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 text-white">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs text-emerald-400 font-mono">
                <span>Baul.app Upstream Bridge (Admin)</span>
                <span>·</span>
                <span>surveymm92725@gmail.com</span>
              </div>
              <h2 className="font-display text-lg font-bold tracking-tight">
                Live Connection Probe with baul.app/sis2
              </h2>
              <p className="text-xs text-slate-300 max-w-xl">
                Verify live HTTP reachability against <span className="font-mono text-emerald-300">https://www.baul.app/sis2/</span> endpoints and monitor probe latency.
              </p>
              {syncNotice && (
                <div
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium border ${
                    syncNotice.ok
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200'
                      : 'bg-red-500/20 border-red-500/40 text-red-200'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{syncNotice.text}</span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                disabled={syncing}
                onClick={async () => {
                  setSyncing(true);
                  try {
                    const res = await fetch('/api/baul/sync', { method: 'POST' });
                    const data = await res.json();
                    setSyncNotice({ ok: Boolean(data.success), text: data.message || 'Probe completed.' });
                  } catch (err) {
                    setSyncNotice({
                      ok: false,
                      text: err instanceof Error ? err.message : 'Live probe request failed.',
                    });
                  } finally {
                    setSyncing(false);
                    setTimeout(() => setSyncNotice(null), 5000);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-900 bg-emerald-400 hover:bg-emerald-300 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? 'Probing...' : 'Probe Bridge Now'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sub-view Switcher & Saved Health Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setActiveView('modules')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeView === 'modules'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Provider Modules ({dataSources.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveView('parser')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeView === 'parser'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            URL Parser, Token Extractor & Link Builder
          </button>
        </div>

        {activeView === 'modules' && dataSources.some((s) => /^https?:\/\//i.test(s.baseUrl)) && (
          <button
            type="button"
            disabled={probingAllSources}
            onClick={handleProbeAllSources}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${probingAllSources ? 'animate-spin' : ''}`} />
            <span>{probingAllSources ? 'Probing Saved Endpoints...' : 'Probe All Saved'}</span>
          </button>
        )}
      </div>

      {activeView === 'modules' ? (
        loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-12 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : dataSources.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
            <h2 className="font-display text-lg font-semibold text-slate-900 mb-2">
              No data source modules configured
            </h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto mb-6">
              Add a router module to define tracked parameters (pid, psid, mid, sid, hash) and exit redirect URLs for your surveys.
            </p>
            {canManageSources && (
              <button
                type="button"
                onClick={() => openCreateModal()}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add First Data Source</span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                      <th className="py-3 pl-5 pr-2 w-9">
                        <input
                          type="checkbox"
                          checked={
                            dataSources.length > 0 &&
                            dataSources.every((s) => selectedSourceIds.has(s.id))
                          }
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedSourceIds(new Set(dataSources.map((s) => s.id)));
                            } else {
                              setSelectedSourceIds(new Set());
                            }
                            setBulkDeleteConfirm(false);
                          }}
                          aria-label="Select all data sources"
                          className="rounded border-slate-300 text-slate-900 cursor-pointer"
                        />
                      </th>
                      <th className="py-3 px-4">Source Name</th>
                      <th className="py-3 px-4 whitespace-nowrap">Provider</th>
                      <th className="py-3 px-4 whitespace-nowrap">Tracked Params</th>
                      <th className="py-3 px-4 whitespace-nowrap">Status</th>
                      <th className="py-3 px-5 text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {dataSources.map((src) => {
                      const probe = sourceProbes[src.id];
                      const hasHttpUrl = /^https?:\/\//i.test(src.baseUrl);
                      const isSelected = selectedSourceIds.has(src.id);
                      const isCustomFaul = src.defaultParams?.__faul_custom === '1';
                      const isFaulMaint = src.defaultParams?.__faul_status === 'maintenance';
                      return (
                        <tr
                          key={src.id}
                          className={`hover:bg-slate-50/70 transition-colors ${
                            isSelected ? 'bg-slate-50' : ''
                          }`}
                        >
                          <td className="py-3.5 pl-5 pr-2 align-top">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={(e) => {
                                setSelectedSourceIds((prev) => {
                                  const next = new Set(prev);
                                  if (e.target.checked) next.add(src.id);
                                  else next.delete(src.id);
                                  return next;
                                });
                                setBulkDeleteConfirm(false);
                              }}
                              aria-label={`Select ${src.name}`}
                              className="rounded border-slate-300 text-slate-900 cursor-pointer mt-1"
                            />
                          </td>
                          <td className="py-3.5 px-4 min-w-[220px]">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-medium text-slate-900">{src.name}</p>
                              {isCustomFaul && (
                                <span className="text-[10px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded">
                                  Custom Jumper
                                </span>
                              )}
                              {isFaulMaint && (
                                <span className="text-[10px] font-semibold text-red-700 bg-red-50 border border-red-200 px-1.5 py-0.5 rounded">
                                  Maintenance
                                </span>
                              )}
                            </div>
                            {src.baseUrl && (
                              <p className="font-mono text-xs text-slate-500 truncate max-w-sm mt-0.5">
                                {src.baseUrl}
                              </p>
                            )}
                            {probe && !probe.checking && (
                              <p
                                className={`font-mono text-[11px] mt-0.5 tabular-nums ${
                                  probe.verified ? 'text-emerald-700' : 'text-amber-700'
                                }`}
                              >
                                {probe.verified
                                  ? `Live HTTP ${probe.httpStatus} · ${probe.latencyMs}ms`
                                  : probe.error || `HTTP ${probe.httpStatus || 'ERR'} (${probe.status})`}
                              </p>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                            {src.providerType}
                          </td>
                          <td className="py-3.5 px-4 font-mono text-xs text-slate-600">
                            {src.trackedParams.join(' · ') || '—'}
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 text-xs font-semibold rounded border ${
                                src.status === 'active'
                                  ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                                  : src.status === 'maintenance'
                                  ? 'text-amber-800 bg-amber-50 border-amber-300'
                                  : 'text-slate-700 bg-slate-100 border-slate-200'
                              }`}
                            >
                              {src.status === 'active'
                                ? 'Active'
                                : src.status === 'maintenance'
                                ? 'Maintenance'
                                : 'Paused'}
                            </span>
                          </td>
                          <td className="py-3.5 px-5 text-right whitespace-nowrap">
                            {confirmDeleteId === src.id ? (
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await onDeleteSource(src.id);
                                    setConfirmDeleteId(null);
                                  }}
                                  className="px-2.5 py-1 text-xs font-medium text-white bg-red-600 rounded hover:bg-red-700 cursor-pointer"
                                >
                                  Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1.5">
                                {hasHttpUrl && (
                                  <button
                                    type="button"
                                    disabled={probe?.checking}
                                    onClick={() => handleProbeSingleSource(src)}
                                    className="px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md cursor-pointer disabled:opacity-50"
                                    title="Probe endpoint HTTP status"
                                  >
                                    {probe?.checking ? 'Probing...' : 'Probe'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedSourceId(src.id);
                                    setActiveView('parser');
                                  }}
                                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md cursor-pointer"
                                >
                                  Build Link
                                </button>
                                {isAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setKeyRotationSource(src);
                                      setKeyRotationOpen(true);
                                    }}
                                    className="px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md cursor-pointer"
                                    title="Rotate API key for this integration"
                                  >
                                    Keys
                                  </button>
                                )}
                                {canManageSources && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => openEditModal(src)}
                                      className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer"
                                      aria-label={`Edit ${src.name}`}
                                    >
                                      <Pencil className="w-4 h-4" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(src.id)}
                                      className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md cursor-pointer"
                                      aria-label={`Delete ${src.name}`}
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {selectedSourceIds.size > 0 && (
              <BulkActionBar
                selectedCount={selectedSourceIds.size}
                entityLabel="data source(s)"
                variant="light"
                onClearSelection={() => {
                  setSelectedSourceIds(new Set());
                  setBulkDeleteConfirm(false);
                }}
              >
                {canManageSources && onBatchUpdateSources && (
                  <>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={async () => {
                        setBulkBusy(true);
                        try {
                          await onBatchUpdateSources(Array.from(selectedSourceIds), {
                            status: 'active',
                          });
                          setSelectedSourceIds(new Set());
                        } finally {
                          setBulkBusy(false);
                        }
                      }}
                      className="px-2.5 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Set Active
                    </button>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={async () => {
                        setBulkBusy(true);
                        try {
                          await onBatchUpdateSources(Array.from(selectedSourceIds), {
                            status: 'maintenance',
                          });
                          setSelectedSourceIds(new Set());
                        } finally {
                          setBulkBusy(false);
                        }
                      }}
                      className="px-2.5 py-1.5 text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-300 rounded-lg hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Set Maintenance
                    </button>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={async () => {
                        setBulkBusy(true);
                        try {
                          await onBatchUpdateSources(Array.from(selectedSourceIds), {
                            status: 'paused',
                          });
                          setSelectedSourceIds(new Set());
                        } finally {
                          setBulkBusy(false);
                        }
                      }}
                      className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Set Paused
                    </button>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => {
                        setBulkEditStatus('skip');
                        setBulkEditProvider('');
                        setBulkEditParamsMode('skip');
                        setBulkEditParamsText('');
                        setBulkEditCompleteUrl('');
                        setBulkEditTermUrl('');
                        setBulkEditQfUrl('');
                        setBulkEditCallbackUrl('');
                        setBulkEditNotes('');
                        setBulkEditOpen(true);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Bulk Edit...</span>
                    </button>
                    <div className="inline-flex items-center gap-1">
                      <select
                        value={bulkProvider}
                        onChange={(e) => setBulkProvider(e.target.value as ProviderType | '')}
                        aria-label="Bulk assign provider"
                        className="px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800"
                      >
                        <option value="">Provider...</option>
                        {PROVIDERS.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                      {bulkProvider && (
                        <button
                          type="button"
                          disabled={bulkBusy}
                          onClick={async () => {
                            setBulkBusy(true);
                            try {
                              await onBatchUpdateSources(Array.from(selectedSourceIds), {
                                providerType: bulkProvider,
                              });
                              setBulkProvider('');
                              setSelectedSourceIds(new Set());
                            } finally {
                              setBulkBusy(false);
                            }
                          }}
                          className="px-2.5 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Apply
                        </button>
                      )}
                    </div>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => {
                    const selected = dataSources.filter((s) => selectedSourceIds.has(s.id));
                    const bundle = buildWorkspaceConfigBundle({
                      exportedBy: user?.email || 'admin',
                      dataSources: selected,
                      surveys: [],
                      webhooks: [],
                      routers: [],
                    });
                    downloadJsonBundle(bundle, `selected-data-sources-${selected.length}.json`);
                  }}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Export JSON
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const selected = dataSources.filter((s) => selectedSourceIds.has(s.id));
                    exportCatalogToCsvTables({
                      table: 'data_sources',
                      dataSources: selected,
                      surveys: [],
                      webhooks: [],
                    });
                  }}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Export CSV
                </button>

                {canManageSources && onBatchDeleteSources && (
                  bulkDeleteConfirm ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={bulkBusy}
                        onClick={async () => {
                          setBulkBusy(true);
                          try {
                            await onBatchDeleteSources(Array.from(selectedSourceIds));
                            setSelectedSourceIds(new Set());
                            setBulkDeleteConfirm(false);
                          } finally {
                            setBulkBusy(false);
                          }
                        }}
                        className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {bulkBusy ? 'Deleting...' : `Confirm Delete (${selectedSourceIds.size})`}
                      </button>
                      <button
                        type="button"
                        onClick={() => setBulkDeleteConfirm(false)}
                        className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setBulkDeleteConfirm(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete Selected</span>
                    </button>
                  )
                )}
              </BulkActionBar>
            )}
          </div>
        )
      ) : (
        /* URL Parser, Token/Exit Extractor & Tracked Link Builder */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Inbound URL Parameter Inspector & Live Prober */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  URL Token & Exit Code Extractor
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Paste any external router URL to decode tokens, placeholder macros, and exit codes—or probe it live.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setRawUrlInput(SAMPLE_RAW_URL);
                  setLiveInspect(null);
                  setLiveInspectError(null);
                }}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap cursor-pointer"
              >
                Load Sample URL
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Raw Router / Partner URL
              </label>
              <textarea
                rows={3}
                value={rawUrlInput}
                onChange={(e) => {
                  setRawUrlInput(e.target.value);
                  setLiveInspect(null);
                  setLiveInspectError(null);
                }}
                placeholder="https://router.example.com/start?pid=123&psid={psid}&RIS=10"
                className="w-full px-3 py-2 font-mono text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-slate-400"
              />
            </div>

            {!parsedUrl.valid ? (
              <div className="bg-amber-50 border border-amber-200 text-amber-800 text-xs rounded-lg px-3.5 py-2.5">
                {parsedUrl.error}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Base Endpoint · Detected Provider: <strong className="text-slate-900">{parsedUrl.extracted?.suggestedProvider}</strong>
                    </span>
                    <span className="font-mono text-xs text-slate-900 break-all">
                      {parsedUrl.baseUrl}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={probingUrl}
                    onClick={handleProbeCustomUrl}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 shrink-0 cursor-pointer"
                  >
                    <Activity className={`w-3.5 h-3.5 ${probingUrl ? 'animate-spin' : ''}`} />
                    <span>{probingUrl ? 'Probing...' : 'Probe Live URL'}</span>
                  </button>
                </div>

                {liveInspectError && (
                  <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg px-3.5 py-2.5 font-mono">
                    {liveInspectError}
                  </div>
                )}

                {liveInspect && (
                  <div
                    className={`border rounded-lg p-3.5 space-y-2 text-xs ${
                      liveInspect.probe.verified
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono">
                      <span className="font-bold">
                        HTTP {liveInspect.probe.httpStatus || 'ERR'} · {liveInspect.probe.status.toUpperCase()}
                      </span>
                      <span className="tabular-nums">{liveInspect.probe.latencyMs} ms</span>
                    </div>
                    {liveInspect.probe.error && (
                      <p className="font-mono text-[11px] text-red-700">{liveInspect.probe.error}</p>
                    )}
                    {liveInspect.probe.redirectChain.length > 0 && (
                      <p className="font-mono text-[11px] break-all">
                        Redirects ({liveInspect.probe.redirectChain.length}): {liveInspect.probe.finalUrl}
                      </p>
                    )}
                    {liveInspect.discoveredBodyTokens.length > 0 && (
                      <p className="font-mono text-[11px]">
                        Page tokens: {liveInspect.discoveredBodyTokens.join(', ')}
                      </p>
                    )}
                    {liveInspect.discoveredExitUrls.length > 0 && (
                      <div className="space-y-1 pt-1">
                        <span className="font-semibold block text-[11px]">Discovered Exit/Callback URLs:</span>
                        {liveInspect.discoveredExitUrls.map((u, idx) => (
                          <p key={idx} className="font-mono text-[11px] truncate">{u}</p>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Detected Placeholder Tokens & Exit Status Schemes */}
                {parsedUrl.extracted && (parsedUrl.extracted.detectedTokens.length > 0 || parsedUrl.extracted.exitCodes.length > 0) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {parsedUrl.extracted.detectedTokens.length > 0 && (
                      <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1">
                        <span className="text-[11px] font-semibold text-slate-600 block">
                          Detected Placeholder Macros
                        </span>
                        <p className="font-mono text-xs text-slate-900 break-all">
                          {parsedUrl.extracted.detectedTokens.join(' · ')}
                        </p>
                      </div>
                    )}
                    {parsedUrl.extracted.exitCodes.length > 0 && (
                      <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1">
                        <span className="text-[11px] font-semibold text-slate-600 block">
                          Auto-Detected Exit Codes
                        </span>
                        {parsedUrl.extracted.exitCodes.map((ec, i) => (
                          <p key={i} className="font-mono text-xs text-slate-900">
                            {ec.param}={ec.value} → {ec.inferredOutcome}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                        <th className="py-2 px-3">Parameter</th>
                        <th className="py-2 px-3">Value</th>
                        <th className="py-2 px-3">Detected Role</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-xs">
                      {parsedUrl.params.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="py-4 px-3 text-center text-slate-500">
                            No query parameters found on this URL.
                          </td>
                        </tr>
                      ) : (
                        parsedUrl.params.map((p, idx) => (
                          <tr key={`${p.key}_${idx}`}>
                            <td className="py-2 px-3 font-mono font-semibold text-slate-900">
                              {p.key}
                            </td>
                            <td className="py-2 px-3 font-mono text-slate-700 break-all">
                              {p.value || '—'}
                              {p.isPlaceholder && (
                                <span className="ml-1.5 text-[10px] text-emerald-700 font-sans">
                                  · Macro
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3 text-slate-500">{p.role}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {canManageSources && (
                  <button
                    type="button"
                    onClick={handleSaveParsedAsModule}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Save Extracted Config & Redirects as Data Source</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Tracked Survey Launch Link Builder */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Tracked Survey Link Generator
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Attach a data source profile and test parameters to any survey before launching fieldwork.
              </p>
            </div>

            {surveys.length === 0 ? (
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-6 text-center text-sm text-slate-600">
                Create or load a survey first to generate tracked respondent test links.
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Target Survey
                    </label>
                    <select
                      value={effectiveSurveyId}
                      onChange={(e) => setSelectedSurveyId(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
                    >
                      {surveys.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title} ({s.status})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Data Source Profile
                    </label>
                    <select
                      value={selectedSource?.id || ''}
                      onChange={(e) => setSelectedSourceId(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
                    >
                      <option value="">Direct Link</option>
                      {dataSources.map((src) => (
                        <option key={src.id} value={src.id}>
                          {src.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-mono text-[11px] font-medium text-slate-500 mb-1">
                      pid
                    </label>
                    <input
                      type="text"
                      value={overridePid}
                      onChange={(e) => setOverridePid(e.target.value)}
                      className="w-full px-2.5 py-1.5 font-mono text-xs border border-slate-200 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block font-mono text-[11px] font-medium text-slate-500 mb-1">
                      psid
                    </label>
                    <input
                      type="text"
                      value={overridePsid}
                      onChange={(e) => setOverridePsid(e.target.value)}
                      className="w-full px-2.5 py-1.5 font-mono text-xs border border-slate-200 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block font-mono text-[11px] font-medium text-slate-500 mb-1">
                      mid
                    </label>
                    <input
                      type="text"
                      value={overrideMid}
                      onChange={(e) => setOverrideMid(e.target.value)}
                      className="w-full px-2.5 py-1.5 font-mono text-xs border border-slate-200 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block font-mono text-[11px] font-medium text-slate-500 mb-1">
                      sid
                    </label>
                    <input
                      type="text"
                      value={overrideSid}
                      onChange={(e) => setOverrideSid(e.target.value)}
                      className="w-full px-2.5 py-1.5 font-mono text-xs border border-slate-200 rounded-md"
                    />
                  </div>
                </div>

                {/* WebCrypto HMAC Signature Generator */}
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                      <KeyRound className="w-3.5 h-3.5 text-slate-600" />
                      <span>HMAC Checksum Generator (WebCrypto)</span>
                    </span>
                    <select
                      value={hmacAlg}
                      onChange={(e) => setHmacAlg(e.target.value as 'SHA-256' | 'SHA-1')}
                      className="px-2 py-1 text-[11px] font-mono bg-white border border-slate-200 rounded"
                      aria-label="HMAC Algorithm"
                    >
                      <option value="SHA-256">HMAC-SHA256</option>
                      <option value="SHA-1">HMAC-SHA1</option>
                    </select>
                  </div>
                  <input
                    type="password"
                    value={hmacSecret}
                    onChange={(e) => setHmacSecret(e.target.value)}
                    placeholder="Optional router secret key to sign pid:psid..."
                    className="w-full px-3 py-1.5 font-mono text-xs bg-white border border-slate-200 rounded-md"
                  />
                  {computedHash && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-700">
                        <span className="truncate">hash={computedHash.slice(0, 32)}</span>
                        <button
                          type="button"
                          onClick={() => onCopyLink(computedHash)}
                          className="text-slate-900 font-semibold hover:underline shrink-0 cursor-pointer"
                        >
                          Copy Full Digest
                        </button>
                      </div>
                      <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeHmacInLink}
                          onChange={(e) => setIncludeHmacInLink(e.target.checked)}
                          className="rounded border-slate-300"
                        />
                        <span>Append computed &amp;hash= token to launch link</span>
                      </label>
                    </div>
                  )}
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-slate-600">
                    <Link2 className="w-3.5 h-3.5" />
                    <span>Generated Tracked Respondent Link</span>
                  </div>
                  <p className="font-mono text-xs text-slate-900 break-all leading-relaxed">
                    {builtTestLink}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => builtTestLink && onCopyLink(builtTestLink)}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    <Copy className="w-4 h-4" />
                    <span>Copy Link</span>
                  </button>
                  <a
                    href={builtTestLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
                  >
                    <span>Launch Test Session</span>
                    <ExternalLink className="w-4 h-4" />
                  </a>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Create / Edit Data Source Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <h2 className="font-display text-lg font-bold text-slate-900">
                {editingSource ? 'Edit Data Source Module' : 'Add Data Source Module'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg px-4 py-2.5">
                {formError}
              </div>
            )}

            <form onSubmit={handleSaveForm} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Module Name *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={SCHEMA_LIMITS.SOURCE_NAME_MAX}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Cint Global US"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Router Provider
                  </label>
                  <select
                    value={providerType}
                    onChange={(e) => setProviderType(e.target.value as ProviderType)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {PROVIDERS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Base Entry URL
                  </label>
                  <input
                    type="url"
                    maxLength={SCHEMA_LIMITS.URL_MAX}
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder="https://s.cint.com/Survey/Start"
                    className="w-full px-3 py-2 font-mono text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Status
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as DataSourceStatus)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="active">Active</option>
                    <option value="maintenance">Maintenance</option>
                    <option value="paused">Paused</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tracked Query Parameters (comma-separated)
                </label>
                <input
                  type="text"
                  value={trackedParamsText}
                  onChange={(e) => setTrackedParamsText(e.target.value)}
                  placeholder="pid, psid, mid, sid, hash"
                  className="w-full px-3 py-2 font-mono text-xs border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-mono text-[11px] text-slate-500 mb-1">
                    Default pid
                  </label>
                  <input
                    type="text"
                    value={defaultPid}
                    onChange={(e) => setDefaultPid(e.target.value)}
                    className="w-full px-2.5 py-1.5 font-mono text-xs border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[11px] text-slate-500 mb-1">
                    Default psid
                  </label>
                  <input
                    type="text"
                    value={defaultPsid}
                    onChange={(e) => setDefaultPsid(e.target.value)}
                    className="w-full px-2.5 py-1.5 font-mono text-xs border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[11px] text-slate-500 mb-1">
                    Default mid
                  </label>
                  <input
                    type="text"
                    value={defaultMid}
                    onChange={(e) => setDefaultMid(e.target.value)}
                    className="w-full px-2.5 py-1.5 font-mono text-xs border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[11px] text-slate-500 mb-1">
                    Default sid
                  </label>
                  <input
                    type="text"
                    value={defaultSid}
                    onChange={(e) => setDefaultSid(e.target.value)}
                    className="w-full px-2.5 py-1.5 font-mono text-xs border border-slate-200 rounded-md"
                  />
                </div>
              </div>

              <div className="space-y-3 pt-2 border-t border-slate-200">
                <p className="text-xs font-semibold text-slate-700">
                  Outcome Redirect & Callback Templates
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      Complete Redirect URL
                    </label>
                    <input
                      type="url"
                      maxLength={SCHEMA_LIMITS.URL_MAX}
                      value={redirectCompleteUrl}
                      onChange={(e) => setRedirectCompleteUrl(e.target.value)}
                      placeholder="https://router.example.com/complete?psid={psid}"
                      className="w-full px-3 py-1.5 font-mono text-xs border border-slate-200 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      Terminate Redirect URL
                    </label>
                    <input
                      type="url"
                      maxLength={SCHEMA_LIMITS.URL_MAX}
                      value={redirectTerminateUrl}
                      onChange={(e) => setRedirectTerminateUrl(e.target.value)}
                      placeholder="https://router.example.com/term?psid={psid}"
                      className="w-full px-3 py-1.5 font-mono text-xs border border-slate-200 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      Quotafull Redirect URL
                    </label>
                    <input
                      type="url"
                      maxLength={SCHEMA_LIMITS.URL_MAX}
                      value={redirectQuotafullUrl}
                      onChange={(e) => setRedirectQuotafullUrl(e.target.value)}
                      placeholder="https://router.example.com/qf?psid={psid}"
                      className="w-full px-3 py-1.5 font-mono text-xs border border-slate-200 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      S2S Callback URL
                    </label>
                    <input
                      type="url"
                      maxLength={SCHEMA_LIMITS.URL_MAX}
                      value={callbackUrl}
                      onChange={(e) => setCallbackUrl(e.target.value)}
                      placeholder="https://api.example.com/callbacks"
                      className="w-full px-3 py-1.5 font-mono text-xs border border-slate-200 rounded-md"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Notes
                </label>
                <textarea
                  rows={2}
                  maxLength={SCHEMA_LIMITS.NOTES_MAX}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save Data Source'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Batch Import Router URLs Modal */}
      {batchModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Batch Import Router URLs
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Paste one router URL per line. Tracked parameters, provider types, and exit codes are extracted automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBatchModalOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {batchNotice && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs rounded-lg px-3.5 py-2.5 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{batchNotice}</span>
              </div>
            )}

            <textarea
              rows={7}
              value={batchUrlsText}
              onChange={(e) => setBatchUrlsText(e.target.value)}
              placeholder={`https://s.cint.com/Survey/Start?pid=CNT-8421&psid={psid}\nhttps://www.samplicio.us/s/ClientCallBack.aspx?RIS=10&RID={psid}\nhttps://router.innovatemr.net/start?pid=IMR-5510&psid={psid}`}
              className="w-full px-3 py-2.5 font-mono text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none"
            />

            <div className="flex items-center justify-between text-xs text-slate-600 font-mono tabular-nums">
              <span>
                Detected {parsedBatchLines.filter((l) => l.parsed.valid).length} valid URL(s) of{' '}
                {parsedBatchLines.length} line(s)
              </span>
              <button
                type="button"
                onClick={() =>
                  setBatchUrlsText(
                    [
                      'https://s.cint.com/Survey/Start?pid=CNT-8421&psid={psid}&mid={mid}',
                      'https://www.samplicio.us/s/ClientCallBack.aspx?RIS=10&pid=LUD-3094&RID={psid}',
                      'https://spectrumsurveys.com/start?pid=SPEC-510&psid={psid}&st=21',
                    ].join('\n')
                  )
                }
                className="text-slate-700 hover:underline font-sans font-medium cursor-pointer"
              >
                Load Sample List
              </button>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setBatchModalOpen(false)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                disabled={
                  batchImporting ||
                  parsedBatchLines.filter((l) => l.parsed.valid).length === 0
                }
                onClick={handleBatchUrlImport}
                className="px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {batchImporting ? 'Importing...' : 'Import Valid URLs'}
              </button>
            </div>
          </div>
        </div>
      )}

      {bulkEditOpen && onBatchUpdateSources && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white border border-slate-200 rounded-xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Bulk Edit {selectedSourceIds.size} Data Source(s)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Only fields you fill in or change will be updated across selected modules.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkEditOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
                aria-label="Close bulk edit modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Status Override
                </label>
                <select
                  value={bulkEditStatus}
                  onChange={(e) => setBulkEditStatus(e.target.value as 'skip' | DataSourceStatus)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="skip">Keep existing status</option>
                  <option value="active">Active</option>
                  <option value="maintenance">Maintenance</option>
                  <option value="paused">Paused</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Provider Override
                </label>
                <select
                  value={bulkEditProvider}
                  onChange={(e) => setBulkEditProvider(e.target.value as '' | ProviderType)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">Keep existing provider</option>
                  {PROVIDERS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-slate-700">
                  Tracked Query Parameters
                </label>
                <select
                  value={bulkEditParamsMode}
                  onChange={(e) =>
                    setBulkEditParamsMode(e.target.value as 'skip' | 'append' | 'replace')
                  }
                  className="px-2 py-1 text-[11px] border border-slate-200 rounded bg-slate-50"
                >
                  <option value="skip">Keep existing</option>
                  <option value="append">Append params</option>
                  <option value="replace">Replace params</option>
                </select>
              </div>
              {bulkEditParamsMode !== 'skip' && (
                <input
                  type="text"
                  value={bulkEditParamsText}
                  onChange={(e) => setBulkEditParamsText(e.target.value)}
                  placeholder="pid, psid, mid, sid, hash"
                  className="w-full px-3 py-2 font-mono text-xs border border-slate-200 rounded-lg"
                />
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Complete Redirect URL (optional)
                </label>
                <input
                  type="url"
                  value={bulkEditCompleteUrl}
                  onChange={(e) => setBulkEditCompleteUrl(e.target.value)}
                  placeholder="Leave blank to keep existing"
                  className="w-full px-3 py-1.5 font-mono text-xs border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Terminate Redirect URL (optional)
                </label>
                <input
                  type="url"
                  value={bulkEditTermUrl}
                  onChange={(e) => setBulkEditTermUrl(e.target.value)}
                  placeholder="Leave blank to keep existing"
                  className="w-full px-3 py-1.5 font-mono text-xs border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Quotafull Redirect URL (optional)
                </label>
                <input
                  type="url"
                  value={bulkEditQfUrl}
                  onChange={(e) => setBulkEditQfUrl(e.target.value)}
                  placeholder="Leave blank to keep existing"
                  className="w-full px-3 py-1.5 font-mono text-xs border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  S2S Callback URL (optional)
                </label>
                <input
                  type="url"
                  value={bulkEditCallbackUrl}
                  onChange={(e) => setBulkEditCallbackUrl(e.target.value)}
                  placeholder="Leave blank to keep existing"
                  className="w-full px-3 py-1.5 font-mono text-xs border border-slate-200 rounded-md"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Notes Override (optional)
              </label>
              <textarea
                rows={2}
                value={bulkEditNotes}
                onChange={(e) => setBulkEditNotes(e.target.value)}
                placeholder="Leave blank to keep existing notes"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setBulkEditOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={async () => {
                  const patch: Parameters<typeof onBatchUpdateSources>[1] = {};
                  if (bulkEditStatus !== 'skip') patch.status = bulkEditStatus;
                  if (bulkEditProvider) patch.providerType = bulkEditProvider;
                  if (bulkEditParamsMode !== 'skip' && bulkEditParamsText.trim()) {
                    patch.trackedParams = bulkEditParamsText
                      .split(',')
                      .map((p) => p.trim())
                      .filter(Boolean);
                    patch.trackedParamsMode = bulkEditParamsMode;
                  }
                  if (bulkEditCompleteUrl.trim()) patch.redirectCompleteUrl = bulkEditCompleteUrl.trim();
                  if (bulkEditTermUrl.trim()) patch.redirectTerminateUrl = bulkEditTermUrl.trim();
                  if (bulkEditQfUrl.trim()) patch.redirectQuotafullUrl = bulkEditQfUrl.trim();
                  if (bulkEditCallbackUrl.trim()) patch.callbackUrl = bulkEditCallbackUrl.trim();
                  if (bulkEditNotes.trim()) patch.notes = bulkEditNotes.trim();
                  if (Object.keys(patch).length === 0) {
                    setBulkEditOpen(false);
                    return;
                  }
                  setBulkBusy(true);
                  try {
                    await onBatchUpdateSources(Array.from(selectedSourceIds), patch);
                    setBulkEditOpen(false);
                    setSelectedSourceIds(new Set());
                  } finally {
                    setBulkBusy(false);
                  }
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {bulkBusy ? 'Updating...' : `Apply to ${selectedSourceIds.size} Source(s)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {keyRotationOpen && isAdmin && user && (
        <ApiKeyRotationModal
          ownerId={user.uid}
          adminEmail={user.email || PRIMARY_ADMIN_EMAIL}
          dataSources={dataSources}
          initialTargetSource={keyRotationSource}
          onClose={() => setKeyRotationOpen(false)}
          onCopyKey={onCopyLink}
        />
      )}

      {ftpModalOpen && (
        <FtpDeploymentModal
          onClose={() => setFtpModalOpen(false)}
          onCopyText={onCopyLink}
        />
      )}
    </div>
  );
}
