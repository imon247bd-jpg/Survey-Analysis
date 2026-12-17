import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileCheck2,
  FileSpreadsheet,
  Filter,
  Globe,
  Layers,
  Lightbulb,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  ROLE_DEFINITIONS,
  type CompletionOutcome,
  type DataSourceDoc,
  type DataSourceStatus,
  type ProviderType,
  type SurveyDoc,
  type SurveyStatus,
  type UserRole,
} from '../types/survey';
import type {
  BaulModuleEndpoint,
  BaulRouterItem,
  RouterCapabilityMode,
} from '../types/jumper';
import {
  BAUL_JUMPER_TIPS,
  BAUL_ROUTER_MODULES,
  BAUL_SIS2_ENDPOINTS,
  BAUL_TOKENS_LIBRARY,
} from '../data/baulRoutersData';
import { getModulesForRouter } from '../data/faulModulesData';
import {
  PROVIDER_SURVEY_TEMPLATES,
  type ProviderSurveyTemplate,
} from '../data/providerSurveysData';
import { submitSurveyResponse } from '../lib/firestoreService';
import {
  applyRespondentMacroToUrl,
  buildFinalCompletionUrl,
  buildTrackedSurveyUrl,
  extractCallbackContext,
  generateBulkRids,
  generateCsvFromDispatchLogs,
  generateCsvFromProbeTelemetry,
  parseSurveyUrl,
  resolveOutcomeRedirectUrl,
  RESPONDENT_MACRO_PRESETS,
  triggerCsvDownload,
  type CallbackDispatchLogEntry,
  type CompletionModuleTarget,
  type RidGenerationPattern,
} from '../lib/urlRouter';
import { JumperSimulationSandbox } from './JumperSimulationSandbox';
import { RouterAnalyticsTab } from './RouterAnalyticsTab';
import { AvailableModulesGrid, RouterDropdownSelect } from './RouterModuleLauncher';
import { BulkActionBar } from './BulkActionBar';
import {
  buildWorkspaceConfigBundle,
  downloadJsonBundle,
  exportCatalogToCsvTables,
} from '../lib/configExporter';

type ImportSourcePayload = {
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
};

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

interface WebhookDeliveryResult {
  webhookId: string;
  name: string;
  event: string;
  delivered: boolean;
  httpStatus: number;
  latencyMs: number;
  responseSnippet?: string;
  error?: string;
}

interface E2ERunResult {
  startedAt: string;
  inboundUrl: string;
  inboundProbe: ProbeResultPayload | null;
  discoveredTokens: string[];
  discoveredExitUrls: string[];
  trackedRunnerUrl: string;
  recordedResponseId: string | null;
  recordedError: string | null;
  selectedOutcome: CompletionOutcome;
  resolvedExitUrls: {
    complete: string;
    terminate: string;
    quotafull: string;
  };
  exitProbe: ProbeResultPayload | null;
  webhookDispatch: {
    dispatchedCount: number;
    totalAttempted: number;
    note?: string;
    results: WebhookDeliveryResult[];
  } | null;
}

interface CronSyncRunRecord {
  runId: string;
  trigger: 'cron' | 'manual' | 'startup';
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  totalProvidersChecked: number;
  reachableCount: number;
  degradedCount: number;
  activeSurveysSynced: number;
  avgLatencyMs: number;
  summary: string;
}

interface CronSyncStatusState {
  enabled: boolean;
  cronExpression: string;
  intervalMinutes: number;
  running: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  history: CronSyncRunRecord[];
  latestEndpointStatuses: ProbeResultPayload[];
  activeSurveysSummary: {
    totalProviders: number;
    activeProviders: number;
    degradedProviders: number;
    activeStudiesVerified: number;
  };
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

function formatProbeBadge(ep: BaulModuleEndpoint): {
  label: string;
  cls: string;
  dotCls: string;
} {
  if (ep.status === 'checking') {
    return {
      label: 'Probing...',
      cls: 'text-slate-700 bg-slate-100 border-slate-200',
      dotCls: 'bg-slate-400 animate-pulse',
    };
  }
  if (ep.status === 'blocked') {
    return {
      label: 'Blocked',
      cls: 'text-red-800 bg-red-50 border-red-200',
      dotCls: 'bg-red-600',
    };
  }
  if (ep.status === 'unreachable') {
    return {
      label: 'Unreachable',
      cls: 'text-red-800 bg-red-50 border-red-200',
      dotCls: 'bg-red-500',
    };
  }
  if (ep.status === 'degraded') {
    return {
      label: `HTTP ${ep.httpStatus || 400}`,
      cls: 'text-amber-800 bg-amber-50 border-amber-200',
      dotCls: 'bg-amber-500',
    };
  }
  if (ep.status === 'redirect') {
    return {
      label: `HTTP ${ep.httpStatus || 302} Redirect`,
      cls: 'text-blue-800 bg-blue-50 border-blue-200',
      dotCls: 'bg-blue-500',
    };
  }
  if (ep.status === 'connected' || ep.status === 'synced') {
    return {
      label: `HTTP ${ep.httpStatus || 200}`,
      cls: 'text-emerald-800 bg-emerald-50 border-emerald-200',
      dotCls: 'bg-emerald-500',
    };
  }
  return {
    label: 'Ready',
    cls: 'text-slate-700 bg-slate-50 border-slate-200',
    dotCls: 'bg-slate-400',
  };
}

export type JumperHubTab =
  | 'all'
  | 'surveys'
  | 'endpoints'
  | 'routers'
  | 'bulk_dispatch'
  | 'sandbox'
  | 'analytics'
  | 'e2e'
  | 'generator'
  | 'tokens'
  | 'tips';

interface DiscoveredExternalSurvey {
  studyCode: string;
  title: string;
  description: string;
  provider: string;
  loiMinutes: number;
  entryUrl: string;
}

interface FeedDiscoveryResponse {
  probe?: ProbeResultPayload;
  discoveredSurveys: DiscoveredExternalSurvey[];
  discoveredLinks: string[];
  note?: string;
  error?: string;
}

interface CallbackDispatchTestState {
  loading?: boolean;
  verified?: boolean;
  mode?: 'both' | 'live_probe' | 'simulated_payload';
  checkedAt?: string;
  originalUrl?: string;
  resolvedUrl?: string;
  parameterAudit?: {
    detectedRid: string;
    detectedToken: string | null;
    detectedOutcomeCode: string;
    paramCount: number;
    hasUnreplacedMacros: boolean;
    unreplacedMacros: string[];
  };
  sentPayload?: Record<string, unknown> | null;
  probe?: ProbeResultPayload | null;
  dispatch?: {
    delivered: boolean;
    httpStatus: number;
    latencyMs: number;
    responseHeaders?: Record<string, string>;
    responseBody?: string;
    responseSnippet?: string;
    error?: string;
  } | null;
  error?: string;
  expanded?: boolean;
}

interface JumperHubConsoleProps {
  isAdmin: boolean;
  userRole: UserRole;
  currentUserId: string;
  userSurveys: SurveyDoc[];
  userDataSources: DataSourceDoc[];
  initialTab?: JumperHubTab;
  onImportToDatabase: (source: ImportSourcePayload) => Promise<void>;
  onBatchImportToDatabase?: (sources: ImportSourcePayload[]) => Promise<void>;
  onImportProviderSurveys?: (
    templates: ProviderSurveyTemplate[]
  ) => Promise<{
    importedSurveysCount: number;
    createdSourcesCount: number;
    skippedCount: number;
  }>;
  onBatchUpdateDataSources?: (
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
  onBatchDeleteDataSources?: (sourceIds: string[]) => Promise<void>;
  onBatchUpdateSurveys?: (
    surveyIds: string[],
    patch: {
      status?: SurveyStatus;
      defaultSourceId?: string;
      completionMessage?: string;
      redirectUrl?: string;
    }
  ) => Promise<void>;
  onBatchDeleteSurveys?: (surveyIds: string[]) => Promise<void>;
  onCopyLink: (url: string) => void;
  onOpenSurvey?: (surveyId: string) => void;
  onOpenInStudio?: (routerId: string, mode: 'builder' | 'generator' | 'checker') => void;
  onRefreshWorkspace?: () => Promise<void> | void;
}

export function JumperHubConsole({
  isAdmin,
  userRole,
  currentUserId,
  userSurveys,
  userDataSources,
  initialTab = 'all',
  onImportToDatabase,
  onBatchImportToDatabase,
  onImportProviderSurveys,
  onBatchUpdateDataSources,
  onBatchDeleteDataSources,
  onBatchUpdateSurveys,
  onBatchDeleteSurveys,
  onCopyLink,
  onOpenSurvey,
  onOpenInStudio,
  onRefreshWorkspace,
}: JumperHubConsoleProps) {
  const canManageSources = ROLE_DEFINITIONS[userRole]?.canManageDataSources ?? true;
  const canManageSurveys = ROLE_DEFINITIONS[userRole]?.canManageSurveys ?? true;
  const canRunE2ETests = ROLE_DEFINITIONS[userRole]?.canRunE2ETests ?? true;

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [activeTab, setActiveTab] = useState<JumperHubTab>(initialTab);
  const [recentRouterId, setRecentRouterId] = useState<string>(() => {
    try {
      return localStorage.getItem('surveysource_recent_router_v1') || 'baul_spectrum';
    } catch {
      return 'baul_spectrum';
    }
  });

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // Provider Surveys Import State
  const [surveyCategoryFilter, setSurveyCategoryFilter] = useState<string>('all');
  const [selectedSurveyIds, setSelectedSurveyIds] = useState<Set<string>>(new Set());
  const [importingSurveys, setImportingSurveys] = useState(false);
  const [importingSingleSurveyId, setImportingSingleSurveyId] = useState<string | null>(null);

  // External Feed Discovery State
  const [feedUrl, setFeedUrl] = useState('https://www.cpx-research.com/');
  const [discoveringFeed, setDiscoveringFeed] = useState(false);
  const [feedDiscovery, setFeedDiscovery] = useState<FeedDiscoveryResponse | null>(null);
  const [feedDiscoveryError, setFeedDiscoveryError] = useState<string | null>(null);

  // Batch Multi-URL Router Importer State
  const [batchSnippetText, setBatchSnippetText] = useState('');
  const [batchSnippetImporting, setBatchSnippetImporting] = useState(false);

  // Router Catalog Multi-Select Bulk State
  const [selectedCatalogRouterIds, setSelectedCatalogRouterIds] = useState<Set<string>>(new Set());
  const [catalogBulkBusy, setCatalogBulkBusy] = useState(false);
  const [catalogBulkDeleteConfirm, setCatalogBulkDeleteConfirm] = useState(false);

  // Section 1 Workspace DB Multi-Select Bulk State
  const [selectedDbSourceIds, setSelectedDbSourceIds] = useState<Set<string>>(new Set());
  const [selectedDbSurveyIds, setSelectedDbSurveyIds] = useState<Set<string>>(new Set());
  const [dbBulkBusy, setDbBulkBusy] = useState(false);
  const [dbBulkDeleteConfirm, setDbBulkDeleteConfirm] = useState(false);
  const [dbBulkEditOpen, setDbBulkEditOpen] = useState(false);
  const [dbBulkEditStatus, setDbBulkEditStatus] = useState<'skip' | DataSourceStatus>('skip');
  const [dbBulkEditProvider, setDbBulkEditProvider] = useState<'' | ProviderType>('');
  const [dbBulkEditCompleteUrl, setDbBulkEditCompleteUrl] = useState('');
  const [dbBulkEditNotes, setDbBulkEditNotes] = useState('');

  const visibleRouters = useMemo(() => {
    if (isAdmin) return BAUL_ROUTER_MODULES;
    return BAUL_ROUTER_MODULES.filter((r) => !r.baseUrl.toLowerCase().includes('baul.app'));
  }, [isAdmin]);

  const initialEndpoints = useMemo(() => {
    const routerByProvider = new Map<string, BaulRouterItem>();
    BAUL_ROUTER_MODULES.forEach((r) => routerByProvider.set(r.provider.toLowerCase(), r));

    return BAUL_SIS2_ENDPOINTS.filter(
      (ep) => isAdmin || !ep.fullUrl.toLowerCase().includes('baul.app') || !ep.modulePath.includes('menuprincipal') && !ep.modulePath.includes('adicionales')
    ).map((ep) => {
      if (isAdmin) return ep;
      const matchedRouter =
        BAUL_ROUTER_MODULES.find(
          (r) =>
            r.baulModuleUrl === ep.fullUrl ||
            r.provider.toLowerCase() === ep.provider.toLowerCase()
        ) || routerByProvider.get(ep.provider.toLowerCase());
      const publicUrl =
        matchedRouter && !matchedRouter.baseUrl.toLowerCase().includes('baul.app')
          ? matchedRouter.baseUrl
          : ep.fullUrl;
      return {
        ...ep,
        name: scrubWhiteLabel(ep.name, false),
        provider: scrubWhiteLabel(ep.provider, false),
        modulePath: matchedRouter?.id || ep.id,
        fullUrl: publicUrl,
        description: scrubWhiteLabel(ep.description, false),
      };
    });
  }, [isAdmin]);

  const [selectedRouter, setSelectedRouter] = useState<BaulRouterItem>(
    () => visibleRouters[0] || BAUL_ROUTER_MODULES[1]
  );

  const handleHubModuleSelect = (router: BaulRouterItem, capMode?: RouterCapabilityMode) => {
    setSelectedRouter(router);
    setE2eCatalogId(router.id);
    setRecentRouterId(router.id);
    try {
      localStorage.setItem('surveysource_recent_router_v1', router.id);
    } catch {
      // ignore
    }
    if (capMode && onOpenInStudio) {
      onOpenInStudio(router.id, capMode === 'Generator' ? 'generator' : 'builder');
      return;
    }
    if (capMode === 'Generator') {
      setActiveTab('generator');
    } else if (activeTab !== 'all' && activeTab !== 'routers') {
      setActiveTab('routers');
    }
  };
  const [importingId, setImportingId] = useState<string | null>(null);
  const [importedIds, setImportedIds] = useState<Set<string>>(new Set());
  const [batchImporting, setBatchImporting] = useState(false);

  // Live Endpoints State
  const [endpoints, setEndpoints] = useState<BaulModuleEndpoint[]>(initialEndpoints);
  const [checkingAll, setCheckingAll] = useState(false);
  const [checkingEndpointId, setCheckingEndpointId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // Hourly Cron Sync State
  const [cronState, setCronState] = useState<CronSyncStatusState | null>(null);
  const [runningCron, setRunningCron] = useState(false);
  const [togglingCron, setTogglingCron] = useState(false);

  // Custom URL Probe State
  const [customProbeUrl, setCustomProbeUrl] = useState('https://s.cint.com/Survey/Start?pid=CNT-8421&psid={psid}');
  const [probingCustom, setProbingCustom] = useState(false);
  const [customInspectResult, setCustomInspectResult] = useState<InspectUrlResponse | null>(null);
  const [customInspectError, setCustomInspectError] = useState<string | null>(null);

  // Interactive Jumper Generator State
  const [genPid, setGenPid] = useState('STUDY-8801');
  const [genPsid, setGenPsid] = useState('respondent_49102');
  const [genMid, setGenMid] = useState('US_EN');
  const [genSid, setGenSid] = useState('SUB_01');
  const [genSecret, setGenSecret] = useState('sec_live_key_99');

  // E2E Test Runner State
  const [e2eSurveyId, setE2eSurveyId] = useState<string>('');
  const [e2eSourceMode, setE2eSourceMode] = useState<'datasource' | 'catalog' | 'custom'>('catalog');
  const [e2eDataSourceId, setE2eDataSourceId] = useState<string>('');
  const [e2eCatalogId, setE2eCatalogId] = useState<string>(visibleRouters[0]?.id || BAUL_ROUTER_MODULES[1].id);
  const [e2eCustomUrl, setE2eCustomUrl] = useState<string>(
    'https://www.samplicio.us/s/ClientCallBack.aspx?RIS=10&pid=LUD-3094&psid={psid}'
  );
  const [e2ePid, setE2ePid] = useState('STUDY-9021');
  const [e2ePsid, setE2ePsid] = useState('e2e_resp_104');
  const [e2eMid, setE2eMid] = useState('US');
  const [e2eSid, setE2eSid] = useState('SUP_A');
  const [e2eOutcome, setE2eOutcome] = useState<CompletionOutcome>('complete');
  const [e2eRecordResponse, setE2eRecordResponse] = useState(true);
  const [runningE2E, setRunningE2E] = useState(false);
  const [e2eResult, setE2eResult] = useState<E2ERunResult | null>(null);

  // Smart Completion URL Extraction, Macro Dropdown & Test Dispatch State
  const [selectedRidParam, setSelectedRidParam] = useState<string>('');
  const [customTokenOrCallbackUrl, setCustomTokenOrCallbackUrl] = useState<string>('');
  const [completionModuleTarget, setCompletionModuleTarget] = useState<CompletionModuleTarget>('auto');
  const [openMacroDropdownKey, setOpenMacroDropdownKey] = useState<string | null>(null);
  const [customMacroInput, setCustomMacroInput] = useState<string>('');
  const [dispatchMode, setDispatchMode] = useState<'both' | 'live_probe' | 'simulated_payload'>('both');
  const [dispatchResults, setDispatchResults] = useState<Record<string, CallbackDispatchTestState>>({});

  useEffect(() => {
    if (!openMacroDropdownKey) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMacroDropdownKey(null);
    };
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && !target.closest('[data-macro-dropdown="true"]')) {
        setOpenMacroDropdownKey(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    document.addEventListener('mousedown', handleOutside);
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handleOutside);
    };
  }, [openMacroDropdownKey]);

  // Bulk RID Simulator & Verification History State
  const [bulkTemplateUrl, setBulkTemplateUrl] = useState<string>(
    'https://www.samplicio.us/s/ClientCallBack.aspx?RIS=10&RID={RID}&pid=STUDY-9021'
  );
  const [bulkCount, setBulkCount] = useState<number>(10);
  const [bulkPattern, setBulkPattern] = useState<RidGenerationPattern>('uuid');
  const [bulkPrefix, setBulkPrefix] = useState<string>('RESP');
  const [bulkOutcome, setBulkOutcome] = useState<'complete' | 'terminate' | 'quotafull'>('complete');
  const [bulkMode, setBulkMode] = useState<'both' | 'live_probe' | 'simulated_payload'>('both');
  const [bulkConcurrency, setBulkConcurrency] = useState<number>(8);
  const [bulkItems, setBulkItems] = useState<CallbackDispatchLogEntry[]>([]);
  const [bulkDispatching, setBulkDispatching] = useState<boolean>(false);
  const [bulkProgress, setBulkProgress] = useState<{
    current: number;
    total: number;
    verified: number;
    failed: number;
  } | null>(null);
  const [selectedBulkItemIds, setSelectedBulkItemIds] = useState<Set<string>>(new Set());

