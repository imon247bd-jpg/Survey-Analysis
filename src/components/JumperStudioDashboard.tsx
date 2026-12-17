import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Copy,
  Database,
  Download,
  ExternalLink,
  Layers,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Shuffle,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  ROLE_DEFINITIONS,
  type DataSourceDoc,
  type DataSourceStatus,
  type ProviderType,
  type UserRole,
} from '../types/survey';
import type {
  BaulModuleEndpoint,
  BaulRouterItem,
  RouterCapabilityMode,
} from '../types/jumper';
import {
  BAUL_ROUTER_MODULES,
  BAUL_SIS2_ENDPOINTS,
  BAUL_TOKENS_LIBRARY,
} from '../data/baulRoutersData';
import {
  parseSurveyUrl,
  resolveOutcomeRedirectUrl,
  triggerCsvDownload,
} from '../lib/urlRouter';
import { AvailableModulesGrid, RouterDropdownSelect } from './RouterModuleLauncher';

export type JumperStudioMode = 'builder' | 'finder' | 'generator' | 'checker';

type SourceSelectionMode = 'catalog' | 'datasource' | 'custom';

interface ProbeResultPayload {
  id?: string;
  url: string;
  status: 'connected' | 'redirect' | 'degraded' | 'unreachable' | 'blocked';
  httpStatus: number;
  latencyMs: number;
  finalUrl: string;
  redirectChain: string[];
  contentType: string;
  lastChecked: string;
  verified: boolean;
  error?: string;
}

interface InspectUrlResponse {
  probe: ProbeResultPayload;
  discoveredExitUrls: string[];
  discoveredBodyTokens: string[];
  error?: string;
}

interface SavedJumperRecord {
  id: string;
  label: string;
  provider: string;
  routerId: string;
  baseUrl: string;
  params: Record<string, string>;
  fullUrl: string;
  createdAt: string;
}

interface GeneratedBatchRow {
  index: number;
  psid: string;
  risn: string;
  transactionId: string;
  inboundUrl: string;
  completeUrl: string;
  terminateUrl: string;
  quotafullUrl: string;
}

interface ImportSourcePayload {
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
}

interface JumperStudioDashboardProps {
  isAdmin: boolean;
  userRole: UserRole;
  currentUserId: string;
  userDataSources: DataSourceDoc[];
  initialMode?: JumperStudioMode;
  initialRouterId?: string;
  onSaveDataSource: (payload: ImportSourcePayload) => Promise<void>;
  onCopyLink: (url: string) => void;
  onOpenRouterHub?: (tab?: 'all' | 'endpoints' | 'routers' | 'e2e') => void;
}

