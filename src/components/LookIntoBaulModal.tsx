import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Filter,
  Globe,
  RefreshCw,
  Search,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import type { BaulRouterItem, RouterCapabilityMode } from '../types/jumper';
import type { FaulSubModuleSpec } from '../data/faulModulesData';
import type { DataSourceDoc } from '../types/survey';
import {
  runBaulTipsLookup,
  type BaulLookupFinding,
  type BaulLookupFilters,
} from '../lib/baulLookupEngine';
import {
  getDisplayProviderName,
  sanitizeWhiteLabelText,
} from '../lib/routerCompliance';

interface EndpointProbeStatus {
  url: string;
  status: string;
  httpStatus: number;
  latencyMs: number;
  finalUrl?: string;
  verified: boolean;
  error?: string;
}

interface LookIntoBaulModalProps {
  isOpen: boolean;
  onClose: () => void;
  routers: BaulRouterItem[];
  userDataSources: DataSourceDoc[];
  moduleStatusOverrides: Record<string, 'operational' | 'maintenance'>;
  currentRouter: BaulRouterItem;
  pinnedRouterIds: string[];
  isAdmin: boolean;
  initialQuery?: string;
  initialProvider?: string;
  initialStatus?: BaulLookupFilters['status'];
  initialScope?: BaulLookupFilters['scope'];
  initialMode?: BaulLookupFilters['mode'];
  sourceContextLabel?: string;
  onApplyFinding: (finding: BaulLookupFinding, queryOrToken?: string) => void;
  onOpenParamsMethods?: (opts: {
    router?: BaulRouterItem;
    module?: FaulSubModuleSpec;
    query: string;
  }) => void;
  onCopyUrl: (url: string) => void;
}