  // Global callback verification logs history (stored in localStorage)
  const [dispatchHistoryLogs, setDispatchHistoryLogs] = useState<CallbackDispatchLogEntry[]>(() => {
    try {
      const cached = localStorage.getItem('surveysource_dispatch_history_v1');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) return parsed.slice(0, 300);
      }
    } catch {
      // ignore
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        'surveysource_dispatch_history_v1',
        JSON.stringify(dispatchHistoryLogs.slice(0, 300))
      );
    } catch {
      // ignore
    }
  }, [dispatchHistoryLogs]);

  const [historySearchQuery, setHistorySearchQuery] = useState<string>('');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'all' | 'verified' | 'failed' | 'pending'>('all');
  const [historyOutcomeFilter, setHistoryOutcomeFilter] = useState<'all' | 'complete' | 'terminate' | 'quotafull'>('all');
  const [expandedLogIds, setExpandedLogIds] = useState<Set<string>>(new Set());
  const [bulkSearchQuery, setBulkSearchQuery] = useState<string>('');
  const [bulkStatusFilter, setBulkStatusFilter] = useState<'all' | 'verified' | 'failed' | 'pending'>('all');

  const query = searchQuery.trim().toLowerCase();

  // 1. MATCHING USER DATABASE RECORDS (Always show on top)
  const matchedUserDatabase = useMemo(() => {
    if (!query) {
      return {
        surveys: userSurveys.slice(0, 3),
        dataSources: userDataSources.slice(0, 3),
      };
    }
    const filteredSurveys = userSurveys.filter(
      (s) =>
        s.title.toLowerCase().includes(query) ||
        s.description.toLowerCase().includes(query) ||
        s.id.toLowerCase().includes(query)
    );
    const filteredSources = userDataSources.filter(
      (s) =>
        s.name.toLowerCase().includes(query) ||
        s.baseUrl.toLowerCase().includes(query) ||
        s.providerType.toLowerCase().includes(query) ||
        s.trackedParams.some((p) => p.toLowerCase().includes(query)) ||
        s.notes.toLowerCase().includes(query)
    );
    return { surveys: filteredSurveys, dataSources: filteredSources };
  }, [userSurveys, userDataSources, query]);

  // 2. MATCHING LIVE ENDPOINTS
  const matchedEndpoints = useMemo(() => {
    return endpoints.filter((ep) => {
      if (selectedCategory !== 'all' && ep.category !== selectedCategory) {
        return false;
      }
      if (!query) return true;
      const haystack = [
        ep.name,
        ep.provider,
        ep.modulePath,
        ep.fullUrl,
        ep.category,
        ep.description,
        ...ep.trackedParams,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [endpoints, selectedCategory, query]);

  // 3. MATCHING ROUTER CATALOG
  const matchedRouters = useMemo(() => {
    return visibleRouters.filter((item) => {
      if (selectedCategory !== 'all' && item.category !== selectedCategory) {
        return false;
      }
      if (!query) return true;
      const haystack = [
        item.name,
        item.provider,
        item.baseUrl,
        isAdmin ? item.baulModuleUrl || '' : '',
        item.description,
        ...item.inputs.map((i) => `${i.param} ${i.role} ${i.description}`),
        ...item.outputs.map((o) => `${o.outcome} ${o.urlTemplate} ${o.codeName || ''}`),
        ...item.tokens.map((t) => `${t.token} ${t.mapsTo}`),
        ...item.tips,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [visibleRouters, selectedCategory, query, isAdmin]);

  const matchedTokens = useMemo(() => {
    if (!query) return BAUL_TOKENS_LIBRARY;
    return BAUL_TOKENS_LIBRARY.filter(
      (t) =>
        t.token.toLowerCase().includes(query) ||
        t.name.toLowerCase().includes(query) ||
        t.description.toLowerCase().includes(query)
    );
  }, [query]);

  const matchedTips = useMemo(() => {
    if (!query) return BAUL_JUMPER_TIPS;
    return BAUL_JUMPER_TIPS.filter(
      (tip) =>
        tip.title.toLowerCase().includes(query) ||
        tip.tip.toLowerCase().includes(query) ||
        tip.category.toLowerCase().includes(query)
    );
  }, [query]);

  const generatedJumperUrl = useMemo(() => {
    const raw = selectedRouter.baseUrl;
    const params = new URLSearchParams();
    selectedRouter.inputs.forEach((inp) => {
      let val = '';
      const pLower = inp.param.toLowerCase();
      if (pLower.includes('pid') || pLower.includes('project') || pLower.includes('study')) {
        val = genPid;
      } else if (
        pLower.includes('psid') ||
        pLower.includes('id') ||
        pLower.includes('uid') ||
        pLower.includes('ticket') ||
        pLower.includes('session')
      ) {
        val = genPsid;
      } else if (pLower.includes('mid') || pLower.includes('lang') || pLower.includes('country')) {
        val = genMid;
      } else if (pLower.includes('sid') || pLower.includes('sub')) {
        val = genSid;
      } else if (pLower.includes('hash') || pLower.includes('sig')) {
        val = 'h_' + Math.abs(genSecret.length * 31 + genPid.length * 7).toString(16);
      } else {
        val = inp.example;
      }
      params.append(inp.param, val);
    });
    return `${raw}?${params.toString()}`;
  }, [selectedRouter, genPid, genPsid, genMid, genSid, genSecret]);

  const extractedSearchContext = useMemo(
    () => extractCallbackContext(searchQuery),
    [searchQuery]
  );

  const activeRidCandidate = useMemo(() => {
    if (!extractedSearchContext || extractedSearchContext.candidates.length === 0) return null;
    return (
      extractedSearchContext.candidates.find((c) => c.param === selectedRidParam) ||
      extractedSearchContext.candidates[0]
    );
  }, [extractedSearchContext, selectedRidParam]);

  const instantFinalCompletionUrl = useMemo(() => {
    if (!extractedSearchContext) return null;
    return buildFinalCompletionUrl({
      context: extractedSearchContext,
      ridOverride: activeRidCandidate?.value,
      tokenOrCallbackInput: customTokenOrCallbackUrl,
      moduleTarget: completionModuleTarget,
    });
  }, [
    extractedSearchContext,
    activeRidCandidate,
    customTokenOrCallbackUrl,
    completionModuleTarget,
  ]);

  const handleCopyWithFeedback = (urlToCopy: string, label = 'URL copied to clipboard!') => {
    void navigator.clipboard.writeText(urlToCopy);
    onCopyLink(urlToCopy);
    setStatusNotice({ ok: true, text: label });
    setTimeout(() => setStatusNotice(null), 3500);
  };

  const handleTestCallbackDispatch = async (
    key: string,
    callbackUrl: string,
    opts?: {
      routerName?: string;
      provider?: string;
      respondentId?: string;
      modeOverride?: 'both' | 'live_probe' | 'simulated_payload';
    }
  ) => {
    if (!callbackUrl || !/^https?:\/\//i.test(callbackUrl)) return;
    const activeMode = opts?.modeOverride || dispatchMode;
    setDispatchResults((prev) => ({
      ...prev,
      [key]: { ...prev[key], loading: true, error: undefined },
    }));

    try {
      const res = await fetch('/api/routers/test-callback-dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          callbackUrl,
          mode: activeMode,
          routerName: opts?.routerName,
          provider: opts?.provider,
          outcome: 'complete',
          respondentId: opts?.respondentId || activeRidCandidate?.value || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setDispatchResults((prev) => ({
        ...prev,
        [key]: {
          loading: false,
          verified: Boolean(data.verified),
          mode: data.mode,
          checkedAt: data.checkedAt,
          originalUrl: data.originalUrl,
          resolvedUrl: data.resolvedUrl,
          parameterAudit: data.parameterAudit,
          sentPayload: data.sentPayload,
          probe: data.probe,
          dispatch: data.dispatch,
          expanded: true,
        },
      }));

      const checkedIso = data.checkedAt || new Date().toISOString();
      const historyEntry: CallbackDispatchLogEntry = {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        timestamp: checkedIso,
        respondentId:
          data.parameterAudit?.detectedRid ||
          opts?.respondentId ||
          activeRidCandidate?.value ||
          'SIM_RID',
        outcome: 'complete',
        status: data.verified ? 'verified' : 'failed',
        callbackUrl,
        resolvedUrl: data.resolvedUrl || callbackUrl,
        routerName: opts?.routerName || 'Callback Dispatch',
        provider: opts?.provider || 'Survey Router',
        mode: activeMode,
        probeStatus: data.probe?.httpStatus,
        probeLatencyMs: data.probe?.latencyMs,
        dispatchStatus: data.dispatch?.httpStatus,
        dispatchLatencyMs: data.dispatch?.latencyMs,
        totalLatencyMs: Math.max(data.dispatch?.latencyMs || 0, data.probe?.latencyMs || 0),
        verified: Boolean(data.verified),
        error: data.probe?.error || data.dispatch?.error,
        responseSnippet: data.dispatch?.responseSnippet,
        sentPayload: data.sentPayload,
        parameterAudit: data.parameterAudit,
      };
      setDispatchHistoryLogs((prev) => [historyEntry, ...prev].slice(0, 300));

      setStatusNotice({
        ok: Boolean(data.verified),
        text: data.verified
          ? `Callback Test Verified (${data.probe ? `Probe HTTP ${data.probe.httpStatus}` : ''}${
              data.probe && data.dispatch ? ' · ' : ''
            }${data.dispatch ? `JSON POST HTTP ${data.dispatch.httpStatus}` : ''})`
          : `Test Dispatch completed (${data.probe?.error || data.dispatch?.error || 'Upstream non-2xx'})`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Callback test dispatch failed';
      setDispatchResults((prev) => ({
        ...prev,
        [key]: {
          loading: false,
          verified: false,
          error: msg,
          expanded: true,
        },
      }));
      setStatusNotice({ ok: false, text: msg });
    }
  };

  const handleGenerateBulkRids = () => {
    const template = (
      bulkTemplateUrl ||
      instantFinalCompletionUrl ||
      'https://www.samplicio.us/s/ClientCallBack.aspx?RIS=10&RID={RID}&pid=STUDY-9021'
    ).trim();

    const rids = generateBulkRids({
      count: bulkCount,
      pattern: bulkPattern,
      customPrefix: bulkPrefix,
    });

    const nowIso = new Date().toISOString();
    const newItems: CallbackDispatchLogEntry[] = rids.map((rid, idx) => {
      const parameterizedUrl = applyRespondentMacroToUrl(template, rid);
      return {
        id: `bulk_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: nowIso,
        respondentId: rid,
        outcome: bulkOutcome,
        status: 'pending',
        callbackUrl: parameterizedUrl,
        resolvedUrl: parameterizedUrl,
        routerName: selectedRouter?.name || 'Bulk Simulator',
        provider: selectedRouter?.provider || 'Survey Router',
        mode: bulkMode,
        verified: false,
      };
    });

    setBulkItems(newItems);
    setSelectedBulkItemIds(new Set());
    setStatusNotice({
      ok: true,
      text: `Generated ${newItems.length} test RIDs (${bulkPattern}) ready for simulation!`,
    });
    setTimeout(() => setStatusNotice(null), 3500);
  };

  const handleRunBulkDispatch = async (targetItemIds?: string[]) => {
    if (bulkDispatching) return;
    const itemsToRun =
      targetItemIds && targetItemIds.length > 0
        ? bulkItems.filter((it) => targetItemIds.includes(it.id))
        : bulkItems;

    if (itemsToRun.length === 0) {
      setStatusNotice({
        ok: false,
        text: 'No items in table to dispatch. Click "Generate RIDs" first.',
      });
      setTimeout(() => setStatusNotice(null), 3000);
      return;
    }

    setBulkDispatching(true);
    setBulkProgress({ current: 0, total: itemsToRun.length, verified: 0, failed: 0 });

    setBulkItems((prev) =>
      prev.map((it) =>
        itemsToRun.some((x) => x.id === it.id) ? { ...it, status: 'dispatching' } : it
      )
    );

    try {
      const payloadItems = itemsToRun.map((it) => ({
        id: it.id,
        callbackUrl: it.callbackUrl,
        mode: it.mode,
        outcome: it.outcome,
        respondentId: it.respondentId,
        routerName: it.routerName || 'Bulk Simulator',
        provider: it.provider || 'Survey Router',
      }));

      const res = await fetch('/api/routers/batch-callback-dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: payloadItems,
          concurrency: bulkConcurrency,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }

      const resultMap = new Map<string, any>();
      if (Array.isArray(data.results)) {
        data.results.forEach((r: any) => resultMap.set(r.itemId, r));
      }

      let verifiedCount = 0;
      let failedCount = 0;
      const completedEntries: CallbackDispatchLogEntry[] = [];

      setBulkItems((prev) =>
        prev.map((it) => {
          const result = resultMap.get(it.id);
          if (!result) return it;
          const isVer = Boolean(result.verified);
          if (isVer) verifiedCount++;
          else failedCount++;

          const updated: CallbackDispatchLogEntry = {
            ...it,
            status: isVer ? 'verified' : 'failed',
            probeStatus: result.probe?.httpStatus,
            probeLatencyMs: result.probe?.latencyMs,
            dispatchStatus: result.dispatch?.httpStatus,
            dispatchLatencyMs: result.dispatch?.latencyMs,
            totalLatencyMs: Math.max(result.dispatch?.latencyMs || 0, result.probe?.latencyMs || 0),
            verified: isVer,
            error: result.error || result.probe?.error || result.dispatch?.error,
            responseSnippet: result.dispatch?.responseSnippet,
            sentPayload: result.sentPayload,
            resolvedUrl: result.resolvedUrl || it.resolvedUrl,
            timestamp: result.checkedAt || new Date().toISOString(),
          };
          completedEntries.push(updated);
          return updated;
        })
      );

      // Save into global history logs
      setDispatchHistoryLogs((prev) => [...completedEntries, ...prev].slice(0, 300));

      setBulkProgress({
        current: itemsToRun.length,
        total: itemsToRun.length,
        verified: verifiedCount,
        failed: failedCount,
      });

      setStatusNotice({
        ok: verifiedCount > 0,
        text: `Bulk simulation finished: ${verifiedCount}/${itemsToRun.length} verified (${data.summary?.avgLatencyMs || 0}ms avg latency)`,
      });
      setTimeout(() => setStatusNotice(null), 4000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Bulk dispatch simulation failed';
      setStatusNotice({ ok: false, text: msg });
      setBulkItems((prev) =>
        prev.map((it) =>
          itemsToRun.some((x) => x.id === it.id) ? { ...it, status: 'failed', error: msg } : it
        )
      );
    } finally {
      setBulkDispatching(false);
    }
  };

  const handleExportHistoryCsv = (logsToExport?: CallbackDispatchLogEntry[]) => {
    const logs =
      logsToExport ||
      (filteredHistoryLogs.length > 0 ? filteredHistoryLogs : dispatchHistoryLogs);
    if (logs.length === 0) {
      setStatusNotice({
        ok: false,
        text: 'No dispatch logs available to export. Run a callback test or bulk simulation first.',
      });
      setTimeout(() => setStatusNotice(null), 3500);
      return;
    }
    const csv = generateCsvFromDispatchLogs(logs);
    const filename = `jumper_callback_dispatch_history_${new Date().toISOString().slice(0, 10)}.csv`;
    triggerCsvDownload(filename, csv);
    setStatusNotice({
      ok: true,
      text: `Exported ${logs.length} callback verification logs to CSV!`,
    });
    setTimeout(() => setStatusNotice(null), 3500);
  };

  const handleExportBulkTableCsv = () => {
    if (bulkItems.length === 0) {
      setStatusNotice({
        ok: false,
        text: 'Bulk simulation table is empty. Click "Generate RIDs" first.',
      });
      setTimeout(() => setStatusNotice(null), 3500);
      return;
    }
    const csv = generateCsvFromDispatchLogs(bulkItems);
    const filename = `bulk_rid_simulation_${new Date().toISOString().slice(0, 10)}.csv`;
    triggerCsvDownload(filename, csv);
    setStatusNotice({
      ok: true,
      text: `Exported ${bulkItems.length} simulation records to CSV!`,
    });
    setTimeout(() => setStatusNotice(null), 3500);
  };

  const filteredHistoryLogs = useMemo(() => {
    return dispatchHistoryLogs.filter((log) => {
      if (historyStatusFilter !== 'all' && log.status !== historyStatusFilter) return false;
      if (historyOutcomeFilter !== 'all' && log.outcome !== historyOutcomeFilter) return false;
      if (!historySearchQuery.trim()) return true;
      const q = historySearchQuery.trim().toLowerCase();
      return (
        log.respondentId.toLowerCase().includes(q) ||
        log.callbackUrl.toLowerCase().includes(q) ||
        log.routerName.toLowerCase().includes(q) ||
        log.provider.toLowerCase().includes(q) ||
        Boolean(log.error && log.error.toLowerCase().includes(q))
      );
    });
  }, [dispatchHistoryLogs, historyStatusFilter, historyOutcomeFilter, historySearchQuery]);

  const filteredBulkItems = useMemo(() => {
    return bulkItems.filter((item) => {
      if (bulkStatusFilter !== 'all' && item.status !== bulkStatusFilter) return false;
      if (!bulkSearchQuery.trim()) return true;
      const q = bulkSearchQuery.trim().toLowerCase();
      return (
        item.respondentId.toLowerCase().includes(q) ||
        item.callbackUrl.toLowerCase().includes(q) ||
        Boolean(item.error && item.error.toLowerCase().includes(q))
      );
    });
  }, [bulkItems, bulkStatusFilter, bulkSearchQuery]);

  const bulkSummaryStats = useMemo(() => {
    const total = bulkItems.length;
    const verified = bulkItems.filter((it) => it.status === 'verified').length;
    const failed = bulkItems.filter((it) => it.status === 'failed').length;
    const pending = bulkItems.filter((it) => it.status === 'pending' || it.status === 'dispatching').length;
    const latencies = bulkItems
      .map((it) => it.totalLatencyMs)
      .filter((l): l is number => typeof l === 'number' && l > 0);
    const avgLatency =
      latencies.length > 0
        ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
        : 0;
    const rate = total > 0 ? Math.round((verified / total) * 100) : 0;
    return { total, verified, failed, pending, avgLatency, rate };
  }, [bulkItems]);

  // Real single HTTP probe
  const handleCheckEndpoint = async (endpoint: BaulModuleEndpoint) => {
    setCheckingEndpointId(endpoint.id);
    setEndpoints((prev) =>
      prev.map((ep) => (ep.id === endpoint.id ? { ...ep, status: 'checking' } : ep))
    );
    try {
      const res = await fetch('/api/baul/check-endpoint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: endpoint.fullUrl, id: endpoint.id }),
      });
      const data = (await res.json()) as ProbeResultPayload & { success?: boolean };
      setEndpoints((prev) =>
        prev.map((ep) =>
          ep.id === endpoint.id
            ? {
                ...ep,
                latencyMs: data.latencyMs ?? ep.latencyMs,
                lastChecked: data.lastChecked || new Date().toISOString(),
                httpStatus: data.httpStatus ?? 0,
                status: data.status || 'unreachable',
                finalUrl: data.finalUrl,
                error: data.error,
                packetsCount: ep.packetsCount + 1,
              }
            : ep
        )
      );
      setStatusNotice({
        ok: Boolean(data.verified),
        text: data.verified
          ? `${endpoint.name}: HTTP ${data.httpStatus} (${data.latencyMs}ms)`
          : `${endpoint.name}: ${data.error || `HTTP ${data.httpStatus || 'ERR'}`}`,
      });
    } catch (err) {
      setEndpoints((prev) =>
        prev.map((ep) =>
          ep.id === endpoint.id
            ? {
                ...ep,
                status: 'unreachable',
                httpStatus: 0,
                error: err instanceof Error ? err.message : 'Probe request failed',
              }
            : ep
        )
      );
      setStatusNotice({
        ok: false,
        text: `Failed to probe ${endpoint.name}: ${err instanceof Error ? err.message : 'Network error'}`,
      });
    } finally {
      setCheckingEndpointId(null);
      setTimeout(() => setStatusNotice(null), 5000);
    }
  };

  // Real batched HTTP probe across all endpoints
  const handleCheckAllEndpoints = async () => {
    setCheckingAll(true);
    try {
      const res = await fetch('/api/baul/check-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoints }),
      });
      const data = (await res.json()) as {
        results?: ProbeResultPayload[];
        verifiedCount?: number;
        count?: number;
      };
      if (Array.isArray(data.results)) {
        const lookup = new Map<string, ProbeResultPayload>();
        data.results.forEach((r) => {
          if (r.id) lookup.set(r.id, r);
        });
        setEndpoints((prev) =>
          prev.map((ep) => {
            const hit = lookup.get(ep.id);
            if (!hit) return ep;
            return {
              ...ep,
              latencyMs: hit.latencyMs,
              lastChecked: hit.lastChecked,
              httpStatus: hit.httpStatus,
              status: hit.status,
              finalUrl: hit.finalUrl,
              error: hit.error,
              packetsCount: ep.packetsCount + 1,
            };
          })
        );
      }
      const verified = data.verifiedCount ?? 0;
      const total = data.count ?? endpoints.length;
      setStatusNotice({
        ok: verified > 0,
        text: `Probed ${total} endpoints: ${verified} reachable (2xx/3xx), ${total - verified} degraded or unreachable.`,
      });
    } catch (err) {
      setStatusNotice({
        ok: false,
        text: err instanceof Error ? err.message : 'Batch endpoint probe failed.',
      });
    } finally {
      setCheckingAll(false);
      setTimeout(() => setStatusNotice(null), 5000);
    }
  };

  const applyProbeUpdatesToEndpoints = (probes: ProbeResultPayload[]) => {
    if (!Array.isArray(probes) || probes.length === 0) return;
    const lookup = new Map<string, ProbeResultPayload>();
    probes.forEach((r) => {
      if (r.id) lookup.set(r.id, r);
    });
    setEndpoints((prev) =>
      prev.map((ep) => {
        const hit = lookup.get(ep.id);
        if (!hit) return ep;
        return {
          ...ep,
          latencyMs: hit.latencyMs,
          lastChecked: hit.lastChecked,
          httpStatus: hit.httpStatus,
          status: hit.status,
          finalUrl: hit.finalUrl,
          error: hit.error,
        };
      })
    );
  };

  const fetchCronSyncState = async () => {
    try {
      const res = await fetch('/api/cron/baul-sync');
      if (!res.ok) return;
      const data = (await res.json()) as CronSyncStatusState;
      setCronState(data);
      if (Array.isArray(data.latestEndpointStatuses)) {
        applyProbeUpdatesToEndpoints(data.latestEndpointStatuses);
      }
    } catch {
      // Ignore transient poll error
    }
  };

  useEffect(() => {
    void fetchCronSyncState();
    const timer = setInterval(() => void fetchCronSyncState(), 60000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleRunCronSyncNow = async () => {
    setRunningCron(true);
    try {
      const res = await fetch('/api/cron/baul-sync/run', { method: 'POST' });
      const data = (await res.json()) as CronSyncStatusState & { run?: CronSyncRunRecord };
      setCronState(data);
      if (Array.isArray(data.latestEndpointStatuses)) {
        applyProbeUpdatesToEndpoints(data.latestEndpointStatuses);
      }
      if (data.run) {
        setStatusNotice({
          ok: data.run.reachableCount > 0,
          text: scrubWhiteLabel(data.run.summary, isAdmin),
        });
      }
    } catch (err) {
      setStatusNotice({
        ok: false,
        text: err instanceof Error ? err.message : 'Manual cron sync failed.',
      });
    } finally {
      setRunningCron(false);
      setTimeout(() => setStatusNotice(null), 5000);
    }
  };

  const handleToggleCronSchedule = async () => {
    if (!cronState) return;
    setTogglingCron(true);
    try {
      const nextEnabled = !cronState.enabled;
      const res = await fetch('/api/cron/baul-sync/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      if (res.ok) {
        const data = (await res.json()) as CronSyncStatusState;
        setCronState(data);
        setStatusNotice({
          ok: true,
          text: nextEnabled
            ? 'Hourly background survey status cron resumed (0 * * * *).'
            : 'Hourly background survey status cron paused.',
        });
      }
    } finally {
      setTogglingCron(false);
      setTimeout(() => setStatusNotice(null), 4000);
    }
  };

  const handleExportTelemetryCsv = () => {
    const targetList = matchedEndpoints.length > 0 ? matchedEndpoints : endpoints;
    const csv = generateCsvFromProbeTelemetry(targetList, { isAdmin });
    const dateStamp = new Date().toISOString().slice(0, 10);
    triggerCsvDownload(`router-probe-telemetry-${dateStamp}.csv`, csv);
    setStatusNotice({
      ok: true,
      text: `Exported ${targetList.length} live probe telemetry & HTTP status record(s) to CSV.`,
    });
    setTimeout(() => setStatusNotice(null), 4000);
  };

  const handleProbeCustomUrl = async () => {
    const parsed = parseSurveyUrl(customProbeUrl);
    if (!parsed.valid) {
      setCustomInspectError(parsed.error || 'Enter a valid HTTP/HTTPS URL.');
      setCustomInspectResult(null);
      return;
    }
    setProbingCustom(true);
    setCustomInspectError(null);
    setCustomInspectResult(null);
    try {
      const normalized = /^https?:\/\//i.test(customProbeUrl.trim())
        ? customProbeUrl.trim()
        : `https://${customProbeUrl.trim()}`;
      const res = await fetch('/api/routers/inspect-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: normalized }),
      });
      const data = (await res.json()) as InspectUrlResponse;
      if (!res.ok && data.error) {
        setCustomInspectError(data.error);
      } else {
        setCustomInspectResult(data);
      }
    } catch (err) {
      setCustomInspectError(err instanceof Error ? err.message : 'Custom URL probe failed.');
    } finally {
      setProbingCustom(false);
    }
  };

  const connectedSourceByRouterId = useMemo(() => {
    const map = new Map<string, DataSourceDoc>();
    visibleRouters.forEach((r) => {
      const rUrl = r.baseUrl.toLowerCase();
      const rName = r.name.toLowerCase();
      const match = userDataSources.find(
        (s) =>
          (rUrl && s.baseUrl.toLowerCase() === rUrl) ||
          s.name.toLowerCase() === rName
      );
      if (match) map.set(r.id, match);
    });
    return map;
  }, [userDataSources, visibleRouters]);

  const connectedRouterIds = useMemo(() => {
    const connected = new Set(importedIds);
    connectedSourceByRouterId.forEach((_, routerId) => connected.add(routerId));
    return connected;
  }, [importedIds, connectedSourceByRouterId]);

  const buildRouterPayload = (
    router: BaulRouterItem,
    statusOverride: DataSourceStatus = 'active'
  ): ImportSourcePayload => {
    const defParams: Record<string, string> = {};
    router.inputs.forEach((inp) => {
      defParams[inp.param] = inp.example;
    });
    const completeOut = router.outputs.find((o) => o.outcome === 'Complete');
    const termOut = router.outputs.find((o) => o.outcome.includes('Terminate'));
    const quotaOut = router.outputs.find((o) => o.outcome.includes('Quota'));

    return {
      name: scrubWhiteLabel(router.name, isAdmin),
      providerType: mapProviderType(router.provider),
      baseUrl: !isAdmin && router.baseUrl.toLowerCase().includes('baul.app') ? '' : router.baseUrl,
      trackedParams: router.inputs.map((i) => i.param),
      defaultParams: defParams,
      redirectCompleteUrl:
        !isAdmin && completeOut?.urlTemplate.toLowerCase().includes('baul.app')
          ? ''
          : completeOut?.urlTemplate || '',
      redirectTerminateUrl:
        !isAdmin && termOut?.urlTemplate.toLowerCase().includes('baul.app')
          ? ''
          : termOut?.urlTemplate || '',
      redirectQuotafullUrl:
        !isAdmin && quotaOut?.urlTemplate.toLowerCase().includes('baul.app')
          ? ''
          : quotaOut?.urlTemplate || '',
      callbackUrl: '',
      status: statusOverride,
      notes: isAdmin
        ? `Baul.app Module (${router.baulModuleUrl || router.id}): ${router.description}`
        : `Router Preset (${router.provider}): ${scrubWhiteLabel(router.description, false)}`,
    };
  };

  const handleImportRouter = async (router: BaulRouterItem) => {
    if (!canManageSources || connectedRouterIds.has(router.id)) return;
    setImportingId(router.id);
    try {
      await onImportToDatabase(buildRouterPayload(router));
      setImportedIds((prev) => new Set([...prev, router.id]));
      setStatusNotice({
        ok: true,
        text: `Connected "${scrubWhiteLabel(router.name, isAdmin)}" to your Data Sources database.`,
      });
    } finally {
      setImportingId(null);
      setTimeout(() => setStatusNotice(null), 3500);
    }
  };

  const handleBatchImportAll = async () => {
    if (!canManageSources) return;
    const missing = visibleRouters.filter((r) => !connectedRouterIds.has(r.id));
    if (missing.length === 0) {
      setStatusNotice({
        ok: true,
        text: 'All router presets are already connected in your Data Sources.',
      });
      setTimeout(() => setStatusNotice(null), 3500);
      return;
    }

    setBatchImporting(true);
    try {
      const payloads = missing.map((r) => buildRouterPayload(r));
      if (onBatchImportToDatabase) {
        await onBatchImportToDatabase(payloads);
      } else {
        for (const payload of payloads) {
          await onImportToDatabase(payload);
        }
      }
      setImportedIds(new Set(visibleRouters.map((r) => r.id)));
      setStatusNotice({
        ok: true,
        text: `Connected ${missing.length} router modules into your workspace database.`,
      });
    } finally {
      setBatchImporting(false);
      setTimeout(() => setStatusNotice(null), 4000);
    }
  };

  // Match imported provider surveys against user's existing Firestore surveys
  const importedSurveyKeys = useMemo(() => {
    const titles = new Set(userSurveys.map((s) => s.title.trim().toLowerCase()));
    const codes = new Set<string>();
    userSurveys.forEach((s) => {
      const m = s.title.match(/^\[([A-Z0-9_-]+)\]/i);
      if (m) codes.add(m[1].toLowerCase());
    });
    return { titles, codes };
  }, [userSurveys]);

  const isSurveyTemplateImported = (tpl: ProviderSurveyTemplate) =>
    importedSurveyKeys.titles.has(tpl.title.trim().toLowerCase()) ||
    importedSurveyKeys.codes.has(tpl.studyCode.trim().toLowerCase());

  const filteredProviderSurveys = useMemo(() => {
    return PROVIDER_SURVEY_TEMPLATES.filter((tpl) => {
      if (surveyCategoryFilter !== 'all' && tpl.category !== surveyCategoryFilter) {
        return false;
      }
      if (!query) return true;
      const hay = `${tpl.studyCode} ${tpl.provider} ${tpl.title} ${tpl.description} ${tpl.category}`.toLowerCase();
      return hay.includes(query);
    });
  }, [surveyCategoryFilter, query]);

  const unimportedVisibleSurveys = useMemo(
    () => filteredProviderSurveys.filter((t) => !isSurveyTemplateImported(t)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filteredProviderSurveys, importedSurveyKeys]
  );

  const handleImportProviderSurveyBatch = async (templates: ProviderSurveyTemplate[]) => {
    if (!canManageSurveys || !onImportProviderSurveys || templates.length === 0) return;
    setImportingSurveys(true);
    try {
      const res = await onImportProviderSurveys(templates);
      setSelectedSurveyIds(new Set());
      setStatusNotice({
        ok: true,
        text: `Imported ${res.importedSurveysCount} survey(s) & ${res.createdSourcesCount} linked router(s)${
          res.skippedCount > 0 ? ` (${res.skippedCount} already present)` : ''
        }.`,
      });
    } catch (err) {
      setStatusNotice({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to import provider surveys.',
      });
    } finally {
      setImportingSurveys(false);
      setTimeout(() => setStatusNotice(null), 5000);
    }
  };

  const handleImportSingleProviderSurvey = async (tpl: ProviderSurveyTemplate) => {
    if (!canManageSurveys || !onImportProviderSurveys) return;
    setImportingSingleSurveyId(tpl.id);
    try {
      const res = await onImportProviderSurveys([tpl]);
      setStatusNotice({
        ok: res.importedSurveysCount > 0,
        text:
          res.importedSurveysCount > 0
            ? `Imported "${tpl.title}" into your Surveys workspace.`
            : `"${tpl.title}" is already in your Surveys workspace.`,
      });
    } finally {
      setImportingSingleSurveyId(null);
      setTimeout(() => setStatusNotice(null), 4000);
    }
  };

  const handleDiscoverExternalFeed = async () => {
    const parsed = parseSurveyUrl(feedUrl);
    if (!parsed.valid) {
      setFeedDiscoveryError(parsed.error || 'Enter a valid external JSON or router feed URL.');
      setFeedDiscovery(null);
      return;
    }
    setDiscoveringFeed(true);
    setFeedDiscoveryError(null);
    setFeedDiscovery(null);
    try {
      const target = /^https?:\/\//i.test(feedUrl.trim()) ? feedUrl.trim() : `https://${feedUrl.trim()}`;
      const res = await fetch('/api/providers/discover-surveys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: target }),
      });
      const data = (await res.json()) as FeedDiscoveryResponse;
      if (!res.ok && data.error) {
        setFeedDiscoveryError(data.error);
      } else {
        setFeedDiscovery(data);
      }
    } catch (err) {
      setFeedDiscoveryError(err instanceof Error ? err.message : 'External feed discovery failed.');
    } finally {
      setDiscoveringFeed(false);
    }
  };

  const handleImportDiscoveredExternalSurveys = async () => {
    if (!feedDiscovery?.discoveredSurveys.length || !onImportProviderSurveys) return;
    const mapped: ProviderSurveyTemplate[] = feedDiscovery.discoveredSurveys.map((item, idx) => ({
      id: `ext_${idx}_${item.studyCode.replace(/[^a-zA-Z0-9_-]/g, '')}`,
      studyCode: item.studyCode,
      provider: item.provider,
      routerId: 'baul_cpx',
      category: 'Consumer',
      loiMinutes: item.loiMinutes,
      locale: 'GLOBAL',
      title: `[${item.studyCode}] ${item.title}`,
      description: `${item.description} · Entry: ${item.entryUrl}`,
      completionMessage: `Thank you for completing ${item.title}.`,
      themeAccentColor: 'slate',
      themeFont: 'sans',
      questions: [
        {
          id: 'q_ext_qual',
          type: 'multiple_choice',
          label: 'Please confirm your availability to complete this study:',
          required: true,
          allowMultiple: false,
          options: ['Proceed to study questions', 'Prefer different topic'],
        },
        {
          id: 'q_ext_rating',
          type: 'rating',
          label: 'How relevant is this survey topic to your profile?',
          required: true,
          minRating: 1,
          maxRating: 5,
          lowLabel: 'Not relevant',
          highLabel: 'Highly relevant',
        },
        {
          id: 'q_ext_notes',
          type: 'text',
          label: 'Additional comments for this provider wave:',
          required: false,
          multiline: false,
          placeholder: 'Optional feedback...',
        },
      ],
    }));
    await handleImportProviderSurveyBatch(mapped);
  };

  const parsedBatchSnippets = useMemo(() => {
    return batchSnippetText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((raw) => ({ raw, parsed: parseSurveyUrl(raw) }));
  }, [batchSnippetText]);

  const handleBatchSnippetImport = async () => {
    if (!canManageSources) return;
    const valid = parsedBatchSnippets.filter((x) => x.parsed.valid && x.parsed.extracted);
    if (valid.length === 0) return;

    setBatchSnippetImporting(true);
    try {
      const payloads: ImportSourcePayload[] = valid.map(({ raw, parsed }) => {
        const ext = parsed.extracted!;
        const safeUrl = !isAdmin && ext.baseUrl.toLowerCase().includes('baul.app') ? '' : ext.baseUrl;
        return {
          name: scrubWhiteLabel(ext.suggestedName, isAdmin),
          providerType: ext.suggestedProvider,
          baseUrl: safeUrl,
          trackedParams: ext.trackedParams.length > 0 ? ext.trackedParams : ['pid', 'psid', 'sid'],
          defaultParams: ext.defaultParams,
          redirectCompleteUrl:
            !isAdmin && (ext.inferredRedirects.complete || '').toLowerCase().includes('baul.app')
              ? ''
              : ext.inferredRedirects.complete || '',
          redirectTerminateUrl:
            !isAdmin && (ext.inferredRedirects.terminate || '').toLowerCase().includes('baul.app')
              ? ''
              : ext.inferredRedirects.terminate || '',
          redirectQuotafullUrl:
            !isAdmin && (ext.inferredRedirects.quotafull || '').toLowerCase().includes('baul.app')
              ? ''
              : ext.inferredRedirects.quotafull || '',
          callbackUrl: '',
          status: 'active',
          notes: isAdmin
            ? `Batch parsed from: ${raw.slice(0, 120)}`
            : `Batch parsed router module (${ext.suggestedProvider})`,
        };
      });
      if (onBatchImportToDatabase) {
        await onBatchImportToDatabase(payloads);
      } else {
        for (const p of payloads) {
          await onImportToDatabase(p);
        }
      }
      setBatchSnippetText('');
      setStatusNotice({
        ok: true,
        text: `Batch imported ${payloads.length} parsed router URL(s) into Data Sources.`,
      });
    } finally {
      setBatchSnippetImporting(false);
      setTimeout(() => setStatusNotice(null), 4000);
    }
  };

  // Run full 4-step End-to-End Jumper & Redirect Test
  const handleRunE2ETest = async () => {
    if (!canRunE2ETests) return;
    setRunningE2E(true);
    setE2eResult(null);

    const targetSurvey =
      userSurveys.find((s) => s.id === e2eSurveyId) || userSurveys[0] || null;
    const selectedDs =
      e2eSourceMode === 'datasource'
        ? userDataSources.find((d) => d.id === e2eDataSourceId) || userDataSources[0] || null
        : null;
    const selectedCat =
      e2eSourceMode === 'catalog'
        ? visibleRouters.find((r) => r.id === e2eCatalogId) || visibleRouters[0] || null
        : null;

    const paramValues: Record<string, string> = {
      pid: e2ePid.trim() || 'STUDY-9021',
      psid: e2ePsid.trim() || 'e2e_resp_104',
      rid: e2ePsid.trim() || 'e2e_resp_104',
      id: e2ePsid.trim() || 'e2e_resp_104',
      mid: e2eMid.trim() || 'US',
      sid: e2eSid.trim() || 'SUP_A',
    };

    let inboundUrl = '';
    let completeTpl = '';
    let termTpl = '';
    let qfTpl = '';
    let sourceName = 'Direct Link';

    if (e2eSourceMode === 'datasource' && selectedDs) {
      inboundUrl = selectedDs.baseUrl;
      completeTpl = selectedDs.redirectCompleteUrl;
      termTpl = selectedDs.redirectTerminateUrl;
      qfTpl = selectedDs.redirectQuotafullUrl;
      sourceName = selectedDs.name;
    } else if (e2eSourceMode === 'catalog' && selectedCat) {
      inboundUrl = selectedCat.baseUrl;
      completeTpl = selectedCat.outputs.find((o) => o.outcome === 'Complete')?.urlTemplate || '';
      termTpl = selectedCat.outputs.find((o) => o.outcome.includes('Terminate'))?.urlTemplate || '';
      qfTpl = selectedCat.outputs.find((o) => o.outcome.includes('Quota'))?.urlTemplate || '';
      sourceName = scrubWhiteLabel(selectedCat.name, isAdmin);
    } else {
      inboundUrl = e2eCustomUrl.trim();
      const parsed = parseSurveyUrl(inboundUrl);
      completeTpl = parsed.extracted?.inferredRedirects.complete || '';
      termTpl = parsed.extracted?.inferredRedirects.terminate || '';
      qfTpl = parsed.extracted?.inferredRedirects.quotafull || '';
      sourceName = parsed.extracted?.suggestedName || 'Custom URL';
    }

    // Step 1: Live HTTP probe & token extraction on inbound URL
    let inboundProbe: ProbeResultPayload | null = null;
    let discoveredTokens: string[] = [];
    let discoveredExitUrls: string[] = [];
    if (inboundUrl) {
      const parsedInbound = parseSurveyUrl(inboundUrl);
      discoveredTokens = parsedInbound.extracted?.detectedTokens || [];
      try {
        const res = await fetch('/api/routers/inspect-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: inboundUrl }),
        });
        const data = (await res.json()) as InspectUrlResponse;
        if (data.probe) inboundProbe = data.probe;
        if (Array.isArray(data.discoveredBodyTokens)) {
          discoveredTokens = Array.from(new Set([...discoveredTokens, ...data.discoveredBodyTokens]));
        }
        if (Array.isArray(data.discoveredExitUrls)) {
          discoveredExitUrls = data.discoveredExitUrls;
        }
      } catch (err) {
        inboundProbe = {
          url: inboundUrl,
          status: 'unreachable',
          httpStatus: 0,
          latencyMs: 0,
          finalUrl: '',
          redirectChain: [],
          contentType: '',
          lastChecked: new Date().toISOString(),
          verified: false,
          error: err instanceof Error ? err.message : 'Inbound probe failed',
        };
      }
    }

    // Step 2: Build tracked runner link & optionally submit sample test response in Firestore
    const trackedRunnerUrl = targetSurvey
      ? buildTrackedSurveyUrl(targetSurvey.id, selectedDs, {
          pid: paramValues.pid,
          psid: paramValues.psid,
          mid: paramValues.mid,
          sid: paramValues.sid,
        })
      : '';

    let recordedResponseId: string | null = null;
    let recordedError: string | null = null;

    if (e2eRecordResponse && targetSurvey) {
      try {
        const sampleAnswers: Record<string, string | number | string[]> = {};
        targetSurvey.questions.forEach((q) => {
          if (q.type === 'rating') {
            sampleAnswers[q.id] = q.maxRating ?? 5;
          } else if (q.type === 'multiple_choice') {
            const firstOpt = q.options?.[0] || 'Option 1';
            sampleAnswers[q.id] = q.allowMultiple ? [firstOpt] : firstOpt;
          } else {
            sampleAnswers[q.id] = `E2E automated verification response (${e2eOutcome})`;
          }
        });
        const savedResp = await submitSurveyResponse(targetSurvey, {
          answers: sampleAnswers,
          sourceId: selectedDs?.id || selectedCat?.id || 'e2e_test',
          sourceName,
          routerParams: {
            pid: paramValues.pid,
            psid: paramValues.psid,
            mid: paramValues.mid,
            sid: paramValues.sid,
          },
          durationSeconds: 12,
          isSample: true,
        });
        recordedResponseId = savedResp.id;
        await onRefreshWorkspace?.();
      } catch (err) {
        recordedError = err instanceof Error ? err.message : 'Unable to record sample response.';
      }
    }

    // Step 3: Resolve all exit redirect templates & live-probe the selected outcome URL
    const resolvedExitUrls = {
      complete: completeTpl ? resolveOutcomeRedirectUrl(completeTpl, paramValues, 'complete') : '',
      terminate: termTpl ? resolveOutcomeRedirectUrl(termTpl, paramValues, 'terminate') : '',
      quotafull: qfTpl ? resolveOutcomeRedirectUrl(qfTpl, paramValues, 'quotafull') : '',
    };

    const chosenExitUrl = resolvedExitUrls[e2eOutcome];
    let exitProbe: ProbeResultPayload | null = null;
    if (chosenExitUrl) {
      try {
        const res = await fetch('/api/baul/check-endpoint', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: chosenExitUrl }),
        });
        exitProbe = (await res.json()) as ProbeResultPayload;
      } catch (err) {
        exitProbe = {
          url: chosenExitUrl,
          status: 'unreachable',
          httpStatus: 0,
          latencyMs: 0,
          finalUrl: '',
          redirectChain: [],
          contentType: '',
          lastChecked: new Date().toISOString(),
          verified: false,
          error: err instanceof Error ? err.message : 'Exit redirect probe failed',
        };
      }
    }

    // Step 4: Trigger real server-side webhook dispatch
    let webhookDispatch: E2ERunResult['webhookDispatch'] = null;
    try {
      const whRes = await fetch('/api/webhooks/dispatch-survey-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          surveyOwnerId: currentUserId,
          surveyId: targetSurvey?.id || 'e2e_preview',
          surveyTitle: targetSurvey?.title || 'E2E Router Verification',
          responseId: recordedResponseId || 'rsp_e2e_dryrun',
          sourceName,
          routerParams: paramValues,
          durationSeconds: 12,
          completionOutcome: e2eOutcome,
          isTest: true,
        }),
      });
      webhookDispatch = await whRes.json();
    } catch {
      webhookDispatch = {
        dispatchedCount: 0,
        totalAttempted: 0,
        note: 'Webhook dispatch request failed.',
        results: [],
      };
    }

    setE2eResult({
      startedAt: new Date().toISOString(),
      inboundUrl,
      inboundProbe,
      discoveredTokens,
      discoveredExitUrls,
      trackedRunnerUrl,
      recordedResponseId,
      recordedError,
      selectedOutcome: e2eOutcome,
      resolvedExitUrls,
      exitProbe,
      webhookDispatch,
    });
    setRunningE2E(false);
  };

  const hasDbMatches =
    matchedUserDatabase.surveys.length > 0 || matchedUserDatabase.dataSources.length > 0;
  const customParsed = useMemo(() => parseSurveyUrl(customProbeUrl), [customProbeUrl]);
  const e2eEffectiveSurveyId = e2eSurveyId || userSurveys[0]?.id || '';

  return (
    <div className="space-y-8">
      {/* Header Banner */}
      <div className="bg-slate-900 text-white rounded-2xl p-6 sm:p-8 border border-slate-800 space-y-5">
        <div className="max-w-3xl space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-mono text-emerald-400">
            <Zap className="w-3.5 h-3.5 text-emerald-400" />
            <span>
              {isAdmin
                ? 'Baul.app Routers & SIS2 Module Directory (Admin)'
                : 'White-Labeled Router Hub & E2E Redirect Studio'}
            </span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
            {isAdmin
              ? `Universal Jumper Search & ${visibleRouters.length}-Router Telemetry Hub`
              : 'Router Presets, Live HTTP Prober & Provider Survey Importer'}
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            {isAdmin
              ? `Inspect all ${visibleRouters.length} Baul.app SIS2 & external router modules, verify live HTTP status codes and latency, import available provider surveys directly into your database, and run full end-to-end jumper tests.`
              : 'Search your workspace records first, inspect industry router presets, import provider surveys with linked routers, run live HTTP probes, and execute end-to-end verification.'}
          </p>
        </div>

        <div className="relative max-w-2xl">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              isAdmin
                ? 'Search jumper URL, modulo.php, provider (Cint, Spectrum, Qualtrics, BitLabs), token, or survey...'
                : 'Search your surveys, data sources, provider presets (Cint, Spectrum, Qualtrics), or tokens...'
            }
            className="w-full pl-10 pr-4 py-3 bg-slate-800 border border-slate-700 rounded-xl text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-400 text-sm"
          />
        </div>

        {instantFinalCompletionUrl && extractedSearchContext && (
          <div className="bg-emerald-950/40 border border-emerald-500/40 rounded-xl p-4 sm:p-5 space-y-3.5 max-w-4xl">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Smart Final Completion URL Generator ({extractedSearchContext.providerHint})</span>
              </div>
              <span className="text-[10px] font-mono bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded">
                {activeRidCandidate
                  ? `RID mapped from ${activeRidCandidate.param}`
                  : 'Complete Outcome Ready'}
              </span>
            </div>

            {/* Auto-Detected RID Candidate Chips */}
            {extractedSearchContext.candidates.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-slate-400 mr-1">RID Source Token:</span>
                {extractedSearchContext.candidates.map((cand) => {
                  const isActive = activeRidCandidate?.param === cand.param;
                  return (
                    <button
                      key={cand.param}
                      type="button"
                      onClick={() => setSelectedRidParam(cand.param)}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded border font-mono text-[11px] cursor-pointer transition-colors ${
                        isActive
                          ? 'bg-emerald-400 text-slate-900 border-emerald-300 font-semibold'
                          : 'bg-slate-800 text-slate-200 border-slate-700 hover:border-slate-500'
                      }`}
                      title={cand.label}
                    >
                      <span>{cand.param}:</span>
                      <span className="max-w-[140px] truncate">{cand.value}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Module Template & Optional Notch/Callback Token Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Target Completion Template / Module
                </label>
                <select
                  value={completionModuleTarget}
                  onChange={(e) => setCompletionModuleTarget(e.target.value as CompletionModuleTarget)}
                  className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-emerald-400"
                >
                  <option value="auto">Auto-Detect Provider Callback</option>
                  <option value="notch">Notch / Insights.Supply (?token=...&amp;RID=...)</option>
                  <option value="samplicio">Samplicio / Lucid (ClientCallBack.aspx?RIS=10)</option>
                  <option value="dkr">SSI-DKR / Dynata (jrouter/complete?rst=1)</option>
                  <option value="spectrum">PureSpectrum (surveydone?st=21)</option>
                  <option value="cint">Cint Exchange (Survey/Complete)</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Optional Notch / Callback Token or URL
                </label>
                <input
                  type="text"
                  value={customTokenOrCallbackUrl}
                  onChange={(e) => setCustomTokenOrCallbackUrl(e.target.value)}
                  placeholder="Paste status token or https://notch.insights.supply/cb/?token=..."
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-900 border border-slate-700 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                />
              </div>
            </div>

            <div className="bg-slate-900 border border-emerald-500/30 rounded-lg p-3 font-mono text-xs text-emerald-200 break-all select-all">
              {instantFinalCompletionUrl}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  handleCopyWithFeedback(
                    instantFinalCompletionUrl,
                    'Final completion URL copied to clipboard!'
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-900 bg-emerald-400 hover:bg-emerald-300 rounded-lg transition-colors cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Final URL</span>
              </button>

              {/* Macro Replacement Dropdown */}
              <div className="relative" data-macro-dropdown="true">
                <button
                  type="button"
                  onClick={() =>
                    setOpenMacroDropdownKey(
                      openMacroDropdownKey === 'instant_url' ? null : 'instant_url'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-200 bg-slate-800 hover:bg-slate-700 border border-emerald-500/40 rounded-lg transition-colors cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy w/ Macro</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
                {openMacroDropdownKey === 'instant_url' && (
                  <div className="absolute left-0 mt-1.5 w-80 bg-white text-slate-900 border border-slate-200 rounded-xl shadow-xl p-2 z-40 space-y-1">
                    <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center justify-between">
                      <span>Copy Final URL w/ Macro</span>
                      <button
                        type="button"
                        onClick={() => setOpenMacroDropdownKey(null)}
                        className="text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        Close
                      </button>
                    </div>
                    {extractedSearchContext.candidates.map((cand) => {
                      const applied = applyRespondentMacroToUrl(
                        instantFinalCompletionUrl,
                        cand.value
                      );
                      return (
                        <button
                          key={`cand_${cand.param}`}
                          type="button"
                          onClick={() => {
                            handleCopyWithFeedback(
                              applied,
                              `Copied final URL with ${cand.param} (${cand.value})`
                            );
                            setOpenMacroDropdownKey(null);
                          }}
                          className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-emerald-50 flex items-center justify-between gap-2 text-xs cursor-pointer"
                        >
                          <span className="font-semibold text-emerald-800">
                            Extracted {cand.param}
                          </span>
                          <code className="font-mono text-[11px] text-emerald-900 bg-emerald-100 px-1.5 py-0.5 rounded max-w-[140px] truncate">
                            {cand.value}
                          </code>
                        </button>
                      );
                    })}
                    {RESPONDENT_MACRO_PRESETS.map((preset) => {
                      const applied = applyRespondentMacroToUrl(
                        instantFinalCompletionUrl,
                        preset.macro
                      );
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            handleCopyWithFeedback(
                              applied,
                              `Copied final URL with ${preset.macro}`
                            );
                            setOpenMacroDropdownKey(null);
                          }}
                          className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-100 flex items-center justify-between gap-2 text-xs cursor-pointer"
                        >
                          <div>
                            <div className="font-medium text-slate-800">{preset.label}</div>
                            <div className="text-[10px] text-slate-500">{preset.description}</div>
                          </div>
                          <code className="font-mono text-[11px] text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded shrink-0">
                            {preset.macro}
                          </code>
                        </button>
                      );
                    })}
                    <div className="pt-1.5 mt-1 border-t border-slate-100 flex items-center gap-1.5 px-1">
                      <input
                        type="text"
                        value={customMacroInput}
                        onChange={(e) => setCustomMacroInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && customMacroInput.trim()) {
                            e.preventDefault();
                            handleCopyWithFeedback(
                              applyRespondentMacroToUrl(
                                instantFinalCompletionUrl,
                                customMacroInput.trim()
                              ),
                              `Copied final URL with custom ID: ${customMacroInput.trim()}`
                            );
                            setOpenMacroDropdownKey(null);
                          }
                        }}
                        placeholder="Custom RID or {macro}..."
                        className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!customMacroInput.trim()) return;
                          handleCopyWithFeedback(
                            applyRespondentMacroToUrl(
                              instantFinalCompletionUrl,
                              customMacroInput.trim()
                            ),
                            `Copied final URL with custom ID: ${customMacroInput.trim()}`
                          );
                          setOpenMacroDropdownKey(null);
                        }}
                        className="px-2.5 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 cursor-pointer shrink-0"
                      >
                        Copy
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Dual-Mode One-Click Test Dispatch */}
              <div className="inline-flex items-center rounded-lg border border-indigo-400/40 bg-indigo-950/60 overflow-hidden">
                <select
                  value={dispatchMode}
                  onChange={(e) =>
                    setDispatchMode(
                      e.target.value as 'both' | 'live_probe' | 'simulated_payload'
                    )
                  }
                  aria-label="Test dispatch verification mode"
                  className="bg-transparent text-[11px] font-mono text-indigo-200 px-2 py-2 border-r border-indigo-400/30 focus:outline-none cursor-pointer"
                >
                  <option value="both" className="bg-slate-900">Probe + JSON</option>
                  <option value="live_probe" className="bg-slate-900">Live Probe Only</option>
                  <option value="simulated_payload" className="bg-slate-900">JSON Payload Only</option>
                </select>
                <button
                  type="button"
                  disabled={dispatchResults['instant_url']?.loading}
                  onClick={() =>
                    void handleTestCallbackDispatch('instant_url', instantFinalCompletionUrl, {
                      routerName: extractedSearchContext.providerHint,
                      provider: extractedSearchContext.hostname,
                      respondentId: activeRidCandidate?.value,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 cursor-pointer transition-colors"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {dispatchResults['instant_url']?.loading ? 'Testing...' : 'Test Dispatch'}
                  </span>
                </button>
              </div>

              <a
                href={instantFinalCompletionUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors"
              >
                <span>Open in Browser</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            {/* Inline Test Dispatch Payload & Live Probe Verification Inspector */}
            {dispatchResults['instant_url'] && !dispatchResults['instant_url'].loading && (
              <div className="bg-slate-950/90 border border-indigo-500/40 rounded-lg p-3.5 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded font-mono text-[11px] font-semibold ${
                        dispatchResults['instant_url'].verified
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {dispatchResults['instant_url'].verified ? 'VERIFIED' : 'CHECK RESPONSE'}
                    </span>
                    {dispatchResults['instant_url'].probe && (
                      <span className="font-mono text-[11px] text-slate-300">
                        Live Probe: HTTP {dispatchResults['instant_url'].probe.httpStatus || 'ERR'} ·{' '}
                        {dispatchResults['instant_url'].probe.latencyMs}ms
                      </span>
                    )}
                    {dispatchResults['instant_url'].dispatch && (
                      <span className="font-mono text-[11px] text-indigo-300">
                        JSON POST: HTTP {dispatchResults['instant_url'].dispatch.httpStatus || 'ERR'} ·{' '}
                        {dispatchResults['instant_url'].dispatch.latencyMs}ms
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setDispatchResults((prev) => {
                        const next = { ...prev };
                        delete next['instant_url'];
                        return next;
                      })
                    }
                    className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>

                {dispatchResults['instant_url'].error && (
                  <p className="font-mono text-[11px] text-amber-300">
                    {dispatchResults['instant_url'].error}
                  </p>
                )}

                {dispatchResults['instant_url'].parameterAudit && (
                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-300">
                    <span>
                      RID: <strong className="text-emerald-300">{dispatchResults['instant_url'].parameterAudit.detectedRid}</strong>
                    </span>
                    <span>
                      Outcome: <strong className="text-emerald-300">{dispatchResults['instant_url'].parameterAudit.detectedOutcomeCode}</strong>
                    </span>
                    {dispatchResults['instant_url'].parameterAudit.detectedToken && (
                      <span>
                        Token: <strong className="text-indigo-300">{dispatchResults['instant_url'].parameterAudit.detectedToken}</strong>
                      </span>
                    )}
                  </div>
                )}

                {dispatchResults['instant_url'].sentPayload && (
                  <pre className="bg-slate-900 border border-slate-800 rounded p-2 text-[10px] font-mono text-emerald-200 overflow-x-auto max-h-36">
                    {JSON.stringify(dispatchResults['instant_url'].sentPayload, null, 2)}
                  </pre>
                )}

                {dispatchResults['instant_url'].dispatch?.responseSnippet && (
                  <div className="text-[11px] font-mono text-slate-300 break-all">
                    Upstream Response: {dispatchResults['instant_url'].dispatch.responseSnippet}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {statusNotice && (
          <div
            role="status"
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border ${
              statusNotice.ok
                ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200'
                : 'bg-amber-500/20 border-amber-500/40 text-amber-200'
            }`}
          >
            {statusNotice.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            )}
            <span>{statusNotice.text}</span>
          </div>
        )}
      </div>

      {/* View Filter Switcher & Batch Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setActiveTab('all')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            All Results
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('surveys')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'surveys' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Download className="w-3.5 h-3.5 text-blue-600" />
            <span>Provider Surveys ({PROVIDER_SURVEY_TEMPLATES.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('endpoints')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'endpoints' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Activity className="w-3.5 h-3.5 text-emerald-600" />
            <span>{isAdmin ? `SIS2 Connections (${endpoints.length})` : `Live Probes (${endpoints.length})`}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('routers')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'routers' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {isAdmin ? `Routers (${visibleRouters.length})` : `Router Presets (${visibleRouters.length})`}
          </button>
          {canRunE2ETests && (
            <button
              type="button"
              onClick={() => setActiveTab('e2e')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'e2e' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Play className="w-3.5 h-3.5 text-slate-700" />
              <span>E2E Test Runner</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('sandbox')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'sandbox' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Play className="w-3.5 h-3.5 text-emerald-600" />
            <span>Simulation Sandbox</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('analytics')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'analytics' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5 text-slate-700" />
            <span>Latency &amp; Error Analytics</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('generator')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'generator' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Jumper Builder
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('tokens')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'tokens' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Tokens ({BAUL_TOKENS_LIBRARY.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('tips')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'tips' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Tips ({BAUL_JUMPER_TIPS.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <RouterDropdownSelect
            routers={visibleRouters}
            selectedRouterId={selectedRouter.id}
            isAdmin={isAdmin}
            onSelectRouter={(router) => handleHubModuleSelect(router)}
            buttonLabel="Select the router"
            align="left"
          />

          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-md text-slate-700 text-xs"
            aria-label="Filter router category"
          >
            <option value="all">All Categories</option>
            <option value="Marketplace">Marketplace</option>
            <option value="Exchange">Exchange</option>
            <option value="Panel Network">Panel Network</option>
            <option value="Survey Platform">Survey Platform</option>
            <option value="API Router">API Router</option>
            {isAdmin && <option value="Core Hub">Core Hub & Internal</option>}
          </select>

          <button
            type="button"
            disabled={checkingAll}
            onClick={handleCheckAllEndpoints}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-600 ${checkingAll ? 'animate-spin' : ''}`} />
            <span>{checkingAll ? `Probing ${endpoints.length}...` : `Probe All (${endpoints.length})`}</span>
          </button>

          <button
            type="button"
            onClick={handleExportTelemetryCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
            <span>Export Telemetry CSV</span>
          </button>

          {canManageSources && (
            <button
              type="button"
              disabled={batchImporting}
              onClick={handleBatchImportAll}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{batchImporting ? 'Connecting...' : 'Connect All to DB'}</span>
            </button>
          )}
        </div>
      </div>

      {/* SECTION 0: PROVIDER SURVEYS CATALOG & EXTERNAL FEED IMPORTER */}
      {activeTab === 'surveys' && (
        <div className="space-y-6">
          {/* Import Toolbar */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Available Surveys from Listed Providers ({PROVIDER_SURVEY_TEMPLATES.length})
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Import ready-to-launch surveys mapped across Cint, Lucid, PureSpectrum, Dynata, Toluna, Qualtrics, BitLabs, TheoremReach, Pollfish, Ipsos, Kantar, InnovateMR, and more. Missing Data Source modules are auto-created and linked in one batch.
                </p>
              </div>

              {canManageSurveys && onImportProviderSurveys && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedSurveyIds.size === unimportedVisibleSurveys.length) {
                        setSelectedSurveyIds(new Set());
                      } else {
                        setSelectedSurveyIds(new Set(unimportedVisibleSurveys.map((t) => t.id)));
                      }
                    }}
                    disabled={unimportedVisibleSurveys.length === 0}
                    className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    {selectedSurveyIds.size > 0 && selectedSurveyIds.size === unimportedVisibleSurveys.length
                      ? 'Clear Selection'
                      : `Select Unimported (${unimportedVisibleSurveys.length})`}
                  </button>

                  {selectedSurveyIds.size > 0 && (
                    <button
                      type="button"
                      disabled={importingSurveys}
                      onClick={() =>
                        handleImportProviderSurveyBatch(
                          PROVIDER_SURVEY_TEMPLATES.filter((t) => selectedSurveyIds.has(t.id))
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      <FileCheck2 className="w-3.5 h-3.5" />
                      <span>
                        {importingSurveys
                          ? 'Importing...'
                          : `Import Selected (${selectedSurveyIds.size})`}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={importingSurveys || unimportedVisibleSurveys.length === 0}
                    onClick={() => handleImportProviderSurveyBatch(unimportedVisibleSurveys)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {importingSurveys
                        ? 'Importing All...'
                        : unimportedVisibleSurveys.length === 0
                        ? 'All Visible Imported'
                        : `Import All Available (${unimportedVisibleSurveys.length})`}
                    </span>
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  'all',
                  'Consumer',
                  'B2B',
                  'Technology',
                  'Retail & Media',
                  'Healthcare & Finance',
                  'Mobile & Gaming',
                ].map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSurveyCategoryFilter(cat)}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      surveyCategoryFilter === cat
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {cat === 'all' ? 'All Verticals' : cat}
                  </button>
                ))}
              </div>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {PROVIDER_SURVEY_TEMPLATES.length - unimportedVisibleSurveys.length > 0
                  ? `${filteredProviderSurveys.length - unimportedVisibleSurveys.length} of ${filteredProviderSurveys.length} already in DB`
                  : `${filteredProviderSurveys.length} studies ready`}
              </span>
            </div>
          </div>

          {/* External Live Survey Feed Discovery */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Live External Provider Survey Feed Discovery
                </h3>
                <p className="text-xs text-slate-500">
                  Supply an external JSON survey feed or router URL to probe live availability and parse available studies or links.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFeedUrl('https://www.cpx-research.com/');
                  setFeedDiscovery(null);
                  setFeedDiscoveryError(null);
                }}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap cursor-pointer"
              >
                Reset URL
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={feedUrl}
                onChange={(e) => setFeedUrl(e.target.value)}
                placeholder="https://api.provider.com/v1/surveys.json"
                className="flex-1 px-3 py-2 font-mono text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                disabled={discoveringFeed}
                onClick={handleDiscoverExternalFeed}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${discoveringFeed ? 'animate-spin' : ''}`} />
                <span>{discoveringFeed ? 'Inspecting Feed...' : 'Discover Live Surveys'}</span>
              </button>
            </div>

            {feedDiscoveryError && (
              <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg px-3.5 py-2.5 font-mono">
                {feedDiscoveryError}
              </div>
            )}

            {feedDiscovery && (
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                  <span className="font-semibold text-slate-900">
                    HTTP {feedDiscovery.probe?.httpStatus || 'ERR'} ·{' '}
                    {(feedDiscovery.probe?.status || 'checked').toUpperCase()} ({feedDiscovery.probe?.latencyMs ?? 0}ms)
                  </span>
                  {feedDiscovery.discoveredSurveys.length > 0 && canManageSurveys && (
                    <button
                      type="button"
                      disabled={importingSurveys}
                      onClick={handleImportDiscoveredExternalSurveys}
                      className="inline-flex items-center gap-1 px-3 py-1 font-sans text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Import {feedDiscovery.discoveredSurveys.length} Discovered Survey(s)</span>
                    </button>
                  )}
                </div>
                {feedDiscovery.note && <p className="text-slate-700">{feedDiscovery.note}</p>}
                {feedDiscovery.discoveredLinks.length > 0 && (
                  <div className="space-y-1">
                    <span className="font-semibold text-slate-700 block">Discovered Endpoint Links:</span>
                    {feedDiscovery.discoveredLinks.slice(0, 6).map((lnk, idx) => (
                      <p key={idx} className="font-mono text-[11px] text-slate-600 truncate">
                        {lnk}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Provider Survey Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredProviderSurveys.map((tpl) => {
              const alreadyImported = isSurveyTemplateImported(tpl);
              const isSelected = selectedSurveyIds.has(tpl.id);
              const isImportingOne = importingSingleSurveyId === tpl.id;
              return (
                <div
                  key={tpl.id}
                  className={`bg-white border rounded-xl p-5 flex flex-col justify-between gap-4 transition-colors ${
                    isSelected ? 'border-slate-900 ring-1 ring-slate-900/15' : 'border-slate-200'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-slate-500">
                        {tpl.provider} · {tpl.locale} · ~{tpl.loiMinutes}m
                      </span>
                      {!alreadyImported && canManageSurveys && (
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={(e) => {
                            setSelectedSurveyIds((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(tpl.id);
                              else next.delete(tpl.id);
                              return next;
                            });
                          }}
                          className="w-4 h-4 rounded border-slate-300 text-slate-900 cursor-pointer"
                          aria-label={`Select ${tpl.title}`}
                        />
                      )}
                    </div>

                    <h3 className="font-display text-base font-bold text-slate-900 leading-snug">
                      {tpl.title}
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">
                      {tpl.description}
                    </p>
                  </div>

                  <div className="space-y-3 pt-2 border-t border-slate-100">
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 tabular-nums">
                      <span>{tpl.category}</span>
                      <span>{tpl.questions.length} questions</span>
                    </div>

                    {alreadyImported ? (
                      <div className="flex items-center justify-between text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                        <span className="inline-flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Imported to Workspace</span>
                        </span>
                        <span className="font-mono text-[11px]">{tpl.studyCode}</span>
                      </div>
                    ) : (
                      canManageSurveys &&
                      onImportProviderSurveys && (
                        <button
                          type="button"
                          disabled={isImportingOne || importingSurveys}
                          onClick={() => handleImportSingleProviderSurvey(tpl)}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{isImportingOne ? 'Importing...' : 'Import Survey + Router'}</span>
                        </button>
                      )
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SECTION 1: USER'S APP DATABASE MATCHES (RANKED FIRST ON TOP) */}
      {(activeTab === 'all' || activeTab === 'routers') && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <Database className="w-4 h-4 text-blue-700" />
              <span>Your Workspace Database (Prioritized First)</span>
              <span className="text-slate-400">·</span>
              <span className="font-mono text-slate-500 tabular-nums">
                {matchedUserDatabase.surveys.length + matchedUserDatabase.dataSources.length} records
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {matchedUserDatabase.dataSources.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const allSelected = matchedUserDatabase.dataSources.every((d) =>
                      selectedDbSourceIds.has(d.id)
                    );
                    if (allSelected) {
                      setSelectedDbSourceIds(new Set());
                    } else {
                      setSelectedDbSourceIds(
                        new Set(matchedUserDatabase.dataSources.map((d) => d.id))
                      );
                    }
                    setDbBulkDeleteConfirm(false);
                  }}
                  className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                >
                  {matchedUserDatabase.dataSources.every((d) => selectedDbSourceIds.has(d.id))
                    ? `Deselect Sources (${matchedUserDatabase.dataSources.length})`
                    : `Select Sources (${matchedUserDatabase.dataSources.length})`}
                </button>
              )}
              {matchedUserDatabase.surveys.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const allSelected = matchedUserDatabase.surveys.every((s) =>
                      selectedDbSurveyIds.has(s.id)
                    );
                    if (allSelected) {
                      setSelectedDbSurveyIds(new Set());
                    } else {
                      setSelectedDbSurveyIds(
                        new Set(matchedUserDatabase.surveys.map((s) => s.id))
                      );
                    }
                    setDbBulkDeleteConfirm(false);
                  }}
                  className="text-xs font-medium text-slate-700 hover:underline cursor-pointer"
                >
                  {matchedUserDatabase.surveys.every((s) => selectedDbSurveyIds.has(s.id))
                    ? `Deselect Surveys (${matchedUserDatabase.surveys.length})`
                    : `Select Surveys (${matchedUserDatabase.surveys.length})`}
                </button>
              )}
              {query && (
                <span className="text-xs text-slate-500">
                  Query: <code className="bg-slate-100 px-1.5 py-0.5 rounded font-mono text-slate-800">{query}</code>
                </span>
              )}
            </div>
          </div>

          {!hasDbMatches ? (
            <div className="bg-white border border-slate-200 border-dashed rounded-xl p-5 text-center text-xs text-slate-500">
              No matching records in your database for &ldquo;{searchQuery}&rdquo;. Connect any preset below into your workspace Data Sources.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {matchedUserDatabase.dataSources.map((ds) => {
                const dsCompleteUrl = scrubWhiteLabel(
                  ds.redirectCompleteUrl || ds.callbackUrl || ds.baseUrl,
                  isAdmin
                );
                const dsFinalUrl = activeRidCandidate?.value
                  ? applyRespondentMacroToUrl(dsCompleteUrl, activeRidCandidate.value)
                  : dsCompleteUrl;
                const dsKey = `ds_${ds.id}`;
                const disp = dispatchResults[dsKey];
                const isMacroOpen = openMacroDropdownKey === dsKey;
                const isDbChecked = selectedDbSourceIds.has(ds.id);
                return (
                  <div
                    key={ds.id}
                    className={`bg-white border rounded-xl p-5 space-y-3 transition-colors ${
                      isDbChecked
                        ? 'border-indigo-500 ring-1 ring-indigo-500/20'
                        : ds.status === 'maintenance'
                        ? 'border-amber-300'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={isDbChecked}
                          onChange={(e) => {
                            setSelectedDbSourceIds((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(ds.id);
                              else next.delete(ds.id);
                              return next;
                            });
                            setDbBulkDeleteConfirm(false);
                          }}
                          aria-label={`Select data source ${ds.name}`}
                          className="mt-1 rounded border-slate-300 text-slate-900 cursor-pointer shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold text-blue-700 uppercase tracking-wider mb-0.5">
                            Your Data Source · {ds.providerType}
                          </p>
                          <h3 className="font-display text-base font-bold text-slate-900 truncate">
                            {ds.name}
                          </h3>
                          <p className="text-xs text-slate-500 font-mono truncate mt-0.5">
                            {ds.trackedParams.join(' · ') || 'pid · psid · mid · sid'}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold capitalize rounded border shrink-0 ${
                          ds.status === 'active'
                            ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                            : ds.status === 'maintenance'
                            ? 'text-amber-900 bg-amber-50 border-amber-300'
                            : 'text-slate-700 bg-slate-100 border-slate-200'
                        }`}
                      >
                        {ds.status === 'maintenance' && <Wrench className="w-3 h-3" />}
                        <span>{ds.status}</span>
                      </span>
                    </div>

                    {/* Generated Final Completion URL with Macro Dropdown & Simulated Test Dispatch */}
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          Generated Final Completion URL
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyWithFeedback(ds.baseUrl, 'Base URL copied!')}
                          className="text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                        >
                          Copy Base URL
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <code className="font-mono text-[11px] text-slate-800 break-all flex-1 min-w-0 select-all">
                          {dsFinalUrl || 'Direct router endpoint'}
                        </code>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <div className="relative" data-macro-dropdown="true">
                            <button
                              type="button"
                              onClick={() =>
                                setOpenMacroDropdownKey(isMacroOpen ? null : dsKey)
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
                              title="Copy final completion URL with custom respondent ID macro"
                            >
                              <Copy className="w-3 h-3" />
                              <span>Copy w/ Macro</span>
                              <ChevronDown className="w-3 h-3" />
                            </button>
                            {isMacroOpen && (
                              <div className="absolute right-0 mt-1 w-72 bg-white border border-slate-200 rounded-xl shadow-xl p-1.5 z-40 space-y-1">
                                <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center justify-between">
                                  <span>Copy Final URL w/ Macro</span>
                                  <button
                                    type="button"
                                    onClick={() => setOpenMacroDropdownKey(null)}
                                    className="text-slate-400 hover:text-slate-700 cursor-pointer"
                                  >
                                    Close
                                  </button>
                                </div>
                                {activeRidCandidate && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      handleCopyWithFeedback(
                                        applyRespondentMacroToUrl(dsCompleteUrl, activeRidCandidate.value),
                                        `Copied ${ds.name} URL with ${activeRidCandidate.param}`
                                      );
                                      setOpenMacroDropdownKey(null);
                                    }}
                                    className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-emerald-50 flex items-center justify-between gap-2 text-xs cursor-pointer"
                                  >
                                    <span className="font-semibold text-emerald-800">
                                      Extracted {activeRidCandidate.param}
                                    </span>
                                    <code className="font-mono text-[10px] text-emerald-900 bg-emerald-100 px-1.5 py-0.5 rounded max-w-[120px] truncate">
                                      {activeRidCandidate.value}
                                    </code>
                                  </button>
                                )}
                                {RESPONDENT_MACRO_PRESETS.map((preset) => (
                                  <button
                                    key={preset.id}
                                    type="button"
                                    onClick={() => {
                                      handleCopyWithFeedback(
                                        applyRespondentMacroToUrl(dsCompleteUrl, preset.macro),
                                        `Copied ${ds.name} URL with ${preset.macro}`
                                      );
                                      setOpenMacroDropdownKey(null);
                                    }}
                                    className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-slate-100 flex items-center justify-between gap-2 text-xs cursor-pointer"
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
                                    value={customMacroInput}
                                    onChange={(e) => setCustomMacroInput(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' && customMacroInput.trim()) {
                                        e.preventDefault();
                                        handleCopyWithFeedback(
                                          applyRespondentMacroToUrl(dsCompleteUrl, customMacroInput.trim()),
                                          `Copied ${ds.name} URL with custom ID`
                                        );
                                        setOpenMacroDropdownKey(null);
                                      }
                                    }}
                                    placeholder="Custom ID or {macro}..."
                                    className="flex-1 min-w-0 px-2 py-1 text-[11px] font-mono border border-slate-200 rounded bg-slate-50 focus:bg-white focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (!customMacroInput.trim()) return;
                                      handleCopyWithFeedback(
                                        applyRespondentMacroToUrl(dsCompleteUrl, customMacroInput.trim()),
                                        `Copied ${ds.name} URL with custom ID`
                                      );
                                      setOpenMacroDropdownKey(null);
                                    }}
                                    className="px-2 py-1 text-[11px] font-semibold bg-slate-900 text-white rounded cursor-pointer"
                                  >
                                    Copy
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>

                          {/^https?:\/\//i.test(dsFinalUrl) && (
                            <button
                              type="button"
                              disabled={disp?.loading}
                              onClick={() =>
                                void handleTestCallbackDispatch(dsKey, dsFinalUrl, {
                                  routerName: ds.name,
                                  provider: ds.providerType,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg cursor-pointer disabled:opacity-50"
                              title="One-click simulated callback dispatch & HTTP payload check"
                            >
                              <Send className="w-3 h-3" />
                              <span>{disp?.loading ? 'Testing...' : 'Test Dispatch'}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {disp && !disp.loading && disp.expanded && (
                      <div className="bg-slate-900 text-slate-100 rounded-lg p-3 text-[11px] font-mono space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                disp.verified
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-amber-500/20 text-amber-300'
                              }`}
                            >
                              {disp.verified ? 'VERIFIED' : 'CHECK'}
                            </span>
                            {disp.probe && (
                              <span className="text-[10px] text-slate-300">
                                Probe HTTP {disp.probe.httpStatus || 'ERR'} ({disp.probe.latencyMs}ms)
                              </span>
                            )}
                            {disp.dispatch && (
                              <span className="text-[10px] text-indigo-300">
                                POST HTTP {disp.dispatch.httpStatus || 'ERR'} ({disp.dispatch.latencyMs}ms)
                              </span>
                            )}
                            {disp.parameterAudit && (
                              <span className="text-[10px] text-emerald-300">
                                RID={disp.parameterAudit.detectedRid} · Status={disp.parameterAudit.detectedOutcomeCode}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setDispatchResults((prev) => ({
                                ...prev,
                                [dsKey]: { ...prev[dsKey], expanded: false },
                              }))
                            }
                            className="text-slate-400 hover:text-white cursor-pointer"
                          >
                            Hide
                          </button>
                        </div>
                        {disp.error && <p className="text-[10px] text-amber-300">{disp.error}</p>}
                        {disp.sentPayload && (
                          <pre className="bg-slate-950 border border-slate-800 rounded p-2 text-[10px] text-emerald-200 overflow-x-auto max-h-28">
                            {JSON.stringify(disp.sentPayload, null, 2)}
                          </pre>
                        )}
                        {disp.dispatch?.responseSnippet && (
                          <div className="text-[10px] text-slate-300 truncate">
                            Upstream: {disp.dispatch.responseSnippet}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {matchedUserDatabase.surveys.map((survey) => {
                const linkedSource = survey.defaultSourceId
                  ? userDataSources.find((d) => d.id === survey.defaultSourceId)
                  : undefined;
                const externalCtx = survey.externalUrl
                  ? extractCallbackContext(survey.externalUrl)
                  : null;
                const rawSurveyCompleteUrl = scrubWhiteLabel(
                  linkedSource?.redirectCompleteUrl ||
                    linkedSource?.callbackUrl ||
                    survey.redirectUrl ||
                    (externalCtx ? buildFinalCompletionUrl({ context: externalCtx }) : '') ||
                    '',
                  isAdmin
                );
                const resolvedSurveyCompleteUrl =
                  rawSurveyCompleteUrl && activeRidCandidate?.value
                    ? applyRespondentMacroToUrl(rawSurveyCompleteUrl, activeRidCandidate.value)
                    : rawSurveyCompleteUrl;
                const svKey = `sv_${survey.id}`;
                const disp = dispatchResults[svKey];
                const isMacroOpen = openMacroDropdownKey === svKey;
                const isSvChecked = selectedDbSurveyIds.has(survey.id);

                return (
                  <div
                    key={survey.id}
                    className={`bg-white border rounded-xl p-5 space-y-3 transition-colors ${
                      isSvChecked
                        ? 'border-indigo-500 ring-1 ring-indigo-500/20'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={isSvChecked}
                          onChange={(e) => {
                            setSelectedDbSurveyIds((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(survey.id);
                              else next.delete(survey.id);
                              return next;
                            });
                            setDbBulkDeleteConfirm(false);
                          }}
                          aria-label={`Select survey ${survey.title}`}
                          className="mt-1 rounded border-slate-300 text-slate-900 cursor-pointer shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-0.5">
                            Your Survey{linkedSource ? ` · ${linkedSource.providerType}` : ''}
                          </p>
                          <h3 className="font-display text-base font-bold text-slate-900 truncate">
                            {survey.title}
                          </h3>
                          <p className="text-xs text-slate-500 truncate mt-0.5">
                            {survey.description || 'Custom survey study'}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`text-xs font-semibold capitalize shrink-0 ${
                          survey.status === 'published' ? 'text-emerald-700' : 'text-slate-600'
                        }`}
                      >
                        {survey.status}
                      </span>
                    </div>

                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 flex items-center justify-between text-xs font-mono tabular-nums">
                      <span className="text-slate-600">{survey.questions.length} questions</span>
                      <span className="font-bold text-slate-900">{survey.responseCount ?? 0} responses</span>
                    </div>

                    {resolvedSurveyCompleteUrl && (
                      <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 space-y-2">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 block">
                          Generated Final Completion URL
                        </span>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <code className="font-mono text-[11px] text-slate-800 break-all flex-1 min-w-0 select-all">
                            {resolvedSurveyCompleteUrl}
                          </code>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <div className="relative" data-macro-dropdown="true">
                              <button
                                type="button"
                                onClick={() =>
                                  setOpenMacroDropdownKey(isMacroOpen ? null : svKey)
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-800 bg-white border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                              >
                                <Copy className="w-3 h-3" />
                                <span>Copy w/ Macro</span>
                                <ChevronDown className="w-3 h-3" />
                              </button>
                              {isMacroOpen && (
                                <div className="absolute right-0 mt-1 w-72 bg-white border border-slate-200 rounded-xl shadow-xl p-1.5 z-40 space-y-1">
                                  <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                    Copy Final URL w/ Macro
                                  </div>
                                  {RESPONDENT_MACRO_PRESETS.map((preset) => (
                                    <button
                                      key={preset.id}
                                      type="button"
                                      onClick={() => {
                                        handleCopyWithFeedback(
                                          applyRespondentMacroToUrl(rawSurveyCompleteUrl, preset.macro),
                                          `Copied ${survey.title} completion URL with ${preset.macro}`
                                        );
                                        setOpenMacroDropdownKey(null);
                                      }}
                                      className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-slate-100 flex items-center justify-between gap-2 text-[11px] cursor-pointer"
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
                                      value={customMacroInput}
                                      onChange={(e) => setCustomMacroInput(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter' && customMacroInput.trim()) {
                                          e.preventDefault();
                                          handleCopyWithFeedback(
                                            applyRespondentMacroToUrl(
                                              rawSurveyCompleteUrl,
                                              customMacroInput.trim()
                                            ),
                                            `Copied ${survey.title} URL with custom ID`
                                          );
                                          setOpenMacroDropdownKey(null);
                                        }
                                      }}
                                      placeholder="Custom ID or {macro}..."
                                      className="flex-1 min-w-0 px-2 py-1 text-[11px] font-mono border border-slate-200 rounded bg-slate-50"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (!customMacroInput.trim()) return;
                                        handleCopyWithFeedback(
                                          applyRespondentMacroToUrl(
                                            rawSurveyCompleteUrl,
                                            customMacroInput.trim()
                                          ),
                                          `Copied ${survey.title} URL with custom ID`
                                        );
                                        setOpenMacroDropdownKey(null);
                                      }}
                                      className="px-2 py-1 text-[11px] font-semibold bg-slate-900 text-white rounded cursor-pointer"
                                    >
                                      Copy
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>

                            {/^https?:\/\//i.test(resolvedSurveyCompleteUrl) && (
                              <button
                                type="button"
                                disabled={disp?.loading}
                                onClick={() =>
                                  void handleTestCallbackDispatch(svKey, resolvedSurveyCompleteUrl, {
                                    routerName: survey.title,
                                    provider: linkedSource?.providerType || 'Survey Study',
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-md cursor-pointer disabled:opacity-50"
                              >
                                <Send className="w-3 h-3" />
                                <span>{disp?.loading ? 'Testing...' : 'Test Dispatch'}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {disp && !disp.loading && disp.expanded && (
                      <div className="bg-slate-900 text-slate-100 rounded-lg p-2.5 text-[11px] font-mono space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className={disp.verified ? 'text-emerald-300' : 'text-amber-300'}>
                            {disp.verified ? 'VERIFIED' : 'CHECK'} ·
                            {disp.probe ? ` Probe ${disp.probe.httpStatus}` : ''} ·
                            {disp.dispatch ? ` POST ${disp.dispatch.httpStatus}` : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setDispatchResults((prev) => ({
                                ...prev,
                                [svKey]: { ...prev[svKey], expanded: false },
                              }))
                            }
                            className="text-slate-400 hover:text-white cursor-pointer"
                          >
                            Hide
                          </button>
                        </div>
                        {disp.sentPayload && (
                          <pre className="bg-slate-950 border border-slate-800 rounded p-2 text-[10px] text-emerald-200 overflow-x-auto max-h-24">
                            {JSON.stringify(disp.sentPayload, null, 2)}
                          </pre>
                        )}
                      </div>
                    )}

                    <div className="flex items-center justify-end pt-1">
                      {onOpenSurvey && (
                        <button
                          type="button"
                          onClick={() => onOpenSurvey(survey.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                        >
                          <span>Open Survey</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {(selectedDbSourceIds.size > 0 || selectedDbSurveyIds.size > 0) && (
            <BulkActionBar
              selectedCount={selectedDbSourceIds.size + selectedDbSurveyIds.size}
              entityLabel={
                selectedDbSourceIds.size > 0 && selectedDbSurveyIds.size > 0
                  ? `${selectedDbSourceIds.size} source(s) + ${selectedDbSurveyIds.size} survey(s)`
                  : selectedDbSourceIds.size > 0
                  ? 'data source(s)'
                  : 'survey(s)'
              }
              variant="light"
              onClearSelection={() => {
                setSelectedDbSourceIds(new Set());
                setSelectedDbSurveyIds(new Set());
                setDbBulkDeleteConfirm(false);
              }}
            >
              {canManageSources && selectedDbSourceIds.size > 0 && onBatchUpdateDataSources && (
                <>
                  <button
                    type="button"
                    disabled={dbBulkBusy}
                    onClick={async () => {
                      setDbBulkBusy(true);
                      try {
                        await onBatchUpdateDataSources(Array.from(selectedDbSourceIds), {
                          status: 'active',
                        });
                        setSelectedDbSourceIds(new Set());
                      } finally {
                        setDbBulkBusy(false);
                      }
                    }}
                    className="px-2.5 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Set Sources Active
                  </button>
                  <button
                    type="button"
                    disabled={dbBulkBusy}
                    onClick={async () => {
                      setDbBulkBusy(true);
                      try {
                        await onBatchUpdateDataSources(Array.from(selectedDbSourceIds), {
                          status: 'maintenance',
                        });
                        setSelectedDbSourceIds(new Set());
                      } finally {
                        setDbBulkBusy(false);
                      }
                    }}
                    className="px-2.5 py-1.5 text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-300 rounded-lg hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Set Maintenance
                  </button>
                  <button
                    type="button"
                    disabled={dbBulkBusy}
                    onClick={async () => {
                      setDbBulkBusy(true);
                      try {
                        await onBatchUpdateDataSources(Array.from(selectedDbSourceIds), {
                          status: 'paused',
                        });
                        setSelectedDbSourceIds(new Set());
                      } finally {
                        setDbBulkBusy(false);
                      }
                    }}
                    className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Set Paused
                  </button>
                  <button
                    type="button"
                    disabled={dbBulkBusy}
                    onClick={() => {
                      setDbBulkEditStatus('skip');
                      setDbBulkEditProvider('');
                      setDbBulkEditCompleteUrl('');
                      setDbBulkEditNotes('');
                      setDbBulkEditOpen(true);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Bulk Edit Sources...</span>
                  </button>
                </>
              )}

              {canManageSurveys && selectedDbSurveyIds.size > 0 && onBatchUpdateSurveys && (
                <>
                  <button
                    type="button"
                    disabled={dbBulkBusy}
                    onClick={async () => {
                      setDbBulkBusy(true);
                      try {
                        await onBatchUpdateSurveys(Array.from(selectedDbSurveyIds), {
                          status: 'published',
                        });
                        setSelectedDbSurveyIds(new Set());
                      } finally {
                        setDbBulkBusy(false);
                      }
                    }}
                    className="px-2.5 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Publish Surveys
                  </button>
                  <button
                    type="button"
                    disabled={dbBulkBusy}
                    onClick={async () => {
                      setDbBulkBusy(true);
                      try {
                        await onBatchUpdateSurveys(Array.from(selectedDbSurveyIds), {
                          status: 'draft',
                        });
                        setSelectedDbSurveyIds(new Set());
                      } finally {
                        setDbBulkBusy(false);
                      }
                    }}
                    className="px-2.5 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Draft Surveys
                  </button>
                </>
              )}

              {((canManageSources && selectedDbSourceIds.size > 0 && onBatchDeleteDataSources) ||
                (canManageSurveys && selectedDbSurveyIds.size > 0 && onBatchDeleteSurveys)) && (
                dbBulkDeleteConfirm ? (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={dbBulkBusy}
                      onClick={async () => {
                        setDbBulkBusy(true);
                        try {
                          if (selectedDbSourceIds.size > 0 && onBatchDeleteDataSources) {
                            await onBatchDeleteDataSources(Array.from(selectedDbSourceIds));
                          }
                          if (selectedDbSurveyIds.size > 0 && onBatchDeleteSurveys) {
                            await onBatchDeleteSurveys(Array.from(selectedDbSurveyIds));
                          }
                          setSelectedDbSourceIds(new Set());
                          setSelectedDbSurveyIds(new Set());
                          setDbBulkDeleteConfirm(false);
                        } finally {
                          setDbBulkBusy(false);
                        }
                      }}
                      className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {dbBulkBusy ? 'Deleting...' : 'Confirm Delete Selected'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDbBulkDeleteConfirm(false)}
                      className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDbBulkDeleteConfirm(true)}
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
      )}

      {/* SECTION 2: LIVE HTTP ENDPOINT PROBER & CUSTOM URL INSPECTOR */}
      {(activeTab === 'all' || activeTab === 'endpoints') && (
        <div className="space-y-5 pt-4 border-t border-slate-200">
          {/* Batch Multi-URL Router Importer */}
          {canManageSources && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-sm font-bold text-slate-900">
                    Batch Router URL & Module Importer
                  </h2>
                  <p className="text-xs text-slate-500">
                    {isAdmin
                      ? 'Paste one or more baul.app/sis2/* or external router URLs (one per line) to auto-extract parameters and save into Data Sources.'
                      : 'Paste one or more external router URLs (one per line) to auto-extract tracked parameters and save into Data Sources.'}
                  </p>
                </div>
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  {parsedBatchSnippets.filter((x) => x.parsed.valid).length} valid URL(s)
                </span>
              </div>
              <textarea
                rows={3}
                value={batchSnippetText}
                onChange={(e) => setBatchSnippetText(e.target.value)}
                placeholder={
                  isAdmin
                    ? 'https://www.baul.app/sis2/qualtrics/modulo.php?Q_DL=SV_8xK2m9&psid={psid}\nhttps://web.bitlabs.ai/?uid={psid}&pid=BL-APP-22'
                    : 'https://router.dynata.com/v2/start?pid=DYN2-408&psid={psid}\nhttps://web.bitlabs.ai/?uid={psid}&pid=BL-APP-22'
                }
                className="w-full px-3 py-2 font-mono text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none"
              />
              <div className="flex items-center justify-end">
                <button
                  type="button"
                  disabled={
                    batchSnippetImporting ||
                    parsedBatchSnippets.filter((x) => x.parsed.valid).length === 0
                  }
                  onClick={handleBatchSnippetImport}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {batchSnippetImporting ? 'Batch Importing...' : 'Batch Import Parsed Modules'}
                  </span>
                </button>
              </div>
            </div>
          )}
          {/* Live Custom URL Probe & Token Auto-Extractor */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-bold text-slate-900">
                  Live Custom External URL Probe & Token Extractor
                </h2>
                <p className="text-xs text-slate-500">
                  SSRF-hardened server probe checks real HTTP status, redirects, latency, and auto-detects router macros and exit codes.
                </p>
              </div>
              {customParsed.valid && customParsed.extracted && (
                <span className="text-xs font-mono text-slate-600">
                  Detected: {customParsed.extracted.suggestedProvider}
                </span>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={customProbeUrl}
                onChange={(e) => {
                  setCustomProbeUrl(e.target.value);
                  setCustomInspectResult(null);
                  setCustomInspectError(null);
                }}
                placeholder="https://www.samplicio.us/s/ClientCallBack.aspx?RIS=10&RID={psid}"
                className="flex-1 px-3 py-2 font-mono text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                disabled={probingCustom}
                onClick={handleProbeCustomUrl}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 shrink-0 cursor-pointer"
              >
                <Activity className={`w-3.5 h-3.5 ${probingCustom ? 'animate-spin' : ''}`} />
                <span>{probingCustom ? 'Probing Live...' : 'Probe & Inspect URL'}</span>
              </button>
            </div>

            {customInspectError && (
              <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg px-3.5 py-2.5 font-mono flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{customInspectError}</span>
              </div>
            )}

            {customInspectResult && (
              <div
                className={`border rounded-lg p-3.5 space-y-2 text-xs ${
                  customInspectResult.probe.verified
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                  <span className="font-bold">
                    HTTP {customInspectResult.probe.httpStatus || 'ERR'} ·{' '}
                    {customInspectResult.probe.status.toUpperCase()}
                  </span>
                  <span className="tabular-nums">{customInspectResult.probe.latencyMs} ms</span>
                </div>
                {customInspectResult.probe.error && (
                  <p className="font-mono text-[11px] text-red-800">{customInspectResult.probe.error}</p>
                )}
                {customInspectResult.probe.redirectChain.length > 0 && (
                  <p className="font-mono text-[11px] break-all">
                    Redirects ({customInspectResult.probe.redirectChain.length}):{' '}
                    {customInspectResult.probe.finalUrl}
                  </p>
                )}
                {customParsed.extracted && customParsed.extracted.detectedTokens.length > 0 && (
                  <p className="font-mono text-[11px]">
                    Query Macros: {customParsed.extracted.detectedTokens.join(' · ')}
                  </p>
                )}
                {customParsed.extracted && customParsed.extracted.exitCodes.length > 0 && (
                  <p className="font-mono text-[11px]">
                    Exit Codes:{' '}
                    {customParsed.extracted.exitCodes
                      .map((c) => `${c.param}=${c.value} (${c.inferredOutcome})`)
                      .join(' · ')}
                  </p>
                )}
                {customInspectResult.discoveredBodyTokens.length > 0 && (
                  <p className="font-mono text-[11px]">
                    Response Body Macros: {customInspectResult.discoveredBodyTokens.join(', ')}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Hourly Background Survey Status Cron Scheduler */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-mono">
                  <Clock className="w-3.5 h-3.5 text-emerald-700" />
                  <span className={cronState?.enabled ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                    {cronState?.enabled ? 'Hourly Cron Active (0 * * * *)' : 'Hourly Cron Paused'}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className="text-slate-500">Every {cronState?.intervalMinutes ?? 60}m</span>
                </div>
                <h2 className="font-display text-sm font-bold text-slate-900">
                  {isAdmin
                    ? 'Baul.app Automated Hourly Survey Status Cron Sync'
                    : 'Automated Hourly Router Health & Survey Sync'}
                </h2>
                <p className="text-xs text-slate-500">
                  {isAdmin
                    ? 'Automatically probes connected Baul.app router providers every hour to verify active study statuses, HTTP response codes, and latency.'
                    : 'Automatically verifies connected provider endpoint availability and active survey statuses every hour.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={runningCron}
                  onClick={handleRunCronSyncNow}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${runningCron ? 'animate-spin' : ''}`} />
                  <span>{runningCron ? 'Syncing Providers...' : 'Sync Statuses Now'}</span>
                </button>
                {isAdmin && cronState && (
                  <button
                    type="button"
                    disabled={togglingCron}
                    onClick={handleToggleCronSchedule}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    {cronState.enabled ? (
                      <>
                        <Pause className="w-3.5 h-3.5 text-amber-600" />
                        <span>Pause Hourly Cron</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Resume Hourly Cron</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                <span className="text-slate-500 block">Connected Providers</span>
                <span className="font-mono text-base font-bold text-slate-900 tabular-nums">
                  {cronState?.activeSurveysSummary.activeProviders ?? 0} / {cronState?.activeSurveysSummary.totalProviders ?? 34}
                </span>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                <span className="text-slate-500 block">Active Studies Synced</span>
                <span className="font-mono text-base font-bold text-slate-900 tabular-nums">
                  {cronState?.activeSurveysSummary.activeStudiesVerified ?? 0}
                </span>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                <span className="text-slate-500 block">Last Cron Run</span>
                <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums block pt-1">
                  {cronState?.lastRunAt ? new Date(cronState.lastRunAt).toLocaleTimeString() : 'Initializing...'}
                </span>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                <span className="text-slate-500 block">Next Scheduled Sync</span>
                <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums block pt-1">
                  {cronState?.nextRunAt ? new Date(cronState.nextRunAt).toLocaleTimeString() : 'Paused'}
                </span>
              </div>
            </div>

            {cronState && cronState.history.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider block">
                  Recent Hourly Sync Runs ({cronState.history.length})
                </span>
                <div className="bg-slate-50 border border-slate-200 rounded-lg divide-y divide-slate-200 max-h-36 overflow-y-auto text-xs">
                  {cronState.history.slice(0, 6).map((run) => (
                    <div key={run.runId} className="px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1 font-mono">
                      <span className="text-slate-800 truncate">
                        [{run.trigger.toUpperCase()}] {scrubWhiteLabel(run.summary, isAdmin)}
                      </span>
                      <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                        {new Date(run.finishedAt).toLocaleTimeString()} · {run.durationMs}ms
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <Globe className="w-4 h-4 text-emerald-700" />
              <span>
                {isAdmin
                  ? `Baul.app SIS2 Live Endpoints (${matchedEndpoints.length})`
                  : `Live Router Endpoint Health (${matchedEndpoints.length})`}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs text-slate-500 font-mono">
                {isAdmin ? 'Target: baul.app/sis2/*/modulo.php' : 'Real-time HEAD/GET HTTP verification'}
              </span>
              <button
                type="button"
                onClick={handleExportTelemetryCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5 text-emerald-700" />
                <span>Export Telemetry CSV ({matchedEndpoints.length})</span>
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                    <th className="py-3 px-4">Probe Status</th>
                    <th className="py-3 px-4">Module</th>
                    <th className="py-3 px-4">{isAdmin ? 'SIS2 Endpoint URL' : 'Endpoint URL'}</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4 text-right">Latency</th>
                    <th className="py-3 px-4 text-right">Checks</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {matchedEndpoints.map((ep) => {
                    const isChecking = checkingEndpointId === ep.id;
                    const badge = formatProbeBadge(ep);
                    const matchedRouterForEp = visibleRouters.find(
                      (r) =>
                        r.baulModuleUrl === ep.fullUrl ||
                        r.baseUrl === ep.fullUrl ||
                        r.provider.toLowerCase() === ep.provider.toLowerCase()
                    );
                    const epCompleteTpl = scrubWhiteLabel(
                      matchedRouterForEp?.outputs.find((o) =>
                        o.outcome.toLowerCase().includes('complete')
                      )?.urlTemplate || `${ep.fullUrl}?status=complete&psid={psid}`,
                      isAdmin
                    );
                    const epResolvedComplete = activeRidCandidate?.value
                      ? applyRespondentMacroToUrl(epCompleteTpl, activeRidCandidate.value)
                      : epCompleteTpl;
                    const epKey = `ep_${ep.id}`;
                    const epDisp = dispatchResults[epKey];
                    const isEpMacroOpen = openMacroDropdownKey === epKey;

                    return (
                      <tr key={ep.id} className="hover:bg-slate-50 transition-colors align-top">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-mono font-semibold border ${badge.cls}`}
                            title={ep.error || ep.finalUrl || ''}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${badge.dotCls}`} />
                            <span>{badge.label}</span>
                          </span>
                          {epDisp && !epDisp.loading && (
                            <span
                              className={`mt-1 block text-[10px] font-mono font-semibold ${
                                epDisp.verified ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {epDisp.verified
                                ? `Dispatch OK (${epDisp.dispatch?.httpStatus ?? epDisp.probe?.httpStatus ?? 200})`
                                : `Dispatch ${epDisp.dispatch?.httpStatus || epDisp.probe?.httpStatus || 'ERR'}`}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-semibold text-slate-900 block">{ep.name}</span>
                          <span className="text-[11px] text-slate-500 font-mono">{ep.provider}</span>
                        </td>
                        <td className="py-3 px-4">
                          <a
                            href={ep.fullUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-mono text-slate-700 hover:text-slate-900 hover:underline flex items-center gap-1 max-w-xs truncate"
                          >
                            <span className="truncate">{ep.fullUrl.replace(/^https?:\/\/(www\.)?/i, '')}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                          <span className="text-[10px] font-mono text-slate-500 block truncate max-w-xs mt-0.5">
                            Complete: {epResolvedComplete}
                          </span>
                          {ep.error && (
                            <span className="text-[10px] font-mono text-red-700 block truncate max-w-xs">
                              {ep.error}
                            </span>
                          )}
                          {epDisp && !epDisp.loading && epDisp.expanded && (
                            <div className="mt-2 bg-slate-900 text-slate-100 rounded p-2 text-[10px] font-mono space-y-1 max-w-sm">
                              <div className="flex items-center justify-between gap-2">
                                <span className={epDisp.verified ? 'text-emerald-300' : 'text-amber-300'}>
                                  {epDisp.verified ? 'VERIFIED' : 'CHECK'} · RID={epDisp.parameterAudit?.detectedRid || '—'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDispatchResults((prev) => ({
                                      ...prev,
                                      [epKey]: { ...prev[epKey], expanded: false },
                                    }))
                                  }
                                  className="text-slate-400 hover:text-white cursor-pointer"
                                >
                                  Hide
                                </button>
                              </div>
                              {epDisp.sentPayload && (
                                <pre className="bg-slate-950 border border-slate-800 rounded p-1.5 text-[10px] text-emerald-200 overflow-x-auto max-h-24">
                                  {JSON.stringify(epDisp.sentPayload, null, 2)}
                                </pre>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{ep.category}</td>
                        <td className="py-3 px-4 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                          {ep.latencyMs} ms
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-600 tabular-nums whitespace-nowrap">
                          {ep.packetsCount.toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5 justify-end">
                            <div className="relative" data-macro-dropdown="true">
                              <button
                                type="button"
                                onClick={() =>
                                  setOpenMacroDropdownKey(isEpMacroOpen ? null : epKey)
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded cursor-pointer"
                                title="Copy final completion URL with custom respondent ID macro"
                              >
                                <Copy className="w-3 h-3" />
                                <span>Macro</span>
                                <ChevronDown className="w-3 h-3" />
                              </button>
                              {isEpMacroOpen && (
                                <div className="absolute right-0 mt-1 w-72 bg-white border border-slate-200 rounded-xl shadow-xl p-1.5 z-40 space-y-1 text-left">
                                  <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                    Copy Final URL w/ Macro
                                  </div>
                                  {RESPONDENT_MACRO_PRESETS.map((preset) => (
                                    <button
                                      key={preset.id}
                                      type="button"
                                      onClick={() => {
                                        handleCopyWithFeedback(
                                          applyRespondentMacroToUrl(epCompleteTpl, preset.macro),
                                          `Copied ${ep.name} complete URL with ${preset.macro}`
                                        );
                                        setOpenMacroDropdownKey(null);
                                      }}
                                      className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-slate-100 flex items-center justify-between gap-2 text-[11px] cursor-pointer"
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
                                      value={customMacroInput}
                                      onChange={(e) => setCustomMacroInput(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter' && customMacroInput.trim()) {
                                          e.preventDefault();
                                          handleCopyWithFeedback(
                                            applyRespondentMacroToUrl(epCompleteTpl, customMacroInput.trim()),
                                            `Copied ${ep.name} complete URL with custom ID`
                                          );
                                          setOpenMacroDropdownKey(null);
                                        }
                                      }}
                                      placeholder="Custom ID or {macro}..."
                                      className="flex-1 min-w-0 px-2 py-1 text-[11px] font-mono border border-slate-200 rounded bg-slate-50"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (!customMacroInput.trim()) return;
                                        handleCopyWithFeedback(
                                          applyRespondentMacroToUrl(epCompleteTpl, customMacroInput.trim()),
                                          `Copied ${ep.name} complete URL with custom ID`
                                        );
                                        setOpenMacroDropdownKey(null);
                                      }}
                                      className="px-2 py-1 text-[11px] font-semibold bg-slate-900 text-white rounded cursor-pointer"
                                    >
                                      Copy
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>

                            {/^https?:\/\//i.test(epResolvedComplete) && (
                              <button
                                type="button"
                                disabled={epDisp?.loading}
                                onClick={() =>
                                  void handleTestCallbackDispatch(epKey, epResolvedComplete, {
                                    routerName: ep.name,
                                    provider: ep.provider,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded cursor-pointer disabled:opacity-50"
                                title="One-click simulated test dispatch to verify callback payload"
                              >
                                <Send className="w-3 h-3" />
                                <span>{epDisp?.loading ? 'Testing...' : 'Test Dispatch'}</span>
                              </button>
                            )}

                            <button
                              type="button"
                              disabled={isChecking}
                              onClick={() => handleCheckEndpoint(ep)}
                              className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer disabled:opacity-50"
                              title="Run live HTTP probe"
                            >
                              {isChecking ? 'Probing...' : 'Probe'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onCopyLink(ep.fullUrl)}
                              className="p-1 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
                              title="Copy URL"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 3: ROUTER CATALOG & SPECIFICATIONS */}
      {(activeTab === 'all' || activeTab === 'routers') && (
        <div className="space-y-4 pt-4 border-t border-slate-200">
          <AvailableModulesGrid
            routers={visibleRouters}
            selectedRouterId={selectedRouter.id}
            isAdmin={isAdmin}
            recentRouterId={recentRouterId}
            onSelectModule={handleHubModuleSelect}
            title="Available Modules"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <Layers className="w-4 h-4 text-slate-800" />
              <span>
                {isAdmin
                  ? `All ${matchedRouters.length} Baul.app Routers & Specifications`
                  : `Sample Router Presets & Specifications (${matchedRouters.length})`}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  const allSelected =
                    matchedRouters.length > 0 &&
                    matchedRouters.every((r) => selectedCatalogRouterIds.has(r.id));
                  if (allSelected) {
                    setSelectedCatalogRouterIds(new Set());
                  } else {
                    setSelectedCatalogRouterIds(new Set(matchedRouters.map((r) => r.id)));
                  }
                }}
                className="text-xs font-medium text-slate-700 hover:text-slate-900 underline cursor-pointer"
              >
                {matchedRouters.length > 0 &&
                matchedRouters.every((r) => selectedCatalogRouterIds.has(r.id))
                  ? 'Deselect Visible'
                  : 'Select All Visible'}
              </button>
              <span className="text-xs text-slate-500 font-mono">
                {isAdmin ? 'Upstream Baul.app catalog' : 'White-labeled provider templates'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {matchedRouters.map((router) => {
              const connectedDs = connectedSourceByRouterId.get(router.id);
              const isImported = connectedRouterIds.has(router.id);
              const isSelected = selectedRouter.id === router.id;
              const isChecked = selectedCatalogRouterIds.has(router.id);
              const displayName = scrubWhiteLabel(router.name, isAdmin);
              const displayProvider = scrubWhiteLabel(router.provider, isAdmin);
              const displayDesc = scrubWhiteLabel(router.description, isAdmin);
              const safeRefs = isAdmin
                ? router.references
                : router.references.filter((ref) => !ref.url.toLowerCase().includes('baul.app'));
              const maintModuleCount = getModulesForRouter(router).filter(
                (m) => m.status === 'maintenance'
              ).length;
              const isDbMaintenance = connectedDs?.status === 'maintenance';

              return (
                <div
                  key={router.id}
                  className={`bg-white border rounded-xl p-6 space-y-4 transition-all ${
                    isChecked
                      ? 'border-indigo-500 ring-1 ring-indigo-500/20'
                      : isDbMaintenance || maintModuleCount > 0
                      ? 'border-amber-300'
                      : isSelected
                      ? 'border-slate-900 ring-1 ring-slate-900/15'
                      : 'border-slate-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={(e) => {
                          setSelectedCatalogRouterIds((prev) => {
                            const next = new Set(prev);
                            if (e.target.checked) next.add(router.id);
                            else next.delete(router.id);
                            return next;
                          });
                          setCatalogBulkDeleteConfirm(false);
                        }}
                        aria-label={`Select router ${displayName}`}
                        className="mt-1 rounded border-slate-300 text-slate-900 cursor-pointer shrink-0"
                      />
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <p className="text-xs font-mono text-slate-500">
                            {displayProvider} · {router.category}
                          </p>
                          {(maintModuleCount > 0 || isDbMaintenance) && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 bg-amber-50 border border-amber-300 rounded">
                              <Wrench className="w-2.5 h-2.5" />
                              <span>
                                {isDbMaintenance
                                  ? 'Maintenance'
                                  : `Maint (${maintModuleCount})`}
                              </span>
                            </span>
                          )}
                        </div>
                        <h3 className="font-display text-lg font-bold text-slate-900">{displayName}</h3>
                        <p className="text-xs text-slate-600 mt-1 leading-relaxed">{displayDesc}</p>
                      </div>
                    </div>

                    {canManageSources && (
                      <button
                        type="button"
                        disabled={isImported || importingId === router.id}
                        onClick={() => handleImportRouter(router)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg shrink-0 cursor-pointer transition-colors ${
                          isImported
                            ? isDbMaintenance
                              ? 'bg-amber-50 text-amber-900 border border-amber-300'
                              : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-slate-900 text-white hover:bg-slate-800'
                        }`}
                      >
                        {isImported ? (
                          <>
                            {isDbMaintenance ? (
                              <Wrench className="w-3.5 h-3.5 text-amber-700" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            )}
                            <span>{isDbMaintenance ? 'Maint' : 'Connected'}</span>
                          </>
                        ) : (
                          <>
                            <Plus className="w-3.5 h-3.5" />
                            <span>{importingId === router.id ? 'Connecting...' : 'Connect to App'}</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  {/* Admin-only Baul SIS2 Direct Module Link */}
                  {isAdmin && router.baulModuleUrl && (
                    <div className="bg-emerald-50/60 border border-emerald-200 rounded-lg p-2.5 flex items-center justify-between text-xs">
                      <div className="min-w-0">
                        <span className="text-[10px] uppercase font-sans font-bold text-emerald-800 block">
                          Baul.app SIS2 Module Endpoint
                        </span>
                        <span className="font-mono text-emerald-950 font-semibold break-all">
                          {router.baulModuleUrl}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onCopyLink(router.baulModuleUrl!)}
                        className="p-1 text-emerald-700 hover:text-emerald-900 cursor-pointer shrink-0"
                        title="Copy Baul module URL"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {/* Base Jumper Router URL */}
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 font-mono text-xs">
                    <span className="text-[10px] uppercase font-sans font-medium text-slate-500 block mb-0.5">
                      Base Router Entry URL
                    </span>
                    <span className="text-slate-900 break-all select-all font-semibold">
                      {scrubWhiteLabel(router.baseUrl, isAdmin)}
                    </span>
                  </div>

                  {/* Input Parameter Mapping */}
                  <div className="space-y-1.5">
                    <span className="text-xs font-bold text-slate-800 block">
                      Input Parameters & Roles:
                    </span>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      {router.inputs.map((inp) => (
                        <div key={inp.param} className="bg-slate-50 border border-slate-200 rounded-md p-2">
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-mono font-bold text-slate-900">{inp.param}</span>
                            <span className="text-[10px] text-slate-500 truncate">{inp.role}</span>
                          </div>
                          <p className="text-[11px] text-slate-600 truncate mt-0.5">{inp.description}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Output / Exit Redirects */}
                  <div className="space-y-1.5">
                    <span className="text-xs font-bold text-slate-800 block">
                      Exit Redirect Templates &amp; Instant Dispatch Verification:
                    </span>
                    <div className="space-y-1.5 text-xs">
                      {router.outputs.slice(0, 2).map((out, outIdx) => {
                        const cleanTpl = scrubWhiteLabel(out.urlTemplate, isAdmin);
                        const isCompleteRow =
                          outIdx === 0 || out.outcome.toLowerCase().includes('complete');
                        const resolvedTpl =
                          isCompleteRow && activeRidCandidate?.value
                            ? applyRespondentMacroToUrl(cleanTpl, activeRidCandidate.value)
                            : cleanTpl;
                        const rowKey = `router_${router.id}_${outIdx}`;
                        const isMacroOpen = openMacroDropdownKey === rowKey;
                        const disp = dispatchResults[rowKey];

                        return (
                          <div key={out.outcome} className="space-y-1.5">
                            <div className="bg-slate-50 border border-slate-100 rounded-md p-2 flex flex-wrap items-center justify-between gap-2 font-mono">
                              <div className="flex items-center gap-2 min-w-0 flex-1">
                                <span className="font-semibold text-slate-800 shrink-0">
                                  {out.outcome}:
                                </span>
                                <span className="text-[11px] text-slate-600 truncate">
                                  {resolvedTpl}
                                </span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0 font-sans">
                                {isCompleteRow && (
                                  <>
                                    <div className="relative" data-macro-dropdown="true">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setOpenMacroDropdownKey(isMacroOpen ? null : rowKey)
                                        }
                                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100 cursor-pointer"
                                        title="Copy final completion URL with custom respondent ID macro"
                                      >
                                        <Copy className="w-3 h-3" />
                                        <span>Copy w/ Macro</span>
                                        <ChevronDown className="w-3 h-3" />
                                      </button>
                                      {isMacroOpen && (
                                        <div className="absolute right-0 mt-1 w-72 bg-white border border-slate-200 rounded-xl shadow-xl p-1.5 z-40 space-y-1">
                                          <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center justify-between">
                                            <span>Copy Final URL w/ Macro</span>
                                            <button
                                              type="button"
                                              onClick={() => setOpenMacroDropdownKey(null)}
                                              className="text-slate-400 hover:text-slate-700 cursor-pointer"
                                            >
                                              Close
                                            </button>
                                          </div>
                                          {activeRidCandidate && (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                handleCopyWithFeedback(
                                                  applyRespondentMacroToUrl(
                                                    cleanTpl,
                                                    activeRidCandidate.value
                                                  ),
                                                  `Copied ${displayName} Complete URL with ${activeRidCandidate.param}`
                                                );
                                                setOpenMacroDropdownKey(null);
                                              }}
                                              className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-emerald-50 flex items-center justify-between gap-2 text-[11px] cursor-pointer"
                                            >
                                              <span className="font-semibold text-emerald-800">
                                                Extracted {activeRidCandidate.param}
                                              </span>
                                              <code className="font-mono text-[10px] text-emerald-900 bg-emerald-100 px-1.5 py-0.5 rounded max-w-[120px] truncate">
                                                {activeRidCandidate.value}
                                              </code>
                                            </button>
                                          )}
                                          {RESPONDENT_MACRO_PRESETS.map((preset) => (
                                            <button
                                              key={preset.id}
                                              type="button"
                                              onClick={() => {
                                                handleCopyWithFeedback(
                                                  applyRespondentMacroToUrl(cleanTpl, preset.macro),
                                                  `Copied ${displayName} URL with ${preset.macro}`
                                                );
                                                setOpenMacroDropdownKey(null);
                                              }}
                                              className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-slate-100 flex items-center justify-between gap-2 text-[11px] cursor-pointer"
                                            >
                                              <span className="font-medium text-slate-800">
                                                {preset.label}
                                              </span>
                                              <code className="font-mono text-[10px] text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                                                {preset.macro}
                                              </code>
                                            </button>
                                          ))}
                                          <div className="pt-1 border-t border-slate-100 flex items-center gap-1 px-1">
                                            <input
                                              type="text"
                                              value={customMacroInput}
                                              onChange={(e) => setCustomMacroInput(e.target.value)}
                                              onKeyDown={(e) => {
                                                if (e.key === 'Enter' && customMacroInput.trim()) {
                                                  e.preventDefault();
                                                  handleCopyWithFeedback(
                                                    applyRespondentMacroToUrl(
                                                      cleanTpl,
                                                      customMacroInput.trim()
                                                    ),
                                                    `Copied ${displayName} URL with custom ID`
                                                  );
                                                  setOpenMacroDropdownKey(null);
                                                }
                                              }}
                                              placeholder="Custom ID or {macro}..."
                                              className="flex-1 min-w-0 px-2 py-1 text-[11px] font-mono border border-slate-200 rounded bg-slate-50"
                                            />
                                            <button
                                              type="button"
                                              onClick={() => {
                                                if (!customMacroInput.trim()) return;
                                                handleCopyWithFeedback(
                                                  applyRespondentMacroToUrl(
                                                    cleanTpl,
                                                    customMacroInput.trim()
                                                  ),
                                                  `Copied ${displayName} URL with custom ID`
                                                );
                                                setOpenMacroDropdownKey(null);
                                              }}
                                              className="px-2 py-1 text-[11px] font-semibold bg-slate-900 text-white rounded cursor-pointer"
                                            >
                                              Copy
                                            </button>
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                    {/^https?:\/\//i.test(resolvedTpl) && (
                                      <button
                                        type="button"
                                        disabled={disp?.loading}
                                        onClick={() =>
                                          void handleTestCallbackDispatch(rowKey, resolvedTpl, {
                                            routerName: displayName,
                                            provider: displayProvider,
                                          })
                                        }
                                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded cursor-pointer disabled:opacity-50"
                                        title="Execute live probe & simulated JSON completion payload dispatch"
                                      >
                                        <Send className="w-3 h-3" />
                                        <span>{disp?.loading ? 'Testing...' : 'Test Dispatch'}</span>
                                      </button>
                                    )}
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleCopyWithFeedback(resolvedTpl, 'Exit URL copied!')}
                                  className="p-1 text-slate-400 hover:text-slate-900 cursor-pointer shrink-0"
                                  title="Copy exit redirect URL"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            {disp && !disp.loading && disp.expanded && (
                              <div className="bg-slate-900 text-slate-100 rounded-md p-2.5 text-[11px] font-mono space-y-1.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                        disp.verified
                                          ? 'bg-emerald-500/20 text-emerald-300'
                                          : 'bg-amber-500/20 text-amber-300'
                                      }`}
                                    >
                                      {disp.verified ? 'VERIFIED' : 'CHECK'}
                                    </span>
                                    {disp.probe && (
                                      <span className="text-[10px] text-slate-300">
                                        Probe HTTP {disp.probe.httpStatus || 'ERR'} ({disp.probe.latencyMs}ms)
                                      </span>
                                    )}
                                    {disp.dispatch && (
                                      <span className="text-[10px] text-indigo-300">
                                        POST HTTP {disp.dispatch.httpStatus || 'ERR'} ({disp.dispatch.latencyMs}ms)
                                      </span>
                                    )}
                                    {disp.parameterAudit && (
                                      <span className="text-[10px] text-emerald-300">
                                        RID={disp.parameterAudit.detectedRid} · Status={disp.parameterAudit.detectedOutcomeCode}
                                      </span>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDispatchResults((prev) => ({
                                        ...prev,
                                        [rowKey]: { ...prev[rowKey], expanded: false },
                                      }))
                                    }
                                    className="text-[10px] text-slate-400 hover:text-white cursor-pointer"
                                  >
                                    Hide
                                  </button>
                                </div>
                                {disp.error && (
                                  <p className="text-[10px] text-amber-300">{disp.error}</p>
                                )}
                                {disp.sentPayload && (
                                  <pre className="bg-slate-950 border border-slate-800 rounded p-2 text-[10px] text-emerald-200 overflow-x-auto max-h-28">
                                    {JSON.stringify(disp.sentPayload, null, 2)}
                                  </pre>
                                )}
                                {disp.dispatch?.responseSnippet && (
                                  <p className="text-[10px] text-slate-300 truncate">
                                    Response: {disp.dispatch.responseSnippet}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                    <div className="flex items-center gap-4">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedRouter(router);
                          setActiveTab('generator');
                        }}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
                      >
                        <Zap className="w-3.5 h-3.5" />
                        <span>Open in Builder</span>
                      </button>

                      {canRunE2ETests && (
                        <button
                          type="button"
                          onClick={() => {
                            setE2eSourceMode('catalog');
                            setE2eCatalogId(router.id);
                            setActiveTab('e2e');
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-slate-900 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>Run E2E Test</span>
                        </button>
                      )}
                    </div>

                    {safeRefs[0] && (
                      <a
                        href={safeRefs[0].url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900"
                      >
                        <span>{isAdmin ? 'Baul Docs' : 'Provider Docs'}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {selectedCatalogRouterIds.size > 0 && (() => {
            const connectedSelectedIds = Array.from(selectedCatalogRouterIds)
              .map((rid) => connectedSourceByRouterId.get(rid)?.id)
              .filter((id): id is string => Boolean(id));

            return (
              <BulkActionBar
                selectedCount={selectedCatalogRouterIds.size}
                entityLabel="router(s)"
                variant="light"
                onClearSelection={() => {
                  setSelectedCatalogRouterIds(new Set());
                  setCatalogBulkDeleteConfirm(false);
                }}
              >
                {canManageSources && (
                  <>
                    <button
                      type="button"
                      disabled={catalogBulkBusy}
                      onClick={async () => {
                        const targets = visibleRouters.filter(
                          (r) =>
                            selectedCatalogRouterIds.has(r.id) &&
                            !connectedRouterIds.has(r.id)
                        );
                        if (targets.length === 0) {
                          setStatusNotice({
                            ok: true,
                            text: 'All selected routers are already connected in Data Sources.',
                          });
                          setTimeout(() => setStatusNotice(null), 3000);
                          return;
                        }
                        setCatalogBulkBusy(true);
                        try {
                          const payloads = targets.map((r) => buildRouterPayload(r, 'active'));
                          if (onBatchImportToDatabase) {
                            await onBatchImportToDatabase(payloads);
                          } else {
                            for (const p of payloads) {
                              await onImportToDatabase(p);
                            }
                          }
                          setImportedIds((prev) => new Set([...prev, ...targets.map((t) => t.id)]));
                          setSelectedCatalogRouterIds(new Set());
                        } finally {
                          setCatalogBulkBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{catalogBulkBusy ? 'Connecting...' : 'Connect Selected'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={catalogBulkBusy}
                      onClick={async () => {
                        const targets = visibleRouters.filter(
                          (r) =>
                            selectedCatalogRouterIds.has(r.id) &&
                            !connectedRouterIds.has(r.id)
                        );
                        setCatalogBulkBusy(true);
                        try {
                          if (targets.length > 0) {
                            const payloads = targets.map((r) =>
                              buildRouterPayload(r, 'maintenance')
                            );
                            if (onBatchImportToDatabase) {
                              await onBatchImportToDatabase(payloads);
                            } else {
                              for (const p of payloads) {
                                await onImportToDatabase(p);
                              }
                            }
                            setImportedIds((prev) => new Set([...prev, ...targets.map((t) => t.id)]));
                          }
                          if (connectedSelectedIds.length > 0 && onBatchUpdateDataSources) {
                            await onBatchUpdateDataSources(connectedSelectedIds, {
                              status: 'maintenance',
                            });
                          }
                          setSelectedCatalogRouterIds(new Set());
                        } finally {
                          setCatalogBulkBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-300 rounded-lg hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      <span>Set / Connect Maintenance</span>
                    </button>

                    {connectedSelectedIds.length > 0 && onBatchUpdateDataSources && (
                      <>
                        <button
                          type="button"
                          disabled={catalogBulkBusy}
                          onClick={async () => {
                            setCatalogBulkBusy(true);
                            try {
                              await onBatchUpdateDataSources(connectedSelectedIds, {
                                status: 'active',
                              });
                              setSelectedCatalogRouterIds(new Set());
                            } finally {
                              setCatalogBulkBusy(false);
                            }
                          }}
                          className="px-2.5 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Set Connected Active ({connectedSelectedIds.length})
                        </button>
                        <button
                          type="button"
                          disabled={catalogBulkBusy}
                          onClick={async () => {
                            setCatalogBulkBusy(true);
                            try {
                              await onBatchUpdateDataSources(connectedSelectedIds, {
                                status: 'paused',
                              });
                              setSelectedCatalogRouterIds(new Set());
                            } finally {
                              setCatalogBulkBusy(false);
                            }
                          }}
                          className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Pause Connected ({connectedSelectedIds.length})
                        </button>
                      </>
                    )}

                    {connectedSelectedIds.length > 0 && onBatchDeleteDataSources && (
                      catalogBulkDeleteConfirm ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={catalogBulkBusy}
                            onClick={async () => {
                              setCatalogBulkBusy(true);
                              try {
                                await onBatchDeleteDataSources(connectedSelectedIds);
                                setImportedIds((prev) => {
                                  const next = new Set(prev);
                                  selectedCatalogRouterIds.forEach((rid) => next.delete(rid));
                                  return next;
                                });
                                setSelectedCatalogRouterIds(new Set());
                                setCatalogBulkDeleteConfirm(false);
                              } finally {
                                setCatalogBulkBusy(false);
                              }
                            }}
                            className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Confirm Disconnect ({connectedSelectedIds.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setCatalogBulkDeleteConfirm(false)}
                            className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setCatalogBulkDeleteConfirm(true)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove Connected ({connectedSelectedIds.length})</span>
                        </button>
                      )
                    )}
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const selected = visibleRouters.filter((r) => selectedCatalogRouterIds.has(r.id));
                    const bundle = buildWorkspaceConfigBundle({
                      exportedBy: isAdmin ? 'admin' : 'workspace',
                      dataSources: [],
                      surveys: [],
                      webhooks: [],
                      routers: selected,
                    });
                    downloadJsonBundle(bundle, `selected-routers-${selected.length}.json`);
                  }}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Export JSON
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const selectedIds = Array.from(selectedCatalogRouterIds);
                    exportCatalogToCsvTables({
                      table: 'router_catalog',
                      dataSources: [],
                      surveys: [],
                      webhooks: [],
                      selectedRouterIds: selectedIds,
                    });
                  }}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Export Sub-Modules CSV
                </button>
              </BulkActionBar>
            );
          })()}
        </div>
      )}

      {/* SECTION 4: LIVE END-TO-END JUMPER & REDIRECT TEST RUNNER */}
      {activeTab === 'e2e' && canRunE2ETests && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <h2 className="font-display text-xl font-bold text-slate-900">
                End-to-End Jumper, Redirect & Webhook Test Runner
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Executes a full 4-step live pipeline: HTTP probe on inbound URL, tracked session creation, exit redirect resolution & probe, and server-side webhook dispatch.
              </p>
            </div>
            <button
              type="button"
              disabled={runningE2E}
              onClick={handleRunE2ETest}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 shrink-0 cursor-pointer"
            >
              <Play className="w-4 h-4" />
              <span>{runningE2E ? 'Running Live E2E Pipeline...' : 'Run End-to-End Test'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Target Survey
              </label>
              <select
                value={e2eEffectiveSurveyId}
                onChange={(e) => setE2eSurveyId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
              >
                {userSurveys.length === 0 ? (
                  <option value="">Dry-run (no surveys created yet)</option>
                ) : (
                  userSurveys.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title} ({s.status})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Router Source Mode
              </label>
              <select
                value={e2eSourceMode}
                onChange={(e) => setE2eSourceMode(e.target.value as 'datasource' | 'catalog' | 'custom')}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
              >
                <option value="catalog">Router Preset ({visibleRouters.length})</option>
                {userDataSources.length > 0 && (
                  <option value="datasource">Saved Data Source ({userDataSources.length})</option>
                )}
                <option value="custom">Custom External URL</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Simulated Exit Outcome
              </label>
              <select
                value={e2eOutcome}
                onChange={(e) => setE2eOutcome(e.target.value as CompletionOutcome)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
              >
                <option value="complete">Complete (Qualified)</option>
                <option value="terminate">Terminate / Screenout</option>
                <option value="quotafull">Quotafull</option>
              </select>
            </div>
          </div>

          {e2eSourceMode === 'catalog' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Select Router Preset
              </label>
              <select
                value={e2eCatalogId}
                onChange={(e) => setE2eCatalogId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
              >
                {visibleRouters.map((r) => (
                  <option key={r.id} value={r.id}>
                    {scrubWhiteLabel(r.name, isAdmin)} — {scrubWhiteLabel(r.baseUrl, isAdmin)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {e2eSourceMode === 'datasource' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Select Saved Data Source
              </label>
              <select
                value={e2eDataSourceId || userDataSources[0]?.id || ''}
                onChange={(e) => setE2eDataSourceId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
              >
                {userDataSources.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.providerType})
                  </option>
                ))}
              </select>
            </div>
          )}

          {e2eSourceMode === 'custom' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Custom External Router URL
              </label>
              <input
                type="url"
                value={e2eCustomUrl}
                onChange={(e) => setE2eCustomUrl(e.target.value)}
                className="w-full px-3 py-2 font-mono text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
              />
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block font-mono text-[11px] font-medium text-slate-600 mb-1">pid</label>
              <input
                type="text"
                value={e2ePid}
                onChange={(e) => setE2ePid(e.target.value)}
                className="w-full px-2.5 py-1.5 font-mono text-xs border border-slate-200 rounded-md bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-mono text-[11px] font-medium text-slate-600 mb-1">psid</label>
              <input
                type="text"
                value={e2ePsid}
                onChange={(e) => setE2ePsid(e.target.value)}
                className="w-full px-2.5 py-1.5 font-mono text-xs border border-slate-200 rounded-md bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-mono text-[11px] font-medium text-slate-600 mb-1">mid</label>
              <input
                type="text"
                value={e2eMid}
                onChange={(e) => setE2eMid(e.target.value)}
                className="w-full px-2.5 py-1.5 font-mono text-xs border border-slate-200 rounded-md bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-mono text-[11px] font-medium text-slate-600 mb-1">sid</label>
              <input
                type="text"
                value={e2eSid}
                onChange={(e) => setE2eSid(e.target.value)}
                className="w-full px-2.5 py-1.5 font-mono text-xs border border-slate-200 rounded-md bg-slate-50"
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={e2eRecordResponse}
              onChange={(e) => setE2eRecordResponse(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-slate-900"
            />
            <span>Record sample test submission in Firestore analytics ledger (marked as Sample)</span>
          </label>

          {/* E2E Live Telemetry Output */}
          {e2eResult && (
            <div className="border-t border-slate-200 pt-6 space-y-4">
              <div className="flex items-center justify-between text-xs text-slate-500 font-mono">
                <span>E2E Execution Trace</span>
                <span>{new Date(e2eResult.startedAt).toLocaleTimeString()}</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Step 1: Inbound Probe */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">1. Inbound URL HTTP Probe</span>
                    {e2eResult.inboundProbe ? (
                      <span
                        className={`font-mono font-bold ${
                          e2eResult.inboundProbe.verified ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        HTTP {e2eResult.inboundProbe.httpStatus || 'ERR'} ({e2eResult.inboundProbe.latencyMs}ms)
                      </span>
                    ) : (
                      <span className="font-mono text-slate-500">Skipped</span>
                    )}
                  </div>
                  <p className="font-mono text-[11px] text-slate-600 break-all">
                    {e2eResult.inboundUrl || 'Direct runner URL'}
                  </p>
                  {e2eResult.inboundProbe?.error && (
                    <p className="font-mono text-[11px] text-red-700">{e2eResult.inboundProbe.error}</p>
                  )}
                  {e2eResult.discoveredTokens.length > 0 && (
                    <p className="font-mono text-[11px] text-slate-700">
                      Tokens: {e2eResult.discoveredTokens.join(' · ')}
                    </p>
                  )}
                </div>

                {/* Step 2: Survey Runner & Firestore Write */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">2. Runner Link & Sample Write</span>
                    <span
                      className={`font-mono font-bold ${
                        e2eResult.recordedResponseId
                          ? 'text-emerald-700'
                          : e2eResult.recordedError
                          ? 'text-red-700'
                          : 'text-slate-500'
                      }`}
                    >
                      {e2eResult.recordedResponseId
                        ? `Saved ${e2eResult.recordedResponseId}`
                        : e2eResult.recordedError
                        ? 'Write Error'
                        : 'Dry-run'}
                    </span>
                  </div>
                  {e2eResult.trackedRunnerUrl && (
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-mono text-[11px] text-slate-600 truncate">
                        {e2eResult.trackedRunnerUrl}
                      </p>
                      <button
                        type="button"
                        onClick={() => onCopyLink(e2eResult.trackedRunnerUrl)}
                        className="text-[11px] font-semibold text-slate-800 hover:underline shrink-0 cursor-pointer"
                      >
                        Copy
                      </button>
                    </div>
                  )}
                  {e2eResult.recordedError && (
                    <p className="font-mono text-[11px] text-red-700">{e2eResult.recordedError}</p>
                  )}
                </div>

                {/* Step 3: Exit Redirect Probe */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">
                      3. Exit Redirect Probe ({e2eResult.selectedOutcome})
                    </span>
                    {e2eResult.exitProbe ? (
                      <span
                        className={`font-mono font-bold ${
                          e2eResult.exitProbe.verified ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        HTTP {e2eResult.exitProbe.httpStatus || 'ERR'} ({e2eResult.exitProbe.latencyMs}ms)
                      </span>
                    ) : (
                      <span className="font-mono text-slate-500">No template</span>
                    )}
                  </div>
                  <p className="font-mono text-[11px] text-slate-700 break-all">
                    {e2eResult.resolvedExitUrls[e2eResult.selectedOutcome] ||
                      'No exit URL configured for this outcome.'}
                  </p>
                  {e2eResult.exitProbe?.error && (
                    <p className="font-mono text-[11px] text-red-700">{e2eResult.exitProbe.error}</p>
                  )}
                </div>

                {/* Step 4: Server-Side Webhook Dispatch */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">4. Live Webhook Dispatch</span>
                    <span className="font-mono font-bold text-slate-800 tabular-nums">
                      {e2eResult.webhookDispatch
                        ? `${e2eResult.webhookDispatch.dispatchedCount}/${e2eResult.webhookDispatch.totalAttempted} delivered`
                        : '—'}
                    </span>
                  </div>
                  {e2eResult.webhookDispatch?.note && (
                    <p className="text-[11px] text-slate-600">{e2eResult.webhookDispatch.note}</p>
                  )}
                  {e2eResult.webhookDispatch?.results.map((wh) => (
                    <div
                      key={wh.webhookId || wh.name}
                      className="flex items-center justify-between font-mono text-[11px] bg-white border border-slate-200 rounded px-2.5 py-1.5"
                    >
                      <span className="truncate pr-2 text-slate-800">{wh.name}</span>
                      <span className={wh.delivered ? 'text-emerald-700 font-bold' : 'text-red-700 font-bold'}>
                        {wh.delivered
                          ? `HTTP ${wh.httpStatus} (${wh.latencyMs}ms)`
                          : wh.error || `HTTP ${wh.httpStatus}`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION 5: INTERACTIVE JUMPER BUILDER */}
      {activeTab === 'generator' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <p className="text-xs font-mono text-emerald-700 mb-1">
                {isAdmin ? 'Baul.app Engine · Live Token Replacer' : 'Router Link Builder · Dynamic Macro Replacer'}
              </p>
              <h2 className="font-display text-xl font-bold text-slate-900">
                Interactive Jumper Builder
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Build tracked respondent jumper links with dynamic tokens and provider exit templates.
              </p>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Target Router Template ({visibleRouters.length})
              </label>
              <select
                value={selectedRouter.id}
                onChange={(e) => {
                  const found = visibleRouters.find((m) => m.id === e.target.value);
                  if (found) setSelectedRouter(found);
                }}
                className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-semibold"
              >
                {visibleRouters.map((m) => (
                  <option key={m.id} value={m.id}>
                    {scrubWhiteLabel(m.name, isAdmin)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1 font-mono">pid / Study ID</label>
              <input
                type="text"
                value={genPid}
                onChange={(e) => setGenPid(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-slate-50 focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1 font-mono">psid / Respondent ID</label>
              <input
                type="text"
                value={genPsid}
                onChange={(e) => setGenPsid(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-slate-50 focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1 font-mono">mid / Market Locale</label>
              <input
                type="text"
                value={genMid}
                onChange={(e) => setGenMid(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-slate-50 focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1 font-mono">sid / Supplier Tag</label>
              <input
                type="text"
                value={genSid}
                onChange={(e) => setGenSid(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-slate-50 focus:bg-white"
              />
            </div>
          </div>

          <div className="bg-slate-900 text-white rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-emerald-400 font-mono font-semibold flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5" />
                <span>Generated Inbound Jumper Link</span>
              </span>
              <span className="font-mono text-slate-400">Tokens Resolved</span>
            </div>
            <p className="font-mono text-xs text-slate-200 break-all select-all leading-relaxed bg-slate-800 p-3 rounded-lg border border-slate-700">
              {scrubWhiteLabel(generatedJumperUrl, isAdmin)}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => onCopyLink(scrubWhiteLabel(generatedJumperUrl, isAdmin))}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-900 bg-emerald-400 hover:bg-emerald-300 rounded-lg cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Jumper Link</span>
              </button>
              <a
                href={scrubWhiteLabel(generatedJumperUrl, isAdmin)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 rounded-lg border border-slate-700"
              >
                <span>Open Generated URL</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Corresponding Exit Redirects
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {selectedRouter.outputs.map((out) => {
                const resolvedOut = resolveOutcomeRedirectUrl(
                  scrubWhiteLabel(out.urlTemplate, isAdmin),
                  { psid: genPsid, pid: genPid, rid: genPsid, id: genPsid, mid: genMid, sid: genSid },
                  out.outcome
                );
                return (
                  <div key={out.outcome} className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-900">{out.outcome}</span>
                      {out.codeName && (
                        <span className="font-mono text-[11px] text-blue-700">{out.codeName}</span>
                      )}
                    </div>
                    <p className="font-mono text-xs text-slate-600 break-all select-all">
                      {resolvedOut || scrubWhiteLabel(out.urlTemplate, isAdmin)}
                    </p>
                    <button
                      type="button"
                      onClick={() => onCopyLink(resolvedOut || scrubWhiteLabel(out.urlTemplate, isAdmin))}
                      className="text-[11px] font-semibold text-slate-700 hover:underline pt-1 cursor-pointer block"
                    >
                      Copy Exit URL
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 6: TOKENS REFERENCE */}
      {activeTab === 'tokens' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900">
              {isAdmin ? 'Baul.app Tokens & Syntax Library' : 'Router Tokens & Macro Syntax Library'}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Standard replacement macros and query string token conventions across market research routers.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {matchedTokens.map((t) => (
              <div key={t.token} className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
                <span className="font-mono text-sm font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 inline-block">
                  {t.token}
                </span>
                <h4 className="font-semibold text-slate-900 text-xs">{t.name}</h4>
                <p className="text-xs text-slate-600 leading-relaxed">{t.description}</p>
                <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-[11px] font-mono text-slate-500">
                  <span>Fallback: {t.fallback}</span>
                  <button
                    type="button"
                    onClick={() => onCopyLink(t.syntax)}
                    className="hover:text-slate-900 cursor-pointer font-sans text-xs font-semibold"
                  >
                    Copy
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION 4B: INTERACTIVE JUMPER SIMULATION SANDBOX */}
      {activeTab === 'sandbox' && (
        <JumperSimulationSandbox
          isAdmin={isAdmin}
          routers={visibleRouters}
          userDataSources={userDataSources}
          userSurveys={userSurveys}
          onCopyLink={onCopyLink}
        />
      )}

      {/* SECTION 4C: ADVANCED ROUTER LATENCY & ERROR RATE ANALYTICS */}
      {activeTab === 'analytics' && <RouterAnalyticsTab isAdmin={isAdmin} />}

      {/* SECTION 7: JUMPER TIPS & BEST PRACTICES */}
      {activeTab === 'tips' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900">
              Jumper Quality & Fieldwork Security Tips
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Operational guidelines for maintaining supplier score, hash integrity, and clean fieldwork exits.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {matchedTips.map((tip, idx) => (
              <div key={idx} className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Lightbulb className="w-4 h-4 text-amber-600 shrink-0" />
                    <span className="text-xs font-bold text-slate-900">
                      {scrubWhiteLabel(tip.title, isAdmin)}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-slate-500">{tip.category}</span>
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  {scrubWhiteLabel(tip.tip, isAdmin)}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
      {dbBulkEditOpen && onBatchUpdateDataSources && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Bulk Edit {selectedDbSourceIds.size} Workspace Data Source(s)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Only populated fields will override existing settings across selected records.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDbBulkEditOpen(false)}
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
                  value={dbBulkEditStatus}
                  onChange={(e) => setDbBulkEditStatus(e.target.value as 'skip' | DataSourceStatus)}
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
                  value={dbBulkEditProvider}
                  onChange={(e) => setDbBulkEditProvider(e.target.value as '' | ProviderType)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">Keep existing provider</option>
                  {(['Cint', 'Samplicio', 'Spectrum', 'Qualtrics', 'Dynata', 'Custom'] as ProviderType[]).map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Complete Redirect URL (optional)
              </label>
              <input
                type="url"
                value={dbBulkEditCompleteUrl}
                onChange={(e) => setDbBulkEditCompleteUrl(e.target.value)}
                placeholder="Leave blank to keep existing"
                className="w-full px-3 py-2 font-mono text-xs border border-slate-200 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Notes Override (optional)
              </label>
              <textarea
                rows={2}
                value={dbBulkEditNotes}
                onChange={(e) => setDbBulkEditNotes(e.target.value)}
                placeholder="Leave blank to keep existing notes"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setDbBulkEditOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={dbBulkBusy}
                onClick={async () => {
                  const patch: {
                    status?: DataSourceStatus;
                    providerType?: ProviderType;
                    redirectCompleteUrl?: string;
                    notes?: string;
                  } = {};
                  if (dbBulkEditStatus !== 'skip') patch.status = dbBulkEditStatus;
                  if (dbBulkEditProvider) patch.providerType = dbBulkEditProvider;
                  if (dbBulkEditCompleteUrl.trim()) {
                    patch.redirectCompleteUrl = dbBulkEditCompleteUrl.trim();
                  }
                  if (dbBulkEditNotes.trim()) patch.notes = dbBulkEditNotes.trim();
                  if (Object.keys(patch).length === 0) {
                    setDbBulkEditOpen(false);
                    return;
                  }
                  setDbBulkBusy(true);
                  try {
                    await onBatchUpdateDataSources(Array.from(selectedDbSourceIds), patch);
                    setDbBulkEditOpen(false);
                    setSelectedDbSourceIds(new Set());
                  } finally {
                    setDbBulkBusy(false);
                  }
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {dbBulkBusy ? 'Updating...' : `Apply to ${selectedDbSourceIds.size} Source(s)`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
