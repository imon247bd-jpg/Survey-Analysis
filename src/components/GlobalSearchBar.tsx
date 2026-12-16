import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  ChevronDown,
  Copy,
  Database,
  ExternalLink,
  FileSpreadsheet,
  GitBranch,
  KeyRound,
  Plus,
  Search,
  Send,
  SlidersHorizontal,
  X,
  Zap,
} from 'lucide-react';
import {
  applyRespondentMacroToUrl,
  RESPONDENT_MACRO_PRESETS,
} from '../lib/urlRouter';
import type {
  DataSourceDoc,
  DataSourceStatus,
  ProviderType,
  SurveyDoc,
  WebhookConfig,
} from '../types/survey';
import {
  BAUL_ROUTER_MODULES,
  BAUL_SIS2_ENDPOINTS,
  BAUL_TOKENS_LIBRARY,
} from '../data/baulRoutersData';
import type { JumperHubTab } from './JumperHubConsole';

interface InlineProbeState {
  checking?: boolean;
  verified?: boolean;
  httpStatus?: number;
  latencyMs?: number;
  error?: string;
}

interface InlineDispatchState {
  dispatching?: boolean;
  verified?: boolean;
  probeStatus?: number;
  probeLatencyMs?: number;
  dispatchStatus?: number;
  dispatchLatencyMs?: number;
  detectedRid?: string;
  sentPayload?: Record<string, unknown> | null;
  responseSnippet?: string;
  error?: string;
  expanded?: boolean;
}

interface GlobalSearchBarProps {
  isAdmin: boolean;
  canManageSources: boolean;
  surveys: SurveyDoc[];
  dataSources: DataSourceDoc[];
  webhooks: WebhookConfig[];
  onOpenSurvey: (survey: SurveyDoc) => void;
  onOpenSurveyAnalytics: (surveyId: string) => void;
  onOpenDataSources: () => void;
  onOpenWebhooks: () => void;
  onOpenJumperHub: (tab?: JumperHubTab) => void;
  onOpenJumperStudio: () => void;
  onConnectRouterToDb: (payload: {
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
  }) => Promise<void>;
  onCopyLink: (text: string) => void;
}

function scrubWhiteLabel(text: string, isAdmin: boolean): string {
  if (isAdmin) return text;
  return text
    .replace(/https?:\/\/(www\.)?baul\.app[^\s)]*/gi, 'https://router.local/endpoint')
    .replace(/baul\.app\/sis2[^\s)]*/gi, 'router/module')
    .replace(/baul\.app/gi, 'Router Hub')
    .replace(/Baul\s+SIS2/gi, 'Router Hub')
    .replace(/Baul\s+Core/gi, 'Core Hub')
    .replace(/Baul/gi, 'Router');
}

function mapProviderType(provider: string): ProviderType {
  const lower = provider.toLowerCase();
  if (lower.includes('cint')) return 'Cint';
  if (lower.includes('samplicio') || lower.includes('lucid')) return 'Samplicio';
  if (lower.includes('spectrum')) return 'Spectrum';
  if (lower.includes('qualtrics')) return 'Qualtrics';
  if (lower.includes('dynata') || lower.includes('ssi')) return 'Dynata';
  return 'Custom';
}