export function LookIntoBaulModal({
  isOpen,
  onClose,
  routers,
  userDataSources,
  moduleStatusOverrides,
  currentRouter,
  pinnedRouterIds,
  isAdmin,
  initialQuery = '',
  initialProvider = 'ALL',
  initialStatus = 'ALL',
  initialScope = 'all',
  initialMode = 'ALL',
  sourceContextLabel,
  onApplyFinding,
  onOpenParamsMethods,
  onCopyUrl,
}: LookIntoBaulModalProps) {
  const [filters, setFilters] = useState<BaulLookupFilters>({
    query: initialQuery,
    provider: initialProvider,
    mode: initialMode,
    status: initialStatus,
    scope: initialScope,
    useBaulTips: true,
  });

  const [probing, setProbing] = useState(false);
  const [singleProbingUrl, setSingleProbingUrl] = useState<string | null>(null);
  const [probeMap, setProbeMap] = useState<Record<string, EndpointProbeStatus>>({});
  const [serverLookupInfo, setServerLookupInfo] = useState<{
    detectedPatterns: string[];
    tipMatchedParams: string[];
    extractedParams: Record<string, string>;
    queryUrlProbe?: EndpointProbeStatus | null;
    checkedAt?: string;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Sync incoming context filters and trigger fresh tip-guided live probe whenever the modal opens
  const providerOptions = useMemo(() => {
    const set = new Set<string>();
    routers.forEach((r) => {
      if (r.id !== 'baul_inicio' && r.provider) set.add(r.provider);
    });
    return Array.from(set).sort();
  }, [routers]);

  const { findings, aggregateSignals, classifiedInput } = useMemo(
    () =>
      runBaulTipsLookup({
        routers,
        userDataSources,
        moduleStatusOverrides,
        filters,
        currentRouterId: currentRouter.id,
        pinnedRouterIds,
        isAdmin,
      }),
    [routers, userDataSources, moduleStatusOverrides, filters, currentRouter.id, pinnedRouterIds, isAdmin]
  );

  const runLiveBaulLookup = async (
    overrideUrls?: string[],
    overrideFilters?: BaulLookupFilters,
    overrideSignals?: ReturnType<typeof runBaulTipsLookup>['aggregateSignals']
  ) => {
    const activeFilters = overrideFilters || filters;
    const activeSignals = overrideSignals || aggregateSignals;
    const topUrls =
      overrideUrls ||
      Array.from(new Set(findings.slice(0, 6).map((f) => f.baulModuleUrl)));

    if (topUrls.length === 0 && !activeFilters.query.trim()) return;

    setProbing(true);
    try {
      const resp = await fetch('/api/faul/look-into-baul', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: activeFilters.query,
          routerId: currentRouter.id,
          useBaulTips: activeFilters.useBaulTips,
          targetBaulUrls: topUrls,
          tipsHints: activeSignals,
          filters: {
            provider: activeFilters.provider,
            mode: activeFilters.mode,
            status: activeFilters.status,
            scope: activeFilters.scope,
          },
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data.baulEndpointProbes)) {
          setProbeMap((prev) => {
            const nextMap: Record<string, EndpointProbeStatus> = { ...prev };
            data.baulEndpointProbes.forEach((p: EndpointProbeStatus) => {
              if (p?.url) nextMap[p.url] = p;
            });
            return nextMap;
          });
        }
        setServerLookupInfo({
          detectedPatterns: Array.isArray(data.detectedPatterns) ? data.detectedPatterns : [],
          tipMatchedParams: Array.isArray(data.tipMatchedParams) ? data.tipMatchedParams : [],
          extractedParams: data.extractedParams || {},
          queryUrlProbe: data.queryUrlProbe || null,
          checkedAt: data.checkedAt,
        });
      }
    } finally {
      setProbing(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const freshFilters: BaulLookupFilters = {
      query: initialQuery,
      provider: initialProvider,
      mode: initialMode,
      status: initialStatus,
      scope: initialScope,
      useBaulTips: true,
    };
    setFilters(freshFilters);
    setServerLookupInfo(null);

    const initialResult = runBaulTipsLookup({
      routers,
      userDataSources,
      moduleStatusOverrides,
      filters: freshFilters,
      currentRouterId: currentRouter.id,
      pinnedRouterIds,
      isAdmin,
    });
    const topUrls = Array.from(
      new Set(initialResult.findings.slice(0, 4).map((f) => f.baulModuleUrl))
    );
    void runLiveBaulLookup(topUrls, freshFilters, initialResult.aggregateSignals);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialQuery, initialProvider, initialMode, initialStatus, initialScope]);

  const handleProbeSingleEndpoint = async (url: string) => {
    setSingleProbingUrl(url);
    try {
      const resp = await fetch('/api/faul/look-into-baul', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: filters.query,
          useBaulTips: filters.useBaulTips,
          targetBaulUrls: [url],
          tipsHints: aggregateSignals,
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data.baulEndpointProbes) && data.baulEndpointProbes[0]) {
          const p = data.baulEndpointProbes[0] as EndpointProbeStatus;
          setProbeMap((prev) => ({ ...prev, [p.url]: p }));
        }
      }
    } finally {
      setSingleProbingUrl(null);
    }
  };

  const handleCopyFinding = (id: string, url: string) => {
    onCopyUrl(url);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  };

  if (!isOpen) return null;

  const directoryBrand = isAdmin ? 'baul.app' : 'SurveyDB-01';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={`Look into ${directoryBrand}`}
    >
      <div className="w-full max-w-5xl max-h-[90vh] rounded-2xl bg-[#0a1020] border border-slate-700/80 shadow-2xl flex flex-col overflow-hidden text-slate-200">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 bg-[#080d1a] flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Globe className="w-4 h-4 text-emerald-400 shrink-0" />
              <h2 className="font-display text-sm sm:text-base font-bold text-white">
                Look into {directoryBrand}
              </h2>
              {sourceContextLabel && (
                <span className="text-[11px] font-mono text-slate-400">
                  · from {sanitizeWhiteLabelText(sourceContextLabel, isAdmin)}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">
              Live unified router &amp; module lookup across {directoryBrand} endpoints with automatic URL/token/code classification and tip-weighted extraction.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenParamsMethods && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenParamsMethods({
                    router: findings[0]?.router || currentRouter,
                    module: findings[0]?.module,
                    query: filters.query,
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-600/25 border border-violet-500/45 hover:bg-violet-600/35 text-xs font-semibold text-violet-200 cursor-pointer whitespace-nowrap shrink-0"
                title="Generate missing or disappeared parameters using router methods & macros"
              >
                <Wand2 className="w-3.5 h-3.5 text-violet-300" />
                <span>Params &amp; Methods</span>
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                setFilters((prev) => ({ ...prev, useBaulTips: !prev.useBaulTips }))
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                filters.useBaulTips
                  ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-200'
                  : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
              }`}
              title={`Automatically apply ${directoryBrand} router tips, regex patterns, and host hints when searching`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Auto-Tips: {filters.useBaulTips ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              aria-label={`Close Look into ${directoryBrand}`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search & Filter Controls */}
        <div className="px-5 py-3.5 border-b border-slate-800/80 bg-[#0b1224] space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-emerald-400/80 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={filters.query}
                onChange={(e) => setFilters((prev) => ({ ...prev, query: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void runLiveBaulLookup();
                  }
                }}
                placeholder="Paste study URL (https://...), token/UUID (tx_purespec_992 / 8-4-4-4-12), or keyword (st=21, RIS=10, LOI)..."
                className="w-full pl-10 pr-4 py-2 rounded-lg bg-[#060a15] border border-slate-700/90 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
              />
            </div>

            <button
              type="button"
              disabled={probing}
              onClick={() => void runLiveBaulLookup()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${probing ? 'animate-spin' : ''}`} />
              <span>{probing ? `Searching ${directoryBrand}...` : `Search & Probe ${directoryBrand}`}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-400 mr-1">
              <Filter className="w-3 h-3" />
              Filters:
            </span>

            <select
              value={filters.provider}
              onChange={(e) => setFilters((prev) => ({ ...prev, provider: e.target.value }))}
              aria-label="Filter by Provider"
              className="px-2.5 py-1.5 rounded-lg bg-[#060a15] border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-violet-400"
            >
              <option value="ALL">All Providers</option>
              {providerOptions.map((prov) => (
                <option key={prov} value={prov}>
                  {prov}
                </option>
              ))}
            </select>

            <select
              value={filters.mode}
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  mode: e.target.value as 'ALL' | RouterCapabilityMode,
                }))
              }
              aria-label="Filter by Mode"
              className="px-2.5 py-1.5 rounded-lg bg-[#060a15] border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-violet-400"
            >
              <option value="ALL">All Modes</option>
              <option value="Hostname">Hostname</option>
              <option value="Generator">Generator</option>
              <option value="Basic">Basic</option>
              <option value="High">High</option>
              <option value="Sname">Sname</option>
            </select>

            <select
              value={filters.status}
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  status: e.target.value as BaulLookupFilters['status'],
                }))
              }
              aria-label="Filter by Status"
              className="px-2.5 py-1.5 rounded-lg bg-[#060a15] border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-violet-400"
            >
              <option value="ALL">All Statuses</option>
              <option value="operational">Operational</option>
              <option value="maintenance">Maintenance</option>
              <option value="custom">Custom Jumpers Only</option>
            </select>

            <div className="inline-flex items-center rounded-lg bg-[#060a15] border border-slate-800 p-0.5">
              {(
                [
                  { id: 'all', label: 'All Routers' },
                  { id: 'current_router', label: 'Active Router' },
                  { id: 'pinned', label: 'Pinned' },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, scope: s.id }))}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    filters.scope === s.id
                      ? 'bg-violet-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            <span className="ml-auto font-mono text-[11px] text-slate-400 tabular-nums">
              {findings.length} match{findings.length === 1 ? '' : 'es'}
            </span>
          </div>

          {/* Active Tips & Input Classifier Telemetry Strip */}
          {filters.useBaulTips && (
            <div className="rounded-lg bg-[#07151a] border border-emerald-500/25 px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-emerald-200 min-w-0">
                <span className="font-semibold text-emerald-300 shrink-0">
                  {directoryBrand} Tips Engine:
                </span>
                {classifiedInput.kind !== 'empty' && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/30 font-mono text-[10px] uppercase text-emerald-100 shrink-0">
                    Input: {classifiedInput.kind}
                  </span>
                )}
                {classifiedInput.detectedHost && (
                  <span className="font-mono text-sky-300 shrink-0">
                    Host: {sanitizeWhiteLabelText(classifiedInput.detectedHost, isAdmin)}
                  </span>
                )}
                {classifiedInput.detectedUuid && (
                  <span className="font-mono text-amber-300 shrink-0">
                    UUID: {classifiedInput.detectedUuid.slice(0, 13)}…
                  </span>
                )}
                <span className="font-mono text-slate-300 truncate">
                  {aggregateSignals.patternHints.length > 0
                    ? aggregateSignals.patternHints.slice(0, 4).join(' · ')
                    : 'Hostname, Parameter & Token Binding Rules'}
                </span>
                {serverLookupInfo && serverLookupInfo.detectedPatterns.length > 0 && (
                  <span className="font-mono text-amber-300">
                    · Server: {serverLookupInfo.detectedPatterns.join(', ')}
                  </span>
                )}
              </div>
              {serverLookupInfo?.queryUrlProbe && (
                <span className="font-mono text-[10px] text-sky-300 tabular-nums shrink-0">
                  Input URL HTTP {serverLookupInfo.queryUrlProbe.httpStatus || 'ERR'} (
                  {serverLookupInfo.queryUrlProbe.latencyMs}ms)
                </span>
              )}
            </div>
          )}
        </div>

        {/* Findings List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-2.5 bg-[#070b14]">
          {findings.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 bg-[#0b1121] py-12 px-4 text-center space-y-3">
              <p className="text-sm font-medium text-slate-300">
                No matching routers or generator modules found in {directoryBrand} for the active filters.
              </p>
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setFilters({
                      query: '',
                      provider: 'ALL',
                      mode: 'ALL',
                      status: 'ALL',
                      scope: 'all',
                      useBaulTips: true,
                    })
                  }
                  className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
                >
                  Reset Filters
                </button>
              </div>
            </div>
          ) : (
            findings.slice(0, 60).map((item) => {
              const liveStatus = probeMap[item.baulModuleUrl];
              const isProbingThis = singleProbingUrl === item.baulModuleUrl;
              const isMaint = item.status === 'maintenance';
              const extractedKeys = Object.entries(item.extractedHints).slice(0, 5);
              const displayEndpoint = isAdmin
                ? item.baulModuleUrl
                : `SurveyDB-01 · ${(item.router.routerCode || item.router.id).toUpperCase()} (${item.module.primaryFieldKey})`;
              const copyTargetUrl = isAdmin
                ? item.baulModuleUrl
                : item.module.exampleUrl.includes('baul.app')
                ? item.router.outputs[0]?.urlTemplate || item.module.exampleUrl.replace(/https?:\/\/(?:www\.)?baul\.app[^\s?]*/gi, 'https://router.surveydb01.local/module')
                : item.module.exampleUrl;

              return (
                <div
                  key={item.id}
                  className={`rounded-xl border p-4 space-y-2.5 transition-colors ${
                    isMaint
                      ? 'bg-[#120e18] border-rose-500/35 hover:border-rose-400/60'
                      : 'bg-[#0b1224] border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-display font-bold text-white">
                          {sanitizeWhiteLabelText(item.routerLabel, isAdmin)}
                        </span>
                        <span className="text-slate-600">/</span>
                        <span className="font-semibold text-amber-300">{item.module.name}</span>
                        <span className="text-slate-600">·</span>
                        <span className="text-[11px] text-slate-400">
                          {getDisplayProviderName(item.provider, isAdmin)}
                        </span>
                        <span className="text-slate-600">·</span>
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-mono ${
                            isMaint ? 'text-rose-300' : 'text-emerald-300'
                          }`}
                        >
                          {isMaint ? (
                            <AlertTriangle className="w-3 h-3" />
                          ) : (
                            <CheckCircle2 className="w-3 h-3" />
                          )}
                          {isMaint ? 'Maintenance' : 'Operational'}
                        </span>
                        {item.isCustom && (
                          <span className="text-[11px] font-mono text-violet-300">· Custom</span>
                        )}
                        <span className="ml-1 font-mono text-[10px] text-slate-500 tabular-nums">
                          Score {item.score}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-sky-300/90">
                        <span className="truncate">{displayEndpoint}</span>
                        <span className="text-slate-500">·</span>
                        <span className="text-slate-400 tabular-nums">
                          Primary Key: {item.module.primaryFieldKey}
                        </span>
                        {liveStatus && (
                          <>
                            <span className="text-slate-500">·</span>
                            <span
                              className={`inline-flex items-center gap-1 tabular-nums ${
                                liveStatus.verified ? 'text-emerald-300' : 'text-amber-300'
                              }`}
                            >
                              <Activity className="w-3 h-3" />
                              HTTP {liveStatus.httpStatus || 'ERR'} ({liveStatus.latencyMs}ms)
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleProbeSingleEndpoint(item.baulModuleUrl)}
                        disabled={isProbingThis}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-slate-500 text-[11px] font-medium text-slate-200 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                        title={`Check live ${directoryBrand} HTTP status`}
                      >
                        <RefreshCw className={`w-3 h-3 ${isProbingThis ? 'animate-spin' : ''}`} />
                        <span>{isProbingThis ? 'Probing...' : 'Probe'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopyFinding(item.id, copyTargetUrl)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-slate-500 text-[11px] font-medium text-slate-200 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {copiedId === item.id ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-400" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy URL</span>
                          </>
                        )}
                      </button>

                      {isAdmin && (
                        <a
                          href={item.baulModuleUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-slate-500 text-[11px] font-medium text-slate-200 whitespace-nowrap shrink-0"
                          title="Open module directly on baul.app"
                        >
                          <span>Open baul.app</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}

                      {onOpenParamsMethods && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenParamsMethods({
                              router: item.router,
                              module: item.module,
                              query:
                                filters.query.trim() ||
                                item.module.exampleUrl ||
                                item.router.baseUrl,
                            });
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 hover:bg-amber-500/25 text-amber-200 text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
                          title="Cross-check & generate missing IDs with Params & Methods for this module"
                        >
                          <Sparkles className="w-3 h-3 text-amber-300" />
                          <span>Params &amp; Methods</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          onApplyFinding(item, filters.query);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Wand2 className="w-3 h-3" />
                        <span>Apply in Jumper</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* Tip-Guided Match Explanations, Token Preview, Warnings & Applied Tips */}
                  {(item.matchReasons.length > 0 ||
                    item.appliedTips.length > 0 ||
                    item.warnings.length > 0 ||
                    item.tokenPreview ||
                    extractedKeys.length > 0) && (
                    <div className="pt-2 border-t border-slate-800/80 space-y-1.5 text-[11px]">
                      {item.matchReasons.length > 0 && (
                        <div className="font-mono text-emerald-300/90">
                          Match signals: {item.matchReasons.join(' · ')}
                        </div>
                      )}
                      {(item.tokenPreview || extractedKeys.length > 0) && (
                        <div className="font-mono text-sky-300/90 break-all">
                          {item.tokenPreview && (
                            <span className="text-amber-300 font-semibold mr-2">
                              Token Preview: {item.tokenPreview}
                            </span>
                          )}
                          {extractedKeys.length > 0 && (
                            <span>
                              · Extracted params:{' '}
                              {extractedKeys.map(([k, v]) => `${k}=${v}`).join(' · ')}
                            </span>
                          )}
                        </div>
                      )}
                      {filters.useBaulTips && item.warnings.length > 0 && (
                        <div className="text-amber-200/90 font-mono text-[10px]">
                          Warning / Audit Rule: {sanitizeWhiteLabelText(item.warnings[0], isAdmin)}
                        </div>
                      )}
                      {filters.useBaulTips && item.appliedTips.length > 0 && (
                        <div className="text-slate-300 space-y-0.5">
                          {item.appliedTips.slice(0, 2).map((tip, idx) => (
                            <div key={idx} className="leading-relaxed text-slate-400">
                              <span className="text-amber-300/90 font-semibold">Tip:</span>{' '}
                              {sanitizeWhiteLabelText(tip, isAdmin)}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