function scrubWhiteLabel(text: string, isAdmin: boolean): string {
  if (isAdmin || !text) return text;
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

function escapeCsvCell(raw: unknown): string {
  let str = raw === null || raw === undefined ? '' : String(raw);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

async function computeSha256Hex(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function buildInitialParamsForRouter(router: BaulRouterItem): Record<string, string> {
  const next: Record<string, string> = {};
  router.inputs.forEach((inp) => {
    next[inp.param] = inp.example;
  });
  return next;
}

function buildInitialParamsForDataSource(ds: DataSourceDoc): Record<string, string> {
  const next: Record<string, string> = {};
  const keys = ds.trackedParams.length > 0 ? ds.trackedParams : ['pid', 'psid', 'mid', 'sid'];
  keys.forEach((k) => {
    next[k] = ds.defaultParams?.[k] || `{${k}}`;
  });
  return next;
}

function makeRandomDigits(len: number): string {
  let out = '';
  for (let i = 0; i < len; i++) {
    out += String(Math.floor(i === 0 ? 1 + Math.random() * 8 : Math.random() * 10));
  }
  return out;
}

export function JumperStudioDashboard({
  isAdmin,
  userRole,
  currentUserId,
  userDataSources,
  initialMode = 'builder',
  initialRouterId,
  onSaveDataSource,
  onCopyLink,
  onOpenRouterHub,
}: JumperStudioDashboardProps) {
  const canManageSources = ROLE_DEFINITIONS[userRole]?.canManageDataSources ?? true;

  const visibleRouters = useMemo(() => {
    if (isAdmin) return BAUL_ROUTER_MODULES;
    return BAUL_ROUTER_MODULES.filter((r) => !r.baseUrl.toLowerCase().includes('baul.app'));
  }, [isAdmin]);

  const visibleProviders = useMemo(() => {
    const set = new Set<string>();
    visibleRouters.forEach((r) => set.add(scrubWhiteLabel(r.provider, isAdmin)));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [visibleRouters, isAdmin]);

  const distinctMethodNames = useMemo(() => {
    const set = new Set<string>();
    visibleRouters.forEach((r) => r.methods.forEach((m) => set.add(m.name)));
    return set.size;
  }, [visibleRouters]);

  const [activeMode, setActiveMode] = useState<JumperStudioMode>(initialMode);
  const [showModulesLauncher, setShowModulesLauncher] = useState<boolean>(true);
  const [recentRouterId, setRecentRouterId] = useState<string>(() => {
    try {
      return localStorage.getItem('surveysource_recent_router_v1') || 'baul_spectrum';
    } catch {
      return 'baul_spectrum';
    }
  });

  useEffect(() => {
    setActiveMode(initialMode);
  }, [initialMode]);

  const defaultRouter = useMemo(() => {
    if (initialRouterId) {
      const hit = visibleRouters.find((r) => r.id === initialRouterId);
      if (hit) return hit;
    }
    return (
      visibleRouters.find((r) => r.id === 'baul_spectrum_2') ||
      visibleRouters[0] ||
      BAUL_ROUTER_MODULES[1]
    );
  }, [initialRouterId, visibleRouters]);

  // --- BUILDER STATE ---
  const [sourceMode, setSourceMode] = useState<SourceSelectionMode>('catalog');
  const [builderProviderFilter, setBuilderProviderFilter] = useState<string>('all');
  const [selectedRouterId, setSelectedRouterId] = useState<string>(defaultRouter.id);
  const [selectedDsId, setSelectedDsId] = useState<string>(userDataSources[0]?.id || '');
  const [useAdminModuleEndpoint, setUseAdminModuleEndpoint] = useState(false);
  const [customBaseUrl, setCustomBaseUrl] = useState('https://spectrumsurveys.com/v2/start');
  const [paramValues, setParamValues] = useState<Record<string, string>>(() =>
    buildInitialParamsForRouter(defaultRouter)
  );
  const [customParamKeys, setCustomParamKeys] = useState<string[]>([]);
  const [newParamKey, setNewParamKey] = useState('');
  const [newParamValue, setNewParamValue] = useState('');
  const [focusedParamKey, setFocusedParamKey] = useState<string>('');

  // Ephemeral signing preview input (never persisted)
  const [hashPreviewSalt, setHashPreviewSalt] = useState('');
  const [hashPreviewOutput, setHashPreviewOutput] = useState('');

  // Live probe inside Builder
  const [builderProbing, setBuilderProbing] = useState(false);
  const [builderProbeResult, setBuilderProbeResult] = useState<InspectUrlResponse | null>(null);
  const [builderProbeError, setBuilderProbeError] = useState<string | null>(null);
  const [savingToDb, setSavingToDb] = useState(false);
  const [studioNotice, setStudioNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // Saved Jumper History (localStorage per user)
  const storageKey = `surveysource_saved_jumpers_v1_${currentUserId || 'anon'}`;
  const [savedJumpers, setSavedJumpers] = useState<SavedJumperRecord[]>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? (JSON.parse(raw) as SavedJumperRecord[]) : [];
    } catch {
      return [];
    }
  });
  const [saveLabel, setSaveLabel] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(savedJumpers.slice(0, 30)));
    } catch {
      // Ignore storage quota issues
    }
  }, [savedJumpers, storageKey]);

  const activeRouter = useMemo(
    () => visibleRouters.find((r) => r.id === selectedRouterId) || defaultRouter,
    [visibleRouters, selectedRouterId, defaultRouter]
  );

  const activeDataSource = useMemo(
    () => userDataSources.find((d) => d.id === selectedDsId) || userDataSources[0] || null,
    [userDataSources, selectedDsId]
  );

  const filteredBuilderRouters = useMemo(() => {
    if (builderProviderFilter === 'all') return visibleRouters;
    return visibleRouters.filter(
      (r) => scrubWhiteLabel(r.provider, isAdmin) === builderProviderFilter
    );
  }, [visibleRouters, builderProviderFilter, isAdmin]);

  const selectRouterForBuilder = (router: BaulRouterItem) => {
    setSourceMode('catalog');
    setSelectedRouterId(router.id);
    setParamValues(buildInitialParamsForRouter(router));
    setCustomParamKeys([]);
    setBuilderProbeResult(null);
    setBuilderProbeError(null);
    setHashPreviewOutput('');
  };

  const selectDataSourceForBuilder = (ds: DataSourceDoc) => {
    setSourceMode('datasource');
    setSelectedDsId(ds.id);
    setParamValues(buildInitialParamsForDataSource(ds));
    setCustomParamKeys([]);
    setBuilderProbeResult(null);
    setBuilderProbeError(null);
  };

  const resolvedBuilderBaseUrl = useMemo(() => {
    if (sourceMode === 'custom') return customBaseUrl.trim();
    if (sourceMode === 'datasource' && activeDataSource) {
      return activeDataSource.baseUrl;
    }
    if (isAdmin && useAdminModuleEndpoint && activeRouter.baulModuleUrl) {
      return activeRouter.baulModuleUrl;
    }
    return scrubWhiteLabel(activeRouter.baseUrl, isAdmin);
  }, [
    sourceMode,
    customBaseUrl,
    activeDataSource,
    isAdmin,
    useAdminModuleEndpoint,
    activeRouter,
  ]);

  const allBuilderParamSpecs = useMemo(() => {
    if (sourceMode === 'catalog') {
      const baseSpecs = activeRouter.inputs.map((inp) => ({
        key: inp.param,
        role: inp.role,
        required: inp.required,
        description: inp.description,
        example: inp.example,
        isCustom: false,
      }));
      const extraSpecs = customParamKeys
        .filter((k) => !baseSpecs.some((b) => b.key === k))
        .map((k) => ({
          key: k,
          role: 'Custom Variable' as const,
          required: false,
          description: 'Custom added parameter',
          example: '',
          isCustom: true,
        }));
      return [...baseSpecs, ...extraSpecs];
    }

    if (sourceMode === 'datasource' && activeDataSource) {
      const dsKeys =
        activeDataSource.trackedParams.length > 0
          ? activeDataSource.trackedParams
          : ['pid', 'psid', 'mid', 'sid'];
      const merged = Array.from(new Set([...dsKeys, ...customParamKeys]));
      return merged.map((k) => ({
        key: k,
        role: 'Tracked Parameter',
        required: ['pid', 'psid', 'id', 'rid', 'transaction_id'].includes(k.toLowerCase()),
        description: `Configured in ${activeDataSource.name}`,
        example: activeDataSource.defaultParams?.[k] || '',
        isCustom: !dsKeys.includes(k),
      }));
    }

    const keys = Object.keys(paramValues);
    const merged = Array.from(new Set([...(keys.length > 0 ? keys : ['pid', 'psid']), ...customParamKeys]));
    return merged.map((k) => ({
      key: k,
      role: 'Custom Parameter',
      required: false,
      description: 'Custom outbound URL parameter',
      example: '',
      isCustom: true,
    }));
  }, [sourceMode, activeRouter, activeDataSource, customParamKeys, paramValues]);

  const assembledInboundUrl = useMemo(() => {
    const cleanBase = resolvedBuilderBaseUrl || 'https://example.com/start';
    const separator = cleanBase.includes('?') ? '&' : '?';
    const pairs: string[] = [];
    allBuilderParamSpecs.forEach((spec) => {
      const val = (paramValues[spec.key] ?? '').trim();
      if (val) {
        pairs.push(`${encodeURIComponent(spec.key)}=${val}`);
      }
    });
    return pairs.length > 0 ? `${cleanBase}${separator}${pairs.join('&')}` : cleanBase;
  }, [resolvedBuilderBaseUrl, allBuilderParamSpecs, paramValues]);

  const missingRequiredParams = useMemo(
    () =>
      allBuilderParamSpecs
        .filter((spec) => spec.required && !(paramValues[spec.key] ?? '').trim())
        .map((s) => s.key),
    [allBuilderParamSpecs, paramValues]
  );

  const builderTokenMap = useMemo(() => {
    const map: Record<string, string> = {};
    Object.entries(paramValues).forEach(([k, v]) => {
      if (v.trim()) {
        map[k] = v.trim();
        map[k.toLowerCase()] = v.trim();
      }
    });
    const psidFallback =
      map.psid ||
      map.rid ||
      map.id ||
      map.uid ||
      map.transaction_id ||
      map.risn ||
      map.resp_id ||
      map.ext_user_id ||
      'panelist_001';
    const pidFallback = map.pid || map.survey_id || map.project_id || map.study || 'STUDY-101';
    return {
      ...map,
      psid: psidFallback,
      rid: map.rid || psidFallback,
      id: map.id || psidFallback,
      pid: pidFallback,
    };
  }, [paramValues]);

  const builderOutcomeUrls = useMemo(() => {
    if (sourceMode === 'catalog') {
      return activeRouter.outputs.map((out) => {
        const cleanTpl = scrubWhiteLabel(out.urlTemplate, isAdmin);
        const resolved = resolveOutcomeRedirectUrl(cleanTpl, builderTokenMap, out.outcome);
        return {
          outcome: out.outcome,
          codeName: out.codeName,
          description: out.description,
          url: resolved || cleanTpl,
        };
      });
    }
    if (sourceMode === 'datasource' && activeDataSource) {
      return [
        {
          outcome: 'Complete',
          codeName: 'Complete Exit',
          description: 'Configured Data Source Complete URL',
          url:
            resolveOutcomeRedirectUrl(
              activeDataSource.redirectCompleteUrl || '',
              builderTokenMap,
              'complete'
            ) || activeDataSource.redirectCompleteUrl,
        },
        {
          outcome: 'Terminate / Screenout',
          codeName: 'Terminate Exit',
          description: 'Configured Data Source Terminate URL',
          url:
            resolveOutcomeRedirectUrl(
              activeDataSource.redirectTerminateUrl || '',
              builderTokenMap,
              'terminate'
            ) || activeDataSource.redirectTerminateUrl,
        },
        {
          outcome: 'Quotafull',
          codeName: 'Quotafull Exit',
          description: 'Configured Data Source Quotafull URL',
          url:
            resolveOutcomeRedirectUrl(
              activeDataSource.redirectQuotafullUrl || '',
              builderTokenMap,
              'quotafull'
            ) || activeDataSource.redirectQuotafullUrl,
        },
      ].filter((item) => Boolean(item.url));
    }
    const parsed = parseSurveyUrl(assembledInboundUrl);
    const inferred = parsed.extracted?.inferredRedirects;
    return [
      { outcome: 'Complete', codeName: 'status=complete', description: 'Inferred complete redirect', url: inferred?.complete || '' },
      { outcome: 'Terminate / Screenout', codeName: 'status=terminate', description: 'Inferred terminate redirect', url: inferred?.terminate || '' },
      { outcome: 'Quotafull', codeName: 'status=quotafull', description: 'Inferred quotafull redirect', url: inferred?.quotafull || '' },
    ].filter((x) => Boolean(x.url));
  }, [sourceMode, activeRouter, activeDataSource, isAdmin, builderTokenMap, assembledInboundUrl]);

  const showTempNotice = (ok: boolean, text: string) => {
    setStudioNotice({ ok, text });
    setTimeout(() => setStudioNotice(null), 4500);
  };

  const handleRandomizeBuilderParams = () => {
    const next = { ...paramValues };
    const randSuffix = makeRandomDigits(5);
    const randRisn = makeRandomDigits(8);
    const randTx = makeRandomDigits(12);
    allBuilderParamSpecs.forEach((spec) => {
      const k = spec.key.toLowerCase();
      if (k === 'risn' || k === 'rvsid') {
        next[spec.key] = randRisn;
      } else if (k === 'transaction_id' || k === 'trans_id') {
        next[spec.key] = randTx;
      } else if (k === 'psid' || k === 'rid' || k === 'id' || k === 'uid' || k === 'ticket' || k === 'resp_id') {
        next[spec.key] = `resp_${randSuffix}`;
      } else if (k === 'pid' || k === 'survey_id' || k === 'project_id' || k === 'study' || k === 'gid') {
        next[spec.key] = `STUDY-${randSuffix}`;
      } else if (k === 'mid' || k === 'lang' || k === 'country') {
        next[spec.key] = 'US_EN';
      } else if (k === 'sid' || k === 'subid' || k === 'supplier_code') {
        next[spec.key] = `SUP_${randSuffix.slice(0, 2)}`;
      } else if (k === 'k2') {
        next[spec.key] = `k2_${randSuffix}`;
      }
    });
    setParamValues(next);
  };

  const handleComputeBuilderHash = async () => {
    const pidPart = builderTokenMap.pid || '';
    const psidPart = builderTokenMap.psid || '';
    const input = `${hashPreviewSalt}|${pidPart}|${psidPart}`;
    const hex = await computeSha256Hex(input);
    const shortHex = hex.slice(0, 16);
    setHashPreviewOutput(shortHex);
    const hashKey = allBuilderParamSpecs.find((s) =>
      ['hash', 'sig', 'signature', 'secure_hash', 'val', 'k2'].includes(s.key.toLowerCase())
    )?.key;
    if (hashKey) {
      setParamValues((prev) => ({ ...prev, [hashKey]: shortHex }));
    }
  };

  const handleInsertToken = (tokenStr: string) => {
    const targetKey =
      focusedParamKey && allBuilderParamSpecs.some((s) => s.key === focusedParamKey)
        ? focusedParamKey
        : allBuilderParamSpecs[0]?.key;
    if (!targetKey) return;
    setParamValues((prev) => ({
      ...prev,
      [targetKey]: tokenStr,
    }));
  };

  const handleAddCustomParam = () => {
    const cleanKey = newParamKey.trim().replace(/[^a-zA-Z0-9_.-]/g, '');
    if (!cleanKey) return;
    setCustomParamKeys((prev) => (prev.includes(cleanKey) ? prev : [...prev, cleanKey]));
    setParamValues((prev) => ({ ...prev, [cleanKey]: newParamValue.trim() || `{${cleanKey}}` }));
    setNewParamKey('');
    setNewParamValue('');
  };

  const handleProbeUrlLive = async (
    targetUrl: string,
    setBusy: (b: boolean) => void,
    setRes: (r: InspectUrlResponse | null) => void,
    setErr: (e: string | null) => void
  ) => {
    const parsed = parseSurveyUrl(targetUrl);
    if (!parsed.valid) {
      setErr(parsed.error || 'Enter a valid HTTP/HTTPS URL.');
      setRes(null);
      return;
    }
    setBusy(true);
    setErr(null);
    setRes(null);
    try {
      const normalized = /^https?:\/\//i.test(targetUrl.trim())
        ? targetUrl.trim()
        : `https://${targetUrl.trim()}`;
      const resp = await fetch('/api/routers/inspect-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: normalized }),
      });
      const data = (await resp.json()) as InspectUrlResponse;
      if (!resp.ok && data.error) {
        setErr(data.error);
      } else {
        setRes(data);
      }
    } catch (err) {
      setErr(err instanceof Error ? err.message : 'Live URL probe failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveJumperPreset = () => {
    const label =
      saveLabel.trim() ||
      (sourceMode === 'catalog'
        ? scrubWhiteLabel(activeRouter.name, isAdmin)
        : sourceMode === 'datasource' && activeDataSource
        ? activeDataSource.name
        : 'Custom Jumper');
    const rec: SavedJumperRecord = {
      id: `jmp_${Date.now().toString(36)}`,
      label,
      provider:
        sourceMode === 'catalog'
          ? scrubWhiteLabel(activeRouter.provider, isAdmin)
          : activeDataSource?.providerType || 'Custom',
      routerId: sourceMode === 'catalog' ? activeRouter.id : '',
      baseUrl: resolvedBuilderBaseUrl,
      params: { ...paramValues },
      fullUrl: assembledInboundUrl,
      createdAt: new Date().toISOString(),
    };
    setSavedJumpers((prev) => [rec, ...prev.slice(0, 29)]);
    setSaveLabel('');
    showTempNotice(true, `Saved "${label}" to Jumper Studio presets.`);
  };

  const handleSaveBuilderToFirestore = async () => {
    if (!canManageSources) return;
    setSavingToDb(true);
    try {
      const tracked = allBuilderParamSpecs.map((s) => s.key).slice(0, 15);
      const defaults: Record<string, string> = {};
      tracked.forEach((k) => {
        if (paramValues[k]?.trim()) defaults[k] = paramValues[k].trim();
      });
      const completeOut = builderOutcomeUrls.find((o) => o.outcome === 'Complete')?.url || '';
      const termOut = builderOutcomeUrls.find((o) => o.outcome.includes('Terminate'))?.url || '';
      const qfOut = builderOutcomeUrls.find((o) => o.outcome.includes('Quota'))?.url || '';

      const title =
        saveLabel.trim() ||
        (sourceMode === 'catalog'
          ? `${scrubWhiteLabel(activeRouter.name, isAdmin)} (${builderTokenMap.pid || 'Custom'})`
          : `Custom Jumper (${new URL(resolvedBuilderBaseUrl).hostname})`);

      await onSaveDataSource({
        name: title,
        providerType:
          sourceMode === 'catalog'
            ? mapProviderType(activeRouter.provider)
            : mapProviderType(resolvedBuilderBaseUrl),
        baseUrl: resolvedBuilderBaseUrl,
        trackedParams: tracked.length > 0 ? tracked : ['pid', 'psid'],
        defaultParams: defaults,
        redirectCompleteUrl: completeOut,
        redirectTerminateUrl: termOut,
        redirectQuotafullUrl: qfOut,
        callbackUrl: '',
        status: 'active',
        notes: `Built in Interactive Jumper Studio (${new Date().toISOString().slice(0, 10)})`,
      });
      showTempNotice(true, `Saved "${title}" to workspace Data Sources.`);
    } catch (err) {
      showTempNotice(false, err instanceof Error ? err.message : 'Unable to save to Data Sources.');
    } finally {
      setSavingToDb(false);
    }
  };

  // --- FINDER STATE ---
  const [finderUrlInput, setFinderUrlInput] = useState(
    'https://spectrumsurveys.com/v2/start?RISN=26900001&transaction_id=323633826708&K2=sig_01'
  );
  const [finderSearchText, setFinderSearchText] = useState('');
  const [finderMethodFilter, setFinderMethodFilter] = useState<string>('all');
  const [finderCategoryFilter, setFinderCategoryFilter] = useState<string>('all');

  const finderParsedUrl = useMemo(() => {
    if (!finderUrlInput.trim()) return null;
    return parseSurveyUrl(finderUrlInput);
  }, [finderUrlInput]);

  const finderRankedRouters = useMemo(() => {
    const q = finderSearchText.trim().toLowerCase();
    const pastedKeys = new Set(
      (finderParsedUrl?.params || []).map((p) => p.key.toLowerCase())
    );
    const pastedHost = finderParsedUrl?.valid ? finderParsedUrl.origin.toLowerCase() : '';
    const pastedBase = finderParsedUrl?.valid ? finderParsedUrl.baseUrl.toLowerCase() : '';

    return visibleRouters
      .map((router) => {
        const displayProvider = scrubWhiteLabel(router.provider, isAdmin);
        const displayName = scrubWhiteLabel(router.name, isAdmin);
        const reasons: string[] = [];
        let score = 0;

        if (pastedBase) {
          const cleanBase = router.baseUrl.toLowerCase();
          if (pastedBase === cleanBase) {
            score += 60;
            reasons.push('Exact Base URL match');
          } else {
            try {
              const rHost = new URL(router.baseUrl).hostname.replace(/^www\./, '').toLowerCase();
              if (pastedHost.includes(rHost)) {
                score += 35;
                reasons.push(`Host match (${rHost})`);
              }
            } catch {
              // ignore
            }
          }
          if (isAdmin && router.baulModuleUrl && pastedBase.includes(router.baulModuleUrl.toLowerCase())) {
            score += 50;
            reasons.push('Module path match');
          }
        }

        const matchedParamNames: string[] = [];
        router.inputs.forEach((inp) => {
          if (pastedKeys.has(inp.param.toLowerCase())) {
            score += 12;
            matchedParamNames.push(inp.param);
          }
        });
        if (matchedParamNames.length > 0) {
          reasons.push(`Matching params: ${matchedParamNames.join(', ')}`);
        }

        return { router, displayProvider, displayName, score, reasons };
      })
      .filter(({ router, displayProvider, displayName }) => {
        if (finderCategoryFilter !== 'all' && router.category !== finderCategoryFilter) {
          return false;
        }
        if (
          finderMethodFilter !== 'all' &&
          !router.methods.some((m) => m.type === finderMethodFilter)
        ) {
          return false;
        }
        if (!q) return true;
        const hay = [
          displayName,
          displayProvider,
          router.category,
          router.baseUrl,
          isAdmin ? router.baulModuleUrl || '' : '',
          router.description,
          ...router.inputs.map((i) => `${i.param} ${i.role} ${i.description}`),
          ...router.outputs.map((o) => `${o.outcome} ${o.codeName || ''} ${o.urlTemplate}`),
          ...router.methods.map((m) => `${m.name} ${m.type} ${m.details}`),
          ...router.tokens.map((t) => `${t.token} ${t.mapsTo}`),
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => b.score - a.score);
  }, [
    visibleRouters,
    finderParsedUrl,
    finderSearchText,
    finderCategoryFilter,
    finderMethodFilter,
    isAdmin,
  ]);

  const finderMatchingDataSources = useMemo(() => {
    const q = finderSearchText.trim().toLowerCase();
    return userDataSources.filter((ds) => {
      if (!q) return true;
      const hay = `${ds.name} ${ds.providerType} ${ds.baseUrl} ${ds.trackedParams.join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [userDataSources, finderSearchText]);

  // --- GENERATOR STATE ---
  const [genRouterId, setGenRouterId] = useState<string>(defaultRouter.id);
  const [genPid, setGenPid] = useState('STUDY-2690');
  const [genPrefix, setGenPrefix] = useState('resp_live_');
  const [genStartNum, setGenStartNum] = useState(1001);
  const [genCount, setGenCount] = useState(10);
  const [genMid, setGenMid] = useState('US_EN');
  const [genSid, setGenSid] = useState('SUP_01');
  const [genIncludeNumericIds, setGenIncludeNumericIds] = useState(true);
  const [genIncludeHash, setGenIncludeHash] = useState(true);
  const [genBatchRows, setGenBatchRows] = useState<GeneratedBatchRow[]>([]);
  const [genProbing, setGenProbing] = useState(false);
  const [genProbeResult, setGenProbeResult] = useState<InspectUrlResponse | null>(null);
  const [genProbeError, setGenProbeError] = useState<string | null>(null);

  const genRouter = useMemo(
    () => visibleRouters.find((r) => r.id === genRouterId) || visibleRouters[0] || defaultRouter,
    [visibleRouters, genRouterId, defaultRouter]
  );

  const handleGenerateBatch = async () => {
    const safeCount = Math.min(50, Math.max(1, Math.round(genCount || 1)));
    const safeStart = Math.max(1, Math.round(genStartNum || 1));
    const cleanBase = scrubWhiteLabel(genRouter.baseUrl, isAdmin);
    const completeTpl = scrubWhiteLabel(
      genRouter.outputs.find((o) => o.outcome === 'Complete')?.urlTemplate || '',
      isAdmin
    );
    const termTpl = scrubWhiteLabel(
      genRouter.outputs.find((o) => o.outcome.includes('Terminate'))?.urlTemplate || '',
      isAdmin
    );
    const qfTpl = scrubWhiteLabel(
      genRouter.outputs.find((o) => o.outcome.includes('Quota'))?.urlTemplate || '',
      isAdmin
    );

    const rows: GeneratedBatchRow[] = [];
    for (let i = 0; i < safeCount; i++) {
      const seq = safeStart + i;
      const psid = `${genPrefix.trim() || 'resp_'}${seq}`;
      const risn = genIncludeNumericIds ? String(26900000 + seq) : makeRandomDigits(8);
      const txId = genIncludeNumericIds ? `323633${String(800000 + seq)}` : makeRandomDigits(12);
      const sigHash = genIncludeHash
        ? (await computeSha256Hex(`${genPid}|${psid}|${seq}`)).slice(0, 14)
        : '';

      const params = new URLSearchParams();
      genRouter.inputs.forEach((inp) => {
        const lower = inp.param.toLowerCase();
        if (lower === 'risn' || lower === 'rvsid') {
          params.set(inp.param, risn);
        } else if (lower === 'transaction_id' || lower === 'trans_id') {
          params.set(inp.param, txId);
        } else if (
          ['pid', 'survey_id', 'project_id', 'study', 'gid', 'sc_id', 'camp_id', 'prj', 'invite_id', 'gws_id', 'campaign', 'sayso_id', 'app_id', 'q_dl', 'api_client', 'api_key'].includes(lower)
        ) {
          params.set(inp.param, genPid.trim() || inp.example);
        } else if (
          ['psid', 'rid', 'id', 'uid', 'ticket', 'sub_id', 'session_token', 'resp_id', 'panelist', 'user_id', 'ext_user_id', 'request_uuid', 'token'].includes(lower)
        ) {
          params.set(inp.param, psid);
        } else if (['mid', 'lang', 'country'].includes(lower)) {
          params.set(inp.param, genMid.trim() || 'US_EN');
        } else if (['sid', 'subid', 'sup_id', 'supplier', 'supplier_code'].includes(lower)) {
          params.set(inp.param, genSid.trim() || 'SUP_01');
        } else if (['hash', 'sig', 'signature', 'secure_hash', 'val', 'k2'].includes(lower)) {
          params.set(inp.param, sigHash || inp.example);
        } else {
          params.set(inp.param, inp.example);
        }
      });

      const tokenValues: Record<string, string> = {
        psid,
        rid: psid,
        id: psid,
        uid: psid,
        pid: genPid.trim() || 'STUDY-101',
        risn,
        transaction_id: txId,
        mid: genMid.trim() || 'US_EN',
        sid: genSid.trim() || 'SUP_01',
        k2: sigHash,
        hash: sigHash,
      };

      const sep = cleanBase.includes('?') ? '&' : '?';
      rows.push({
        index: i + 1,
        psid,
        risn,
        transactionId: txId,
        inboundUrl: `${cleanBase}${sep}${params.toString()}`,
        completeUrl: completeTpl ? resolveOutcomeRedirectUrl(completeTpl, tokenValues, 'complete') : '',
        terminateUrl: termTpl ? resolveOutcomeRedirectUrl(termTpl, tokenValues, 'terminate') : '',
        quotafullUrl: qfTpl ? resolveOutcomeRedirectUrl(qfTpl, tokenValues, 'quotafull') : '',
      });
    }
    setGenBatchRows(rows);
    setGenProbeResult(null);
    setGenProbeError(null);
  };

  const handleExportGeneratedCsv = () => {
    if (genBatchRows.length === 0) return;
    const headers = [
      'Index',
      'Provider',
      'Router',
      'Respondent ID',
      'RISN',
      'Transaction ID',
      'Inbound Jumper URL',
      'Complete Exit URL',
      'Terminate Exit URL',
      'Quotafull Exit URL',
    ];
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...genBatchRows.map((row) =>
        [
          row.index,
          scrubWhiteLabel(genRouter.provider, isAdmin),
          scrubWhiteLabel(genRouter.name, isAdmin),
          row.psid,
          row.risn,
          row.transactionId,
          row.inboundUrl,
          row.completeUrl,
          row.terminateUrl,
          row.quotafullUrl,
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];
    triggerCsvDownload(
      `generated-jumpers-${genRouter.id}-${new Date().toISOString().slice(0, 10)}.csv`,
      `\uFEFF${lines.join('\r\n')}`
    );
    showTempNotice(true, `Exported ${genBatchRows.length} generated jumper URLs to CSV.`);
  };

  // --- CHECKER STATE (PROVIDER, ROUTER, MODULE, METHODS) ---
  const [checkerProvider, setCheckerProvider] = useState<string>(
    scrubWhiteLabel(defaultRouter.provider, isAdmin)
  );
  const [checkerRouterId, setCheckerRouterId] = useState<string>(defaultRouter.id);
  const [checkerTargetUrl, setCheckerTargetUrl] = useState<string>('');
  const [checkerBusy, setCheckerBusy] = useState(false);
  const [checkerInspect, setCheckerInspect] = useState<InspectUrlResponse | null>(null);
  const [checkerError, setCheckerError] = useState<string | null>(null);
  const [providerModuleResults, setProviderModuleResults] = useState<
    Array<{ endpoint: BaulModuleEndpoint; probe?: ProbeResultPayload }>
  >([]);
  const [checkingProviderBatch, setCheckingProviderBatch] = useState(false);
  const [methodTestSalt, setMethodTestSalt] = useState('');
  const [methodTestDigest, setMethodTestDigest] = useState('');
  const [methodOutcomePreview, setMethodOutcomePreview] = useState<'Complete' | 'Terminate / Screenout' | 'Quotafull' | 'Security / Bad Quality'>('Complete');
  const [connectingProvider, setConnectingProvider] = useState(false);

  const checkerRoutersForProvider = useMemo(
    () =>
      visibleRouters.filter(
        (r) => scrubWhiteLabel(r.provider, isAdmin) === checkerProvider
      ),
    [visibleRouters, checkerProvider, isAdmin]
  );

  const checkerRouter = useMemo(
    () =>
      checkerRoutersForProvider.find((r) => r.id === checkerRouterId) ||
      checkerRoutersForProvider[0] ||
      defaultRouter,
    [checkerRoutersForProvider, checkerRouterId, defaultRouter]
  );

  const checkerMatchingEndpoints = useMemo(() => {
    return BAUL_SIS2_ENDPOINTS.filter((ep) => {
      if (!isAdmin && ep.fullUrl.toLowerCase().includes('baul.app') && ep.category === 'Core Hub') {
        return false;
      }
      return scrubWhiteLabel(ep.provider, isAdmin) === checkerProvider;
    });
  }, [checkerProvider, isAdmin]);

  const checkerIsConnectedInDb = useMemo(() => {
    const cleanUrl = checkerRouter.baseUrl.toLowerCase();
    const cleanName = scrubWhiteLabel(checkerRouter.name, isAdmin).toLowerCase();
    return userDataSources.some(
      (ds) => ds.baseUrl.toLowerCase() === cleanUrl || ds.name.toLowerCase() === cleanName
    );
  }, [userDataSources, checkerRouter, isAdmin]);

  const checkerEffectiveUrl =
    checkerTargetUrl.trim() || scrubWhiteLabel(checkerRouter.baseUrl, isAdmin);

  const checkerUrlAudit = useMemo(() => {
    const parsed = parseSurveyUrl(checkerEffectiveUrl);
    const presentKeys = new Set((parsed.params || []).map((p) => p.key.toLowerCase()));
    const requiredInputs = checkerRouter.inputs.map((inp) => ({
      ...inp,
      presentInUrl: presentKeys.has(inp.param.toLowerCase()),
    }));
    return { parsed, requiredInputs };
  }, [checkerEffectiveUrl, checkerRouter]);

  const handleRunFullDiagnosticCheck = async () => {
    await handleProbeUrlLive(
      checkerEffectiveUrl,
      setCheckerBusy,
      setCheckerInspect,
      setCheckerError
    );

    if (checkerMatchingEndpoints.length > 0) {
      setCheckingProviderBatch(true);
      try {
        const targets = checkerMatchingEndpoints.map((ep) => ({
          id: ep.id,
          fullUrl: isAdmin ? ep.fullUrl : scrubWhiteLabel(checkerRouter.baseUrl, false),
        }));
        const resp = await fetch('/api/baul/check-all', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoints: targets }),
        });
        const data = (await resp.json()) as { results?: ProbeResultPayload[] };
        const map = new Map<string, ProbeResultPayload>();
        (data.results || []).forEach((r) => {
          if (r.id) map.set(r.id, r);
        });
        setProviderModuleResults(
          checkerMatchingEndpoints.map((ep) => ({
            endpoint: ep,
            probe: map.get(ep.id),
          }))
        );
      } catch {
        setProviderModuleResults(
          checkerMatchingEndpoints.map((ep) => ({ endpoint: ep }))
        );
      } finally {
        setCheckingProviderBatch(false);
      }
    }
  };

  const handleComputeMethodDigest = async () => {
    const pidSample = checkerRouter.inputs[0]?.example || 'STUDY-101';
    const psidSample = checkerRouter.inputs[1]?.example || 'resp_101';
    const hex = await computeSha256Hex(`${methodTestSalt}|${pidSample}|${psidSample}`);
    setMethodTestDigest(hex);
  };

  const handleConnectCheckerRouterToDb = async () => {
    if (!canManageSources || checkerIsConnectedInDb) return;
    setConnectingProvider(true);
    try {
      const defParams: Record<string, string> = {};
      checkerRouter.inputs.forEach((inp) => {
        defParams[inp.param] = inp.example;
      });
      await onSaveDataSource({
        name: scrubWhiteLabel(checkerRouter.name, isAdmin),
        providerType: mapProviderType(checkerRouter.provider),
        baseUrl: !isAdmin && checkerRouter.baseUrl.toLowerCase().includes('baul.app') ? '' : checkerRouter.baseUrl,
        trackedParams: checkerRouter.inputs.map((i) => i.param),
        defaultParams: defParams,
        redirectCompleteUrl: scrubWhiteLabel(
          checkerRouter.outputs.find((o) => o.outcome === 'Complete')?.urlTemplate || '',
          isAdmin
        ),
        redirectTerminateUrl: scrubWhiteLabel(
          checkerRouter.outputs.find((o) => o.outcome.includes('Terminate'))?.urlTemplate || '',
          isAdmin
        ),
        redirectQuotafullUrl: scrubWhiteLabel(
          checkerRouter.outputs.find((o) => o.outcome.includes('Quota'))?.urlTemplate || '',
          isAdmin
        ),
        callbackUrl: '',
        status: 'active',
        notes: `Verified in Diagnostic Checker (${checkerRouter.provider})`,
      });
      showTempNotice(true, `Connected ${scrubWhiteLabel(checkerRouter.name, isAdmin)} to Data Sources.`);
    } finally {
      setConnectingProvider(false);
    }
  };

  const recordRecentRouter = (routerId: string) => {
    setRecentRouterId(routerId);
    try {
      localStorage.setItem('surveysource_recent_router_v1', routerId);
    } catch {
      // Ignore storage quota issues
    }
  };

  useEffect(() => {
    if (!initialRouterId) return;
    const hit = visibleRouters.find((r) => r.id === initialRouterId);
    if (!hit) return;
    selectRouterForBuilder(hit);
    setGenRouterId(hit.id);
    setCheckerProvider(scrubWhiteLabel(hit.provider, isAdmin));
    setCheckerRouterId(hit.id);
    recordRecentRouter(hit.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialRouterId]);

  const openRouterInStudioMode = (router: BaulRouterItem, targetMode: JumperStudioMode) => {
    recordRecentRouter(router.id);
    if (targetMode === 'builder') {
      selectRouterForBuilder(router);
    } else if (targetMode === 'generator') {
      setGenRouterId(router.id);
    } else if (targetMode === 'checker') {
      setCheckerProvider(scrubWhiteLabel(router.provider, isAdmin));
      setCheckerRouterId(router.id);
      setCheckerTargetUrl('');
      setCheckerInspect(null);
      setCheckerError(null);
    }
    setActiveMode(targetMode);
  };

  const handleLaunchRouterModule = (router: BaulRouterItem, capMode?: RouterCapabilityMode) => {
    recordRecentRouter(router.id);
    const shortName = scrubWhiteLabel(router.shortLabel || router.name.split(' - ')[0], isAdmin);
    if (capMode === 'Generator') {
      setGenRouterId(router.id);
      setActiveMode('generator');
      showTempNotice(true, `Opened ${shortName} in Generator mode.`);
      return;
    }

    // Hostname / Basic / High / Sname / direct card click -> open in Builder + sync Checker/Generator
    selectRouterForBuilder(router);
    setGenRouterId(router.id);
    setCheckerProvider(scrubWhiteLabel(router.provider, isAdmin));
    setCheckerRouterId(router.id);

    if (capMode === 'High') {
      setHashPreviewSalt('high_security_key');
      const pidVal = router.inputs[0]?.example || 'STUDY-101';
      const psidVal = router.inputs[1]?.example || 'resp_101';
      void computeSha256Hex(`high_security_key|${pidVal}|${psidVal}`).then((hex) => {
        const shortHex = hex.slice(0, 16);
        setHashPreviewOutput(shortHex);
        const hashKey = router.inputs.find((i) =>
          ['hash', 'sig', 'signature', 'secure_hash', 'val', 'k2'].includes(i.param.toLowerCase())
        )?.param;
        if (hashKey) {
          setParamValues((prev) => ({ ...prev, [hashKey]: shortHex }));
        }
      });
    }

    if (capMode === 'Hostname' && isAdmin && router.baulModuleUrl) {
      setUseAdminModuleEndpoint(true);
    } else if (capMode === 'Basic') {
      setUseAdminModuleEndpoint(false);
    }

    setActiveMode(activeMode === 'checker' && !capMode ? 'checker' : 'builder');
    showTempNotice(
      true,
      `Selected ${shortName}${capMode ? ` (${capMode} mode)` : ''}.`
    );
  };

  return (
    <div className="space-y-6">
      {/* Header & Workspace Metrics */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>{isAdmin ? 'Admin Router Workbench' : 'Router Workbench'}</span>
              <span aria-hidden="true">·</span>
              <span>Live HTTP & Protocol Diagnostics</span>
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              Interactive Jumper Studio
            </h1>
            <p className="text-sm text-slate-600">
              Build custom inbound & exit jumpers, reverse-lookup incoming URLs, generate batch test links, and verify providers, routers, modules, and protocol methods.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenRouterHub && (
              <button
                type="button"
                onClick={() => onOpenRouterHub('e2e')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 text-slate-600" />
                <span>Open E2E Test Runner</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setActiveMode('checker');
                void handleRunFullDiagnosticCheck();
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Run Diagnostic Check</span>
            </button>
          </div>
        </div>

        {/* Metrics Row (Single-Elevation, Tabular Numerals, Hairline Dividers) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 border-t border-slate-200 pt-5 gap-6">
          <div>
            <p className="text-xs text-slate-500">Providers Covered</p>
            <p className="font-display text-2xl font-bold text-slate-900 tabular-nums mt-0.5">
              {visibleProviders.length}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">Exchanges, panels & gateways</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Router Modules</p>
            <p className="font-display text-2xl font-bold text-slate-900 tabular-nums mt-0.5">
              {visibleRouters.length}
              <span className="text-xs font-normal text-slate-500 ml-1.5">
                ({userDataSources.length} saved)
              </span>
            </p>
            <p className="text-xs text-slate-500 mt-0.5">Active protocol templates</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Verification Methods</p>
            <p className="font-display text-2xl font-bold text-slate-900 tabular-nums mt-0.5">
              {distinctMethodNames}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">Hashes, status maps & callbacks</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Saved Jumpers</p>
            <p className="font-display text-2xl font-bold text-slate-900 tabular-nums mt-0.5">
              {savedJumpers.length}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">Quick-load builder presets</p>
          </div>
        </div>

        {studioNotice && (
          <div
            role="status"
            className={`flex items-center gap-2 px-3.5 py-2.5 rounded-lg text-xs font-medium border ${
              studioNotice.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            {studioNotice.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            )}
            <span>{studioNotice.text}</span>
          </div>
        )}
      </div>

      {/* Mode Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
          <button
            type="button"
            onClick={() => setActiveMode('builder')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeMode === 'builder'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Jumper Builder</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveMode('finder')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeMode === 'finder'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            <span>Jumper Finder</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveMode('generator')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeMode === 'generator'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Jumper Generator</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveMode('checker')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeMode === 'checker'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Check Provider, Router, Module & Methods</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <RouterDropdownSelect
            routers={visibleRouters}
            selectedRouterId={
              activeMode === 'generator'
                ? genRouter.id
                : activeMode === 'checker'
                ? checkerRouter.id
                : activeRouter.id
            }
            isAdmin={isAdmin}
            onSelectRouter={(router) => handleLaunchRouterModule(router)}
            buttonLabel="Select the router"
            align="right"
          />
          <button
            type="button"
            onClick={() => setShowModulesLauncher((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showModulesLauncher
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{showModulesLauncher ? 'Hide Modules Grid' : 'Available Modules'}</span>
          </button>
        </div>
      </div>

      {showModulesLauncher && (
        <AvailableModulesGrid
          routers={visibleRouters}
          selectedRouterId={
            activeMode === 'generator'
              ? genRouter.id
              : activeMode === 'checker'
              ? checkerRouter.id
              : activeRouter.id
          }
          isAdmin={isAdmin}
          recentRouterId={recentRouterId}
          onSelectModule={handleLaunchRouterModule}
          title="Available Modules"
        />
      )}

      {/* ===================================================================== */}
      {/* MODE 1: INTERACTIVE JUMPER BUILDER                                    */}
      {/* ===================================================================== */}
      {activeMode === 'builder' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Configurator (7 cols) */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Jumper Configuration & Parameter Mapping
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configure inbound provider parameters, insert macro tokens, and compute hash previews.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRandomizeBuilderParams}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>Generate Sample IDs</span>
              </button>
            </div>

            {/* Source Mode */}
            <div className="space-y-3">
              <label className="block text-xs font-semibold text-slate-800">
                Source Configuration
              </label>
              <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setSourceMode('catalog')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                    sourceMode === 'catalog' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Router Catalog ({visibleRouters.length})
                </button>
                <button
                  type="button"
                  disabled={userDataSources.length === 0}
                  onClick={() => {
                    if (activeDataSource) selectDataSourceForBuilder(activeDataSource);
                    else setSourceMode('datasource');
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                    sourceMode === 'datasource' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Saved Data Sources ({userDataSources.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSourceMode('custom')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                    sourceMode === 'custom' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Custom Base URL
                </button>
              </div>

              {sourceMode === 'catalog' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Filter by Provider
                    </label>
                    <select
                      value={builderProviderFilter}
                      onChange={(e) => {
                        const prov = e.target.value;
                        setBuilderProviderFilter(prov);
                        const firstMatch =
                          prov === 'all'
                            ? visibleRouters[0]
                            : visibleRouters.find(
                                (r) => scrubWhiteLabel(r.provider, isAdmin) === prov
                              );
                        if (firstMatch) selectRouterForBuilder(firstMatch);
                      }}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                    >
                      <option value="all">All Providers ({visibleProviders.length})</option>
                      {visibleProviders.map((prov) => (
                        <option key={prov} value={prov}>
                          {prov}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Select Router & Module
                    </label>
                    <select
                      value={activeRouter.id}
                      onChange={(e) => {
                        const hit = visibleRouters.find((r) => r.id === e.target.value);
                        if (hit) selectRouterForBuilder(hit);
                      }}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 font-medium"
                    >
                      {filteredBuilderRouters.map((r) => (
                        <option key={r.id} value={r.id}>
                          {scrubWhiteLabel(r.name, isAdmin)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {sourceMode === 'catalog' && isAdmin && activeRouter.baulModuleUrl && (
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={useAdminModuleEndpoint}
                    onChange={(e) => setUseAdminModuleEndpoint(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-slate-900"
                  />
                  <span>
                    Target Baul SIS2 Module URL ({activeRouter.baulModuleUrl})
                  </span>
                </label>
              )}

              {sourceMode === 'datasource' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Workspace Data Source
                  </label>
                  <select
                    value={activeDataSource?.id || ''}
                    onChange={(e) => {
                      const ds = userDataSources.find((d) => d.id === e.target.value);
                      if (ds) selectDataSourceForBuilder(ds);
                    }}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                  >
                    {userDataSources.map((ds) => (
                      <option key={ds.id} value={ds.id}>
                        {ds.name} ({ds.providerType}) — {ds.baseUrl}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {sourceMode === 'custom' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Custom Base URL
                  </label>
                  <input
                    type="url"
                    value={customBaseUrl}
                    onChange={(e) => setCustomBaseUrl(e.target.value)}
                    placeholder="https://router.example.com/start"
                    className="w-full px-3 py-2 font-mono text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                  />
                </div>
              )}
            </div>

            {/* Dynamic Parameter Matrix */}
            <div className="border-t border-slate-200 pt-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Inbound Parameters ({allBuilderParamSpecs.length})
                </h3>
                <span className="text-xs text-slate-500">
                  Click any macro below to insert into focused field
                </span>
              </div>

              {/* Quick Macro Tokens */}
              <div className="flex flex-wrap items-center gap-1.5">
                {['{psid}', '{pid}', '{transaction_id}', '{RISN}', '{K2}', '[#MID#]', '%%PSID%%'].map(
                  (tok) => (
                    <button
                      key={tok}
                      type="button"
                      onClick={() => handleInsertToken(tok)}
                      className="px-2 py-1 font-mono text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap cursor-pointer"
                    >
                      {tok}
                    </button>
                  )
                )}
              </div>

              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {allBuilderParamSpecs.map((spec) => (
                  <div
                    key={spec.key}
                    className="p-3 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center"
                  >
                    <div className="sm:col-span-5 min-w-0">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-slate-900">{spec.key}</span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span
                          className={
                            spec.required ? 'text-amber-700 font-medium' : 'text-slate-500'
                          }
                        >
                          {spec.required ? 'Required' : 'Optional'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 truncate">
                        {spec.role} — {spec.description}
                      </p>
                    </div>

                    <div className="sm:col-span-7 flex items-center gap-2">
                      <input
                        type="text"
                        value={paramValues[spec.key] ?? ''}
                        onFocus={() => setFocusedParamKey(spec.key)}
                        onChange={(e) =>
                          setParamValues((prev) => ({
                            ...prev,
                            [spec.key]: e.target.value,
                          }))
                        }
                        placeholder={spec.example || `Enter ${spec.key}`}
                        className="flex-1 px-3 py-1.5 font-mono text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-900 focus:bg-white focus:outline-none focus:border-slate-400"
                      />
                      {spec.isCustom && (
                        <button
                          type="button"
                          onClick={() => {
                            setCustomParamKeys((prev) => prev.filter((k) => k !== spec.key));
                            setParamValues((prev) => {
                              const copy = { ...prev };
                              delete copy[spec.key];
                              return copy;
                            });
                          }}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                          aria-label={`Remove ${spec.key}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Add Custom Parameter */}
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={newParamKey}
                  onChange={(e) => setNewParamKey(e.target.value)}
                  placeholder="Custom key (e.g., sub_source)"
                  className="sm:w-44 px-3 py-1.5 font-mono text-xs border border-slate-200 rounded-md bg-white"
                />
                <input
                  type="text"
                  value={newParamValue}
                  onChange={(e) => setNewParamValue(e.target.value)}
                  placeholder="Value or {token}"
                  className="flex-1 px-3 py-1.5 font-mono text-xs border border-slate-200 rounded-md bg-white"
                />
                <button
                  type="button"
                  onClick={handleAddCustomParam}
                  disabled={!newParamKey.trim()}
                  className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Parameter</span>
                </button>
              </div>
            </div>

            {/* Hashing & Methods Helper */}
            {sourceMode === 'catalog' && activeRouter.methods.length > 0 && (
              <div className="border-t border-slate-200 pt-5 space-y-3">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Router Methods & Checksum Helper
                </h3>
                <div className="space-y-2 text-xs">
                  {activeRouter.methods.map((m) => (
                    <div
                      key={m.name}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 py-1.5 border-b border-slate-100 last:border-0"
                    >
                      <span className="font-semibold text-slate-800">{m.name}</span>
                      <span className="text-slate-600">{m.type} · {m.details}</span>
                    </div>
                  ))}
                </div>

                {activeRouter.methods.some((m) => m.type === 'Hashing') && (
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                    <input
                      type="password"
                      value={hashPreviewSalt}
                      onChange={(e) => setHashPreviewSalt(e.target.value)}
                      placeholder="Optional test salt / key (never saved)"
                      className="flex-1 px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-slate-50 font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => void handleComputeBuilderHash()}
                      className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap cursor-pointer"
                    >
                      Compute SHA-256 Preview
                    </button>
                    {hashPreviewOutput && (
                      <span className="font-mono text-xs text-emerald-700 px-2">
                        {hashPreviewOutput}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Live Output & Saved Presets (5 cols) */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between text-xs">
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Live Assembled Jumper URL
                </h3>
                <span className="font-mono text-slate-500 tabular-nums">
                  {assembledInboundUrl.length} chars · {allBuilderParamSpecs.length} params
                </span>
              </div>

              {missingRequiredParams.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>
                    Missing required parameter(s):{' '}
                    <strong className="font-mono">{missingRequiredParams.join(', ')}</strong>
                  </span>
                </div>
              )}

              <div className="bg-slate-900 text-slate-100 rounded-lg p-3.5 font-mono text-xs break-all select-all leading-relaxed">
                {assembledInboundUrl}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onCopyLink(assembledInboundUrl)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy URL</span>
                </button>
                <button
                  type="button"
                  disabled={builderProbing}
                  onClick={() =>
                    void handleProbeUrlLive(
                      assembledInboundUrl,
                      setBuilderProbing,
                      setBuilderProbeResult,
                      setBuilderProbeError
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <Activity className={`w-3.5 h-3.5 ${builderProbing ? 'animate-spin' : ''}`} />
                  <span>{builderProbing ? 'Checking...' : 'Live Check URL'}</span>
                </button>
                {sourceMode === 'catalog' && (
                  <button
                    type="button"
                    onClick={() => openRouterInStudioMode(activeRouter, 'checker')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Inspect Module & Methods</span>
                  </button>
                )}
              </div>

              {builderProbeError && (
                <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg px-3 py-2 font-mono">
                  {builderProbeError}
                </div>
              )}

              {builderProbeResult && (
                <div
                  className={`border rounded-lg p-3 text-xs space-y-1 ${
                    builderProbeResult.probe.verified
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  <div className="flex items-center justify-between font-mono font-semibold">
                    <span>
                      HTTP {builderProbeResult.probe.httpStatus || 'ERR'} ·{' '}
                      {builderProbeResult.probe.status.toUpperCase()}
                    </span>
                    <span className="tabular-nums">{builderProbeResult.probe.latencyMs} ms</span>
                  </div>
                  {builderProbeResult.probe.finalUrl && (
                    <p className="font-mono text-[11px] break-all">
                      Final: {builderProbeResult.probe.finalUrl}
                    </p>
                  )}
                  {builderProbeResult.probe.error && (
                    <p className="font-mono text-[11px] text-red-800">
                      {builderProbeResult.probe.error}
                    </p>
                  )}
                </div>
              )}

              {/* Save Controls */}
              <div className="border-t border-slate-200 pt-4 space-y-2.5">
                <label className="block text-xs font-medium text-slate-700">
                  Save Preset or Connect to Database
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={saveLabel}
                    onChange={(e) => setSaveLabel(e.target.value)}
                    placeholder="Preset name (e.g., Spectrum 2 US Wave)"
                    className="flex-1 px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                  />
                  <button
                    type="button"
                    onClick={handleSaveJumperPreset}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap cursor-pointer"
                  >
                    Save Preset
                  </button>
                </div>
                {canManageSources && (
                  <button
                    type="button"
                    disabled={savingToDb}
                    onClick={() => void handleSaveBuilderToFirestore()}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <Database className="w-3.5 h-3.5" />
                    <span>{savingToDb ? 'Saving to Firestore...' : 'Save to Workspace Data Sources'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Corresponding Outcome Exit Redirects */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
              <h3 className="font-display text-sm font-bold text-slate-900">
                Resolved Exit Redirect Matrix
              </h3>
              {builderOutcomeUrls.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No outcome redirect URLs configured for this selection.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {builderOutcomeUrls.map((out) => (
                    <div key={out.outcome} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-900">{out.outcome}</span>
                        <div className="flex items-center gap-2">
                          {out.codeName && (
                            <span className="font-mono text-[11px] text-slate-500">
                              {out.codeName}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => onCopyLink(out.url)}
                            className="text-xs font-medium text-slate-700 hover:text-slate-900 hover:underline cursor-pointer"
                          >
                            Copy
                          </button>
                        </div>
                      </div>
                      <p className="font-mono text-[11px] text-slate-600 break-all select-all">
                        {out.url}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Saved Presets List */}
            {savedJumpers.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold text-slate-900">
                    Saved Jumper Presets ({savedJumpers.length})
                  </h3>
                </div>
                <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
                  {savedJumpers.map((item) => (
                    <div key={item.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">{item.label}</p>
                        <p className="font-mono text-[11px] text-slate-500 truncate">
                          {item.provider} · {item.fullUrl}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (item.routerId) {
                              setSourceMode('catalog');
                              setSelectedRouterId(item.routerId);
                            } else {
                              setSourceMode('custom');
                              setCustomBaseUrl(item.baseUrl);
                            }
                            setParamValues(item.params);
                          }}
                          className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                        >
                          Load
                        </button>
                        <button
                          type="button"
                          onClick={() => onCopyLink(item.fullUrl)}
                          className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                          aria-label={`Copy ${item.label}`}
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSavedJumpers((prev) => prev.filter((x) => x.id !== item.id))
                          }
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          aria-label={`Delete ${item.label}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODE 2: JUMPER FINDER                                                 */}
      {/* ===================================================================== */}
      {activeMode === 'finder' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Jumper Finder & Reverse URL Identifier
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Paste any jumper or callback URL to detect its provider, router, exit codes, and parameter roles, or search across all catalog modules and workspace records.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setFinderUrlInput(
                      'https://spectrumsurveys.com/v2/start?RISN=26900001&transaction_id=323633826708&K2=sig_01'
                    )
                  }
                  className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap cursor-pointer"
                >
                  Spectrum 2 Example
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setFinderUrlInput(
                      'https://www.samplicio.us/s/ClientCallBack.aspx?RIS=10&RID={psid}&pid=LUD-4920'
                    )
                  }
                  className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap cursor-pointer"
                >
                  Lucid RIS=10 Example
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setFinderUrlInput('https://s.cint.com/Survey/Start?pid=CNT-8421&id={psid}&mid=US')
                  }
                  className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap cursor-pointer"
                >
                  Cint Example
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Paste Jumper / Callback URL to Identify
                </label>
                <input
                  type="url"
                  value={finderUrlInput}
                  onChange={(e) => setFinderUrlInput(e.target.value)}
                  placeholder="https://router.example.com/start?pid=...&psid=..."
                  className="w-full px-3 py-2 font-mono text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Search Provider, Param, Method or Exit Code
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={finderSearchText}
                    onChange={(e) => setFinderSearchText(e.target.value)}
                    placeholder="e.g., RISN, st=21, HMAC-SHA256, Qualtrics, Cint..."
                    className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {[
                  { id: 'all', label: 'All Methods' },
                  { id: 'Status Code Mapping', label: 'Status Code Mapping' },
                  { id: 'Hashing', label: 'Hashing' },
                  { id: 'Callback', label: 'S2S Callback' },
                  { id: 'Cookie Deduplication', label: 'Cookie Dedup' },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setFinderMethodFilter(m.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                      finderMethodFilter === m.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <select
                value={finderCategoryFilter}
                onChange={(e) => setFinderCategoryFilter(e.target.value)}
                className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700"
                aria-label="Filter finder category"
              >
                <option value="all">All Categories</option>
                <option value="Marketplace">Marketplace</option>
                <option value="Exchange">Exchange</option>
                <option value="Panel Network">Panel Network</option>
                <option value="Survey Platform">Survey Platform</option>
                <option value="API Router">API Router</option>
                {isAdmin && <option value="Core Hub">Core Hub</option>}
              </select>
            </div>

            {/* Decoded URL Inspection Output */}
            {finderParsedUrl && finderParsedUrl.valid && (
              <div className="border-t border-slate-200 pt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-900">
                    Decoded URL Breakdown — Suggested Provider:{' '}
                    <span className="font-mono">{finderParsedUrl.extracted?.suggestedProvider}</span>
                  </span>
                  <span className="font-mono text-slate-500 tabular-nums">
                    {finderParsedUrl.params.length} query param(s)
                  </span>
                </div>

                {finderParsedUrl.params.length > 0 && (
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                          <th className="py-2 px-3">Parameter</th>
                          <th className="py-2 px-3">Detected Value</th>
                          <th className="py-2 px-3">Inferred Role</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {finderParsedUrl.params.map((p, idx) => (
                          <tr key={`${p.key}-${idx}`}>
                            <td className="py-2 px-3 font-mono font-semibold text-slate-900">
                              {p.key}
                            </td>
                            <td className="py-2 px-3 font-mono text-slate-700 break-all">
                              {p.value || '—'}
                            </td>
                            <td className="py-2 px-3 text-slate-600">{p.role}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {finderParsedUrl.extracted && finderParsedUrl.extracted.exitCodes.length > 0 && (
                  <div className="text-xs text-slate-700 font-mono">
                    Exit Code Match:{' '}
                    {finderParsedUrl.extracted.exitCodes
                      .map((c) => `${c.param}=${c.value} (${c.inferredOutcome} · ${c.scheme})`)
                      .join(' · ')}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Matching Workspace Saved Data Sources */}
          {finderMatchingDataSources.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Your Workspace Data Sources ({finderMatchingDataSources.length})
                </h3>
              </div>
              <div className="divide-y divide-slate-100">
                {finderMatchingDataSources.slice(0, 6).map((ds) => (
                  <div
                    key={ds.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900">
                        {ds.name}{' '}
                        <span className="font-normal text-slate-500">
                          · {ds.providerType} · {ds.status}
                        </span>
                      </p>
                      <p className="font-mono text-[11px] text-slate-600 truncate">
                        {ds.baseUrl} · Params: {ds.trackedParams.join(', ')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        selectDataSourceForBuilder(ds);
                        setActiveMode('builder');
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>Open in Builder</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Ranked Catalog Router Matches */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-900">
                Matched Routers & Modules ({finderRankedRouters.length})
              </h3>
              <span className="text-xs text-slate-500 font-mono">Ranked by URL & param match</span>
            </div>

            {finderRankedRouters.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                No router modules match the current filter criteria. Try clearing your search query.
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {finderRankedRouters.map(({ router, displayProvider, displayName, score, reasons }) => (
                  <div key={router.id} className="py-4 first:pt-0 last:pb-0 space-y-2.5">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span>{displayProvider}</span>
                          <span aria-hidden="true">·</span>
                          <span>{router.category}</span>
                          {score > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-emerald-700">
                                {reasons.join(' · ')}
                              </span>
                            </>
                          )}
                        </div>
                        <h4 className="font-display text-base font-bold text-slate-900">
                          {displayName}
                        </h4>
                        <p className="font-mono text-xs text-slate-600 truncate">
                          {scrubWhiteLabel(router.baseUrl, isAdmin)}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openRouterInStudioMode(router, 'builder')}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap cursor-pointer"
                        >
                          Open in Builder
                        </button>
                        <button
                          type="button"
                          onClick={() => openRouterInStudioMode(router, 'checker')}
                          className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap cursor-pointer"
                        >
                          Check Methods
                        </button>
                        <button
                          type="button"
                          onClick={() => openRouterInStudioMode(router, 'generator')}
                          className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap cursor-pointer"
                        >
                          Batch Generate
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span>
                        Params:{' '}
                        <span className="font-mono text-slate-800">
                          {router.inputs.map((i) => i.param).join(', ')}
                        </span>
                      </span>
                      <span aria-hidden="true" className="text-slate-300">|</span>
                      <span>
                        Methods:{' '}
                        <span className="text-slate-800">
                          {router.methods.map((m) => m.name).join(', ')}
                        </span>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODE 3: BATCH JUMPER GENERATOR                                        */}
      {/* ===================================================================== */}
      {activeMode === 'generator' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Batch Jumper & Exit Redirect Generator
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Generate up to 50 sequenced inbound jumper links and matched exit redirect URLs for QA, fieldwork, or supplier allocation.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleGenerateBatch()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Generate {Math.min(50, Math.max(1, genCount))} Jumpers</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
            <div className="lg:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Target Router Template
              </label>
              <select
                value={genRouter.id}
                onChange={(e) => setGenRouterId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
              >
                {visibleRouters.map((r) => (
                  <option key={r.id} value={r.id}>
                    {scrubWhiteLabel(r.name, isAdmin)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Study / Project ID
              </label>
              <input
                type="text"
                value={genPid}
                onChange={(e) => setGenPid(e.target.value)}
                className="w-full px-3 py-2 font-mono text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Respondent Prefix
              </label>
              <input
                type="text"
                value={genPrefix}
                onChange={(e) => setGenPrefix(e.target.value)}
                className="w-full px-3 py-2 font-mono text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Start Sequence
              </label>
              <input
                type="number"
                min={1}
                value={genStartNum}
                onChange={(e) => setGenStartNum(Number(e.target.value))}
                className="w-full px-3 py-2 font-mono text-xs border border-slate-200 rounded-lg bg-slate-50 tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Batch Count (1–50)
              </label>
              <input
                type="number"
                min={1}
                max={50}
                value={genCount}
                onChange={(e) => setGenCount(Number(e.target.value))}
                className="w-full px-3 py-2 font-mono text-xs border border-slate-200 rounded-lg bg-slate-50 tabular-nums"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-xs text-slate-700">
            <div className="flex items-center gap-2">
              <span className="font-medium text-slate-600">mid:</span>
              <input
                type="text"
                value={genMid}
                onChange={(e) => setGenMid(e.target.value)}
                className="w-24 px-2.5 py-1 font-mono text-xs border border-slate-200 rounded-md bg-slate-50"
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="font-medium text-slate-600">sid:</span>
              <input
                type="text"
                value={genSid}
                onChange={(e) => setGenSid(e.target.value)}
                className="w-24 px-2.5 py-1 font-mono text-xs border border-slate-200 rounded-md bg-slate-50"
              />
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={genIncludeNumericIds}
                onChange={(e) => setGenIncludeNumericIds(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-slate-900"
              />
              <span>Sequential 8-digit RISN & 12-digit transaction_id</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={genIncludeHash}
                onChange={(e) => setGenIncludeHash(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-slate-900"
              />
              <span>Compute SHA-256 preview signatures</span>
            </label>
          </div>

          {genBatchRows.length === 0 ? (
            <div className="border border-dashed border-slate-200 rounded-lg p-8 text-center space-y-2">
              <p className="text-sm font-medium text-slate-700">
                Ready to generate batch jumper links for {scrubWhiteLabel(genRouter.name, isAdmin)}
              </p>
              <p className="text-xs text-slate-500">
                Click &ldquo;Generate Jumpers&rdquo; above to create sequenced inbound links and matching exit redirects.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800 tabular-nums">
                  Generated {genBatchRows.length} jumper rows
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={genProbing}
                    onClick={() =>
                      void handleProbeUrlLive(
                        genBatchRows[0].inboundUrl,
                        setGenProbing,
                        setGenProbeResult,
                        setGenProbeError
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <Activity className={`w-3.5 h-3.5 ${genProbing ? 'animate-spin' : ''}`} />
                    <span>{genProbing ? 'Probing...' : 'Probe First Link'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onCopyLink(genBatchRows.map((r) => r.inboundUrl).join('\n'))
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy All Inbound URLs</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportGeneratedCsv}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Batch CSV</span>
                  </button>
                </div>
              </div>

              {genProbeError && (
                <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg px-3 py-2 font-mono">
                  {genProbeError}
                </div>
              )}

              {genProbeResult && (
                <div
                  className={`border rounded-lg px-3.5 py-2.5 text-xs font-mono flex items-center justify-between ${
                    genProbeResult.probe.verified
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  <span>
                    Row #1 Live Probe: HTTP {genProbeResult.probe.httpStatus || 'ERR'} ·{' '}
                    {genProbeResult.probe.status.toUpperCase()}
                  </span>
                  <span className="tabular-nums">{genProbeResult.probe.latencyMs} ms</span>
                </div>
              )}

              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                      <th className="py-2.5 px-3 w-12">#</th>
                      <th className="py-2.5 px-3">Respondent</th>
                      <th className="py-2.5 px-3">Inbound Jumper URL</th>
                      <th className="py-2.5 px-3">Complete Exit URL</th>
                      <th className="py-2.5 px-3 text-right">Copy</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {genBatchRows.map((row) => (
                      <tr key={row.index} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono text-slate-500 tabular-nums">
                          {row.index}
                        </td>
                        <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                          {row.psid}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-700 max-w-md truncate">
                          {row.inboundUrl}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-600 max-w-xs truncate">
                          {row.completeUrl || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onCopyLink(row.inboundUrl)}
                            className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                          >
                            Copy
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODE 4: CHECK PROVIDER, ROUTER, MODULE & METHODS                      */}
      {/* ===================================================================== */}
      {activeMode === 'checker' && (
        <div className="space-y-6">
          {/* Selector & Run Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Provider, Router, Module & Methods Diagnostic Checker
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Verify workspace provider sync, live HTTP reachability across modules, parameter contracts, and protocol verification methods.
                </p>
              </div>
              <button
                type="button"
                disabled={checkerBusy || checkingProviderBatch}
                onClick={() => void handleRunFullDiagnosticCheck()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${
                    checkerBusy || checkingProviderBatch ? 'animate-spin' : ''
                  }`}
                />
                <span>
                  {checkerBusy || checkingProviderBatch
                    ? 'Running Live Check...'
                    : 'Run 4-Layer Diagnostic Check'}
                </span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  1. Provider ({visibleProviders.length})
                </label>
                <select
                  value={checkerProvider}
                  onChange={(e) => {
                    const prov = e.target.value;
                    setCheckerProvider(prov);
                    const first = visibleRouters.find(
                      (r) => scrubWhiteLabel(r.provider, isAdmin) === prov
                    );
                    if (first) setCheckerRouterId(first.id);
                    setCheckerTargetUrl('');
                    setCheckerInspect(null);
                    setProviderModuleResults([]);
                  }}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 font-medium"
                >
                  {visibleProviders.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  2. Router ({checkerRoutersForProvider.length})
                </label>
                <select
                  value={checkerRouter.id}
                  onChange={(e) => {
                    setCheckerRouterId(e.target.value);
                    setCheckerTargetUrl('');
                    setCheckerInspect(null);
                  }}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 font-medium"
                >
                  {checkerRoutersForProvider.map((r) => (
                    <option key={r.id} value={r.id}>
                      {scrubWhiteLabel(r.name, isAdmin)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  3. Module Endpoint URL (Optional Override)
                </label>
                <input
                  type="url"
                  value={checkerTargetUrl}
                  onChange={(e) => setCheckerTargetUrl(e.target.value)}
                  placeholder={scrubWhiteLabel(checkerRouter.baseUrl, isAdmin)}
                  className="w-full px-3 py-2 font-mono text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white"
                />
              </div>
            </div>
          </div>

          {/* 4-Layer Diagnostic Results Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Layer 1: Provider Check */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <p className="text-xs text-slate-500">Layer 1 · Provider Audit</p>
                  <h3 className="font-display text-base font-bold text-slate-900">
                    {checkerProvider}
                  </h3>
                </div>
                <span
                  className={`text-xs font-semibold ${
                    checkerIsConnectedInDb ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {checkerIsConnectedInDb ? 'Connected in Data Sources' : 'Not Imported Yet'}
                </span>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">
                {scrubWhiteLabel(checkerRouter.description, isAdmin)}
              </p>

              <div className="grid grid-cols-2 gap-4 text-xs pt-1">
                <div>
                  <span className="text-slate-500 block">Category</span>
                  <span className="font-semibold text-slate-900">{checkerRouter.category}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Catalog Status</span>
                  <span className="font-semibold text-slate-900 capitalize">
                    {checkerRouter.status}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100">
                {canManageSources && !checkerIsConnectedInDb && (
                  <button
                    type="button"
                    disabled={connectingProvider}
                    onClick={() => void handleConnectCheckerRouterToDb()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{connectingProvider ? 'Connecting...' : 'Connect to Data Sources'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openRouterInStudioMode(checkerRouter, 'builder')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-800 hover:underline cursor-pointer"
                >
                  <span>Edit in Jumper Builder</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                {checkerRouter.references
                  .filter((r) => isAdmin || !r.url.toLowerCase().includes('baul.app'))
                  .slice(0, 1)
                  .map((ref) => (
                    <a
                      key={ref.url}
                      href={ref.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-slate-900"
                    >
                      <span>{ref.title}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  ))}
              </div>
            </div>

            {/* Layer 2: Router & Module Live HTTP Check */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <p className="text-xs text-slate-500">Layer 2 · Router & Module Live Probe</p>
                  <h3 className="font-display text-base font-bold text-slate-900">
                    HTTP Reachability & Redirects
                  </h3>
                </div>
                <span className="font-mono text-xs text-slate-600 tabular-nums">
                  {checkerInspect
                    ? `HTTP ${checkerInspect.probe.httpStatus || 'ERR'} (${checkerInspect.probe.latencyMs}ms)`
                    : 'Not probed yet'}
                </span>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 font-mono text-xs text-slate-800 break-all">
                {checkerEffectiveUrl}
              </div>

              {checkerError && (
                <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg px-3 py-2 font-mono">
                  {checkerError}
                </div>
              )}

              {checkerInspect ? (
                <div className="space-y-2 text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <span
                      className={`font-semibold ${
                        checkerInspect.probe.verified ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      Status: {checkerInspect.probe.status.toUpperCase()}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="font-mono text-slate-700">
                      Content-Type: {checkerInspect.probe.contentType || 'n/a'}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="font-mono text-slate-700 tabular-nums">
                      Redirects: {checkerInspect.probe.redirectChain.length}
                    </span>
                  </div>
                  {checkerInspect.probe.finalUrl && (
                    <p className="font-mono text-[11px] text-slate-600 break-all">
                      Resolved Final URL: {checkerInspect.probe.finalUrl}
                    </p>
                  )}
                  {checkerInspect.probe.error && (
                    <p className="font-mono text-[11px] text-red-700">{checkerInspect.probe.error}</p>
                  )}
                  {checkerInspect.discoveredBodyTokens.length > 0 && (
                    <p className="font-mono text-[11px] text-slate-700">
                      Detected Response Tokens: {checkerInspect.discoveredBodyTokens.join(', ')}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  Click &ldquo;Run 4-Layer Diagnostic Check&rdquo; above to probe live HTTP response status, latency, redirect hops, and embedded tokens.
                </p>
              )}

              {/* Provider Modules Table */}
              {(providerModuleResults.length > 0 || checkerMatchingEndpoints.length > 0) && (
                <div className="border-t border-slate-100 pt-3 space-y-2">
                  <span className="text-xs font-semibold text-slate-800 block">
                    Associated Modules ({checkerMatchingEndpoints.length})
                  </span>
                  <div className="divide-y divide-slate-100 text-xs">
                    {(providerModuleResults.length > 0
                      ? providerModuleResults
                      : checkerMatchingEndpoints.map((ep) => ({ endpoint: ep, probe: undefined }))
                    ).map(({ endpoint, probe }) => (
                      <div
                        key={endpoint.id}
                        className="py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 truncate">
                            {scrubWhiteLabel(endpoint.name, isAdmin)}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500 truncate">
                            {isAdmin ? endpoint.modulePath : endpoint.id}
                          </p>
                        </div>
                        <span
                          className={`font-mono text-[11px] font-semibold tabular-nums shrink-0 ${
                            probe?.verified
                              ? 'text-emerald-700'
                              : probe
                              ? 'text-amber-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {probe
                            ? `HTTP ${probe.httpStatus || 'ERR'} (${probe.latencyMs}ms)`
                            : `Catalog HTTP ${endpoint.httpStatus}`}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Layer 3: Parameters & Exit Redirect Contract */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <p className="text-xs text-slate-500">Layer 3 · Parameter & Redirect Contract</p>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Expected Inputs ({checkerRouter.inputs.length}) & Exit Formats ({checkerRouter.outputs.length})
                </h3>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                      <th className="py-2 px-3">Param</th>
                      <th className="py-2 px-3">Role</th>
                      <th className="py-2 px-3">Requirement</th>
                      <th className="py-2 px-3">Example</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {checkerUrlAudit.requiredInputs.map((inp) => (
                      <tr key={inp.param}>
                        <td className="py-2 px-3 font-mono font-semibold text-slate-900">
                          {inp.param}
                        </td>
                        <td className="py-2 px-3 text-slate-600">{inp.role}</td>
                        <td className="py-2 px-3">
                          <span
                            className={
                              inp.required ? 'text-amber-700 font-medium' : 'text-slate-500'
                            }
                          >
                            {inp.required ? 'Required' : 'Optional'}
                          </span>
                          {checkerTargetUrl.trim() && (
                            <span
                              className={`ml-2 font-mono text-[11px] ${
                                inp.presentInUrl ? 'text-emerald-700' : 'text-slate-400'
                              }`}
                            >
                              {inp.presentInUrl ? 'Present' : 'Absent'}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-700">{inp.example}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-2 pt-1">
                <span className="text-xs font-semibold text-slate-800 block">
                  Supported Macro Tokens
                </span>
                <div className="flex flex-wrap gap-3 text-xs font-mono text-slate-700">
                  {checkerRouter.tokens.map((t) => (
                    <span key={t.token}>
                      {t.token} → {t.mapsTo}
                    </span>
                  ))}
                  <span className="text-slate-400">
                    ({BAUL_TOKENS_LIBRARY.length} global tokens supported)
                  </span>
                </div>
              </div>
            </div>

            {/* Layer 4: Methods & Interactive Verification */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <p className="text-xs text-slate-500">Layer 4 · Protocol Methods Check</p>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Verification Methods ({checkerRouter.methods.length})
                </h3>
              </div>

              <div className="divide-y divide-slate-100">
                {checkerRouter.methods.map((m) => (
                  <div key={m.name} className="py-2.5 first:pt-0 space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-900">{m.name}</span>
                      <span className="font-mono text-slate-600">{m.type}</span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{m.details}</p>
                  </div>
                ))}
              </div>

              {/* Interactive Outcome Status Map Check */}
              <div className="border-t border-slate-200 pt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900">
                    Exit Code & Callback Simulator
                  </span>
                  <select
                    value={methodOutcomePreview}
                    onChange={(e) =>
                      setMethodOutcomePreview(
                        e.target.value as
                          | 'Complete'
                          | 'Terminate / Screenout'
                          | 'Quotafull'
                          | 'Security / Bad Quality'
                      )
                    }
                    className="px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-md text-slate-800"
                  >
                    <option value="Complete">Complete</option>
                    <option value="Terminate / Screenout">Terminate / Screenout</option>
                    <option value="Quotafull">Quotafull</option>
                    <option value="Security / Bad Quality">Security / Bad Quality</option>
                  </select>
                </div>

                {(() => {
                  const matchedOut =
                    checkerRouter.outputs.find((o) => o.outcome === methodOutcomePreview) ||
                    checkerRouter.outputs[0];
                  if (!matchedOut) {
                    return (
                      <p className="text-xs text-slate-500">
                        No exit redirect defined for this router.
                      </p>
                    );
                  }
                  const cleanTpl = scrubWhiteLabel(matchedOut.urlTemplate, isAdmin);
                  const resolved = resolveOutcomeRedirectUrl(
                    cleanTpl,
                    {
                      psid: checkerRouter.inputs[1]?.example || 'resp_test_01',
                      pid: checkerRouter.inputs[0]?.example || 'STUDY-01',
                    },
                    matchedOut.outcome
                  );
                  return (
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-800">
                          {matchedOut.outcome}{' '}
                          {matchedOut.codeName ? `(${matchedOut.codeName})` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => onCopyLink(resolved || cleanTpl)}
                          className="text-xs font-medium text-slate-700 hover:underline cursor-pointer"
                        >
                          Copy Exit URL
                        </button>
                      </div>
                      <p className="font-mono text-[11px] text-slate-700 break-all">
                        {resolved || cleanTpl}
                      </p>
                    </div>
                  );
                })()}
              </div>

              {/* Interactive Hash Verification Check */}
              <div className="border-t border-slate-200 pt-4 space-y-2.5">
                <span className="text-xs font-semibold text-slate-900 block">
                  Checksum / SHA-256 Digest Tester
                </span>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="password"
                    value={methodTestSalt}
                    onChange={(e) => setMethodTestSalt(e.target.value)}
                    placeholder="Test key / secret (ephemeral, never stored)"
                    className="flex-1 px-3 py-1.5 font-mono text-xs border border-slate-200 rounded-md bg-slate-50"
                  />
                  <button
                    type="button"
                    onClick={() => void handleComputeMethodDigest()}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap cursor-pointer"
                  >
                    Verify SHA-256 Output
                  </button>
                </div>
                {methodTestDigest && (
                  <p className="font-mono text-[11px] text-emerald-700 break-all">
                    SHA-256 Digest: {methodTestDigest}
                  </p>
                )}
              </div>

              {checkerRouter.tips.length > 0 && (
                <div className="border-t border-slate-200 pt-3 space-y-1">
                  <span className="text-xs font-semibold text-slate-800 block">
                    Operational Notes
                  </span>
                  {checkerRouter.tips.map((tip, idx) => (
                    <p key={idx} className="text-xs text-slate-600 leading-relaxed">
                      · {scrubWhiteLabel(tip, isAdmin)}
                    </p>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