export function GlobalSearchBar({
  isAdmin,
  canManageSources,
  surveys,
  dataSources,
  webhooks,
  onOpenSurvey,
  onOpenSurveyAnalytics,
  onOpenDataSources,
  onOpenWebhooks,
  onOpenJumperHub,
  onOpenJumperStudio,
  onConnectRouterToDb,
  onCopyLink,
}: GlobalSearchBarProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [probes, setProbes] = useState<Record<string, InlineProbeState>>({});
  const [dispatches, setDispatches] = useState<Record<string, InlineDispatchState>>({});
  const [openMacroMenuId, setOpenMacroMenuId] = useState<string | null>(null);
  const [customMacroValue, setCustomMacroValue] = useState('');
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      } else if (e.key === 'Escape') {
        setOpen(false);
        inputRef.current?.blur();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setOpenMacroMenuId(null);
      } else {
        const target = e.target as HTMLElement | null;
        if (target && !target.closest('[data-global-macro-menu="true"]')) {
          setOpenMacroMenuId(null);
        }
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const q = query.trim().toLowerCase();

  const connectedUrls = useMemo(
    () => new Set(dataSources.map((s) => s.baseUrl.toLowerCase())),
    [dataSources]
  );

  const results = useMemo(() => {
    if (!q) {
      return {
        surveys: surveys.slice(0, 3),
        dataSources: dataSources.slice(0, 3),
        webhooks: webhooks.slice(0, 2),
        routers: BAUL_ROUTER_MODULES.filter(
          (r) => isAdmin || !r.baseUrl.toLowerCase().includes('baul.app')
        ).slice(0, 4),
        endpoints: isAdmin ? BAUL_SIS2_ENDPOINTS.slice(0, 3) : [],
        tokens: BAUL_TOKENS_LIBRARY.slice(0, 3),
      };
    }

    const matchedSurveys = surveys.filter((s) =>
      `${s.title} ${s.description} ${s.status}`.toLowerCase().includes(q)
    );
    const matchedSources = dataSources.filter((s) =>
      `${s.name} ${s.providerType} ${s.baseUrl} ${s.trackedParams.join(' ')}`
        .toLowerCase()
        .includes(q)
    );
    const matchedWebhooks = webhooks.filter((w) =>
      `${w.name} ${w.url} ${w.event}`.toLowerCase().includes(q)
    );

    const visibleCatalogRouters = BAUL_ROUTER_MODULES.filter(
      (r) => isAdmin || !r.baseUrl.toLowerCase().includes('baul.app')
    );
    const matchedRouters = visibleCatalogRouters.filter((r) => {
      const hay = `${r.name} ${r.provider} ${r.category} ${r.baseUrl} ${
        isAdmin ? r.baulModuleUrl || '' : ''
      } ${r.description} ${r.inputs.map((i) => i.param).join(' ')}`.toLowerCase();
      return hay.includes(q);
    });

    const matchedEndpoints = BAUL_SIS2_ENDPOINTS.filter((ep) => {
      if (!isAdmin && ep.fullUrl.toLowerCase().includes('baul.app')) return false;
      const hay = `${ep.name} ${ep.provider} ${ep.category} ${ep.modulePath} ${ep.fullUrl} ${ep.trackedParams.join(' ')}`.toLowerCase();
      return hay.includes(q);
    });

    const matchedTokens = BAUL_TOKENS_LIBRARY.filter((t) =>
      `${t.token} ${t.name} ${t.syntax} ${t.description}`.toLowerCase().includes(q)
    );

    return {
      surveys: matchedSurveys.slice(0, 5),
      dataSources: matchedSources.slice(0, 5),
      webhooks: matchedWebhooks.slice(0, 4),
      routers: matchedRouters.slice(0, 6),
      endpoints: matchedEndpoints.slice(0, 5),
      tokens: matchedTokens.slice(0, 4),
    };
  }, [q, surveys, dataSources, webhooks, isAdmin]);

  const totalMatches =
    results.surveys.length +
    results.dataSources.length +
    results.webhooks.length +
    results.routers.length +
    results.endpoints.length +
    results.tokens.length;

  const handleProbeInline = async (key: string, url: string, name?: string, provider?: string) => {
    if (!url || !/^https?:\/\//i.test(url)) return;
    setProbes((prev) => ({ ...prev, [key]: { checking: true } }));
    try {
      const resp = await fetch('/api/baul/check-endpoint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: key, url, name, provider }),
      });
      const data = await resp.json();
      setProbes((prev) => ({
        ...prev,
        [key]: {
          checking: false,
          verified: Boolean(data.verified),
          httpStatus: data.httpStatus,
          latencyMs: data.latencyMs,
          error: data.error,
        },
      }));
    } catch (err) {
      setProbes((prev) => ({
        ...prev,
        [key]: {
          checking: false,
          verified: false,
          error: err instanceof Error ? err.message : 'Probe failed',
        },
      }));
    }
  };

  const handleDispatchInline = async (
    key: string,
    callbackUrl: string,
    routerName?: string,
    provider?: string
  ) => {
    if (!callbackUrl || !/^https?:\/\//i.test(callbackUrl)) return;
    setDispatches((prev) => ({
      ...prev,
      [key]: { ...prev[key], dispatching: true, error: undefined },
    }));
    try {
      const resp = await fetch('/api/routers/test-callback-dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          callbackUrl,
          mode: 'both',
          routerName,
          provider,
          outcome: 'complete',
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || `HTTP ${resp.status}`);
      }
      setDispatches((prev) => ({
        ...prev,
        [key]: {
          dispatching: false,
          verified: Boolean(data.verified),
          probeStatus: data.probe?.httpStatus,
          probeLatencyMs: data.probe?.latencyMs,
          dispatchStatus: data.dispatch?.httpStatus,
          dispatchLatencyMs: data.dispatch?.latencyMs,
          detectedRid: data.parameterAudit?.detectedRid,
          sentPayload: data.sentPayload || null,
          responseSnippet: data.dispatch?.responseSnippet || data.probe?.error || data.dispatch?.error,
          expanded: true,
        },
      }));
    } catch (err) {
      setDispatches((prev) => ({
        ...prev,
        [key]: {
          dispatching: false,
          verified: false,
          error: err instanceof Error ? err.message : 'Dispatch test failed',
          expanded: true,
        },
      }));
    }
  };

  return (
    <div ref={containerRef} className="relative flex-1 max-w-lg min-w-0">
      <div className="relative flex items-center">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          placeholder={
            isAdmin
              ? 'Search surveys, data sources, baul.app routers, modules, tokens...'
              : 'Search surveys, data sources, routers, or tokens...'
          }
          aria-label="Global workspace and router search"
          className="w-full pl-8 pr-14 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-slate-400"
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
            className="absolute right-2 p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
            aria-label="Clear search"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        ) : (
          <kbd className="hidden sm:inline-block absolute right-2.5 text-[10px] font-mono text-slate-400 border border-slate-200 bg-white rounded px-1.5 py-0.5 pointer-events-none">
            /
          </kbd>
        )}
      </div>

      {open && (
        <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-lg max-h-[75vh] overflow-y-auto z-50 divide-y divide-slate-100">
          <div className="px-3.5 py-2 bg-slate-50 flex items-center justify-between text-[11px] text-slate-500">
            <span>
              {q
                ? `Matches across Workspace & ${isAdmin ? 'Baul.app' : 'Router'} Catalog (${totalMatches})`
                : `Quick Search · Workspace + ${isAdmin ? 'Baul.app Modules' : 'Router Presets'}`}
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-slate-500 hover:text-slate-900 font-medium cursor-pointer"
            >
              Esc
            </button>
          </div>

          {totalMatches === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No matching surveys, data sources, webhooks, routers, or tokens found for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            <>
              {/* Workspace Surveys */}
              {results.surveys.length > 0 && (
                <div className="p-2.5 space-y-1">
                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <FileSpreadsheet className="w-3 h-3" />
                    <span>App Surveys ({results.surveys.length})</span>
                  </div>
                  {results.surveys.map((sv) => {
                    const shareUrl = `${window.location.origin}?survey=${sv.id}`;
                    return (
                      <div
                        key={sv.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-2.5 py-2 rounded-lg hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-semibold text-slate-900 truncate">{sv.title}</span>
                            <span className="text-slate-300">·</span>
                            <span className="font-mono text-[11px] text-slate-500">{sv.status}</span>
                          </div>
                          <p className="text-[11px] text-slate-500 truncate">
                            {sv.questions.length} questions · {sv.responseCount} responses
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              onOpenSurvey(sv);
                              setOpen(false);
                            }}
                            className="px-2 py-1 text-[11px] font-medium text-slate-800 bg-white border border-slate-200 rounded hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                          >
                            Open Survey
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onOpenSurveyAnalytics(sv.id);
                              setOpen(false);
                            }}
                            className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                          >
                            Analytics
                          </button>
                          <button
                            type="button"
                            onClick={() => onCopyLink(shareUrl)}
                            className="p-1 text-slate-500 hover:text-slate-900 border border-slate-200 rounded bg-white cursor-pointer"
                            title="Copy Survey Link"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Workspace Data Sources */}
              {results.dataSources.length > 0 && (
                <div className="p-2.5 space-y-1">
                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Database className="w-3 h-3" />
                    <span>Saved Data Sources ({results.dataSources.length})</span>
                  </div>
                  {results.dataSources.map((src) => {
                    const pr = probes[src.id];
                    const disp = dispatches[src.id];
                    const hasUrl = /^https?:\/\//i.test(src.baseUrl);
                    const srcCompleteUrl = scrubWhiteLabel(
                      src.redirectCompleteUrl || src.callbackUrl || src.baseUrl,
                      isAdmin
                    );
                    const hasCompleteUrl = /^https?:\/\//i.test(srcCompleteUrl);
                    const isMacroOpen = openMacroMenuId === src.id;
                    return (
                      <div
                        key={src.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-2.5 py-2 rounded-lg hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-semibold text-slate-900 truncate">{src.name}</span>
                            <span className="text-slate-300">·</span>
                            <span className="text-[11px] text-slate-500">{src.providerType}</span>
                          </div>
                          <p className="font-mono text-[11px] text-slate-500 truncate">
                            {srcCompleteUrl || src.trackedParams.join(' · ')}
                          </p>
                          {pr && !pr.checking && (
                            <p
                              className={`font-mono text-[10px] tabular-nums ${
                                pr.verified ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {pr.verified
                                ? `HTTP ${pr.httpStatus} · ${pr.latencyMs}ms`
                                : pr.error || `HTTP ${pr.httpStatus || 'ERR'}`}
                            </p>
                          )}
                          {disp && !disp.dispatching && (
                            <p
                              className={`font-mono text-[10px] tabular-nums ${
                                disp.verified ? 'text-indigo-700' : 'text-amber-700'
                              }`}
                            >
                              {disp.error
                                ? `Dispatch Error: ${disp.error}`
                                : `Test Dispatch · Probe ${disp.probeStatus ?? '—'} · POST ${disp.dispatchStatus ?? '—'} (${disp.dispatchLatencyMs ?? disp.probeLatencyMs ?? 0}ms) · RID=${disp.detectedRid || '—'}`}
                            </p>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {hasCompleteUrl && (
                            <button
                              type="button"
                              disabled={disp?.dispatching}
                              onClick={() =>
                                void handleDispatchInline(
                                  src.id,
                                  srcCompleteUrl,
                                  src.name,
                                  src.providerType
                                )
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 rounded hover:bg-indigo-100 whitespace-nowrap cursor-pointer disabled:opacity-50"
                              title="One-click simulated test dispatch to verify callback payload"
                            >
                              <Send className="w-3 h-3" />
                              <span>{disp?.dispatching ? 'Testing...' : 'Test Dispatch'}</span>
                            </button>
                          )}
                          {hasCompleteUrl && (
                            <div className="relative" data-global-macro-menu="true">
                              <button
                                type="button"
                                onClick={() =>
                                  setOpenMacroMenuId(isMacroOpen ? null : src.id)
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                                title="Copy final completion URL with custom respondent ID macro"
                              >
                                <Copy className="w-3 h-3" />
                                <span>Macro</span>
                                <ChevronDown className="w-3 h-3" />
                              </button>
                              {isMacroOpen && (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  className="absolute right-0 mt-1 w-64 bg-white border border-slate-200 rounded-lg shadow-lg p-1.5 z-50 space-y-1"
                                >
                                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    Copy Complete URL w/ Macro
                                  </div>
                                  {RESPONDENT_MACRO_PRESETS.map((preset) => {
                                    const replacedUrl = applyRespondentMacroToUrl(
                                      srcCompleteUrl,
                                      preset.macro
                                    );
                                    return (
                                      <button
                                        key={preset.id}
                                        type="button"
                                        onClick={() => {
                                          onCopyLink(replacedUrl);
                                          setOpenMacroMenuId(null);
                                        }}
                                        className="w-full text-left px-2 py-1.5 rounded hover:bg-slate-100 flex items-center justify-between gap-2 text-[11px] cursor-pointer"
                                      >
                                        <span className="font-medium text-slate-800">{preset.label}</span>
                                        <code className="font-mono text-[10px] text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                                          {preset.macro}
                                        </code>
                                      </button>
                                    );
                                  })}
                                  <div className="pt-1 border-t border-slate-100 flex items-center gap-1 px-1">
                                    <input
                                      type="text"
                                      value={customMacroValue}
                                      onChange={(e) => setCustomMacroValue(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter' && customMacroValue.trim()) {
                                          e.preventDefault();
                                          onCopyLink(
                                            applyRespondentMacroToUrl(
                                              srcCompleteUrl,
                                              customMacroValue.trim()
                                            )
                                          );
                                          setOpenMacroMenuId(null);
                                        }
                                      }}
                                      placeholder="Custom ID or {macro}..."
                                      className="flex-1 min-w-0 px-2 py-1 text-[11px] font-mono border border-slate-200 rounded bg-slate-50 focus:bg-white focus:outline-none"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (!customMacroValue.trim()) return;
                                        onCopyLink(
                                          applyRespondentMacroToUrl(
                                            srcCompleteUrl,
                                            customMacroValue.trim()
                                          )
                                        );
                                        setOpenMacroMenuId(null);
                                      }}
                                      className="px-2 py-1 text-[11px] font-semibold bg-slate-900 text-white rounded hover:bg-slate-800 cursor-pointer"
                                    >
                                      Copy
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                          {hasUrl && (
                            <button
                              type="button"
                              disabled={pr?.checking}
                              onClick={() =>
                                void handleProbeInline(src.id, src.baseUrl, src.name, src.providerType)
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100 whitespace-nowrap cursor-pointer disabled:opacity-50"
                            >
                              <Activity className="w-3 h-3" />
                              <span>{pr?.checking ? 'Probing...' : 'Probe Live'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              onOpenDataSources();
                              setOpen(false);
                            }}
                            className="px-2 py-1 text-[11px] font-medium text-slate-800 bg-white border border-slate-200 rounded hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                          >
                            Open Sources
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Webhooks */}
              {results.webhooks.length > 0 && (
                <div className="p-2.5 space-y-1">
                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Bell className="w-3 h-3" />
                    <span>Webhooks ({results.webhooks.length})</span>
                  </div>
                  {results.webhooks.map((wh) => (
                    <div
                      key={wh.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 truncate">
                          {wh.name} · <span className="font-mono font-normal text-slate-500">{wh.event}</span>
                        </p>
                        <p className="font-mono text-[11px] text-slate-500 truncate">{wh.url}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onOpenWebhooks();
                          setOpen(false);
                        }}
                        className="px-2 py-1 text-[11px] font-medium text-slate-800 bg-white border border-slate-200 rounded hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                      >
                        Test / Config
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* External Catalog / Baul.app Routers */}
              {results.routers.length > 0 && (
                <div className="p-2.5 space-y-1">
                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <GitBranch className="w-3 h-3" />
                    <span>
                      {isAdmin ? 'Baul.app & Industry Routers' : 'Router Presets'} ({results.routers.length})
                    </span>
                  </div>
                  {results.routers.map((r) => {
                    const pr = probes[r.id];
                    const disp = dispatches[r.id];
                    const targetUrl = scrubWhiteLabel(r.baseUrl, isAdmin);
                    const completeOut =
                      r.outputs.find((o) => o.outcome.toLowerCase().includes('complete')) ||
                      r.outputs[0];
                    const completeTemplateUrl = scrubWhiteLabel(
                      completeOut?.urlTemplate || targetUrl,
                      isAdmin
                    );
                    const alreadyConnected = connectedUrls.has(r.baseUrl.toLowerCase());
                    const isMacroOpen = openMacroMenuId === r.id;

                    return (
                      <div
                        key={r.id}
                        className="px-2.5 py-2 rounded-lg hover:bg-slate-50 space-y-1.5"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-xs">
                              <span className="font-semibold text-slate-900 truncate">
                                {scrubWhiteLabel(r.name, isAdmin)}
                              </span>
                              <span className="text-slate-300">·</span>
                              <span className="text-[11px] text-slate-500">
                                {scrubWhiteLabel(r.provider, isAdmin)}
                              </span>
                            </div>
                            <p className="font-mono text-[11px] text-slate-500 truncate">
                              {completeTemplateUrl}
                            </p>
                            {pr && !pr.checking && (
                              <p
                                className={`font-mono text-[10px] tabular-nums ${
                                  pr.verified ? 'text-emerald-700' : 'text-amber-700'
                                }`}
                              >
                                {pr.verified
                                  ? `Probe HTTP ${pr.httpStatus} · ${pr.latencyMs}ms`
                                  : pr.error || `Probe HTTP ${pr.httpStatus || 'ERR'}`}
                              </p>
                            )}
                            {disp && !disp.dispatching && (
                              <p
                                className={`font-mono text-[10px] tabular-nums ${
                                  disp.verified ? 'text-indigo-700' : 'text-amber-700'
                                }`}
                              >
                                {disp.error
                                  ? `Dispatch Error: ${disp.error}`
                                  : `Test Dispatch · Probe ${disp.probeStatus ?? '—'} · POST ${disp.dispatchStatus ?? '—'} (${disp.dispatchLatencyMs ?? disp.probeLatencyMs ?? 0}ms) · RID=${disp.detectedRid || '—'}`}
                              </p>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {/^https?:\/\//i.test(completeTemplateUrl) && (
                              <button
                                type="button"
                                disabled={disp?.dispatching}
                                onClick={() =>
                                  void handleDispatchInline(
                                    r.id,
                                    completeTemplateUrl,
                                    scrubWhiteLabel(r.name, isAdmin),
                                    scrubWhiteLabel(r.provider, isAdmin)
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 rounded hover:bg-indigo-100 whitespace-nowrap cursor-pointer disabled:opacity-50"
                                title="Run simulated JSON payload + live callback probe"
                              >
                                <Send className="w-3 h-3" />
                                <span>{disp?.dispatching ? 'Testing...' : 'Test Dispatch'}</span>
                              </button>
                            )}
                            {/^https?:\/\//i.test(targetUrl) && (
                              <button
                                type="button"
                                disabled={pr?.checking}
                                onClick={() =>
                                  void handleProbeInline(
                                    r.id,
                                    targetUrl,
                                    scrubWhiteLabel(r.name, isAdmin),
                                    scrubWhiteLabel(r.provider, isAdmin)
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100 whitespace-nowrap cursor-pointer disabled:opacity-50"
                              >
                                <Activity className="w-3 h-3" />
                                <span>{pr?.checking ? 'Probing...' : 'Probe'}</span>
                              </button>
                            )}
                            {canManageSources && !alreadyConnected && (
                              <button
                                type="button"
                                disabled={connectingId === r.id}
                                onClick={async () => {
                                  setConnectingId(r.id);
                                  try {
                                    const defParams: Record<string, string> = {};
                                    r.inputs.forEach((inp) => {
                                      defParams[inp.param] = inp.example;
                                    });
                                    const termOut = r.outputs.find((o) =>
                                      o.outcome.includes('Terminate')
                                    );
                                    const qfOut = r.outputs.find((o) =>
                                      o.outcome.includes('Quota')
                                    );
                                    await onConnectRouterToDb({
                                      name: scrubWhiteLabel(r.name, isAdmin),
                                      providerType: mapProviderType(r.provider),
                                      baseUrl: targetUrl,
                                      trackedParams: r.inputs.map((i) => i.param),
                                      defaultParams: defParams,
                                      redirectCompleteUrl: scrubWhiteLabel(
                                        completeOut?.urlTemplate || '',
                                        isAdmin
                                      ),
                                      redirectTerminateUrl: scrubWhiteLabel(
                                        termOut?.urlTemplate || '',
                                        isAdmin
                                      ),
                                      redirectQuotafullUrl: scrubWhiteLabel(
                                        qfOut?.urlTemplate || '',
                                        isAdmin
                                      ),
                                      callbackUrl: '',
                                      status: 'active',
                                      notes: scrubWhiteLabel(r.description, isAdmin),
                                    });
                                  } finally {
                                    setConnectingId(null);
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-800 bg-white border border-slate-200 rounded hover:bg-slate-100 whitespace-nowrap cursor-pointer disabled:opacity-50"
                              >
                                <Plus className="w-3 h-3" />
                                <span>{connectingId === r.id ? 'Saving...' : 'Connect DB'}</span>
                              </button>
                            )}
                            <div className="relative" data-global-macro-menu="true">
                              <button
                                type="button"
                                onClick={() =>
                                  setOpenMacroMenuId(isMacroOpen ? null : r.id)
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                                title="Copy completion URL with custom respondent ID macro"
                              >
                                <Copy className="w-3 h-3" />
                                <span>Macro</span>
                                <ChevronDown className="w-3 h-3" />
                              </button>
                              {isMacroOpen && (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  className="absolute right-0 mt-1 w-64 bg-white border border-slate-200 rounded-lg shadow-lg p-1.5 z-50 space-y-1"
                                >
                                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    Copy Complete URL w/ Macro
                                  </div>
                                  {RESPONDENT_MACRO_PRESETS.map((preset) => {
                                    const replacedUrl = applyRespondentMacroToUrl(
                                      completeTemplateUrl,
                                      preset.macro
                                    );
                                    return (
                                      <button
                                        key={preset.id}
                                        type="button"
                                        onClick={() => {
                                          onCopyLink(replacedUrl);
                                          setOpenMacroMenuId(null);
                                        }}
                                        className="w-full text-left px-2 py-1.5 rounded hover:bg-slate-100 flex items-center justify-between gap-2 text-[11px] cursor-pointer"
                                      >
                                        <span className="font-medium text-slate-800">{preset.label}</span>
                                        <code className="font-mono text-[10px] text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                                          {preset.macro}
                                        </code>
                                      </button>
                                    );
                                  })}
                                  <div className="pt-1 border-t border-slate-100 flex items-center gap-1 px-1">
                                    <input
                                      type="text"
                                      value={customMacroValue}
                                      onChange={(e) => setCustomMacroValue(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter' && customMacroValue.trim()) {
                                          e.preventDefault();
                                          onCopyLink(
                                            applyRespondentMacroToUrl(
                                              completeTemplateUrl,
                                              customMacroValue.trim()
                                            )
                                          );
                                          setOpenMacroMenuId(null);
                                        }
                                      }}
                                      placeholder="Custom ID or {macro}..."
                                      className="flex-1 min-w-0 px-2 py-1 text-[11px] font-mono border border-slate-200 rounded bg-slate-50 focus:bg-white focus:outline-none"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (!customMacroValue.trim()) return;
                                        onCopyLink(
                                          applyRespondentMacroToUrl(
                                            completeTemplateUrl,
                                            customMacroValue.trim()
                                          )
                                        );
                                        setOpenMacroMenuId(null);
                                      }}
                                      className="px-2 py-1 text-[11px] font-semibold bg-slate-900 text-white rounded hover:bg-slate-800 cursor-pointer"
                                    >
                                      Copy
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                onOpenJumperStudio();
                                setOpen(false);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-800 bg-white border border-slate-200 rounded hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                            >
                              <SlidersHorizontal className="w-3 h-3" />
                              <span>Studio</span>
                            </button>
                          </div>
                        </div>

                        {disp && !disp.dispatching && disp.expanded && (disp.sentPayload || disp.responseSnippet) && (
                          <div className="bg-slate-900 text-slate-200 rounded-md p-2 text-[10px] font-mono space-y-1">
                            <div className="flex items-center justify-between text-slate-400">
                              <span>Callback Test Dispatch Verification</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setDispatches((prev) => ({
                                    ...prev,
                                    [r.id]: { ...prev[r.id], expanded: false },
                                  }))
                                }
                                className="text-slate-400 hover:text-white cursor-pointer"
                              >
                                Hide
                              </button>
                            </div>
                            {disp.sentPayload && (
                              <div className="truncate text-emerald-300">
                                Payload: {JSON.stringify(disp.sentPayload)}
                              </div>
                            )}
                            {disp.responseSnippet && (
                              <div className="truncate text-amber-300">
                                Response: {disp.responseSnippet}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Baul SIS2 Endpoints (Admin) */}
              {isAdmin && results.endpoints.length > 0 && (
                <div className="p-2.5 space-y-1">
                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Zap className="w-3 h-3" />
                    <span>Baul.app SIS2 Modules ({results.endpoints.length})</span>
                  </div>
                  {results.endpoints.map((ep) => {
                    const pr = probes[ep.id];
                    const disp = dispatches[ep.id];
                    const matchedRouter = BAUL_ROUTER_MODULES.find(
                      (rm) =>
                        rm.baulModuleUrl === ep.fullUrl ||
                        rm.baseUrl === ep.fullUrl ||
                        rm.provider.toLowerCase() === ep.provider.toLowerCase()
                    );
                    const epCompleteUrl = scrubWhiteLabel(
                      matchedRouter?.outputs.find((o) => o.outcome.toLowerCase().includes('complete'))
                        ?.urlTemplate || `${ep.fullUrl}?status=complete&psid={psid}`,
                      isAdmin
                    );
                    const isEpMacroOpen = openMacroMenuId === ep.id;

                    return (
                      <div
                        key={ep.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-2.5 py-2 rounded-lg hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 truncate">
                            {ep.name} · <span className="font-mono font-normal text-slate-500">{ep.modulePath}</span>
                          </p>
                          <p className="font-mono text-[11px] text-slate-500 truncate">{epCompleteUrl}</p>
                          {pr && !pr.checking && (
                            <p
                              className={`font-mono text-[10px] tabular-nums ${
                                pr.verified ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {pr.verified
                                ? `HTTP ${pr.httpStatus} · ${pr.latencyMs}ms`
                                : pr.error || `HTTP ${pr.httpStatus || 'ERR'}`}
                            </p>
                          )}
                          {disp && !disp.dispatching && (
                            <p
                              className={`font-mono text-[10px] tabular-nums ${
                                disp.verified ? 'text-indigo-700' : 'text-amber-700'
                              }`}
                            >
                              {disp.error
                                ? `Dispatch Error: ${disp.error}`
                                : `Test Dispatch · Probe ${disp.probeStatus ?? '—'} · POST ${disp.dispatchStatus ?? '—'} (${disp.dispatchLatencyMs ?? disp.probeLatencyMs ?? 0}ms) · RID=${disp.detectedRid || '—'}`}
                            </p>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={disp?.dispatching}
                            onClick={() =>
                              void handleDispatchInline(ep.id, epCompleteUrl, ep.name, ep.provider)
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 rounded hover:bg-indigo-100 whitespace-nowrap cursor-pointer disabled:opacity-50"
                            title="One-click simulated test dispatch to verify callback payload"
                          >
                            <Send className="w-3 h-3" />
                            <span>{disp?.dispatching ? 'Testing...' : 'Test Dispatch'}</span>
                          </button>
                          <div className="relative" data-global-macro-menu="true">
                            <button
                              type="button"
                              onClick={() =>
                                setOpenMacroMenuId(isEpMacroOpen ? null : ep.id)
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                              title="Copy completion URL with custom respondent ID macro"
                            >
                              <Copy className="w-3 h-3" />
                              <span>Macro</span>
                              <ChevronDown className="w-3 h-3" />
                            </button>
                            {isEpMacroOpen && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="absolute right-0 mt-1 w-64 bg-white border border-slate-200 rounded-lg shadow-lg p-1.5 z-50 space-y-1"
                              >
                                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                  Copy Complete URL w/ Macro
                                </div>
                                {RESPONDENT_MACRO_PRESETS.map((preset) => (
                                  <button
                                    key={preset.id}
                                    type="button"
                                    onClick={() => {
                                      onCopyLink(
                                        applyRespondentMacroToUrl(epCompleteUrl, preset.macro)
                                      );
                                      setOpenMacroMenuId(null);
                                    }}
                                    className="w-full text-left px-2 py-1.5 rounded hover:bg-slate-100 flex items-center justify-between gap-2 text-[11px] cursor-pointer"
                                  >
                                    <span className="font-medium text-slate-800">{preset.label}</span>
                                    <code className="font-mono text-[10px] text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                                      {preset.macro}
                                    </code>
                                  </button>
                                ))}
                                <div className="pt-1 border-t border-slate-100 flex items-center gap-1 px-1">
                                  <input
                                    type="text"
                                    value={customMacroValue}
                                    onChange={(e) => setCustomMacroValue(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' && customMacroValue.trim()) {
                                        e.preventDefault();
                                        onCopyLink(
                                          applyRespondentMacroToUrl(
                                            epCompleteUrl,
                                            customMacroValue.trim()
                                          )
                                        );
                                        setOpenMacroMenuId(null);
                                      }
                                    }}
                                    placeholder="Custom ID or {macro}..."
                                    className="flex-1 min-w-0 px-2 py-1 text-[11px] font-mono border border-slate-200 rounded bg-slate-50 focus:bg-white focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (!customMacroValue.trim()) return;
                                      onCopyLink(
                                        applyRespondentMacroToUrl(
                                          epCompleteUrl,
                                          customMacroValue.trim()
                                        )
                                      );
                                      setOpenMacroMenuId(null);
                                    }}
                                    className="px-2 py-1 text-[11px] font-semibold bg-slate-900 text-white rounded hover:bg-slate-800 cursor-pointer"
                                  >
                                    Copy
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={pr?.checking}
                            onClick={() =>
                              void handleProbeInline(ep.id, ep.fullUrl, ep.name, ep.provider)
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100 whitespace-nowrap cursor-pointer disabled:opacity-50"
                          >
                            <Activity className="w-3 h-3" />
                            <span>{pr?.checking ? 'Probing...' : 'Probe Live'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onOpenJumperHub('endpoints');
                              setOpen(false);
                            }}
                            className="px-2 py-1 text-[11px] font-medium text-slate-800 bg-white border border-slate-200 rounded hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                          >
                            Open Hub
                          </button>
                          <a
                            href={ep.fullUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1 text-slate-500 hover:text-slate-900 border border-slate-200 rounded bg-white"
                            title="Open Module URL"
                          >
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Tokens */}
              {results.tokens.length > 0 && (
                <div className="p-2.5 space-y-1">
                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <KeyRound className="w-3 h-3" />
                    <span>Macros & Tokens ({results.tokens.length})</span>
                  </div>
                  {results.tokens.map((tok) => (
                    <div
                      key={tok.token}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-xs font-semibold text-emerald-800">{tok.token}</span>
                        <span className="text-slate-300 mx-1.5">·</span>
                        <span className="text-xs text-slate-700">{tok.name}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onCopyLink(tok.syntax)}
                          className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100 cursor-pointer"
                        >
                          Copy Syntax
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onOpenJumperHub('tokens');
                            setOpen(false);
                          }}
                          className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100 cursor-pointer"
                        >
                          Tokens Tab
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
