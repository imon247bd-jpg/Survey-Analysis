import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Activity,
  AlertTriangle,
  AppWindow,
  ArrowLeft,
  Bell,
  BookOpen,
  Bot,
  Box,
  Carrot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  Copy,
  Crown,
  Database,
  Download,
  ExternalLink,
  Flame,
  FlaskConical,
  Gauge,
  Globe,
  Grid2x2,
  Headphones,
  Home,
  KeyRound,
  Layers,
  LayoutGrid,
  Leaf,
  Lock,
  LogOut,
  Mail,
  Megaphone,
  MessageSquare,
  Mic,
  Microscope,
  Network,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  Rocket,
  Search,
  Send,
  Settings,
  Shield,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Sprout,
  Star,
  Trash2,
  TrendingUp,
  Users,
  Wand2,
  Waves,
  X,
  Zap,
} from 'lucide-react';
import type {
  DataSourceDoc,
  DataSourceStatus,
  ProviderType,
  RouterAccessMode,
  UserRole,
  WorkspaceTab,
} from '../types/survey';
import type { BaulRouterItem, RouterCapabilityMode } from '../types/jumper';
import { filterRoutersByAccess } from '../lib/accessPolicy';
import { BAUL_ROUTER_MODULES } from '../data/baulRoutersData';
import {
  getModulesForRouter,
  smartExtractTokensFromInput,
  type FaulCryptoAlgorithm,
  type FaulSubModuleSpec,
} from '../data/faulModulesData';
import {
  buildCustomModuleSpec,
  extractCustomFaulModules,
  fromDataSourceToCustomModuleMeta,
  toDataSourceInputFromFaulModule,
  type CustomJumperFormInput,
} from '../lib/faulCustomModules';
import {
  buildWorkspaceConfigBundle,
  downloadJsonBundle,
  exportCatalogToCsvTables,
} from '../lib/configExporter';
import {
  applyRespondentMacroToUrl,
  RESPONDENT_MACRO_PRESETS,
  triggerCsvDownload,
} from '../lib/urlRouter';
import { BulkActionBar } from './BulkActionBar';
import { GeminiChatWidget } from './GeminiChatWidget';
import { LookIntoBaulModal } from './LookIntoBaulModal';
import { ParamsMethodsGeneratorModal } from './ParamsMethodsGeneratorModal';
import { S2SLedgerPanel } from './S2SLedgerPanel';
import { BatchUrlExtractorPanel } from './BatchUrlExtractorPanel';
import type { BaulLookupFinding, BaulLookupFilters } from '../lib/baulLookupEngine';
import {
  CORE_METHOD_TOGGLES,
  CORE_PRIORITY_PARAM_KEYS,
  buildFullMethodsCatalog,
  buildFullParamsCatalog,
  generateValueForParam,
  synthesizeParamsAndMethods,
} from '../lib/paramsMethodsGenerator';
import {
  evaluateRouterCompliance,
  extractRawQueryKeys,
  sanitizeWhiteLabelText,
} from '../lib/routerCompliance';
import { logComplianceEvent } from '../lib/firestoreService';

interface ImportSourcePayload {
  id?: string;
  ownerId?: string;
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

interface ProbeSummary {
  url: string;
  status: string;
  httpStatus: number;
  latencyMs: number;
  finalUrl: string;
  redirectChain: string[];
  error?: string;
}

interface DispatchVerification {
  loading: boolean;
  outcome: string;
  verified?: boolean;
  httpStatus?: number;
  latencyMs?: number;
  snippet?: string;
  error?: string;
}

interface ModuleCommentItem {
  id: string;
  author: string;
  routerCode: string;
  moduleName: string;
  text: string;
  createdAt: string;
}

interface JumperHistoryItem {
  id: string;
  routerId: string;
  routerTitle: string;
  moduleId: string;
  moduleName: string;
  rawInput: string;
  primaryToken: string;
  completeUrl: string;
  terminateUrl: string;
  quotafullUrl: string;
  httpStatus?: number;
  createdAt: string;
}

interface FaulAppConsoleProps {
  user: User;
  userRole: UserRole;
  isAdmin: boolean;
  routerAccessMode?: RouterAccessMode;
  allowedRouterIds?: string[];
  accessExpiresAt?: string;
  userDataSources: DataSourceDoc[];
  onSwitchWorkspaceTab: (
    tab: WorkspaceTab,
    jumperSubTab?: 'all' | 'surveys' | 'endpoints' | 'routers' | 'bulk_dispatch'
  ) => void;
  onSaveDataSource: (payload: ImportSourcePayload) => Promise<void>;
  onDeleteDataSource?: (sourceId: string) => Promise<void>;
  onBatchUpdateDataSources?: (
    sourceIds: string[],
    patch: {
      status?: DataSourceStatus;
      providerType?: ProviderType;
      customFaulStatus?: 'operational' | 'maintenance';
    }
  ) => Promise<void>;
  onBatchDeleteDataSources?: (sourceIds: string[]) => Promise<void>;
  onOpenExportConfigs?: () => void;
  onOpenCloudHosting?: () => void;
  hostingConnectionsCount?: number;
  onCopyLink: (url: string) => void;
  onOpenWebhooks: () => void;
  onOpenTeamRoles: () => void;
  onSignOut: () => void;
}

interface DarkRouterVisual {
  icon: React.ComponentType<{ className?: string }>;
  iconColor: string;
  tileClass: string;
}

const DARK_ROUTER_VISUALS: Record<string, DarkRouterVisual> = {
  baul_inicio: { icon: Home, iconColor: 'text-slate-300', tileClass: 'bg-slate-800/80 border-slate-700' },
  baul_cint: { icon: TrendingUp, iconColor: 'text-emerald-400', tileClass: 'bg-indigo-500/15 border-indigo-500/30' },
  baul_cint_v2: { icon: SlidersHorizontal, iconColor: 'text-indigo-400', tileClass: 'bg-violet-500/15 border-violet-500/30' },
  baul_enrutadores_adicionales: { icon: Layers, iconColor: 'text-emerald-400', tileClass: 'bg-emerald-500/15 border-emerald-500/30' },
  baul_ssi_dkr: { icon: Shield, iconColor: 'text-amber-400', tileClass: 'bg-amber-500/15 border-amber-500/30' },
  baul_ssi_dkr2: { icon: Lock, iconColor: 'text-amber-400', tileClass: 'bg-yellow-500/15 border-yellow-500/30' },
  baul_toluna: { icon: Users, iconColor: 'text-fuchsia-400', tileClass: 'bg-purple-500/15 border-purple-500/30' },
  baul_samplicio: { icon: FlaskConical, iconColor: 'text-emerald-400', tileClass: 'bg-emerald-500/15 border-emerald-500/30' },
  baul_spectrum: { icon: Radio, iconColor: 'text-teal-400', tileClass: 'bg-teal-500/15 border-teal-500/30' },
  baul_spectrum_2: { icon: Activity, iconColor: 'text-cyan-400', tileClass: 'bg-cyan-500/15 border-cyan-500/30' },
  baul_research_today: { icon: Microscope, iconColor: 'text-sky-400', tileClass: 'bg-sky-500/15 border-sky-500/30' },
  baul_prodege: { icon: Star, iconColor: 'text-blue-400', tileClass: 'bg-blue-500/15 border-blue-500/30' },
  baul_samplecube: { icon: Box, iconColor: 'text-rose-400', tileClass: 'bg-emerald-500/15 border-emerald-500/30' },
  baul_opinion_network: { icon: MessageSquare, iconColor: 'text-rose-400', tileClass: 'bg-rose-500/15 border-rose-500/30' },
  baul_jumpers_internos: { icon: Shuffle, iconColor: 'text-cyan-400', tileClass: 'bg-orange-500/15 border-orange-500/30' },
  baul_edgeapi: { icon: Zap, iconColor: 'text-amber-400', tileClass: 'bg-sky-500/15 border-sky-500/30' },
  baul_paradigsample: { icon: Network, iconColor: 'text-violet-300', tileClass: 'bg-purple-500/15 border-purple-500/30' },
  baul_samplicity: { icon: Grid2x2, iconColor: 'text-emerald-400', tileClass: 'bg-teal-500/15 border-teal-500/30' },
  baul_wisesample: { icon: Sprout, iconColor: 'text-emerald-400', tileClass: 'bg-emerald-500/15 border-emerald-500/30' },
  baul_emi_rs: { icon: Mail, iconColor: 'text-indigo-400', tileClass: 'bg-indigo-500/15 border-indigo-500/30' },
  baul_eliteopinio: { icon: Crown, iconColor: 'text-purple-400', tileClass: 'bg-purple-500/15 border-purple-500/30' },
  baul_dashmr: { icon: Gauge, iconColor: 'text-sky-400', tileClass: 'bg-sky-500/15 border-sky-500/30' },
  baul_mindsharesurveys: { icon: Send, iconColor: 'text-teal-400', tileClass: 'bg-teal-500/15 border-teal-500/30' },
  baul_gowebsurveys: { icon: Globe, iconColor: 'text-emerald-400', tileClass: 'bg-emerald-500/15 border-emerald-500/30' },
  baul_roirocket: { icon: Rocket, iconColor: 'text-rose-400', tileClass: 'bg-rose-500/15 border-rose-500/30' },
  baul_sayso: { icon: Mic, iconColor: 'text-violet-400', tileClass: 'bg-violet-500/15 border-violet-500/30' },
  baul_cpx: { icon: Flame, iconColor: 'text-amber-400', tileClass: 'bg-amber-500/15 border-amber-500/30' },
  baul_qualtrics: { icon: Compass, iconColor: 'text-blue-400', tileClass: 'bg-blue-500/15 border-blue-500/30' },
  baul_dynata_v2: { icon: Carrot, iconColor: 'text-orange-400', tileClass: 'bg-orange-500/15 border-orange-500/30' },
  baul_bitlabs: { icon: Leaf, iconColor: 'text-emerald-400', tileClass: 'bg-emerald-500/15 border-emerald-500/30' },
  baul_theoremreach: { icon: Waves, iconColor: 'text-cyan-400', tileClass: 'bg-cyan-500/15 border-cyan-500/30' },
};

function getDarkVisual(id: string): DarkRouterVisual {
  return (
    DARK_ROUTER_VISUALS[id] || {
      icon: Layers,
      iconColor: 'text-slate-300',
      tileClass: 'bg-slate-800 border-slate-700',
    }
  );
}

function cleanLabel(router: BaulRouterItem, isAdmin: boolean): string {
  const raw = router.shortLabel || router.name.split(' - ')[0] || router.name;
  return sanitizeWhiteLabelText(raw, isAdmin);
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

const CORE_EXTENDED_IDS = new Set([
  'baul_wisesample',
  'baul_qualtrics',
  'baul_dynata_v2',
  'baul_bitlabs',
  'baul_theoremreach',
  'baul_pollfish',
  'baul_ipsos',
  'baul_kantar',
  'baul_innovatemr',
]);

export function FaulAppConsole({
  user,
  isAdmin,
  routerAccessMode = 'all',
  allowedRouterIds = [],
  accessExpiresAt = '',
  userDataSources,
  onSwitchWorkspaceTab,
  onSaveDataSource,
  onDeleteDataSource,
  onBatchUpdateDataSources,
  onBatchDeleteDataSources,
  onOpenExportConfigs,
  onOpenCloudHosting,
  hostingConnectionsCount = 0,
  onCopyLink,
  onOpenWebhooks,
  onOpenTeamRoles,
  onSignOut,
}: FaulAppConsoleProps) {
  const directoryBrand = isAdmin ? 'baul.app' : 'SurveyDB-01';
  const appBrandLabel = isAdmin ? 'FAUL.APP' : 'SurveyDB-01';
  const visibleRouters = useMemo(() => {
    const base = isAdmin
      ? BAUL_ROUTER_MODULES
      : BAUL_ROUTER_MODULES.filter((r) => r.id !== 'baul_inicio');
    return filterRoutersByAccess(
      base,
      { routerAccessMode, allowedRouterIds },
      isAdmin
    );
  }, [isAdmin, routerAccessMode, allowedRouterIds]);

  // Preferences persisted in localStorage
  const [defaultStartView, setDefaultStartView] = useState<'workspace' | 'modules'>(() => {
    try {
      const saved = localStorage.getItem('faul_default_view_v1');
      return saved === 'modules' ? 'modules' : 'workspace';
    } catch {
      return 'workspace';
    }
  });
  const [autoInspectUrls, setAutoInspectUrls] = useState<boolean>(() => {
    try {
      return localStorage.getItem('faul_auto_inspect_v1') === 'true';
    } catch {
      return false;
    }
  });

  const [viewMode, setViewMode] = useState<'workspace' | 'modules' | 's2s_ledger' | 'batch_extract'>(defaultStartView);

  const defaultCint = useMemo(
    () => visibleRouters.find((r) => r.id === 'baul_cint') || visibleRouters[0] || BAUL_ROUTER_MODULES[1],
    [visibleRouters]
  );

  const [selectedRouter, setSelectedRouter] = useState<BaulRouterItem>(defaultCint);

  useEffect(() => {
    if (!isAdmin && visibleRouters.length > 0 && !visibleRouters.some((r) => r.id === selectedRouter.id)) {
      setSelectedRouter(visibleRouters[0]);
    }
  }, [isAdmin, visibleRouters, selectedRouter.id]);

  // Hydrate synced custom jumpers / module overrides stored in Firestore dataSources
  const customModulesByRouter = useMemo(
    () => extractCustomFaulModules(userDataSources),
    [userDataSources]
  );
  const allCustomModuleDocs = useMemo(
    () => userDataSources.filter((ds) => Boolean(fromDataSourceToCustomModuleMeta(ds))),
    [userDataSources]
  );

  // Persisted per-module maintenance overrides (built-in + custom) while preserving full editability & testing
  const [moduleStatusOverrides, setModuleStatusOverrides] = useState<
    Record<string, 'operational' | 'maintenance'>
  >(() => {
    try {
      const raw = localStorage.getItem('faul_module_status_overrides_v1');
      return raw ? (JSON.parse(raw) as Record<string, 'operational' | 'maintenance'>) : {};
    } catch {
      return {};
    }
  });
  const [gridMaintFilterOnly, setGridMaintFilterOnly] = useState(false);

  const toggleSubModuleMaintenance = (mod: FaulSubModuleSpec) => {
    const nextStatus: 'operational' | 'maintenance' =
      mod.status === 'maintenance' ? 'operational' : 'maintenance';
    setModuleStatusOverrides((prev) => {
      const updated = { ...prev, [mod.id]: nextStatus };
      try {
        localStorage.setItem('faul_module_status_overrides_v1', JSON.stringify(updated));
      } catch {
        // ignore storage quota errors
      }
      return updated;
    });
    if (mod.sourceDocId && onBatchUpdateDataSources) {
      void onBatchUpdateDataSources([mod.sourceDocId], {
        status: nextStatus === 'maintenance' ? 'maintenance' : 'active',
        customFaulStatus: nextStatus,
      });
    }
  };

  const routerSubModules = useMemo(() => {
    const builtIn = getModulesForRouter(selectedRouter);
    const customList = customModulesByRouter.get(selectedRouter.id) || [];
    const customSpecs = customList.map((meta) => buildCustomModuleSpec(meta, selectedRouter));
    return [...builtIn, ...customSpecs].map((m) => ({
      ...m,
      status: moduleStatusOverrides[m.id] || m.status,
    }));
  }, [selectedRouter, customModulesByRouter, moduleStatusOverrides]);

  const routerMaintenanceCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of visibleRouters) {
      const builtIn = getModulesForRouter(r);
      const customList = customModulesByRouter.get(r.id) || [];
      const allMods = [
        ...builtIn.map((m) => moduleStatusOverrides[m.id] || m.status),
        ...customList.map((c) => moduleStatusOverrides[`custom_${c.sourceDoc.id}`] || c.status),
      ];
      const count = allMods.filter((st) => st === 'maintenance').length;
      if (count > 0) map.set(r.id, count);
    }
    return map;
  }, [visibleRouters, customModulesByRouter, moduleStatusOverrides]);

  const [selectedModuleId, setSelectedModuleId] = useState<string>(() => {
    const cintSpecs = getModulesForRouter(defaultCint);
    return cintSpecs.find((m) => m.name === 'Web Apinn')?.id || cintSpecs[0]?.id || 'cint_web_apinn';
  });

  const activeModule: FaulSubModuleSpec = useMemo(() => {
    return routerSubModules.find((m) => m.id === selectedModuleId) || routerSubModules[0];
  }, [routerSubModules, selectedModuleId]);

  // Collapsible View Modules switcher, Custom Jumper modal, Assistant drawer, and bulk selections
  const [showModuleChips, setShowModuleChips] = useState(true);
  const [moduleChipFilter, setModuleChipFilter] = useState('');
  const [showCustomManager, setShowCustomManager] = useState(false);
  const [selectedCustomIds, setSelectedCustomIds] = useState<string[]>([]);
  const [selectedHistoryIds, setSelectedHistoryIds] = useState<string[]>([]);
  const [historyFilterQuery, setHistoryFilterQuery] = useState('');
  const [showAssistantDrawer, setShowAssistantDrawer] = useState(false);
  const [showParamsMethodsModal, setShowParamsMethodsModal] = useState(false);
  const [paramsMethodsSeedQuery, setParamsMethodsSeedQuery] = useState<string | null>(null);
  const [lookIntoBaulState, setLookIntoBaulState] = useState<{
    open: boolean;
    initialQuery: string;
    initialProvider: string;
    initialStatus: BaulLookupFilters['status'];
    initialScope: BaulLookupFilters['scope'];
    initialMode: BaulLookupFilters['mode'];
    sourceContextLabel: string;
  }>({
    open: false,
    initialQuery: '',
    initialProvider: 'ALL',
    initialStatus: 'ALL',
    initialScope: 'all',
    initialMode: 'ALL',
    sourceContextLabel: '',
  });

  const openLookIntoBaul = (opts?: {
    query?: string;
    provider?: string;
    status?: BaulLookupFilters['status'];
    scope?: BaulLookupFilters['scope'];
    mode?: BaulLookupFilters['mode'];
    sourceContextLabel?: string;
  }) => {
    setLookIntoBaulState({
      open: true,
      initialQuery: opts?.query ?? '',
      initialProvider: opts?.provider ?? 'ALL',
      initialStatus: opts?.status ?? 'ALL',
      initialScope: opts?.scope ?? 'all',
      initialMode: opts?.mode ?? 'ALL',
      sourceContextLabel: opts?.sourceContextLabel ?? appBrandLabel,
    });
  };

  const handleApplyBaulFinding = (finding: BaulLookupFinding, queryOrToken?: string) => {
    setSelectedRouter(finding.router);
    setSelectedModuleId(finding.module.id);
    setViewMode('workspace');
    setRecentRouterId(finding.router.id);
    setManualFieldValues({});
    setSessionElapsedSeconds(0);
    if (queryOrToken && queryOrToken.trim()) {
      handleJumperInputChange(queryOrToken.trim());
    }
    setSavedNotice(
      `Applied ${directoryBrand} finding "${sanitizeWhiteLabelText(finding.routerLabel, isAdmin)} · ${finding.module.name}" with ${directoryBrand} tips.`
    );
    setTimeout(() => setSavedNotice(null), 3500);
  };

  const makeDefaultJumperForm = (router: BaulRouterItem): CustomJumperFormInput => ({
    routerId: router.id,
    routerLabel: cleanLabel(router, isAdmin),
    providerType: mapProviderType(router.provider),
    moduleName: '',
    group: 'generators',
    status: 'operational',
    primaryFieldKey: router.inputs[0]?.param || 'psid',
    trackedParams: router.inputs.map((i) => i.param).slice(0, 6),
    regexPattern: '',
    baseUrl: router.baseUrl,
    redirectCompleteUrl:
      router.outputs[0]?.urlTemplate || `${router.baseUrl}?status=complete&psid={psid}`,
    redirectTerminateUrl:
      router.outputs[1]?.urlTemplate || `${router.baseUrl}?status=terminate&psid={psid}`,
    redirectQuotafullUrl:
      router.outputs[2]?.urlTemplate || `${router.baseUrl}?status=quotafull&psid={psid}`,
    callbackUrl: `${router.baseUrl}?status=security&psid={psid}`,
    notes: '',
  });

  const [showAddJumperModal, setShowAddJumperModal] = useState(false);
  const [jumperForm, setJumperForm] = useState<CustomJumperFormInput>(() =>
    makeDefaultJumperForm(defaultCint)
  );
  const [savingCustomJumper, setSavingCustomJumper] = useState(false);
  const [customModalError, setCustomModalError] = useState<string | null>(null);

  const [recentRouterId, setRecentRouterId] = useState<string>(() => {
    try {
      return localStorage.getItem('faul_recent_router_v1') || 'baul_spectrum';
    } catch {
      return 'baul_spectrum';
    }
  });

  // Pinned / Favorite routers
  const [pinnedRouterIds, setPinnedRouterIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('faul_pinned_routers_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return ['baul_cint', 'baul_ssi_dkr', 'baul_samplicio', 'baul_spectrum'];
  });
  const [gridFilterMode, setGridFilterMode] = useState<'all' | 'pinned'>('all');

  useEffect(() => {
    try {
      localStorage.setItem('faul_pinned_routers_v1', JSON.stringify(pinnedRouterIds));
    } catch {
      // ignore
    }
  }, [pinnedRouterIds]);

  const togglePinRouter = (id: string) => {
    setPinnedRouterIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [id, ...prev]
    );
  };

  // Dropdown states
  const [routerMenuOpen, setRouterMenuOpen] = useState(false);
  const [moduleMenuOpen, setModuleMenuOpen] = useState(false);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const routerMenuRef = useRef<HTMLDivElement>(null);
  const moduleMenuRef = useRef<HTMLDivElement>(null);
  const workspaceMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setRouterMenuOpen(false);
        setModuleMenuOpen(false);
        setWorkspaceMenuOpen(false);
      }
    };
    const handlePointer = (e: MouseEvent) => {
      const target = e.target as Node;
      if (routerMenuRef.current && !routerMenuRef.current.contains(target)) {
        setRouterMenuOpen(false);
      }
      if (moduleMenuRef.current && !moduleMenuRef.current.contains(target)) {
        setModuleMenuOpen(false);
      }
      if (workspaceMenuRef.current && !workspaceMenuRef.current.contains(target)) {
        setWorkspaceMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    document.addEventListener('mousedown', handlePointer);
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handlePointer);
    };
  }, []);

  // Available Modules grid search & toggle
  const [moduleGridSearch, setModuleGridSearch] = useState('');
  const [showExtendedGrid, setShowExtendedGrid] = useState(false);

  // Tips collapsible sections
  const [exampleTokenExpanded, setExampleTokenExpanded] = useState(false);
  const [exampleUrlExpanded, setExampleUrlExpanded] = useState(true);

  // Jumper search & extraction state
  const [jumperSearchInput, setJumperSearchInput] = useState('');
  const [manualFieldValues, setManualFieldValues] = useState<Record<string, string>>({});
  const [selectedMacro, setSelectedMacro] = useState<string>(() => {
    try {
      return localStorage.getItem('faul_default_macro_v1') || '';
    } catch {
      return '';
    }
  });
  const [copiedOutcome, setCopiedOutcome] = useState<string | null>(null);

  // Extra custom query params appended to generated exit links
  const [customExtraParams, setCustomExtraParams] = useState<{ key: string; value: string }[]>([]);
  const [newParamKey, setNewParamKey] = useState('');
  const [newParamVal, setNewParamVal] = useState('');

  // Crypto signer state
  const [showCryptoPanel, setShowCryptoPanel] = useState(false);
  const [cryptoAlgo, setCryptoAlgo] = useState<FaulCryptoAlgorithm>('hmac-sha256');
  const [cryptoSecret, setCryptoSecret] = useState('');
  const [cryptoResult, setCryptoResult] = useState<string | null>(null);
  const [computingCrypto, setComputingCrypto] = useState(false);

  useEffect(() => {
    if (activeModule.cryptoAlgorithm) {
      setCryptoAlgo(activeModule.cryptoAlgorithm);
    }
  }, [activeModule.cryptoAlgorithm]);

  // Dedicated inline Params & Methods Generator state (when activeModule ends with _params_methods_generator)
  const [inlineEnabledMethods, setInlineEnabledMethods] = useState<string[]>([
    'Gateway',
    'POSTBACK',
  ]);
  const [inlineAutoBaul, setInlineAutoBaul] = useState(true);
  const [inlineBaulCrossStatus, setInlineBaulCrossStatus] = useState<{
    loading: boolean;
    checkedAt?: string;
    tipMatchedParams: string[];
    detectedPatterns: string[];
  }>({
    loading: false,
    tipMatchedParams: [],
    detectedPatterns: [],
  });

  const inlineParamsCatalog = useMemo(
    () => buildFullParamsCatalog(visibleRouters),
    [visibleRouters]
  );
  const inlineMethodsCatalog = useMemo(
    () => buildFullMethodsCatalog(visibleRouters),
    [visibleRouters]
  );

  // Live probe & dispatch verification state
  const [probingLive, setProbingLive] = useState(false);
  const [liveProbeResult, setLiveProbeResult] = useState<ProbeSummary | null>(null);
  const [discoveredExitUrls, setDiscoveredExitUrls] = useState<string[]>([]);
  const [dispatchState, setDispatchState] = useState<Record<string, DispatchVerification>>({});
  const [savingToDb, setSavingToDb] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  // QA Compliance Session Timer & Parity Sync
  const [sessionElapsedSeconds, setSessionElapsedSeconds] = useState(0);
  const [paritySyncing, setParitySyncing] = useState(false);
  const [paritySyncSummary, setParitySyncSummary] = useState<{
    syncedCount: number;
    parityVersion: string;
    syncedAt: string;
  } | null>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      setSessionElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Footer & Utility Drawers
  const [activeModal, setActiveModal] = useState<
    null | 'announcements' | 'chat' | 'tutorials' | 'support' | 'settings' | 'history'
  >(null);

  // Jumper History Log persisted in localStorage
  const [jumperHistory, setJumperHistory] = useState<JumperHistoryItem[]>(() => {
    try {
      const raw = localStorage.getItem('faul_jumper_history_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.slice(0, 100);
      }
    } catch {
      // ignore
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem('faul_jumper_history_v1', JSON.stringify(jumperHistory.slice(0, 100)));
    } catch {
      // ignore
    }
  }, [jumperHistory]);

  // Comments / Chat Group local persistence
  const [comments, setComments] = useState<ModuleCommentItem[]>(() => {
    try {
      const cached = localStorage.getItem('faul_module_comments_v1');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [
      {
        id: 'c_init_1',
        author: 'SURVEYMM',
        routerCode: 'CINT',
        moduleName: 'Web Apinn',
        text: 'UUID 8-4-4-4-12 auto-detects cleanly when pasting full Cint start URLs with &rvsid= and &ssid=.',
        createdAt: new Date(Date.now() - 3600_000).toISOString(),
      },
    ];
  });
  const [commentDraft, setCommentDraft] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem('faul_module_comments_v1', JSON.stringify(comments.slice(0, 80)));
    } catch {
      // ignore
    }
  }, [comments]);

  const selectRouterAndModule = (router: BaulRouterItem, capMode?: RouterCapabilityMode | string) => {
    if (router.id === 'baul_inicio') {
      setViewMode('modules');
      setRouterMenuOpen(false);
      return;
    }
    if (!isAdmin && !visibleRouters.some((r) => r.id === router.id)) {
      return;
    }

    setSelectedRouter(router);
    setViewMode('workspace');
    setRecentRouterId(router.id);
    try {
      localStorage.setItem('faul_recent_router_v1', router.id);
    } catch {
      // ignore
    }

    const specs = getModulesForRouter(router);
    let targetSpec = specs[0];
    if (capMode) {
      const match = specs.find((s) => s.name.toLowerCase() === capMode.toLowerCase());
      if (match) targetSpec = match;
      else if (capMode === 'Generator') {
        targetSpec = specs.find((s) => s.group === 'generators') || specs[0];
      }
    } else if (router.id === 'baul_cint') {
      targetSpec = specs.find((s) => s.name === 'Web Apinn') || specs[0];
    }

    setSelectedModuleId(targetSpec.id);
    setManualFieldValues({});
    setLiveProbeResult(null);
    setDiscoveredExitUrls([]);
    setDispatchState({});
    setCryptoResult(null);
    setSessionElapsedSeconds(0);
    setRouterMenuOpen(false);
    setModuleMenuOpen(false);
  };

  const handleSelectModuleSpec = (spec: FaulSubModuleSpec) => {
    setSelectedModuleId(spec.id);
    setManualFieldValues({});
    setLiveProbeResult(null);
    setDiscoveredExitUrls([]);
    setDispatchState({});
    setCryptoResult(null);
    setSessionElapsedSeconds(0);
    setModuleMenuOpen(false);
  };

  // Smart extraction computation
  const extraction = useMemo(
    () => smartExtractTokensFromInput(jumperSearchInput, manualFieldValues, activeModule),
    [jumperSearchInput, manualFieldValues, activeModule]
  );

  const extraParamsMap = useMemo(() => {
    const map: Record<string, string> = {};
    customExtraParams.forEach((p) => {
      if (p.key.trim() && p.value.trim()) {
        map[p.key.trim()] = p.value.trim();
      }
    });
    return map;
  }, [customExtraParams]);

  const complianceEval = useMemo(() => {
    const mergedParams = { ...extraParamsMap, ...extraction.extractedParams };
    const rawKeys = Array.from(
      new Set([
        ...extractRawQueryKeys(jumperSearchInput),
        ...Object.keys(mergedParams),
      ])
    );
    const sigKey = activeModule.signatureFieldKey || 'hash';
    const sigValue =
      cryptoResult ||
      manualFieldValues[sigKey] ||
      mergedParams[sigKey] ||
      mergedParams.hash ||
      mergedParams.K2 ||
      '';
    return evaluateRouterCompliance({
      router: selectedRouter,
      elapsedSeconds: sessionElapsedSeconds,
      extractedParams: mergedParams,
      rawQueryKeys: rawKeys,
      signatureValue: sigValue,
    });
  }, [
    selectedRouter,
    sessionElapsedSeconds,
    extraParamsMap,
    extraction.extractedParams,
    jumperSearchInput,
    activeModule.signatureFieldKey,
    cryptoResult,
    manualFieldValues,
  ]);

  const handleSyncAllRoutersParity = async () => {
    if (!isAdmin || paritySyncing) return;
    setParitySyncing(true);
    try {
      const payloadRouters = BAUL_ROUTER_MODULES.filter((r) => r.id !== 'baul_inicio').map((r) => ({
        id: r.id,
        code: r.routerCode || r.id,
        routerCode: r.routerCode || r.id,
        name: r.name,
        provider: r.provider,
        url: r.baulModuleUrl || r.baseUrl,
        minLoiSeconds: r.minLoiSeconds ?? 45,
        signingMethod: r.signingMethod ?? 'none',
        securityExitCode: r.securityExitCode ?? '30',
        hasSecurityExit: Boolean(r.securityExitCode ?? '30'),
        s2sSupported: Boolean(r.s2sSupported),
        parityVersion: r.parityVersion ?? '2026.2',
        outputsCount: r.outputs.length,
      }));
      const res = await fetch('/api/baul/parity-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targets: payloadRouters,
          routers: payloadRouters,
          triggeredBy: user.email || user.uid,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        const syncedCount = data.syncedCount || payloadRouters.length;
        const parityVersion = data.parityVersion || '2026.2';
        setParitySyncSummary({
          syncedCount,
          parityVersion,
          syncedAt: data.syncedAt || new Date().toISOString(),
        });
        setSavedNotice(
          `Synchronized ${syncedCount} router schemas & callback specs (v${parityVersion}).`
        );
        setTimeout(() => setSavedNotice(null), 4000);
        void logComplianceEvent(user.uid, {
          actorEmail: user.email || '',
          eventType: 'parity_sync',
          routerId: 'all_routers',
          routerName: `${syncedCount} Router Schemas`,
          outcome: 'parity',
          elapsedSeconds: sessionElapsedSeconds,
          minLoiSeconds: 0,
          missingTokens: [],
          casingWarnings: [],
          compliancePassed: true,
          reason: `Synced ${syncedCount} upstream router modules (parity v${parityVersion}).`,
        });
      }
    } finally {
      setParitySyncing(false);
    }
  };

  const isParamsMethodsModuleActive = activeModule.id.endsWith('_params_methods_generator');

  const inlineGeneratorResult = useMemo(() => {
    if (!isParamsMethodsModuleActive) return null;
    const selectedKeys = Array.from(
      new Set([
        ...CORE_PRIORITY_PARAM_KEYS,
        ...activeModule.fields.map((f) => f.key),
        ...customExtraParams.map((p) => p.key),
      ])
    ).filter(Boolean);

    return synthesizeParamsAndMethods({
      router: selectedRouter,
      module: activeModule,
      routers: visibleRouters,
      userDataSources,
      paramsCatalog: inlineParamsCatalog,
      methodsCatalog: inlineMethodsCatalog,
      selectedParamKeys: selectedKeys,
      selectedMethodNames: inlineEnabledMethods,
      manualValues: { ...extraParamsMap, ...manualFieldValues },
      inboundRawText: jumperSearchInput,
      activeMacro: selectedMacro,
      isAdmin,
      computedHashOverride: cryptoResult || undefined,
    });
  }, [
    isParamsMethodsModuleActive,
    activeModule,
    customExtraParams,
    selectedRouter,
    visibleRouters,
    userDataSources,
    inlineParamsCatalog,
    inlineMethodsCatalog,
    inlineEnabledMethods,
    extraParamsMap,
    manualFieldValues,
    jumperSearchInput,
    selectedMacro,
    isAdmin,
    cryptoResult,
  ]);

  useEffect(() => {
    if (!isParamsMethodsModuleActive || !inlineAutoBaul || !inlineGeneratorResult) return;
    const timer = setTimeout(async () => {
      setInlineBaulCrossStatus((prev) => ({ ...prev, loading: true }));
      try {
        const res = await fetch('/api/faul/look-into-baul', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query: inlineGeneratorResult.reconstructedInputUrl,
            routerId: selectedRouter.id,
            moduleId: activeModule.id,
            useBaulTips: true,
            targetBaulUrls: inlineGeneratorResult.baulDirectoryMatches
              .slice(0, 3)
              .map((m) => m.baulModuleUrl),
            tipsHints: {
              paramHints: inlineGeneratorResult.entries.map((e) => e.key),
              summaryTips: [activeModule.tipSummary, ...selectedRouter.tips].slice(0, 4),
            },
          }),
        });
        if (res.ok) {
          const data = await res.json();
          setInlineBaulCrossStatus({
            loading: false,
            checkedAt: data.checkedAt || new Date().toISOString(),
            tipMatchedParams: Array.isArray(data.tipMatchedParams) ? data.tipMatchedParams : [],
            detectedPatterns: Array.isArray(data.detectedPatterns) ? data.detectedPatterns : [],
          });
        } else {
          setInlineBaulCrossStatus((prev) => ({ ...prev, loading: false }));
        }
      } catch {
        setInlineBaulCrossStatus((prev) => ({ ...prev, loading: false }));
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [
    isParamsMethodsModuleActive,
    inlineAutoBaul,
    inlineGeneratorResult,
    selectedRouter,
    activeModule,
  ]);

  const handleToggleInlineMethod = (methodName: string) => {
    const exists = inlineEnabledMethods.includes(methodName);
    setInlineEnabledMethods((prev) =>
      exists ? prev.filter((n) => n !== methodName) : [...prev, methodName]
    );
    if (!exists) {
      if (methodName === 'MD5 Hash Verification') setCryptoAlgo('md5');
      else if (methodName === 'HASH' && cryptoAlgo === 'md5') setCryptoAlgo('hmac-sha256');

      const toggleMeta = CORE_METHOD_TOGGLES.find((t) => t.name === methodName);
      if (toggleMeta) {
        const fieldKeysLower = new Set(activeModule.fields.map((f) => f.key.toLowerCase()));
        const nextManual = { ...manualFieldValues };
        const nextExtras = [...customExtraParams];
        for (const pKey of toggleMeta.injectedParams) {
          const existingVal =
            nextManual[pKey] ||
            extraction.extractedParams[pKey] ||
            nextExtras.find((x) => x.key.toLowerCase() === pKey.toLowerCase())?.value;
          if (!existingVal) {
            const val = generateValueForParam(pKey, selectedRouter, activeModule, selectedMacro);
            if (fieldKeysLower.has(pKey.toLowerCase())) {
              nextManual[pKey] = val;
            } else {
              nextExtras.push({ key: pKey, value: val });
            }
          }
        }
        setManualFieldValues(nextManual);
        setCustomExtraParams(nextExtras);
      }
    }
  };

  const handleInlineSynthesizeMissing = () => {
    const fieldKeysLower = new Set(activeModule.fields.map((f) => f.key.toLowerCase()));
    const nextManual: Record<string, string> = { ...manualFieldValues };
    const nextExtrasMap = new Map(customExtraParams.map((p) => [p.key.toLowerCase(), p]));

    for (const pKey of [...CORE_PRIORITY_PARAM_KEYS, ...activeModule.fields.map((f) => f.key)]) {
      const current =
        nextManual[pKey] ||
        extraction.extractedParams[pKey] ||
        nextExtrasMap.get(pKey.toLowerCase())?.value;
      if (!current || !String(current).trim()) {
        const val = generateValueForParam(pKey, selectedRouter, activeModule, selectedMacro);
        if (fieldKeysLower.has(pKey.toLowerCase())) {
          nextManual[pKey] = val;
        } else {
          nextExtrasMap.set(pKey.toLowerCase(), { key: pKey, value: val });
        }
      }
    }
    setManualFieldValues(nextManual);
    setCustomExtraParams(Array.from(nextExtrasMap.values()));
    if (!jumperSearchInput.trim() && inlineGeneratorResult) {
      setJumperSearchInput(inlineGeneratorResult.reconstructedInputUrl);
    }
    setSavedNotice(
      `Synthesized missing IDs & applied ${inlineEnabledMethods.length} method(s) with automated ${directoryBrand} check.`
    );
    setTimeout(() => setSavedNotice(null), 3200);
  };

  const handleInlineUpdateParamValue = (key: string, val: string) => {
    const fieldKeysLower = new Set(activeModule.fields.map((f) => f.key.toLowerCase()));
    if (fieldKeysLower.has(key.toLowerCase())) {
      setManualFieldValues((prev) => ({ ...prev, [key]: val }));
    } else {
      setCustomExtraParams((prev) => {
        const next = prev.filter((p) => p.key.toLowerCase() !== key.toLowerCase());
        return [...next, { key, value: val }];
      });
    }
  };

  // Build live jumper exit URLs
  const exitUrls = useMemo(() => {
    if (isParamsMethodsModuleActive && inlineGeneratorResult) {
      const raw = inlineGeneratorResult.exitUrls;
      if (!selectedMacro) return raw;
      return {
        complete: applyRespondentMacroToUrl(raw.complete, selectedMacro),
        terminate: applyRespondentMacroToUrl(raw.terminate, selectedMacro),
        quotafull: applyRespondentMacroToUrl(raw.quotafull, selectedMacro),
        security: applyRespondentMacroToUrl(raw.security, selectedMacro),
        postbackUrl: applyRespondentMacroToUrl(raw.postbackUrl, selectedMacro),
      };
    }

    const raw = activeModule.buildExitUrls(
      extraction.extractedParams,
      selectedRouter,
      extraParamsMap
    );
    if (!selectedMacro) return raw;
    return {
      complete: applyRespondentMacroToUrl(raw.complete, selectedMacro),
      terminate: applyRespondentMacroToUrl(raw.terminate, selectedMacro),
      quotafull: applyRespondentMacroToUrl(raw.quotafull, selectedMacro),
      security: applyRespondentMacroToUrl(raw.security, selectedMacro),
    };
  }, [
    isParamsMethodsModuleActive,
    inlineGeneratorResult,
    activeModule,
    extraction.extractedParams,
    selectedRouter,
    selectedMacro,
    extraParamsMap,
  ]);

  const routerTitle = cleanLabel(selectedRouter, isAdmin);

  const recordHistoryEntry = (httpStatus?: number) => {
    const primaryTok =
      extraction.extractedParams[activeModule.primaryFieldKey] || activeModule.exampleTokenValue;
    const item: JumperHistoryItem = {
      id: `jh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      routerId: selectedRouter.id,
      routerTitle,
      moduleId: activeModule.id,
      moduleName: activeModule.name,
      rawInput: jumperSearchInput.trim() || primaryTok,
      primaryToken: primaryTok,
      completeUrl: exitUrls.complete,
      terminateUrl: exitUrls.terminate,
      quotafullUrl: exitUrls.quotafull,
      httpStatus,
      createdAt: new Date().toISOString(),
    };
    setJumperHistory((prev) => [item, ...prev].slice(0, 100));
  };

  const handleCopy = (key: string, value: string) => {
    onCopyLink(value);
    setCopiedOutcome(key);
    setTimeout(() => setCopiedOutcome((prev) => (prev === key ? null : prev)), 2000);
  };

  const handleGenerateRandomTokens = () => {
    const uuid =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `dbX7aX7a-${Math.floor(1000 + Math.random() * 9000)}-4237-b2a7-${Date.now().toString().slice(-12)}`;
    const nextManual: Record<string, string> = {};
    activeModule.fields.forEach((f) => {
      if (
        f.key === 'fingerprint' ||
        f.key === 'psid' ||
        f.key === 'id' ||
        f.key === 'rid' ||
        f.key === 'transaction_id' ||
        f.key === 'risn'
      ) {
        nextManual[f.key] = f.key === 'fingerprint' ? uuid : f.placeholder || uuid;
      } else {
        nextManual[f.key] = f.placeholder;
      }
    });
    setManualFieldValues(nextManual);
    setJumperSearchInput(uuid);
  };

  const handleComputeSignature = async () => {
    setComputingCrypto(true);
    try {
      const res = await fetch('/api/faul/process-jumper', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: jumperSearchInput || activeModule.exampleUrl,
          secretKey: cryptoSecret,
          hashAlgorithm: cryptoAlgo,
          hashPayload:
            extraction.extractedParams[activeModule.primaryFieldKey] ||
            jumperSearchInput ||
            activeModule.exampleTokenValue,
          inspectLive: false,
        }),
      });
      const data = await res.json();
      if (data.signature) {
        setCryptoResult(data.signature);
        const targetKey = activeModule.signatureFieldKey || 'hash';
        setManualFieldValues((prev) => ({
          ...prev,
          [targetKey]: data.signature,
        }));
      }
    } finally {
      setComputingCrypto(false);
    }
  };

  const handleInspectLiveUrl = async (overrideInput?: string) => {
    const rawCandidate = overrideInput !== undefined ? overrideInput : jumperSearchInput;
    const targetUrl =
      extraction.detectedUrl ||
      (rawCandidate.trim().startsWith('http') ? rawCandidate.trim() : '');

    if (!targetUrl) {
      setLiveProbeResult({
        url: activeModule.exampleUrl,
        status: 'degraded',
        httpStatus: 0,
        latencyMs: 0,
        finalUrl: '',
        redirectChain: [],
        error:
          'Paste a full https:// survey URL into Search Jumper to inspect live HTTP headers and redirects.',
      });
      return;
    }

    setProbingLive(true);
    setLiveProbeResult(null);
    setDiscoveredExitUrls([]);
    try {
      const res = await fetch('/api/faul/process-jumper', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: targetUrl,
          secretKey: cryptoSecret,
          hashAlgorithm: cryptoAlgo,
          inspectLive: true,
        }),
      });
      const data = await res.json();
      if (data.probe) {
        setLiveProbeResult(data.probe);
        recordHistoryEntry(data.probe.httpStatus);
      }
      if (Array.isArray(data.discoveredExitUrls)) {
        setDiscoveredExitUrls(data.discoveredExitUrls);
      }
    } catch (err) {
      setLiveProbeResult({
        url: targetUrl,
        status: 'unreachable',
        httpStatus: 0,
        latencyMs: 0,
        finalUrl: '',
        redirectChain: [],
        error: err instanceof Error ? err.message : 'Unable to probe URL',
      });
    } finally {
      setProbingLive(false);
    }
  };

  const handleJumperInputChange = (val: string) => {
    setJumperSearchInput(val);
    if (/^https?:\/\/[^\s]{10,}$/i.test(val.trim())) {
      setSessionElapsedSeconds(0);
      if (autoInspectUrls) {
        void handleInspectLiveUrl(val.trim());
      }
    }
  };

  const handleTestDispatch = async (
    outcomeKey: 'complete' | 'terminate' | 'quotafull' | 'security',
    url: string
  ) => {
    if (outcomeKey === 'complete' && !complianceEval.canDispatchComplete) {
      const blockReason = complianceEval.blockReasons.join(' | ');
      setDispatchState((prev) => ({
        ...prev,
        [outcomeKey]: {
          loading: false,
          outcome: outcomeKey,
          verified: false,
          httpStatus: 422,
          latencyMs: 0,
          snippet: `QA Gate Blocked: ${
            complianceEval.blockReasons[0] || 'Minimum LOI / token checks not met'
          }. Use Security Exit (${selectedRouter.securityExitCode || 'RIS=30'}).`,
          error: blockReason,
        },
      }));
      void logComplianceEvent(user.uid, {
        actorEmail: user.email || '',
        eventType: 'compliance_block',
        routerId: selectedRouter.id,
        routerName: routerTitle,
        outcome: 'complete',
        elapsedSeconds: sessionElapsedSeconds,
        minLoiSeconds: complianceEval.minLoiSeconds,
        missingTokens: complianceEval.missingRequiredTokens,
        casingWarnings: complianceEval.casingWarnings,
        compliancePassed: false,
        reason: blockReason,
      });
      return;
    }

    setDispatchState((prev) => ({
      ...prev,
      [outcomeKey]: { loading: true, outcome: outcomeKey },
    }));
    try {
      const requiredParamKeys = Array.from(
        new Set([
          activeModule.primaryFieldKey,
          ...selectedRouter.inputs.filter((i) => i.required).map((i) => i.param),
        ])
      ).filter(Boolean);

      const res = await fetch('/api/routers/test-callback-dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          callbackUrl: url,
          mode: 'both',
          outcome: outcomeKey,
          respondentId:
            extraction.extractedParams[activeModule.primaryFieldKey] ||
            activeModule.exampleTokenValue,
          routerName: routerTitle,
          provider: selectedRouter.provider,
          compliance: {
            routerId: selectedRouter.id,
            minLoiSeconds: complianceEval.minLoiSeconds,
            elapsedSeconds: sessionElapsedSeconds,
            requiredParams: requiredParamKeys,
            caseSensitiveParams: Boolean(selectedRouter.caseSensitiveParams),
            signingMethod: complianceEval.signingMethod,
            enforceCompliance: true,
            securityUrl: exitUrls.security,
            securityCode: selectedRouter.securityExitCode || '30',
          },
        }),
      });
      const data = await res.json();
      const httpCode = data.dispatch?.httpStatus || data.probe?.httpStatus || res.status;
      const wasBlocked = Boolean(data.complianceBlocked);

      setDispatchState((prev) => ({
        ...prev,
        [outcomeKey]: {
          loading: false,
          outcome: outcomeKey,
          verified: Boolean(data.verified) && !wasBlocked,
          httpStatus: httpCode,
          latencyMs: data.dispatch?.latencyMs || data.probe?.latencyMs || 0,
          snippet: wasBlocked
            ? data.complianceReport?.reasons?.[0] || 'Compliance gate blocked Complete callback'
            : data.dispatch?.responseSnippet ||
              (data.verified ? 'Callback payload verified' : 'Check endpoint response'),
          error: data.error,
        },
      }));
      recordHistoryEntry(httpCode);

      const missingList =
        data.complianceReport?.missingTokens ||
        data.complianceReport?.missingParams ||
        complianceEval.missingRequiredTokens;
      const casingList =
        data.complianceReport?.casingWarnings || complianceEval.casingWarnings;
      void logComplianceEvent(user.uid, {
        actorEmail: user.email || '',
        eventType: wasBlocked
          ? 'compliance_block'
          : outcomeKey === 'complete'
          ? 'compliance_pass'
          : 'callback_dispatch',
        routerId: selectedRouter.id,
        routerName: routerTitle,
        outcome: outcomeKey,
        elapsedSeconds: sessionElapsedSeconds,
        minLoiSeconds: complianceEval.minLoiSeconds,
        missingTokens: missingList,
        casingWarnings: casingList,
        compliancePassed: !wasBlocked,
        reason: wasBlocked
          ? (data.complianceReport?.reasons || []).join(' | ') || 'Server QA Gate rejected under-LOI or invalid payload'
          : `Dispatched ${outcomeKey.toUpperCase()} callback (HTTP ${httpCode})`,
      });
    } catch (err) {
      setDispatchState((prev) => ({
        ...prev,
        [outcomeKey]: {
          loading: false,
          outcome: outcomeKey,
          verified: false,
          error: err instanceof Error ? err.message : 'Dispatch failed',
        },
      }));
    }
  };

  const handleSaveModuleToSources = async () => {
    setSavingToDb(true);
    setSavedNotice(null);
    try {
      const tracked = Array.from(
        new Set([
          ...selectedRouter.inputs.map((i) => i.param),
          ...Object.keys(extraction.extractedParams),
          ...Object.keys(extraParamsMap),
        ])
      ).slice(0, 12);

      await onSaveDataSource({
        name: `${routerTitle} · ${activeModule.name}`,
        providerType: mapProviderType(selectedRouter.provider),
        baseUrl: selectedRouter.baseUrl.includes('baul.app')
          ? exitUrls.complete.split('?')[0]
          : selectedRouter.baseUrl,
        trackedParams: tracked.length > 0 ? tracked : ['psid', 'pid'],
        defaultParams: { ...extraction.extractedParams, ...extraParamsMap },
        redirectCompleteUrl: exitUrls.complete,
        redirectTerminateUrl: exitUrls.terminate,
        redirectQuotafullUrl: exitUrls.quotafull,
        callbackUrl: exitUrls.complete,
        status: activeModule.status === 'maintenance' ? 'maintenance' : 'active',
        notes: sanitizeWhiteLabelText(
          `Saved from ${appBrandLabel} (${routerTitle} / ${activeModule.name})${
            activeModule.status === 'maintenance' ? ' [MAINTENANCE]' : ''
          }`,
          isAdmin
        ),
      });
      setSavedNotice(`Saved "${routerTitle} · ${activeModule.name}" to Data Sources.`);
      setTimeout(() => setSavedNotice(null), 3500);
    } finally {
      setSavingToDb(false);
    }
  };

  const handleExportHistoryCsv = () => {
    if (jumperHistory.length === 0) return;
    const headers = [
      'Timestamp',
      'Router',
      'Module',
      'Primary Token',
      'HTTP Status',
      'Complete URL',
      'Terminate URL',
      'Quotafull URL',
      'Input',
    ];
    const escape = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const rows = jumperHistory.map((h) =>
      [
        h.createdAt,
        h.routerTitle,
        h.moduleName,
        h.primaryToken,
        h.httpStatus ?? '',
        h.completeUrl,
        h.terminateUrl,
        h.quotafullUrl,
        h.rawInput,
      ]
        .map(escape)
        .join(',')
    );
    triggerCsvDownload(
      `faul_app_history_${new Date().toISOString().slice(0, 10)}.csv`,
      `\uFEFF${[headers.map(escape).join(','), ...rows].join('\r\n')}`
    );
  };

  const handleAddComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentDraft.trim()) return;
    const item: ModuleCommentItem = {
      id: `cmt_${Date.now()}`,
      author: userHandle,
      routerCode: routerTitle,
      moduleName: activeModule.name,
      text: commentDraft.trim(),
      createdAt: new Date().toISOString(),
    };
    setComments((prev) => [item, ...prev]);
    setCommentDraft('');
  };

  // Filtered routers for Available Modules grid
  const filteredGridRouters = useMemo(() => {
    const q = moduleGridSearch.trim().toLowerCase();
    const list = visibleRouters.filter((r) => r.id !== 'baul_inicio');
    return list.filter((r) => {
      if (gridFilterMode === 'pinned' && !pinnedRouterIds.includes(r.id)) {
        return false;
      }
      if (gridMaintFilterOnly && !routerMaintenanceCounts.has(r.id)) {
        return false;
      }
      if (!q) {
        if (!showExtendedGrid && !gridMaintFilterOnly && gridFilterMode === 'all' && CORE_EXTENDED_IDS.has(r.id)) {
          return false;
        }
        return true;
      }
      const hay = `${r.shortLabel || ''} ${r.routerCode || ''} ${r.name} ${r.provider} ${(
        r.moduleModes || []
      ).join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [visibleRouters, moduleGridSearch, showExtendedGrid, gridFilterMode, pinnedRouterIds, gridMaintFilterOnly, routerMaintenanceCounts]);

  const userHandle = useMemo(() => {
    const raw = user.displayName || user.email?.split('@')[0] || 'RESEARCHER';
    return raw.toUpperCase().slice(0, 14);
  }, [user]);

  const openNewJumperModal = () => {
    setCustomModalError(null);
    setJumperForm(makeDefaultJumperForm(selectedRouter));
    setShowAddJumperModal(true);
  };

  const openEditJumperModal = (ds: DataSourceDoc) => {
    const meta = fromDataSourceToCustomModuleMeta(ds);
    const targetRouter =
      visibleRouters.find((r) => r.id === meta?.routerId) || selectedRouter;
    setCustomModalError(null);
    setJumperForm({
      id: ds.id,
      ownerId: ds.ownerId,
      routerId: targetRouter.id,
      routerLabel: cleanLabel(targetRouter, isAdmin),
      providerType: ds.providerType,
      moduleName: meta?.moduleName || ds.name,
      group: meta?.group || 'generators',
      status: meta?.status || (ds.status === 'paused' ? 'maintenance' : 'operational'),
      primaryFieldKey: meta?.primaryFieldKey || ds.trackedParams[0] || 'psid',
      trackedParams: ds.trackedParams || ['psid'],
      regexPattern: meta?.regexPattern || '',
      cryptoAlgorithm: meta?.cryptoAlgorithm,
      signatureFieldKey: meta?.signatureFieldKey,
      baseUrl: ds.baseUrl,
      redirectCompleteUrl: ds.redirectCompleteUrl,
      redirectTerminateUrl: ds.redirectTerminateUrl,
      redirectQuotafullUrl: ds.redirectQuotafullUrl,
      callbackUrl: ds.callbackUrl,
      notes: ds.notes,
    });
    setShowAddJumperModal(true);
  };

  const handleSaveCustomJumper = async (e: React.FormEvent) => {
    e.preventDefault();
    setCustomModalError(null);
    if (!jumperForm.moduleName.trim()) {
      setCustomModalError('Module name is required.');
      return;
    }
    if (!jumperForm.baseUrl.trim()) {
      setCustomModalError('Base URL is required.');
      return;
    }
    setSavingCustomJumper(true);
    try {
      const targetRouter =
        visibleRouters.find((r) => r.id === jumperForm.routerId) || selectedRouter;
      const payload = toDataSourceInputFromFaulModule({
        ...jumperForm,
        routerLabel: cleanLabel(targetRouter, isAdmin),
        providerType: mapProviderType(targetRouter.provider),
      });
      await onSaveDataSource(payload);
      setShowAddJumperModal(false);
      setSavedNotice(`Saved custom jumper "${jumperForm.moduleName.trim()}" to synced Firestore.`);
      setTimeout(() => setSavedNotice(null), 3500);
    } catch (err) {
      setCustomModalError(
        err instanceof Error ? err.message : 'Unable to save custom jumper.'
      );
    } finally {
      setSavingCustomJumper(false);
    }
  };

  const coreSubModules = useMemo(
    () => routerSubModules.filter((m) => m.group === 'core' && !m.isCustom),
    [routerSubModules]
  );
  const generatorSubModules = useMemo(
    () => routerSubModules.filter((m) => m.group === 'generators' && !m.isCustom),
    [routerSubModules]
  );
  const customSubModulesForRouter = useMemo(
    () => routerSubModules.filter((m) => m.isCustom),
    [routerSubModules]
  );
  const maintenanceCount = useMemo(
    () => routerSubModules.filter((m) => m.status === 'maintenance').length,
    [routerSubModules]
  );
  const filteredChipModules = useMemo(() => {
    const q = moduleChipFilter.trim().toLowerCase();
    if (!q) return routerSubModules;
    return routerSubModules.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.primaryFieldKey.toLowerCase().includes(q) ||
        (m.status === 'maintenance' && 'maintenance'.includes(q))
    );
  }, [routerSubModules, moduleChipFilter]);

  const isConnectedInDb = userDataSources.some(
    (ds) =>
      ds.name.toLowerCase().includes(routerTitle.toLowerCase()) ||
      ds.baseUrl.toLowerCase() === selectedRouter.baseUrl.toLowerCase()
  );

  return (
    <div
      className="min-h-screen flex flex-col text-slate-200 selection:bg-violet-500/30 selection:text-violet-100"
      style={{
        backgroundColor: '#070b14',
        backgroundImage:
          'radial-gradient(ellipse 65% 40% at 50% 100%, rgba(16, 185, 129, 0.11), transparent), radial-gradient(ellipse 60% 35% at 50% 0%, rgba(124, 111, 247, 0.08), transparent), linear-gradient(rgba(148, 163, 184, 0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(148, 163, 184, 0.035) 1px, transparent 1px)',
        backgroundSize: '100% 100%, 100% 100%, 48px 48px, 48px 48px',
      }}
    >
      {/* TOP BAR */}
      <header className="sticky top-0 z-40 h-14 px-4 sm:px-6 border-b border-slate-800/80 bg-[#080d1a]/95 backdrop-blur-md flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setViewMode('modules')}
            className="flex items-center gap-2.5 group cursor-pointer shrink-0"
            title="FAUL.APP — Available Modules"
          >
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-slate-800 to-slate-950 border border-violet-500/40 flex items-center justify-center shadow-inner">
              <span className="font-display font-bold text-sm bg-gradient-to-br from-violet-400 to-emerald-400 bg-clip-text text-transparent">
                {isAdmin ? 'F' : 'S'}
              </span>
            </div>
            <span className="font-display text-sm font-bold tracking-wide text-white hidden sm:inline">
              {appBrandLabel}
            </span>
          </button>

          {/* Primary FAUL Mode Switcher */}
          <nav className="hidden md:flex items-center gap-1 p-1 rounded-lg bg-[#0d1426] border border-slate-800/90" aria-label="FAUL console modes">
            <button
              type="button"
              onClick={() => setViewMode('modules')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                viewMode === 'modules'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Modules
            </button>
            <button
              type="button"
              onClick={() => setViewMode('workspace')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                viewMode === 'workspace'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Workspace
            </button>
            <button
              type="button"
              onClick={() => setViewMode('s2s_ledger')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                viewMode === 's2s_ledger'
                  ? 'bg-emerald-600/25 text-emerald-200 border border-emerald-500/35'
                  : 'text-slate-400 hover:text-emerald-300'
              }`}
            >
              Live S2S Ledger
            </button>
            <button
              type="button"
              onClick={() => setViewMode('batch_extract')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                viewMode === 'batch_extract'
                  ? 'bg-violet-600/25 text-violet-200 border border-violet-500/35'
                  : 'text-slate-400 hover:text-violet-300'
              }`}
            >
              Batch Extractor
            </button>
          </nav>

          {!isAdmin && (
            <span className="hidden xl:inline-flex items-center px-2 py-0.5 rounded border border-slate-800 bg-[#0d1426] font-mono text-[10px] text-slate-300">
              {routerAccessMode === 'restricted'
                ? `Scope: ${visibleRouters.length} Permitted Router${visibleRouters.length === 1 ? '' : 's'}`
                : `Scope: All FAUL Routers`}
              {accessExpiresAt ? ` · Exp ${accessExpiresAt.slice(0, 10)}` : ''}
            </span>
          )}
        </div>

        {/* Right Header Controls */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={openNewJumperModal}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/30 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            title="Create custom jumper module synced to Firestore"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">+ ADD JUMPER</span>
          </button>

          <button
            type="button"
            onClick={() => setShowParamsMethodsModal(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-violet-500/20 border border-violet-500/45 text-violet-200 hover:bg-violet-500/30 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            title={`Open Params & Methods ID Generator with ${directoryBrand} Cross-Check`}
          >
            <Sparkles className="w-3.5 h-3.5 text-violet-300" />
            <span className="hidden md:inline">Params &amp; Methods</span>
          </button>

          {onOpenExportConfigs && (
            <button
              type="button"
              onClick={onOpenExportConfigs}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-900/90 border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              title="Export JSON & CSV Configs"
            >
              <Download className="w-3.5 h-3.5 text-violet-400" />
              <span className="hidden lg:inline">Export Configs</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveModal('history')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-900/90 border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700 transition-colors cursor-pointer"
            title="Recent Jumpers History"
          >
            <Clock className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden md:inline">History</span>
            <span className="font-mono text-[10px] text-slate-400 tabular-nums">
              ({jumperHistory.length})
            </span>
          </button>

          {/* Switch to SaaS Workspace Views (Admin Only) */}
          {isAdmin ? (
            <div ref={workspaceMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setWorkspaceMenuOpen((p) => !p)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-900/90 border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700 transition-colors cursor-pointer"
              >
                <LayoutGrid className="w-3.5 h-3.5 text-emerald-400" />
                <span className="hidden md:inline">Studio Tools</span>
                <ChevronDown className="w-3 h-3 text-slate-500" />
              </button>

              {workspaceMenuOpen && (
                <div className="absolute right-0 mt-2 w-60 rounded-xl bg-[#101626] border border-slate-800 shadow-2xl py-1.5 z-50">
                  <div className="px-3 py-1.5 text-[10px] font-mono uppercase tracking-wider text-slate-500">
                    Switch Workspace
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setWorkspaceMenuOpen(false);
                      onSwitchWorkspaceTab('surveys');
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800/70 flex items-center justify-between cursor-pointer"
                  >
                    <span>Surveys &amp; Builder</span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWorkspaceMenuOpen(false);
                      onSwitchWorkspaceTab('sources');
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800/70 flex items-center justify-between cursor-pointer"
                  >
                    <span>Data Sources ({userDataSources.length})</span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWorkspaceMenuOpen(false);
                      onSwitchWorkspaceTab('jumpers', 'bulk_dispatch');
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800/70 flex items-center justify-between cursor-pointer"
                  >
                    <span>Bulk RID Simulator &amp; CSV</span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWorkspaceMenuOpen(false);
                      onSwitchWorkspaceTab('jumper_studio');
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800/70 flex items-center justify-between cursor-pointer"
                  >
                    <span>Interactive Jumper Studio</span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWorkspaceMenuOpen(false);
                      onSwitchWorkspaceTab('analytics');
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800/70 flex items-center justify-between cursor-pointer"
                  >
                    <span>Analytics &amp; Export</span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWorkspaceMenuOpen(false);
                      onSwitchWorkspaceTab('ratelimits' as WorkspaceTab);
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-amber-300 hover:bg-slate-800/70 flex items-center justify-between cursor-pointer"
                  >
                    <span>Rate Limits &amp; Audit Logs</span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWorkspaceMenuOpen(false);
                      onSwitchWorkspaceTab('security_audit' as WorkspaceTab);
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-emerald-300 hover:bg-slate-800/70 flex items-center justify-between cursor-pointer"
                  >
                    <span>Security &amp; Login Audits</span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWorkspaceMenuOpen(false);
                      onSwitchWorkspaceTab('ai_chat');
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800/70 flex items-center justify-between cursor-pointer"
                  >
                    <span>AI Assistant</span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                  </button>
                  <div className="my-1 border-t border-slate-800" />
                  <button
                    type="button"
                    onClick={() => {
                      setWorkspaceMenuOpen(false);
                      onOpenWebhooks();
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-slate-300 hover:bg-slate-800/70 cursor-pointer"
                  >
                    Webhooks &amp; Slack
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWorkspaceMenuOpen(false);
                      onOpenTeamRoles();
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-slate-300 hover:bg-slate-800/70 cursor-pointer"
                  >
                    Team &amp; Permissions
                  </button>
                  {onOpenCloudHosting && (
                    <button
                      type="button"
                      onClick={() => {
                        setWorkspaceMenuOpen(false);
                        onOpenCloudHosting();
                      }}
                      className="w-full px-3 py-2 text-left text-xs text-sky-300 hover:bg-slate-800/70 flex items-center justify-between cursor-pointer"
                    >
                      <span>Cloud Hosting &amp; Deploy</span>
                      {hostingConnectionsCount > 0 && (
                        <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-emerald-500/20 text-emerald-300">
                          {hostingConnectionsCount}
                        </span>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setWorkspaceMenuOpen(false);
                      onSignOut();
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-rose-400 hover:bg-rose-500/10 flex items-center gap-2 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-900/90 border border-slate-800 text-slate-300 hover:text-rose-300 hover:border-rose-500/40 transition-colors cursor-pointer"
              title="Sign Out"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Sign Out</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveModal('announcements')}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/70 transition-colors cursor-pointer"
            aria-label="Announcements"
            title="Announcements"
          >
            <Bell className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setActiveModal('settings')}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/70 transition-colors cursor-pointer"
            aria-label="FAUL.APP Settings"
            title="Settings"
          >
            <Settings className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (isAdmin) {
                setWorkspaceMenuOpen((p) => !p);
              } else {
                setActiveModal('settings');
              }
            }}
            className="inline-flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-full bg-[#121a30] border border-violet-500/40 hover:border-violet-400/60 transition-colors cursor-pointer"
          >
            <span className="w-6 h-6 rounded-full bg-violet-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
              {userHandle.slice(0, 2)}
            </span>
            <span className="font-mono text-[11px] font-semibold text-indigo-100 tracking-wide">
              {userHandle}
            </span>
          </button>
        </div>
      </header>

      {/* UNIFIED ADMIN STUDIO CHROME STRIP (Preserves dark FAUL workspace for all tools; hidden for non-admins) */}
      {isAdmin && (
        <div className="border-b border-slate-800/80 bg-[#0a1020]/95 px-4 sm:px-6 py-1.5">
          <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
            <div className="flex items-center gap-1 shrink-0">
              <span className="px-2 py-0.5 rounded bg-violet-500/20 border border-violet-500/35 text-[11px] font-semibold text-violet-200 whitespace-nowrap">
                FAUL.APP (Active)
              </span>
              {(
                [
                  { id: 'surveys', label: 'Surveys' },
                  { id: 'sources', label: 'Data Sources' },
                  { id: 'jumper_studio', label: 'Jumper Studio' },
                  { id: 'jumpers', label: 'Jumper Hub' },
                  { id: 'analytics', label: 'Analytics' },
                  { id: 'ratelimits', label: 'Rate Limits' },
                  { id: 'security_audit', label: 'Security Logs' },
                  { id: 'ai_chat', label: 'AI Chat' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onSwitchWorkspaceTab(tab.id as WorkspaceTab)}
                  className="px-2.5 py-1 rounded text-[11px] font-medium text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors whitespace-nowrap cursor-pointer"
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onOpenTeamRoles}
                className="px-2.5 py-1 rounded text-[11px] font-medium text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 hover:bg-emerald-500/20 whitespace-nowrap cursor-pointer"
              >
                User &amp; Permissions
              </button>
              {onOpenCloudHosting && (
                <button
                  type="button"
                  onClick={onOpenCloudHosting}
                  className="px-2.5 py-1 rounded text-[11px] font-medium text-sky-300 bg-sky-500/10 border border-sky-500/30 hover:bg-sky-500/20 whitespace-nowrap cursor-pointer"
                >
                  Hosting ({hostingConnectionsCount})
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Compact mobile mode bar */}
      <div className="md:hidden border-b border-slate-800/80 bg-[#080d1a] px-4 py-2 flex items-center gap-1.5 overflow-x-auto">
        {(
          [
            { id: 'modules', label: 'Modules' },
            { id: 'workspace', label: 'Workspace' },
            { id: 's2s_ledger', label: 'Live S2S' },
            { id: 'batch_extract', label: 'Batch URLs' },
          ] as const
        ).map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setViewMode(m.id)}
            className={`px-2.5 py-1 rounded text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
              viewMode === m.id
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* MAIN CONTENT */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-5 space-y-4">
        {viewMode === 's2s_ledger' ? (
          <S2SLedgerPanel
            selectedRouterId={selectedRouter.id}
            selectedRouterLabel={routerTitle}
            providerLabel={selectedRouter.provider}
            onCopyText={onCopyLink}
          />
        ) : viewMode === 'batch_extract' ? (
          <BatchUrlExtractorPanel onCopyText={onCopyLink} />
        ) : !isAdmin && visibleRouters.length === 0 ? (
          <div className="bg-[#0c1220] border border-slate-800 rounded-xl p-10 text-center space-y-3">
            <Shield className="w-8 h-8 text-amber-400 mx-auto" />
            <h2 className="font-display text-base font-bold text-white">
              No Permitted Routers Assigned
            </h2>
            <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
              Your account is authorized inside FAUL.APP with a restricted router policy, but zero routers are currently enabled for your profile. Contact an administrator in User &amp; Permissions to enable specific routers.
            </p>
          </div>
        ) : viewMode === 'modules' ? (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Grid2x2 className="w-4 h-4 text-violet-400" />
                <h1 className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-slate-300">
                  AVAILABLE MODULES
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setGridFilterMode((p) => (p === 'pinned' ? 'all' : 'pinned'))
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    gridFilterMode === 'pinned'
                      ? 'bg-amber-500/20 border-amber-500/40 text-amber-200'
                      : 'bg-[#101626] border-slate-800 text-slate-300 hover:text-white'
                  }`}
                >
                  <Star className="w-3.5 h-3.5 text-amber-400" />
                  <span>Pinned ({pinnedRouterIds.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setGridMaintFilterOnly((p) => !p)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    gridMaintFilterOnly
                      ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                      : 'bg-[#101626] border-slate-800 text-slate-300 hover:text-white'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                  <span>Maintenance ({routerMaintenanceCounts.size})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowExtendedGrid((p) => !p)}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#101626] border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700 transition-colors cursor-pointer"
                >
                  {showExtendedGrid
                    ? 'Core 26 Modules'
                    : `Show All (${visibleRouters.filter((r) => r.id !== 'baul_inicio').length})`}
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    disabled={paritySyncing}
                    onClick={() => void handleSyncAllRoutersParity()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-sky-500/20 border border-sky-500/45 text-sky-200 hover:bg-sky-500/30 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                    title="Synchronize all 26+ upstream router callback parameters & exit status schemas"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${paritySyncing ? 'animate-spin' : ''}`} />
                    <span>
                      {paritySyncing
                        ? 'Syncing Routers...'
                        : paritySyncSummary
                        ? `Parity v${paritySyncSummary.parityVersion} (${paritySyncSummary.syncedCount})`
                        : 'Sync 26 Routers Parity'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    openLookIntoBaul({
                      query: moduleGridSearch,
                      status: gridMaintFilterOnly ? 'maintenance' : 'ALL',
                      scope: gridFilterMode === 'pinned' ? 'pinned' : 'all',
                      sourceContextLabel: 'Available Modules Listing',
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-500/20 border border-emerald-500/45 text-emerald-200 hover:bg-emerald-500/30 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  title={`Search inside ${directoryBrand} using ${directoryBrand} tips & current filters`}
                >
                  <Globe className="w-3.5 h-3.5 text-emerald-300" />
                  <span>Look into {directoryBrand}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowParamsMethodsModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-violet-500/20 border border-violet-500/45 text-violet-200 hover:bg-violet-500/30 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5 text-violet-300" />
                  <span>Params &amp; Methods</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('workspace')}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg bg-violet-600/20 border border-violet-500/40 text-violet-200 hover:bg-violet-600/30 transition-colors cursor-pointer"
                >
                  Return to {routerTitle}
                </button>
              </div>
            </div>

            {/* Search Modules Bar */}
            <div className="relative">
              <Search className="w-4 h-4 text-slate-500 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={moduleGridSearch}
                onChange={(e) => setModuleGridSearch(e.target.value)}
                placeholder="Search modules..."
                className="w-full pl-11 pr-4 py-2.5 rounded-xl bg-[#0b1121] border border-slate-800 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-violet-500/60"
              />
            </div>

            {/* Responsive Cards Grid */}
            {filteredGridRouters.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 bg-[#0b1121]/60 py-10 text-center space-y-3 text-xs text-slate-400">
                <p>No modules match your current filter.</p>
                <button
                  type="button"
                  onClick={() =>
                    openLookIntoBaul({
                      query: moduleGridSearch,
                      status: gridMaintFilterOnly ? 'maintenance' : 'ALL',
                      scope: gridFilterMode === 'pinned' ? 'pinned' : 'all',
                      sourceContextLabel: 'Filtered Modules Empty State',
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>Look into {directoryBrand} with Tips</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-7 gap-3">
                {filteredGridRouters.map((router) => {
                  const visual = getDarkVisual(router.id);
                  const Icon = visual.icon;
                  const label = cleanLabel(router, isAdmin);
                  const isRecent = router.id === (recentRouterId || 'baul_spectrum');
                  const isPinned = pinnedRouterIds.includes(router.id);
                  const maintCount = routerMaintenanceCounts.get(router.id) || 0;
                  const modes =
                    router.moduleModes && router.moduleModes.length > 0
                      ? router.moduleModes
                      : (['Hostname', 'Generator'] as RouterCapabilityMode[]);

                  return (
                    <div
                      key={router.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => selectRouterAndModule(router)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          selectRouterAndModule(router);
                        }
                      }}
                      className={`relative group rounded-xl border p-3.5 transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                        maintCount > 0
                          ? 'bg-[#12101c] border-amber-500/45 hover:border-amber-400 hover:bg-[#191527]'
                          : 'bg-[#0b1123] border-slate-800/90 hover:border-violet-500/50 hover:bg-[#0f1730]'
                      }`}
                    >
                      {isRecent && (
                        <span className="absolute -top-2 right-8 px-2 py-0.5 rounded-full bg-violet-600 text-white text-[9px] font-bold tracking-wider uppercase shadow">
                          RECENT
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          togglePinRouter(router.id);
                        }}
                        className="absolute top-2.5 right-2.5 p-1 rounded text-slate-600 hover:text-amber-300 cursor-pointer"
                        title={isPinned ? 'Unpin router' : 'Pin router'}
                        aria-label={isPinned ? 'Unpin router' : 'Pin router'}
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${
                            isPinned ? 'fill-amber-400 text-amber-400' : ''
                          }`}
                        />
                      </button>

                      <div className="flex items-center justify-between gap-2 pr-4">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${visual.tileClass}`}
                          >
                            <Icon className={`w-4 h-4 ${visual.iconColor}`} />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <h2 className="font-display text-xs font-bold text-slate-100 uppercase truncate">
                                {label}
                              </h2>
                              {maintCount > 0 && (
                                <span
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-amber-500/20 border border-amber-500/40 text-amber-200 text-[9px] font-mono shrink-0"
                                  title={`${maintCount} sub-module(s) in maintenance (editable & testable)`}
                                >
                                  <AlertTriangle className="w-2.5 h-2.5" />
                                  {maintCount}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-1 mt-1.5">
                              {modes.map((mode) => (
                                <button
                                  key={mode}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    selectRouterAndModule(router, mode);
                                  }}
                                  className={`px-2 py-0.5 text-[10px] font-semibold rounded border transition-colors cursor-pointer ${
                                    mode === 'Generator'
                                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/25'
                                      : mode === 'Basic'
                                      ? 'bg-sky-500/15 text-sky-300 border-sky-500/30 hover:bg-sky-500/25'
                                      : mode === 'High'
                                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/30 hover:bg-amber-500/25'
                                      : mode === 'Sname'
                                      ? 'bg-violet-500/15 text-violet-300 border-violet-500/30 hover:bg-violet-500/25'
                                      : 'bg-amber-500/10 text-amber-200 border-amber-500/25 hover:bg-amber-500/20'
                                  }`}
                                >
                                  {mode}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-600 group-hover:text-slate-300 shrink-0" />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* VIEW 2: ROUTER & MODULE WORKSPACE (Screenshots 1 & 2) */
          <div className="space-y-4">
            {/* TOP DROPDOWN SELECTORS: SELECT THE ROUTER & SELECT A MODULE */}
            <div className="flex flex-wrap items-center gap-3">
              {/* SELECT THE ROUTER */}
              <div ref={routerMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setRouterMenuOpen((p) => !p);
                    setModuleMenuOpen(false);
                  }}
                  aria-expanded={routerMenuOpen}
                  className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-gradient-to-b from-[#1e2433] to-[#141824] border border-slate-700/80 hover:border-slate-500 text-xs font-semibold tracking-wider uppercase text-slate-100 shadow-lg cursor-pointer transition-all"
                >
                  <AppWindow className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>SELECT THE ROUTER</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                      routerMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {routerMenuOpen && (
                  <div className="absolute left-0 mt-2 w-72 rounded-xl bg-[#191b22] border border-slate-700/80 shadow-2xl py-1.5 z-50 max-h-[70vh] overflow-y-auto">
                    {visibleRouters.map((router) => {
                      const visual = getDarkVisual(router.id);
                      const Icon = visual.icon;
                      const isCurrent = router.id === selectedRouter.id;
                      const isPinned = pinnedRouterIds.includes(router.id);
                      const label = cleanLabel(router, isAdmin);
                      return (
                        <button
                          key={router.id}
                          type="button"
                          onClick={() => selectRouterAndModule(router)}
                          className={`w-full px-3.5 py-2 text-left text-[11px] font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            isCurrent
                              ? 'bg-emerald-500/15 text-white font-semibold'
                              : 'text-slate-200 hover:bg-white/5'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <Icon className={`w-3.5 h-3.5 shrink-0 ${visual.iconColor}`} />
                            <span className="truncate">{label}</span>
                          </span>
                          {isPinned && router.id !== 'baul_inicio' && (
                            <Star className="w-3 h-3 fill-amber-400 text-amber-400 shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* SELECT A MODULE */}
              <div ref={moduleMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setModuleMenuOpen((p) => !p);
                    setRouterMenuOpen(false);
                  }}
                  aria-expanded={moduleMenuOpen}
                  className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-gradient-to-b from-[#1e2433] to-[#141824] border border-slate-700/80 hover:border-slate-500 text-xs font-semibold tracking-wider uppercase text-slate-100 shadow-lg cursor-pointer transition-all"
                >
                  <AppWindow className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>SELECT A MODULE</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                      moduleMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {moduleMenuOpen && (
                  <div className="absolute left-0 mt-2 w-72 rounded-xl bg-[#191b22] border border-slate-700/80 shadow-2xl py-1.5 z-50 max-h-[70vh] overflow-y-auto">
                    {coreSubModules.map((mod) => {
                      const isActive = mod.id === activeModule.id;
                      return (
                        <button
                          key={mod.id}
                          type="button"
                          onClick={() => handleSelectModuleSpec(mod)}
                          className={`w-full px-4 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-gradient-to-r from-rose-950/80 to-transparent text-white font-semibold border-l-2 border-emerald-400'
                              : 'text-slate-200 hover:bg-white/5'
                          }`}
                        >
                          <span className="truncate">{mod.name}</span>
                          {mod.status === 'maintenance' && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[9px] font-mono uppercase shrink-0">
                              Maint
                            </span>
                          )}
                        </button>
                      );
                    })}

                    {generatorSubModules.length > 0 && (
                      <>
                        <div className="px-4 py-1.5 mt-1 text-[10px] font-mono font-bold tracking-widest text-emerald-400 uppercase border-t border-slate-800/80">
                          --GENERATORS--
                        </div>
                        {generatorSubModules.map((mod) => {
                          const isActive = mod.id === activeModule.id;
                          return (
                            <button
                              key={mod.id}
                              type="button"
                              onClick={() => handleSelectModuleSpec(mod)}
                              className={`w-full px-4 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                isActive
                                  ? 'bg-gradient-to-r from-rose-950/80 to-transparent text-white font-semibold'
                                  : 'text-slate-200 hover:bg-white/5'
                              }`}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                {isActive && <Wand2 className="w-3 h-3 text-sky-400 shrink-0" />}
                                <span className="truncate">{mod.name}</span>
                              </span>
                              {mod.status === 'maintenance' && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[9px] font-mono uppercase shrink-0">
                                  Maint
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </>
                    )}

                    {customSubModulesForRouter.length > 0 && (
                      <>
                        <div className="px-4 py-1.5 mt-1 text-[10px] font-mono font-bold tracking-widest text-violet-300 uppercase border-t border-slate-800/80">
                          --CUSTOM JUMPERS--
                        </div>
                        {customSubModulesForRouter.map((mod) => {
                          const isActive = mod.id === activeModule.id;
                          return (
                            <button
                              key={mod.id}
                              type="button"
                              onClick={() => handleSelectModuleSpec(mod)}
                              className={`w-full px-4 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                isActive
                                  ? 'bg-gradient-to-r from-violet-950/80 to-transparent text-white font-semibold'
                                  : 'text-slate-200 hover:bg-white/5'
                              }`}
                            >
                              <span className="truncate">{mod.name}</span>
                              {mod.status === 'maintenance' && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[9px] font-mono uppercase shrink-0">
                                  Maint
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Right Quick Actions */}
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowModuleChips((p) => !p)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                    showModuleChips
                      ? 'bg-violet-500/20 border-violet-500/40 text-violet-200'
                      : 'bg-[#0d1426] border-slate-800 text-slate-300 hover:text-white'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5 text-violet-400" />
                  <span>View Modules ({routerSubModules.length})</span>
                  {maintenanceCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[10px] font-mono tabular-nums">
                      {maintenanceCount} Maint
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAssistantDrawer(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500/15 border border-indigo-500/35 hover:bg-indigo-500/25 text-xs font-medium text-indigo-200 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                >
                  <Bot className="w-3.5 h-3.5 text-indigo-300" />
                  <span>Assistant</span>
                </button>
                <button
                  type="button"
                  onClick={() => togglePinRouter(selectedRouter.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0d1426] border border-slate-800 hover:border-slate-700 text-xs text-slate-300 hover:text-white cursor-pointer transition-colors"
                >
                  <Star
                    className={`w-3.5 h-3.5 ${
                      pinnedRouterIds.includes(selectedRouter.id)
                        ? 'fill-amber-400 text-amber-400'
                        : 'text-slate-500'
                    }`}
                  />
                  <span>{pinnedRouterIds.includes(selectedRouter.id) ? 'Pinned' : 'Pin'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('modules')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0d1426] border border-slate-800 hover:border-slate-700 text-xs text-slate-300 hover:text-white cursor-pointer transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>All Modules</span>
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    disabled={paritySyncing}
                    onClick={() => void handleSyncAllRoutersParity()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-sky-500/15 border border-sky-500/35 hover:bg-sky-500/25 text-xs font-medium text-sky-200 cursor-pointer disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                    title="Sync all 26+ router parameter schemas & exit codes"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${paritySyncing ? 'animate-spin' : ''}`} />
                    <span>{paritySyncing ? 'Syncing...' : 'Sync 26 Routers Parity'}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={savingToDb}
                  onClick={handleSaveModuleToSources}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/35 hover:bg-emerald-500/25 text-xs font-medium text-emerald-200 cursor-pointer disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>
                    {savingToDb
                      ? 'Saving...'
                      : isConnectedInDb
                      ? 'Update in Data Sources'
                      : 'Save to Data Sources'}
                  </span>
                </button>
              </div>
            </div>

            {/* COLLAPSIBLE VIEW MODULES CHIP SWITCHER + MAINTENANCE FLAGS */}
            {showModuleChips && (
              <section className="rounded-2xl bg-[#091020]/90 border border-slate-800 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-400">
                      VIEW MODULES · {routerTitle}
                    </span>
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      {routerSubModules.length} total ({customSubModulesForRouter.length} custom)
                    </span>
                    {maintenanceCount > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/35 text-[10px] font-mono text-rose-300">
                        <AlertTriangle className="w-3 h-3" />
                        <span>{maintenanceCount} flagged Maintenance (still editable &amp; testable)</span>
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {routerSubModules.length > 8 && (
                      <input
                        type="search"
                        value={moduleChipFilter}
                        onChange={(e) => setModuleChipFilter(e.target.value)}
                        placeholder="Filter chips (e.g. K14, Maint)..."
                        className="px-2.5 py-1 rounded-lg bg-[#050914] border border-slate-800 text-[11px] text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-violet-500/60"
                      />
                    )}
                    {allCustomModuleDocs.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowCustomManager((p) => !p)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer ${
                          showCustomManager
                            ? 'bg-violet-600/25 border-violet-500/50 text-violet-100'
                            : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
                        }`}
                      >
                        Manage Custom ({allCustomModuleDocs.length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        openLookIntoBaul({
                          query: moduleChipFilter,
                          provider: selectedRouter.provider,
                          scope: 'current_router',
                          sourceContextLabel: `${routerTitle} Module Listing`,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/35 hover:bg-emerald-500/25 text-[11px] font-semibold text-emerald-200 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Globe className="w-3 h-3" />
                      <span>Look into {directoryBrand}</span>
                    </button>
                    <button
                      type="button"
                      onClick={openNewJumperModal}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/35 hover:bg-emerald-500/25 text-[11px] font-semibold text-emerald-200 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add Jumper</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pr-1">
                  {filteredChipModules.map((mod) => {
                    const isActive = mod.id === activeModule.id;
                    const isMaint = mod.status === 'maintenance';
                    const sourceDoc = mod.sourceDocId
                      ? userDataSources.find((d) => d.id === mod.sourceDocId)
                      : undefined;
                    return (
                      <div
                        key={mod.id}
                        className={`inline-flex items-center rounded-lg border text-[11px] transition-all ${
                          isActive
                            ? 'bg-violet-600/25 border-violet-400 text-white font-semibold shadow-sm'
                            : isMaint
                            ? 'bg-rose-950/35 border-rose-500/40 text-rose-100 hover:border-rose-400/70'
                            : 'bg-[#0c1428] border-slate-800 text-slate-300 hover:border-slate-600 hover:text-white'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectModuleSpec(mod)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 cursor-pointer"
                        >
                          <span>{mod.name}</span>
                          {mod.isCustom && (
                            <span className="px-1 py-0.2 rounded bg-violet-500/25 text-violet-200 text-[9px] font-mono">
                              CUSTOM
                            </span>
                          )}
                          {isMaint && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-rose-500/25 border border-rose-500/40 text-rose-200 text-[9px] font-mono">
                              <AlertTriangle className="w-2.5 h-2.5" />
                              Maintenance
                            </span>
                          )}
                        </button>
                        {sourceDoc && (
                          <button
                            type="button"
                            onClick={() => openEditJumperModal(sourceDoc)}
                            className="pr-2 pl-1 py-1 text-slate-400 hover:text-white border-l border-slate-700/70 cursor-pointer"
                            title={`Edit ${mod.name}`}
                            aria-label={`Edit ${mod.name}`}
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Synced Custom Jumpers Bulk Manager */}
                {showCustomManager && allCustomModuleDocs.length > 0 && (
                  <div className="pt-3 border-t border-slate-800 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 text-[11px] font-medium text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={
                            allCustomModuleDocs.length > 0 &&
                            allCustomModuleDocs.every((d) => selectedCustomIds.includes(d.id))
                          }
                          onChange={(e) =>
                            setSelectedCustomIds(
                              e.target.checked ? allCustomModuleDocs.map((d) => d.id) : []
                            )
                          }
                          className="rounded border-slate-700 bg-slate-900"
                        />
                        <span>Select All Synced Custom Jumpers ({allCustomModuleDocs.length})</span>
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          openLookIntoBaul({
                            query: moduleChipFilter,
                            status: 'custom',
                            scope: 'all',
                            sourceContextLabel: 'Synced Custom Jumpers',
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/35 hover:bg-emerald-500/25 text-[11px] font-semibold text-emerald-200 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Globe className="w-3 h-3" />
                        <span>Look into {directoryBrand}</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {allCustomModuleDocs.map((ds) => {
                        const meta = fromDataSourceToCustomModuleMeta(ds);
                        const checked = selectedCustomIds.includes(ds.id);
                        return (
                          <div
                            key={ds.id}
                            className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 ${
                              checked
                                ? 'bg-violet-500/15 border-violet-500/50'
                                : 'bg-[#070d1c] border-slate-800'
                            }`}
                          >
                            <label className="flex items-center gap-2.5 min-w-0 cursor-pointer flex-1">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setSelectedCustomIds((prev) =>
                                    e.target.checked
                                      ? [...prev, ds.id]
                                      : prev.filter((x) => x !== ds.id)
                                  )
                                }
                                className="rounded border-slate-700 bg-slate-900 shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-white truncate flex items-center gap-1.5">
                                  <span>{meta?.moduleName || ds.name}</span>
                                  {meta?.status === 'maintenance' && (
                                    <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[9px] font-mono">
                                      Maintenance
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] font-mono text-slate-400 truncate">
                                  {meta?.routerId} · key={meta?.primaryFieldKey}
                                </div>
                              </div>
                            </label>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => openEditJumperModal(ds)}
                                className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                                title="Edit custom jumper"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                              {onDeleteDataSource && (
                                <button
                                  type="button"
                                  onClick={() => void onDeleteDataSource(ds.id)}
                                  className="p-1.5 rounded bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 cursor-pointer"
                                  title="Delete custom jumper"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <BulkActionBar
                      variant="dark"
                      selectedCount={selectedCustomIds.length}
                      entityLabel="Custom Jumper"
                      onClearSelection={() => setSelectedCustomIds([])}
                    >
                      {onBatchUpdateDataSources && (
                        <>
                          <button
                            type="button"
                            onClick={async () => {
                              await onBatchUpdateDataSources(selectedCustomIds, {
                                status: 'active',
                                customFaulStatus: 'operational',
                              });
                              setSelectedCustomIds([]);
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 text-xs font-medium hover:bg-emerald-500/30 cursor-pointer"
                          >
                            Set Operational
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await onBatchUpdateDataSources(selectedCustomIds, {
                                status: 'paused',
                                customFaulStatus: 'maintenance',
                              });
                              setSelectedCustomIds([]);
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-200 text-xs font-medium hover:bg-rose-500/30 cursor-pointer"
                          >
                            Flag Maintenance
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const bundle = buildWorkspaceConfigBundle({
                            exportedBy: user.email || 'admin',
                            dataSources: userDataSources,
                            surveys: [],
                            webhooks: [],
                            selectedDataSourceIds: selectedCustomIds,
                          });
                          downloadJsonBundle(bundle, 'faul_custom_jumpers_selected.json');
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium hover:bg-slate-700 cursor-pointer"
                      >
                        Export JSON
                      </button>
                      {onBatchDeleteDataSources && (
                        <button
                          type="button"
                          onClick={async () => {
                            await onBatchDeleteDataSources(selectedCustomIds);
                            setSelectedCustomIds([]);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer"
                        >
                          Bulk Delete
                        </button>
                      )}
                    </BulkActionBar>
                  </div>
                )}
              </section>
            )}

            {savedNotice && (
              <div className="rounded-lg bg-emerald-500/15 border border-emerald-500/35 px-4 py-2.5 text-xs text-emerald-200 flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  {savedNotice}
                </span>
                <button
                  type="button"
                  onClick={() => setSavedNotice(null)}
                  className="text-emerald-300 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {activeModule.status === 'maintenance' && (
              <div className="rounded-xl bg-amber-500/12 border border-amber-500/45 px-4 py-3 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-amber-200 flex items-center gap-2">
                      <span>Maintenance Mode Active — {routerTitle} · {activeModule.name}</span>
                      <span className="px-1.5 py-0.2 rounded bg-amber-500/25 border border-amber-400/40 font-mono text-[10px] uppercase">
                        MAINTENANCE
                      </span>
                    </div>
                    <p className="text-[11px] text-amber-100/80 mt-0.5">
                      This module is flagged for maintenance verification. All parameter bindings, manual token editing, URL extraction, live HTTP probes, and callback dispatch tests remain 100% enabled.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => toggleSubModuleMaintenance(activeModule)}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/40 hover:bg-emerald-500/30 text-emerald-100 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                >
                  Mark Operational
                </button>
              </div>
            )}

            {/* ROUTER TIPS & QUICK FLOW CARD */}
            <section className="rounded-2xl bg-[#091020]/90 border border-violet-500/25 p-5 space-y-4 shadow-xl">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      activeModule.status === 'maintenance' ? 'bg-amber-400' : 'bg-emerald-400'
                    }`}
                  />
                  <h2 className="font-display text-sm font-bold text-white">
                    {routerTitle} — tips
                  </h2>
                  {activeModule.status === 'maintenance' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-200 font-mono text-[10px]">
                      <AlertTriangle className="w-3 h-3" />
                      MAINTENANCE
                    </span>
                  )}
                  <span className="text-slate-400">
                    {sanitizeWhiteLabelText(activeModule.tipSummary, isAdmin)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      openLookIntoBaul({
                        query: activeModule.name,
                        provider: selectedRouter.provider,
                        scope: 'current_router',
                        sourceContextLabel: `${routerTitle} Tips`,
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/35 hover:bg-emerald-500/25 text-emerald-200 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                  >
                    <Globe className="w-3 h-3" />
                    <span>Look into {directoryBrand}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleSubModuleMaintenance(activeModule)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                      activeModule.status === 'maintenance'
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/25'
                        : 'bg-amber-500/10 border-amber-500/35 text-amber-200 hover:bg-amber-500/20'
                    }`}
                  >
                    <AlertTriangle className="w-3 h-3" />
                    <span>
                      {activeModule.status === 'maintenance'
                        ? 'Clear Maintenance Flag'
                        : 'Flag Maintenance'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-1">
                <div className="space-y-2">
                  <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    WHAT TO CHECK
                  </h3>
                  <ul className="space-y-1.5 text-xs text-slate-300">
                    {activeModule.whatToCheck.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2 leading-relaxed">
                        <span className="text-slate-500 mt-0.5">•</span>
                        <span>
                          <strong className="text-slate-100">{item.label}</strong>
                          {item.code && (
                            <>
                              {' '}
                              <code className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 font-mono text-[11px] text-sky-300">
                                {item.code}
                              </code>
                            </>
                          )}{' '}
                          — {item.detail}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-2">
                  <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    QUICK FLOW
                  </h3>
                  <ul className="space-y-1.5 text-xs text-slate-300">
                    {activeModule.quickFlow.map((step, idx) => (
                      <li key={idx} className="flex items-start gap-2 leading-relaxed">
                        <span className="text-slate-500 mt-0.5">•</span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Collapsible Accordion 1 */}
              <div className="rounded-lg border border-slate-800 bg-[#0b1326] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setExampleTokenExpanded((p) => !p)}
                  className="w-full px-4 py-2.5 text-left text-xs font-semibold text-slate-200 hover:bg-white/[0.02] flex items-center justify-between cursor-pointer"
                >
                  <span>
                    Example · {activeModule.primaryTokenLabel.toLowerCase()} (tap to expand)
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                      exampleTokenExpanded ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {exampleTokenExpanded && (
                  <div className="px-4 pb-3 pt-1 border-t border-slate-800/70 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2 font-mono text-amber-300">
                      <span>{activeModule.primaryTokenLabel}=</span>
                      <code className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800">
                        {activeModule.exampleTokenValue}
                      </code>
                    </div>
                    <button
                      type="button"
                      onClick={() => setJumperSearchInput(activeModule.exampleTokenValue)}
                      className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-medium cursor-pointer"
                    >
                      Use Sample Token
                    </button>
                  </div>
                )}
              </div>

              {/* Collapsible Accordion 2 */}
              <div className="rounded-lg border border-emerald-500/25 bg-[#07151a]/70 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setExampleUrlExpanded((p) => !p)}
                  className="w-full px-4 py-2.5 text-left text-xs font-semibold text-emerald-300 hover:bg-emerald-500/[0.04] flex items-center justify-between cursor-pointer"
                >
                  <span>▾ See example URL &amp; how to extract</span>
                  <span className="text-[11px] font-mono text-emerald-400/80">
                    {exampleUrlExpanded ? 'Hide' : 'Show'}
                  </span>
                </button>
                {exampleUrlExpanded && (
                  <div className="px-4 pb-4 pt-2 border-t border-emerald-500/20 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        URL EXAMPLE:
                      </span>
                      <button
                        type="button"
                        onClick={() => setJumperSearchInput(activeModule.exampleUrl)}
                        className="px-2.5 py-1 rounded bg-emerald-500/15 border border-emerald-500/35 hover:bg-emerald-500/25 text-emerald-200 text-[11px] font-medium cursor-pointer"
                      >
                        Load Example into Jumper
                      </button>
                    </div>
                    <div className="px-3 py-2.5 rounded-lg bg-[#050b16] border border-violet-500/30 font-mono text-xs text-sky-300 break-all">
                      {sanitizeWhiteLabelText(activeModule.exampleUrl, isAdmin)}
                    </div>
                    <div className="space-y-1">
                      <div className="text-xs font-semibold text-slate-200">How to extract:</div>
                      <ul className="space-y-1 text-xs text-slate-300">
                        {activeModule.howToExtract.map((line, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className="text-emerald-400 mt-0.5">•</span>
                            <span>{line}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* SEARCH JUMPER CONSOLE CARD */}
            <section className="rounded-2xl bg-[#091020]/95 border border-violet-500/25 p-5 space-y-4 shadow-xl">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-sm font-bold text-slate-100 flex flex-wrap items-center gap-2">
                  <span>Search Jumper</span>
                  <span className="text-amber-300">{activeModule.name}</span>
                  {activeModule.status === 'maintenance' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-200 font-mono text-[10px]">
                      <AlertTriangle className="w-3 h-3" />
                      MAINTENANCE
                    </span>
                  )}
                </h2>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleGenerateRandomTokens}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#11192e] border border-slate-700/80 hover:border-slate-500 text-[11px] font-medium text-slate-200 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    <span>Fill Sample ID</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCryptoPanel((p) => !p)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                      showCryptoPanel
                        ? 'bg-violet-500/20 border-violet-500/40 text-violet-200'
                        : 'bg-[#11192e] border-slate-700/80 text-slate-200 hover:border-slate-500'
                    }`}
                  >
                    <KeyRound className="w-3.5 h-3.5 text-violet-400" />
                    <span>Crypto Hash Signer</span>
                  </button>
                  <button
                    type="button"
                    disabled={probingLive}
                    onClick={() => handleInspectLiveUrl()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sky-500/15 border border-sky-500/35 hover:bg-sky-500/25 text-[11px] font-medium text-sky-200 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${probingLive ? 'animate-spin' : ''}`} />
                    <span>{probingLive ? 'Probing...' : 'Inspect Live URL'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openLookIntoBaul({
                        query: jumperSearchInput.trim() || activeModule.name,
                        provider: jumperSearchInput.trim().startsWith('http')
                          ? 'ALL'
                          : selectedRouter.provider,
                        scope: jumperSearchInput.trim().startsWith('http')
                          ? 'all'
                          : 'current_router',
                        sourceContextLabel: `Search Jumper (${routerTitle})`,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/45 hover:bg-emerald-500/30 text-[11px] font-semibold text-emerald-200 cursor-pointer whitespace-nowrap shrink-0"
                    title={`Search matching ${directoryBrand} router & module endpoints using ${directoryBrand} tips`}
                  >
                    <Globe className="w-3.5 h-3.5 text-emerald-300" />
                    <span>Look into {directoryBrand}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowParamsMethodsModal(true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-violet-500/20 border border-violet-500/45 hover:bg-violet-500/30 text-[11px] font-semibold text-violet-200 cursor-pointer whitespace-nowrap shrink-0"
                    title={`Generate missing IDs via Params & Methods and cross-check with ${directoryBrand}`}
                  >
                    <Wand2 className="w-3.5 h-3.5 text-violet-300" />
                    <span>Params &amp; Methods</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => recordHistoryEntry(liveProbeResult?.httpStatus)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800/80 border border-slate-700 hover:border-slate-500 text-[11px] font-medium text-slate-200 cursor-pointer"
                  >
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    <span>Save to History</span>
                  </button>
                  {jumperSearchInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setJumperSearchInput('');
                        setManualFieldValues({});
                        setLiveProbeResult(null);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-[11px] text-slate-300 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {/* Search / Paste Study URL Box */}
              <div className="relative">
                <Search className="w-4 h-4 text-amber-400/80 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={jumperSearchInput}
                  onChange={(e) => handleJumperInputChange(e.target.value)}
                  placeholder={activeModule.searchPlaceholder}
                  className="w-full pl-11 pr-4 py-3 rounded-xl bg-[#071124] border border-violet-500/30 text-sm font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                />
              </div>

              {/* Interactive Dedicated Console when Params & Methods Generator sub-module is active */}
              {isParamsMethodsModuleActive && inlineGeneratorResult && (
                <div className="rounded-xl bg-[#091225] border border-violet-500/40 p-4 space-y-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-semibold text-violet-200 flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-violet-300 shrink-0" />
                        <span>Params &amp; Methods Generator Console — {routerTitle}</span>
                        <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 font-mono text-[10px] text-emerald-300">
                          {inlineBaulCrossStatus.loading
                            ? `Checking ${directoryBrand}...`
                            : inlineAutoBaul
                            ? `Auto ${directoryBrand}: ON`
                            : `Auto ${directoryBrand}: OFF`}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300">
                        Toggle router methods to inject and cross-check <code className="text-sky-300">survey_id</code>, <code className="text-sky-300">RISN</code>, <code className="text-sky-300">transaction_id</code>, <code className="text-sky-300">token</code>, <code className="text-sky-300">K2</code>, and <code className="text-sky-300">supplier_code</code> against {directoryBrand} tips.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={inlineAutoBaul}
                        onClick={() => setInlineAutoBaul((p) => !p)}
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                          inlineAutoBaul
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                            : 'bg-slate-900 border-slate-700 text-slate-400'
                        }`}
                      >
                        Auto Check: {inlineAutoBaul ? 'ON' : 'OFF'}
                      </button>
                      <button
                        type="button"
                        onClick={handleInlineSynthesizeMissing}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 border border-amber-500/45 hover:bg-amber-500/30 text-amber-200 font-semibold cursor-pointer whitespace-nowrap"
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        <span>Synthesize Missing IDs</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setParamsMethodsSeedQuery(null);
                          setShowParamsMethodsModal(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold cursor-pointer whitespace-nowrap"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Full Generator &amp; {directoryBrand} View</span>
                      </button>
                    </div>
                  </div>

                  {/* Method Toggles Row */}
                  <div className="space-y-1.5">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-emerald-300 font-bold">
                      Method Toggles (Gateway · HASH · POSTBACK · PureScore Status Codes · MD5 Hash Verification)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                      {CORE_METHOD_TOGGLES.map((mt) => {
                        const enabled = inlineEnabledMethods.includes(mt.name);
                        return (
                          <button
                            key={mt.id}
                            type="button"
                            role="switch"
                            aria-checked={enabled}
                            onClick={() => handleToggleInlineMethod(mt.name)}
                            title={mt.description}
                            className={`px-2.5 py-2 rounded-lg border flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                              enabled
                                ? 'bg-emerald-500/20 border-emerald-400/60 text-white'
                                : 'bg-[#060a15] border-slate-800 text-slate-300 hover:border-slate-600'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-[11px] font-semibold truncate">{mt.shortLabel}</div>
                              <div className="font-mono text-[9px] text-slate-400 truncate">
                                {mt.badge}
                              </div>
                            </div>
                            <span
                              className={`w-7 h-4 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                                enabled ? 'bg-emerald-500 justify-end' : 'bg-slate-700 justify-start'
                              }`}
                            >
                              <span className="w-3 h-3 rounded-full bg-white shadow" />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="font-mono text-[10px] text-slate-400">Extra Methods:</span>
                      {['Final summation', 'Transaction ID Mapping', 'RST Return Status', 'Browser Fingerprinting'].map(
                        (extraMethod) => {
                          const on = inlineEnabledMethods.includes(extraMethod);
                          return (
                            <button
                              key={extraMethod}
                              type="button"
                              role="switch"
                              aria-checked={on}
                              onClick={() => handleToggleInlineMethod(extraMethod)}
                              className={`px-2 py-0.5 rounded border font-mono text-[10px] cursor-pointer ${
                                on
                                  ? 'bg-violet-500/25 border-violet-400 text-violet-100'
                                  : 'bg-[#060a15] border-slate-800 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {extraMethod}
                            </button>
                          );
                        }
                      )}
                    </div>
                  </div>

                  {/* Dedicated 4-Parameter Automated Directory Cross-Check (survey_id, RISN, transaction_id, tokens) */}
                  <div className="space-y-2 pt-2 border-t border-slate-800/80">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-mono text-[10px] uppercase tracking-wider text-amber-300 font-bold flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                        <span>Automated Directory Cross-Check (survey_id · RISN · transaction_id · tokens)</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const next = { ...manualFieldValues };
                            inlineGeneratorResult.missingParamsCrossCheck.forEach((item) => {
                              if (item.matchedExampleToken) {
                                next[item.param] = item.matchedExampleToken;
                              }
                            });
                            setManualFieldValues(next);
                          }}
                          className="px-2 py-0.5 rounded bg-sky-500/15 border border-sky-500/35 hover:bg-sky-500/25 text-sky-200 text-[10px] font-mono cursor-pointer"
                          title="Auto-fill verified directory examples for missing IDs"
                        >
                          Auto-Fill Directory Examples
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = { ...manualFieldValues };
                            inlineGeneratorResult.missingParamsCrossCheck.forEach((item) => {
                              if (item.recommendedMacro) {
                                next[item.param] = item.recommendedMacro.macro;
                              }
                            });
                            setManualFieldValues(next);
                          }}
                          className="px-2 py-0.5 rounded bg-violet-500/15 border border-violet-500/35 hover:bg-violet-500/25 text-violet-200 text-[10px] font-mono cursor-pointer"
                          title="Inject recommended macros for missing IDs"
                        >
                          Inject Macros
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      {(['survey_id', 'RISN', 'transaction_id', 'token'] as const).map((targetKey) => {
                        const item =
                          inlineGeneratorResult.missingParamsCrossCheck.find(
                            (c) => c.param.toLowerCase() === targetKey.toLowerCase()
                          ) || {
                            param: targetKey,
                            role:
                              targetKey === 'survey_id'
                                ? 'Project / Study ID'
                                : targetKey === 'RISN'
                                ? 'Respondent ID'
                                : targetKey === 'transaction_id'
                                ? 'Mapping ID'
                                : 'Gateway Token',
                            state: 'missing_repaired' as const,
                            currentValue:
                              manualFieldValues[targetKey] || extraction.extractedParams[targetKey] || '',
                            isRequiredByRouter: true,
                            isRequiredByModule: true,
                            matchedTips: [`Verify ${targetKey} against active session`],
                            matchedQuickFlowSteps: [`Extract ${targetKey} from redirect`],
                            matchedWhatToCheck: [],
                            matchedExampleToken:
                              targetKey === 'survey_id'
                                ? 'SPEC2-9904'
                                : targetKey === 'RISN'
                                ? '26900001'
                                : targetKey === 'transaction_id'
                                ? '323633826708'
                                : 'tok_spec2_881a',
                            exampleUrlSample: '',
                            recommendedMacro: { label: `${targetKey} Macro`, macro: `{${targetKey}}` },
                            directoryMatchesCount: 1,
                            matchedRoutersSummary: 'SurveyDB-01 Core',
                          };

                        const currentVal =
                          manualFieldValues[item.param] ??
                          manualFieldValues[item.param.toLowerCase()] ??
                          extraction.extractedParams[item.param] ??
                          extraction.extractedParams[item.param.toLowerCase()] ??
                          item.currentValue;

                        const isMissing = !currentVal || item.state === 'missing_repaired';

                        return (
                          <div
                            key={targetKey}
                            className={`rounded-lg border p-2.5 space-y-2 flex flex-col justify-between ${
                              isMissing
                                ? 'bg-[#0a1224] border-amber-500/40'
                                : 'bg-[#060e1c] border-slate-800'
                            }`}
                          >
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-1 text-[10px] font-mono">
                                <span className="font-bold text-sky-300">{item.param}</span>
                                <span
                                  className={`px-1.5 py-0.2 rounded uppercase ${
                                    !isMissing
                                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                      : 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                                  }`}
                                >
                                  {!isMissing ? 'Present' : 'Missing'}
                                </span>
                              </div>

                              <input
                                type="text"
                                value={currentVal}
                                placeholder={`Enter or generate ${item.param}...`}
                                onChange={(e) => handleInlineUpdateParamValue(item.param, e.target.value)}
                                className="w-full px-2 py-1 rounded bg-[#040814] border border-slate-700/80 font-mono text-[11px] text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-violet-400"
                              />

                              {item.matchedTips.length > 0 && (
                                <p className="text-[10px] text-slate-400 line-clamp-2 leading-tight">
                                  • {item.matchedTips[0]}
                                </p>
                              )}
                            </div>

                            <div className="pt-1.5 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-1 text-[9px] font-mono">
                              <div className="flex items-center gap-1">
                                {item.matchedExampleToken && (
                                  <button
                                    type="button"
                                    onClick={() => handleInlineUpdateParamValue(item.param, item.matchedExampleToken)}
                                    className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-700 cursor-pointer"
                                    title={`Use example: ${item.matchedExampleToken}`}
                                  >
                                    Ex: {item.matchedExampleToken.slice(0, 8)}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleInlineUpdateParamValue(
                                      item.param,
                                      item.recommendedMacro?.macro || `{${item.param}}`
                                    )
                                  }
                                  className="px-1.5 py-0.5 rounded bg-violet-600/25 hover:bg-violet-600/40 text-violet-200 border border-violet-500/35 cursor-pointer"
                                  title={`Inject macro {${item.param}}`}
                                >
                                  {`{${item.param}}`}
                                </button>
                              </div>

                              <button
                                type="button"
                                onClick={() =>
                                  openLookIntoBaul({
                                    query: item.param,
                                    provider: selectedRouter.provider,
                                    scope: 'all',
                                    sourceContextLabel: `Cross-check: ${item.param} (${routerTitle})`,
                                  })
                                }
                                className="p-1 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 cursor-pointer"
                                title={`Search ${directoryBrand} directory for ${item.param}`}
                              >
                                <Search className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Automated Directory Cross-Check Status Bar */}
                  <div className="rounded-lg bg-[#06111c] border border-emerald-500/25 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-emerald-300">
                        <Globe className="w-3.5 h-3.5 shrink-0" />
                        <span className="font-semibold">
                          Automated {directoryBrand} Directory Check ({inlineGeneratorResult.baulDirectoryMatches.length} matches)
                        </span>
                        {inlineBaulCrossStatus.checkedAt && (
                          <span className="text-[10px] text-slate-400">
                            · Synced {new Date(inlineBaulCrossStatus.checkedAt).toLocaleTimeString()}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {inlineGeneratorResult.directoryCoverage.slice(0, 8).map((cov) => {
                          const tipMatch = inlineBaulCrossStatus.tipMatchedParams.some(
                            (p) => p.toLowerCase() === cov.key.toLowerCase()
                          );
                          const ok = cov.verifiedInJumper || tipMatch || cov.matchedInRouterInputs;
                          return (
                            <span
                              key={cov.key}
                              className={`px-2 py-0.5 rounded border font-mono text-[10px] ${
                                ok
                                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200'
                                  : 'bg-amber-500/15 border-amber-500/35 text-amber-200'
                              }`}
                              title={`${cov.key}=${cov.value}`}
                            >
                              {cov.key}: {cov.value.length > 14 ? `${cov.value.slice(0, 12)}…` : cov.value} {ok ? '✓' : ''}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        openLookIntoBaul({
                          query: inlineGeneratorResult.reconstructedInputUrl,
                          provider: selectedRouter.provider,
                          scope: 'all',
                          sourceContextLabel: `Params & Methods (${routerTitle})`,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/25 border border-emerald-500/45 hover:bg-emerald-600/35 text-emerald-200 text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Search className="w-3 h-3" />
                      <span>Browse {directoryBrand} Tips</span>
                    </button>
                  </div>
                </div>
              )}

              {/* QA Session LOI & Token Compliance Gate Strip */}
              <div
                className={`rounded-xl border px-4 py-3 text-xs space-y-2 ${
                  complianceEval.canDispatchComplete
                    ? 'bg-[#081d1b] border-emerald-500/35 text-emerald-100'
                    : 'bg-[#1f1312] border-rose-500/40 text-rose-100'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 font-mono">
                    <Shield
                      className={`w-4 h-4 shrink-0 ${
                        complianceEval.canDispatchComplete ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    />
                    <span className="font-bold uppercase tracking-wide text-[11px]">
                      QA Compliance Gate ({routerTitle})
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        complianceEval.canDispatchComplete
                          ? 'bg-emerald-500/25 text-emerald-200'
                          : 'bg-rose-500/25 text-rose-200'
                      }`}
                    >
                      {complianceEval.canDispatchComplete ? 'COMPLETE READY' : 'COMPLETE BLOCKED'}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-900/90 border border-slate-700 text-slate-200 tabular-nums text-[11px]">
                      QA Timer: {sessionElapsedSeconds}s / Min LOI {complianceEval.minLoiSeconds}s
                      {complianceEval.remainingLoiSeconds > 0
                        ? ` (${complianceEval.remainingLoiSeconds}s remaining)`
                        : ' ✓'}
                    </span>
                    {complianceEval.signingMethod !== 'none' && (
                      <span className="px-2 py-0.5 rounded bg-violet-500/20 border border-violet-500/35 text-violet-200 text-[10px] uppercase">
                        Sig: {complianceEval.signingMethod}
                      </span>
                    )}
                    {selectedRouter.caseSensitiveParams && (
                      <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/35 text-amber-200 text-[10px]">
                        Strict Param Casing
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setSessionElapsedSeconds(0)}
                      className="px-2.5 py-1 rounded bg-slate-900/90 border border-slate-700 hover:border-slate-500 text-[11px] font-mono text-slate-200 cursor-pointer"
                    >
                      Reset QA Timer
                    </button>
                    {!complianceEval.canDispatchComplete && (
                      <button
                        type="button"
                        onClick={() => void handleTestDispatch('security', exitUrls.security)}
                        className="px-2.5 py-1 rounded bg-rose-600/30 border border-rose-500/50 hover:bg-rose-600/45 text-[11px] font-semibold text-rose-100 cursor-pointer"
                      >
                        Test Security Exit ({selectedRouter.securityExitCode || 'RIS=30'})
                      </button>
                    )}
                  </div>
                </div>

                {!complianceEval.canDispatchComplete && complianceEval.blockReasons.length > 0 && (
                  <div className="font-mono text-[11px] text-rose-200/95 space-y-1.5">
                    <div>{complianceEval.blockReasons.join(' · ')}</div>
                    {complianceEval.missingRequiredTokens.length > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-rose-500/30">
                        <span className="text-[10px] text-amber-200">
                          Missing required tokens: <strong className="text-white">{complianceEval.missingRequiredTokens.join(', ')}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setParamsMethodsSeedQuery(jumperSearchInput);
                            setShowParamsMethodsModal(true);
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-violet-600/30 hover:bg-violet-600/50 border border-violet-500/45 text-[11px] text-violet-100 font-semibold cursor-pointer whitespace-nowrap"
                        >
                          <Sparkles className="w-3 h-3 text-violet-300" />
                          <span>Cross-Check Missing in Params &amp; Methods</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
                {complianceEval.caseWarnings.length > 0 && (
                  <div className="font-mono text-[10px] text-amber-300">
                    {complianceEval.caseWarnings.join(' · ')}
                  </div>
                )}
              </div>

              {/* Rust / Emerald Validation Banner */}
              <div
                className={`rounded-xl border px-4 py-3 text-xs font-mono flex flex-wrap items-center justify-between gap-2 ${
                  extraction.ready
                    ? 'bg-[#09241e] border-emerald-500/40 text-emerald-100'
                    : 'bg-[#2b1714] border-[#6b3428] text-amber-100'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {extraction.ready ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  )}
                  <span className="font-semibold break-all">{extraction.bannerText}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] opacity-80">
                    {extraction.ready
                      ? `${Object.keys(extraction.extractedParams).length} parameter(s) resolved`
                      : 'Paste URL above or enter token fields below'}
                  </span>
                  {!extraction.ready && (
                    <button
                      type="button"
                      onClick={() => {
                        setParamsMethodsSeedQuery(jumperSearchInput);
                        setShowParamsMethodsModal(true);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-violet-600/30 hover:bg-violet-600/50 border border-violet-500/40 text-[10px] text-violet-200 font-semibold cursor-pointer"
                    >
                      <Sparkles className="w-2.5 h-2.5 text-violet-300" />
                      <span>Generator &amp; Directory</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Optional Crypto Signature Panel */}
              {showCryptoPanel && (
                <div className="rounded-xl bg-[#0b1224] border border-violet-500/30 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-violet-200 flex items-center gap-2">
                      <KeyRound className="w-3.5 h-3.5 text-violet-400" />
                      Server-Side Hash &amp; Signature Generator
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      Target field: {activeModule.signatureFieldKey || 'hash'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <select
                      value={cryptoAlgo}
                      onChange={(e) => setCryptoAlgo(e.target.value as FaulCryptoAlgorithm)}
                      className="px-3 py-2 rounded-lg bg-[#070d1c] border border-slate-800 text-xs font-mono text-slate-200"
                    >
                      <option value="hmac-sha256">HMAC-SHA256 (Spectrum / Cint V2)</option>
                      <option value="md5">MD5 (Cint / CPX secure_hash)</option>
                      <option value="sha1">SHA-1 (Prodege / BitLabs)</option>
                      <option value="sha256">SHA-256 Digest</option>
                    </select>
                    <input
                      type="text"
                      value={cryptoSecret}
                      onChange={(e) => setCryptoSecret(e.target.value)}
                      placeholder="Secret key / salt (optional)..."
                      className="px-3 py-2 rounded-lg bg-[#070d1c] border border-slate-800 text-xs font-mono text-slate-100 placeholder:text-slate-600"
                    />
                    <button
                      type="button"
                      disabled={computingCrypto}
                      onClick={handleComputeSignature}
                      className="px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {computingCrypto ? 'Signing...' : 'Compute & Apply Hash'}
                    </button>
                  </div>
                  {cryptoResult && (
                    <div className="px-3 py-2 rounded bg-[#050914] border border-slate-800 font-mono text-[11px] text-emerald-300 break-all">
                      Computed {cryptoAlgo.toUpperCase()}: {cryptoResult}
                    </div>
                  )}
                </div>
              )}

              {/* Manual / Extracted Parameter Fields Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
                {activeModule.fields.map((field) => {
                  const val =
                    manualFieldValues[field.key] !== undefined
                      ? manualFieldValues[field.key]
                      : extraction.extractedParams[field.key] || '';
                  return (
                    <div key={field.key} className="space-y-1">
                      <label className="block font-mono text-[10px] uppercase tracking-wider text-slate-400">
                        {field.label}
                        {field.required && <span className="text-amber-400 ml-1">*</span>}
                      </label>
                      <input
                        type="text"
                        value={val}
                        onChange={(e) =>
                          setManualFieldValues((prev) => ({
                            ...prev,
                            [field.key]: e.target.value,
                          }))
                        }
                        placeholder={field.placeholder}
                        className="w-full px-3 py-2 rounded-lg bg-[#0b1326] border border-slate-800 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-violet-400"
                      />
                    </div>
                  );
                })}
              </div>

              {/* Custom Extra Query Parameters Editor */}
              <div className="rounded-xl bg-[#070d1c] border border-slate-800/80 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                    Additional Query Overrides (mid, sid, subid, lang, custom)
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      type="text"
                      value={newParamKey}
                      onChange={(e) => setNewParamKey(e.target.value)}
                      placeholder="key (e.g. mid)"
                      className="w-28 px-2.5 py-1 rounded bg-[#0b1326] border border-slate-800 text-[11px] font-mono text-slate-200 placeholder:text-slate-600"
                    />
                    <input
                      type="text"
                      value={newParamVal}
                      onChange={(e) => setNewParamVal(e.target.value)}
                      placeholder="value (e.g. US)"
                      className="w-28 px-2.5 py-1 rounded bg-[#0b1326] border border-slate-800 text-[11px] font-mono text-slate-200 placeholder:text-slate-600"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newParamKey.trim()) return;
                        setCustomExtraParams((prev) => [
                          ...prev.filter((p) => p.key !== newParamKey.trim()),
                          { key: newParamKey.trim(), value: newParamVal.trim() },
                        ]);
                        setNewParamKey('');
                        setNewParamVal('');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add</span>
                    </button>
                  </div>
                </div>
                {customExtraParams.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {customExtraParams.map((p) => (
                      <span
                        key={p.key}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-900 border border-slate-700 font-mono text-[11px] text-sky-300"
                      >
                        {p.key}={p.value}
                        <button
                          type="button"
                          onClick={() =>
                            setCustomExtraParams((prev) => prev.filter((x) => x.key !== p.key))
                          }
                          className="text-slate-500 hover:text-rose-300 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Live Probe Telemetry Result */}
              {liveProbeResult && (
                <div className="rounded-xl bg-[#070f1f] border border-slate-800 p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-200 flex items-center gap-2">
                      <Activity className="w-3.5 h-3.5 text-sky-400" />
                      Live HTTP Inspection
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          openLookIntoBaul({
                            query: liveProbeResult.finalUrl || liveProbeResult.url,
                            scope: 'all',
                            sourceContextLabel: 'Live HTTP Finding',
                          })
                        }
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 hover:bg-emerald-500/25 text-emerald-200 text-[11px] font-medium cursor-pointer"
                      >
                        <Globe className="w-3 h-3" />
                        <span>Look into {directoryBrand}</span>
                      </button>
                      <span
                        className={`px-2 py-0.5 rounded font-mono text-[11px] ${
                          liveProbeResult.httpStatus >= 200 && liveProbeResult.httpStatus < 400
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        HTTP {liveProbeResult.httpStatus || 'ERR'} · {liveProbeResult.latencyMs}ms
                      </span>
                    </div>
                  </div>
                  {liveProbeResult.error && (
                    <p className="text-amber-300 font-mono text-[11px]">{liveProbeResult.error}</p>
                  )}
                  {liveProbeResult.finalUrl && (
                    <div className="text-[11px] font-mono text-slate-400 break-all">
                      Final URL: <span className="text-slate-200">{liveProbeResult.finalUrl}</span>
                    </div>
                  )}
                  {discoveredExitUrls.length > 0 && (
                    <div className="pt-1 space-y-1">
                      <div className="text-[10px] font-mono uppercase text-emerald-400">
                        Discovered Exit URLs in Response:
                      </div>
                      {discoveredExitUrls.slice(0, 4).map((u, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between gap-2 bg-slate-900/80 px-2.5 py-1.5 rounded font-mono text-[11px] text-sky-300"
                        >
                          <span className="truncate">{u}</span>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                openLookIntoBaul({
                                  query: u,
                                  scope: 'all',
                                  sourceContextLabel: 'Discovered Exit URL',
                                })
                              }
                              className="text-emerald-300 hover:text-emerald-200 cursor-pointer"
                            >
                              Look into {directoryBrand}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopy(`disc_${idx}`, u)}
                              className="text-slate-300 hover:text-white shrink-0 cursor-pointer"
                            >
                              Copy
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* GENERATED JUMPER COMPLETION / EXIT URLS */}
              <div className="pt-2 border-t border-slate-800/80 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Zap className="w-4 h-4 text-emerald-400" />
                    <span className="text-xs font-semibold text-slate-200">
                      Generated Jumper Exits ({routerTitle} · {activeModule.name})
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        openLookIntoBaul({
                          query: exitUrls.complete,
                          provider: selectedRouter.provider,
                          scope: 'current_router',
                          sourceContextLabel: 'Generated Exit Jumpers',
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/35 hover:bg-emerald-500/25 text-[11px] font-semibold text-emerald-200 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Globe className="w-3 h-3" />
                      <span>Look into {directoryBrand}</span>
                    </button>
                    <label className="text-[11px] text-slate-400 font-mono">RID Macro:</label>
                    <select
                      value={selectedMacro}
                      onChange={(e) => setSelectedMacro(e.target.value)}
                      className="px-2.5 py-1 rounded-lg bg-[#0b1326] border border-slate-700 text-xs font-mono text-slate-200 focus:outline-none focus:border-violet-400"
                    >
                      <option value="">Keep Resolved Value</option>
                      {RESPONDENT_MACRO_PRESETS.map((preset) => (
                        <option key={preset.macro} value={preset.macro}>
                          {preset.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {(
                    [
                      {
                        key: 'complete',
                        label: 'Complete Exit Jumper',
                        url: exitUrls.complete,
                        accent: 'border-emerald-500/30 bg-emerald-500/[0.04]',
                        badge: 'text-emerald-300',
                      },
                      {
                        key: 'terminate',
                        label: 'Terminate / Screenout Jumper',
                        url: exitUrls.terminate,
                        accent: 'border-amber-500/25 bg-amber-500/[0.03]',
                        badge: 'text-amber-300',
                      },
                      {
                        key: 'quotafull',
                        label: 'Quotafull Exit Jumper',
                        url: exitUrls.quotafull,
                        accent: 'border-sky-500/25 bg-sky-500/[0.03]',
                        badge: 'text-sky-300',
                      },
                      {
                        key: 'security',
                        label: 'Security / Quality Exit',
                        url: exitUrls.security,
                        accent: 'border-rose-500/25 bg-rose-500/[0.03]',
                        badge: 'text-rose-300',
                      },
                    ] as const
                  ).map((item) => {
                    const dispatch = dispatchState[item.key];
                    return (
                      <div
                        key={item.key}
                        className={`rounded-xl border p-3.5 space-y-2.5 ${item.accent}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-xs font-semibold ${item.badge}`}>
                            {item.label}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleCopy(item.key, item.url)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-900 border border-slate-700 hover:border-slate-500 text-[11px] font-medium text-slate-200 cursor-pointer"
                            >
                              {copiedOutcome === item.key ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-400" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={dispatch?.loading}
                              onClick={() => handleTestDispatch(item.key, item.url)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium cursor-pointer disabled:opacity-50 ${
                                item.key === 'complete' && !complianceEval.canDispatchComplete
                                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-200 hover:bg-rose-500/25'
                                  : 'bg-violet-500/20 border-violet-500/40 hover:bg-violet-500/30 text-violet-200'
                              }`}
                              title={
                                item.key === 'complete' && !complianceEval.canDispatchComplete
                                  ? `Blocked by QA Gate (${complianceEval.remainingLoiSeconds}s LOI remaining or missing params)`
                                  : `Dispatch ${item.label}`
                              }
                            >
                              {item.key === 'complete' && !complianceEval.canDispatchComplete ? (
                                <Lock className="w-3 h-3" />
                              ) : (
                                <Send className="w-3 h-3" />
                              )}
                              <span>
                                {dispatch?.loading
                                  ? 'Testing...'
                                  : item.key === 'complete' && !complianceEval.canDispatchComplete
                                  ? 'QA Gate Locked'
                                  : 'Test Dispatch'}
                              </span>
                            </button>
                            <a
                              href={item.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1.5 rounded-md bg-slate-900 border border-slate-700 hover:border-slate-500 text-slate-300 hover:text-white"
                              title="Open exit link in new tab"
                            >
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        </div>

                        <div className="px-2.5 py-2 rounded-lg bg-[#050914] border border-slate-800/90 font-mono text-[11px] text-slate-200 break-all">
                          {item.url}
                        </div>

                        {dispatch && !dispatch.loading && (
                          <div className="text-[11px] font-mono flex flex-wrap items-center justify-between gap-2 text-slate-400">
                            <span
                              className={
                                dispatch.verified ? 'text-emerald-400' : 'text-amber-300'
                              }
                            >
                              {dispatch.verified ? 'VERIFIED' : 'SIMULATED / CHECK'} · HTTP{' '}
                              {dispatch.httpStatus || 200} ({dispatch.latencyMs || 0}ms)
                            </span>
                            {dispatch.snippet && (
                              <span className="truncate max-w-[220px]">{dispatch.snippet}</span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {isParamsMethodsModuleActive && inlineGeneratorResult && (
                  <div className="rounded-xl border border-violet-500/30 bg-[#080f22] p-3.5 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-violet-200">
                        S2S POSTBACK &amp; Final Summation ({inlineEnabledMethods.join(' · ') || 'Default'})
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleCopy('inline_postback', inlineGeneratorResult.exitUrls.postbackUrl)}
                          className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 hover:border-slate-500 text-[11px] text-slate-200 cursor-pointer"
                        >
                          {copiedOutcome === 'inline_postback' ? 'Copied URL' : 'Copy POSTBACK URL'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopy('inline_summation', inlineGeneratorResult.postbackPayloadJson)}
                          className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 hover:border-slate-500 text-[11px] text-amber-200 cursor-pointer"
                        >
                          {copiedOutcome === 'inline_summation' ? 'Copied JSON' : 'Copy Summation JSON'}
                        </button>
                      </div>
                    </div>
                    <div className="p-2 rounded bg-[#050914] border border-slate-800 font-mono text-[11px] text-violet-200 break-all">
                      {inlineGeneratorResult.exitUrls.postbackUrl}
                    </div>
                    <div className="font-mono text-[10px] text-slate-400 break-all">
                      Summation: {inlineGeneratorResult.finalSummationString}
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
      </main>

      {/* BOTTOM FOOTER */}
      <footer className="mt-auto border-t border-slate-800/80 bg-[#060913]/95 px-4 sm:px-6 py-4">
        <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="text-xs text-slate-400">
            &copy; 2026 <strong className="text-violet-300 font-semibold">FAUL.APP</strong> —{' '}
            {viewMode === 'modules'
              ? 'Available Modules'
              : viewMode === 's2s_ledger'
              ? 'Live S2S Reconciliation Ledger'
              : viewMode === 'batch_extract'
              ? 'Batch URL Extractor'
              : `${routerTitle} Module`}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-3 text-xs text-slate-400 mr-2">
              <button
                type="button"
                onClick={() => setViewMode('modules')}
                className="hover:text-white transition-colors cursor-pointer"
              >
                &larr; Back to Modules
              </button>
              <button
                type="button"
                onClick={() => setActiveModal('support')}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Support
              </button>
              <button
                type="button"
                onClick={() => setActiveModal('chat')}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Comments ({comments.length})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveModal('announcements')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#111728] border border-slate-800 hover:border-slate-600 text-xs text-slate-200 cursor-pointer transition-colors"
              >
                <Megaphone className="w-3.5 h-3.5 text-slate-400" />
                <span>Announcements</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveModal('chat')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#111728] border border-slate-800 hover:border-slate-600 text-xs text-slate-200 cursor-pointer transition-colors"
              >
                <Users className="w-3.5 h-3.5 text-slate-400" />
                <span>Chat Group</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveModal('tutorials')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#111728] border border-slate-800 hover:border-slate-600 text-xs text-slate-200 cursor-pointer transition-colors"
              >
                <BookOpen className="w-3.5 h-3.5 text-slate-400" />
                <span>Tutorials</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveModal('support')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#111728] border border-slate-800 hover:border-slate-600 text-xs text-slate-200 cursor-pointer transition-colors"
              >
                <Headphones className="w-3.5 h-3.5 text-slate-400" />
                <span>Support</span>
              </button>
            </div>
          </div>
        </div>
      </footer>

      {/* UTILITY MODALS */}
      {activeModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-[#0e1526] border border-slate-700/80 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-white capitalize">
                FAUL.APP ·{' '}
                {activeModal === 'chat'
                  ? 'Chat Group & Module Comments'
                  : activeModal === 'history'
                  ? 'Jumper History & CSV Export'
                  : activeModal}
              </h3>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto text-xs text-slate-300">
              {activeModal === 'history' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={
                          jumperHistory.length > 0 &&
                          jumperHistory.every((h) => selectedHistoryIds.includes(h.id))
                        }
                        onChange={(e) =>
                          setSelectedHistoryIds(
                            e.target.checked ? jumperHistory.map((h) => h.id) : []
                          )
                        }
                        className="rounded border-slate-700 bg-slate-900"
                      />
                      <span>
                        {jumperHistory.length} saved jumper verification(s)
                        {selectedHistoryIds.length > 0 ? ` (${selectedHistoryIds.length} selected)` : ''}
                      </span>
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      {selectedHistoryIds.length > 0 && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              const picked = jumperHistory.filter((h) =>
                                selectedHistoryIds.includes(h.id)
                              );
                              const headers = [
                                'Timestamp',
                                'Router',
                                'Module',
                                'Primary Token',
                                'HTTP Status',
                                'Complete URL',
                              ];
                              const esc = (v: unknown) => {
                                const s = v == null ? '' : String(v);
                                return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
                              };
                              const rows = picked.map((h) =>
                                [
                                  h.createdAt,
                                  h.routerTitle,
                                  h.moduleName,
                                  h.primaryToken,
                                  h.httpStatus ?? '',
                                  h.completeUrl,
                                ]
                                  .map(esc)
                                  .join(',')
                              );
                              triggerCsvDownload(
                                `faul_history_selected_${new Date().toISOString().slice(0, 10)}.csv`,
                                `\uFEFF${[headers.map(esc).join(','), ...rows].join('\r\n')}`
                              );
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-500/20 border border-sky-500/35 text-sky-200 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Export Selected ({selectedHistoryIds.length})</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setJumperHistory((prev) =>
                                prev.filter((h) => !selectedHistoryIds.includes(h.id))
                              );
                              setSelectedHistoryIds([]);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600 text-white font-semibold cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete Selected</span>
                          </button>
                        </>
                      )}
                      <div className="relative flex-1 min-w-[180px]">
                        <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="search"
                          value={historyFilterQuery}
                          onChange={(e) => setHistoryFilterQuery(e.target.value)}
                          placeholder="Filter history..."
                          className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#070d1c] border border-slate-800 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-emerald-400"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          openLookIntoBaul({
                            query: historyFilterQuery,
                            scope: 'all',
                            sourceContextLabel: 'Jumper History Findings',
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/30 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Globe className="w-3.5 h-3.5" />
                        <span>Look into {directoryBrand}</span>
                      </button>
                      <button
                        type="button"
                        disabled={jumperHistory.length === 0}
                        onClick={handleExportHistoryCsv}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/35 text-emerald-200 hover:bg-emerald-500/30 cursor-pointer disabled:opacity-40"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Export CSV</span>
                      </button>
                      <button
                        type="button"
                        disabled={jumperHistory.length === 0}
                        onClick={() => {
                          setJumperHistory([]);
                          setSelectedHistoryIds([]);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 hover:bg-rose-500/25 cursor-pointer disabled:opacity-40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Clear</span>
                      </button>
                    </div>
                  </div>

                  {jumperHistory.length === 0 ? (
                    <div className="py-8 text-center text-slate-500 border border-dashed border-slate-800 rounded-xl">
                      No jumpers recorded yet. Use Inspect Live URL, Test Dispatch, or Save to History.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {jumperHistory
                        .filter((h) => {
                          const q = historyFilterQuery.trim().toLowerCase();
                          if (!q) return true;
                          return `${h.routerTitle} ${h.moduleName} ${h.primaryToken} ${h.rawInput} ${h.completeUrl}`
                            .toLowerCase()
                            .includes(q);
                        })
                        .map((h) => {
                        const checked = selectedHistoryIds.includes(h.id);
                        return (
                          <div
                            key={h.id}
                            className={`rounded-xl border p-3 space-y-2 ${
                              checked
                                ? 'bg-violet-500/15 border-violet-500/45'
                                : 'bg-slate-900/70 border-slate-800'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="inline-flex items-center gap-2 font-semibold text-white cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) =>
                                    setSelectedHistoryIds((prev) =>
                                      e.target.checked
                                        ? [...prev, h.id]
                                        : prev.filter((x) => x !== h.id)
                                    )
                                  }
                                  className="rounded border-slate-700 bg-slate-900"
                                />
                                <span>
                                  {h.routerTitle} ·{' '}
                                  <span className="text-amber-300">{h.moduleName}</span>
                                </span>
                              </label>
                              <div className="flex items-center gap-2">
                                {h.httpStatus ? (
                                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-mono text-[10px]">
                                    HTTP {h.httpStatus}
                                  </span>
                                ) : null}
                                <span className="text-[10px] text-slate-500">
                                  {new Date(h.createdAt).toLocaleString()}
                                </span>
                              </div>
                            </div>
                            <div className="font-mono text-[11px] text-sky-300 break-all">
                              {h.completeUrl}
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  const targetRouter = visibleRouters.find((r) => r.id === h.routerId);
                                  if (targetRouter) {
                                    setSelectedRouter(targetRouter);
                                    setSelectedModuleId(h.moduleId);
                                    setViewMode('workspace');
                                  }
                                  setJumperSearchInput(h.rawInput);
                                  setActiveModal(null);
                                }}
                                className="px-2.5 py-1 rounded bg-violet-600/25 border border-violet-500/40 text-violet-200 hover:bg-violet-600/35 cursor-pointer"
                              >
                                Reload into Jumper
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveModal(null);
                                  openLookIntoBaul({
                                    query: h.rawInput || h.completeUrl,
                                    scope: 'all',
                                    sourceContextLabel: `History · ${h.routerTitle}`,
                                  });
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
                              >
                                <Globe className="w-3 h-3" />
                                <span>Look into {directoryBrand}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCopy(`hist_${h.id}`, h.completeUrl)}
                                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                              >
                                Copy Complete URL
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {activeModal === 'announcements' && (
                <div className="space-y-3">
                  <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3.5 space-y-1">
                    <div className="font-semibold text-emerald-300">
                      All 33+ Router Generators &amp; Crypto Signer Live
                    </div>
                    <p className="text-slate-400">
                      Tailored generator presets are active across CINT, CINT V2, SSI-DKR/DKR2,
                      Toluna, Samplicio (Notch/CMIX), Spectrum 1 &amp; 2, Prodege, SampleCube, and CPX
                      with server-side MD5, SHA-1, and HMAC-SHA256 signing.
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3.5 space-y-1">
                    <div className="font-semibold text-sky-300">
                      Bulk RID Simulator &amp; CSV Export
                    </div>
                    <p className="text-slate-400">
                      Stress-test up to 150 callback URLs concurrently inside Studio Tools &rarr; Bulk
                      RID Simulator &amp; CSV.
                    </p>
                  </div>
                </div>
              )}

              {activeModal === 'chat' && (
                <div className="space-y-4">
                  <form onSubmit={handleAddComment} className="space-y-2">
                    <textarea
                      rows={2}
                      value={commentDraft}
                      onChange={(e) => setCommentDraft(e.target.value)}
                      placeholder={`Leave a note for ${routerTitle} / ${activeModule.name}...`}
                      className="w-full px-3 py-2 rounded-lg bg-[#070d1c] border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-violet-400"
                    />
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        className="px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold cursor-pointer"
                      >
                        Post Comment
                      </button>
                    </div>
                  </form>

                  <div className="space-y-2">
                    {comments.map((c) => (
                      <div
                        key={c.id}
                        className="rounded-lg bg-slate-900/70 border border-slate-800 p-3 space-y-1"
                      >
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-mono font-semibold text-violet-300">
                            {c.author} · {c.routerCode}/{c.moduleName}
                          </span>
                          <span className="text-slate-500">
                            {new Date(c.createdAt).toLocaleTimeString()}
                          </span>
                        </div>
                        <p className="text-slate-200">{c.text}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeModal === 'tutorials' && (
                <div className="space-y-3 leading-relaxed">
                  <p>
                    <strong className="text-white">1. Choose Router &amp; Module:</strong> Use{' '}
                    <code className="text-emerald-300">SELECT THE ROUTER</code> and{' '}
                    <code className="text-emerald-300">SELECT A MODULE</code> at the top left, or
                    star your favorites inside{' '}
                    <code className="text-violet-300">AVAILABLE MODULES</code>.
                  </p>
                  <p>
                    <strong className="text-white">2. Extract &amp; Sign Tokens:</strong> Paste a
                    full study URL or raw token into{' '}
                    <code className="text-amber-300">Search Jumper</code>. Use{' '}
                    <code className="text-violet-300">Crypto Hash Signer</code> for MD5/SHA1/HMAC
                    routers and add any custom query overrides below.
                  </p>
                  <p>
                    <strong className="text-white">3. Inspect &amp; Dispatch:</strong> Click{' '}
                    <code className="text-sky-300">Inspect Live URL</code> or{' '}
                    <code className="text-violet-300">Test Dispatch</code> to verify live HTTP
                    responses and log results to your History &amp; CSV export.
                  </p>
                </div>
              )}

              {activeModal === 'support' && (
                <div className="space-y-3">
                  {isAdmin ? (
                    <>
                      <p className="text-slate-300">
                        Open Studio tools to run bulk RID callback simulations, edit surveys, or inspect
                        saved router connections:
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveModal(null);
                            onSwitchWorkspaceTab('jumpers', 'bulk_dispatch');
                          }}
                          className="px-3 py-2.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-slate-500 text-left text-xs text-white cursor-pointer"
                        >
                          Open Bulk RID Simulator
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveModal(null);
                            onSwitchWorkspaceTab('sources');
                          }}
                          className="px-3 py-2.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-slate-500 text-left text-xs text-white cursor-pointer"
                        >
                          Manage Saved Data Sources
                        </button>
                      </div>
                    </>
                  ) : (
                    <p className="text-slate-300">
                      Your account has dedicated access to the FAUL.APP router console. Paste any inbound survey link in the Jumper Generator, review extracted tracking tokens, and dispatch or inspect exit callbacks directly from this workspace.
                    </p>
                  )}
                </div>
              )}

              {activeModal === 'settings' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between py-2 border-b border-slate-800">
                    <span>Active Account</span>
                    <span className="font-mono text-slate-200">{user.email}</span>
                  </div>

                  <div className="flex items-center justify-between py-2 border-b border-slate-800">
                    <span>Default Startup View</span>
                    <select
                      value={defaultStartView}
                      onChange={(e) => {
                        const v = e.target.value === 'modules' ? 'modules' : 'workspace';
                        setDefaultStartView(v);
                        try {
                          localStorage.setItem('faul_default_view_v1', v);
                        } catch {
                          // ignore
                        }
                      }}
                      className="px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-slate-200"
                    >
                      <option value="workspace">Active Router Workspace</option>
                      <option value="modules">Available Modules Grid</option>
                    </select>
                  </div>

                  <div className="flex items-center justify-between py-2 border-b border-slate-800">
                    <span>Auto-Inspect Pasted https:// URLs</span>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !autoInspectUrls;
                        setAutoInspectUrls(next);
                        try {
                          localStorage.setItem('faul_auto_inspect_v1', String(next));
                        } catch {
                          // ignore
                        }
                      }}
                      className={`px-3 py-1 rounded text-xs font-semibold cursor-pointer ${
                        autoInspectUrls
                          ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-300'
                          : 'bg-slate-800 border border-slate-700 text-slate-400'
                      }`}
                    >
                      {autoInspectUrls ? 'Enabled' : 'Manual'}
                    </button>
                  </div>

                  <div className="flex items-center justify-between py-2 border-b border-slate-800">
                    <span>Default RID Macro</span>
                    <select
                      value={selectedMacro}
                      onChange={(e) => {
                        setSelectedMacro(e.target.value);
                        try {
                          localStorage.setItem('faul_default_macro_v1', e.target.value);
                        } catch {
                          // ignore
                        }
                      }}
                      className="px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-slate-200"
                    >
                      <option value="">None (Resolved Value)</option>
                      {RESPONDENT_MACRO_PRESETS.map((p) => (
                        <option key={p.macro} value={p.macro}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center justify-between pt-2">
                    <span>Clear Recent Badge &amp; Jumper History</span>
                    <button
                      type="button"
                      onClick={() => {
                        setRecentRouterId('baul_cint');
                        setJumperHistory([]);
                        try {
                          localStorage.removeItem('faul_recent_router_v1');
                          localStorage.removeItem('faul_jumper_history_v1');
                        } catch {
                          // ignore
                        }
                      }}
                      className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                    >
                      Reset
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {/* + ADD / EDIT CUSTOM JUMPER MODAL */}
      {showAddJumperModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-[#0e1526] border border-slate-700/80 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <Plus className="w-4 h-4 text-emerald-400" />
                <span>
                  {jumperForm.id ? 'Edit Custom Jumper Module' : '+ ADD JUMPER (Synced to Firestore)'}
                </span>
              </h3>
              <button
                type="button"
                onClick={() => setShowAddJumperModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                aria-label="Close Add Jumper modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSaveCustomJumper}
              className="p-5 space-y-4 max-h-[78vh] overflow-y-auto text-xs text-slate-200"
            >
              {customModalError && (
                <div className="rounded-lg bg-rose-500/15 border border-rose-500/40 px-3 py-2 text-rose-200">
                  {customModalError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block font-mono text-[10px] uppercase text-slate-400">
                    Target Router
                  </label>
                  <select
                    value={jumperForm.routerId}
                    onChange={(e) => {
                      const nextRouter =
                        visibleRouters.find((r) => r.id === e.target.value) || selectedRouter;
                      setJumperForm((prev) => ({
                        ...prev,
                        routerId: nextRouter.id,
                        routerLabel: cleanLabel(nextRouter, isAdmin),
                        providerType: mapProviderType(nextRouter.provider),
                        baseUrl: prev.id ? prev.baseUrl : nextRouter.baseUrl,
                      }));
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-[#070d1c] border border-slate-800 text-slate-100"
                  >
                    {visibleRouters
                      .filter((r) => r.id !== 'baul_inicio')
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {cleanLabel(r, isAdmin)}
                        </option>
                      ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block font-mono text-[10px] uppercase text-slate-400">
                    Module Display Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={jumperForm.moduleName}
                    onChange={(e) =>
                      setJumperForm((prev) => ({ ...prev, moduleName: e.target.value }))
                    }
                    placeholder="e.g. Custom WiseSample 4-10 Bridge"
                    className="w-full px-3 py-2 rounded-lg bg-[#070d1c] border border-slate-800 text-slate-100 placeholder:text-slate-600"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block font-mono text-[10px] uppercase text-slate-400">
                    Group
                  </label>
                  <select
                    value={jumperForm.group}
                    onChange={(e) =>
                      setJumperForm((prev) => ({
                        ...prev,
                        group: e.target.value === 'core' ? 'core' : 'generators',
                      }))
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#070d1c] border border-slate-800 text-slate-100"
                  >
                    <option value="generators">--GENERATORS--</option>
                    <option value="core">Core Module</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block font-mono text-[10px] uppercase text-slate-400">
                    Operational Status
                  </label>
                  <select
                    value={jumperForm.status}
                    onChange={(e) =>
                      setJumperForm((prev) => ({
                        ...prev,
                        status: e.target.value === 'maintenance' ? 'maintenance' : 'operational',
                      }))
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#070d1c] border border-slate-800 text-slate-100"
                  >
                    <option value="operational">Operational (Active)</option>
                    <option value="maintenance">Maintenance (Flagged)</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block font-mono text-[10px] uppercase text-slate-400">
                    Primary Token Field
                  </label>
                  <input
                    type="text"
                    value={jumperForm.primaryFieldKey}
                    onChange={(e) =>
                      setJumperForm((prev) => ({ ...prev, primaryFieldKey: e.target.value }))
                    }
                    placeholder="psid / fingerprint / rid / id"
                    className="w-full px-3 py-2 rounded-lg bg-[#070d1c] border border-slate-800 font-mono text-slate-100"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block font-mono text-[10px] uppercase text-slate-400">
                    Custom Regex Extractor (optional)
                  </label>
                  <input
                    type="text"
                    value={jumperForm.regexPattern || ''}
                    onChange={(e) =>
                      setJumperForm((prev) => ({ ...prev, regexPattern: e.target.value }))
                    }
                    placeholder="e.g. \\b\\d{4}-\\d{10}-\\d{3}-\\d{8}\\b"
                    className="w-full px-3 py-2 rounded-lg bg-[#070d1c] border border-slate-800 font-mono text-slate-100 placeholder:text-slate-600"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block font-mono text-[10px] uppercase text-slate-400">
                  Base URL *
                </label>
                <input
                  type="url"
                  required
                  value={jumperForm.baseUrl}
                  onChange={(e) =>
                    setJumperForm((prev) => ({ ...prev, baseUrl: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#070d1c] border border-slate-800 font-mono text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block font-mono text-[10px] uppercase text-slate-400">
                    Complete Exit Template
                  </label>
                  <input
                    type="text"
                    value={jumperForm.redirectCompleteUrl}
                    onChange={(e) =>
                      setJumperForm((prev) => ({ ...prev, redirectCompleteUrl: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#070d1c] border border-slate-800 font-mono text-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-mono text-[10px] uppercase text-slate-400">
                    Terminate Exit Template
                  </label>
                  <input
                    type="text"
                    value={jumperForm.redirectTerminateUrl}
                    onChange={(e) =>
                      setJumperForm((prev) => ({ ...prev, redirectTerminateUrl: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#070d1c] border border-slate-800 font-mono text-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-mono text-[10px] uppercase text-slate-400">
                    Quotafull Exit Template
                  </label>
                  <input
                    type="text"
                    value={jumperForm.redirectQuotafullUrl}
                    onChange={(e) =>
                      setJumperForm((prev) => ({ ...prev, redirectQuotafullUrl: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#070d1c] border border-slate-800 font-mono text-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-mono text-[10px] uppercase text-slate-400">
                    Security / Callback Template
                  </label>
                  <input
                    type="text"
                    value={jumperForm.callbackUrl}
                    onChange={(e) =>
                      setJumperForm((prev) => ({ ...prev, callbackUrl: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#070d1c] border border-slate-800 font-mono text-slate-100"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddJumperModal(false)}
                  className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingCustomJumper}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold cursor-pointer"
                >
                  {savingCustomJumper
                    ? 'Syncing...'
                    : jumperForm.id
                    ? 'Update Jumper Module'
                    : 'Save & Sync Jumper'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* LOOK INTO BAUL.APP TIP-GUIDED SEARCH & FINDINGS MODAL */}
      <LookIntoBaulModal
        isOpen={lookIntoBaulState.open}
        onClose={() => setLookIntoBaulState((prev) => ({ ...prev, open: false }))}
        routers={visibleRouters}
        userDataSources={userDataSources}
        moduleStatusOverrides={moduleStatusOverrides}
        currentRouter={selectedRouter}
        pinnedRouterIds={pinnedRouterIds}
        isAdmin={isAdmin}
        initialQuery={lookIntoBaulState.initialQuery}
        initialProvider={lookIntoBaulState.initialProvider}
        initialStatus={lookIntoBaulState.initialStatus}
        initialScope={lookIntoBaulState.initialScope}
        initialMode={lookIntoBaulState.initialMode}
        sourceContextLabel={lookIntoBaulState.sourceContextLabel}
        onApplyFinding={handleApplyBaulFinding}
        onOpenParamsMethods={({ router, module, query }) => {
          if (router) setSelectedRouter(router);
          if (module) setSelectedModuleId(module.id);
          setParamsMethodsSeedQuery(query);
          setShowParamsMethodsModal(true);
        }}
        onCopyUrl={(url) => onCopyLink(url)}
      />

      {/* PARAMS & METHODS GENERATOR + BAUL.APP DIRECTORY CROSS-CHECK */}
      <ParamsMethodsGeneratorModal
        isOpen={showParamsMethodsModal}
        onClose={() => {
          setShowParamsMethodsModal(false);
          setParamsMethodsSeedQuery(null);
        }}
        routers={visibleRouters}
        userDataSources={userDataSources}
        currentRouter={selectedRouter}
        currentModule={activeModule}
        initialInboundInput={paramsMethodsSeedQuery !== null ? paramsMethodsSeedQuery : jumperSearchInput}
        isAdmin={isAdmin}
        onOpenBaulDirectory={({ query, provider, sourceContextLabel }) =>
          openLookIntoBaul({
            query,
            provider,
            scope: 'all',
            sourceContextLabel,
          })
        }
        onApplyToSearchJumper={({ router, module, searchInput, manualValues: nextManual, notice }) => {
          setSelectedRouter(router);
          setSelectedModuleId(module.id);
          setViewMode('workspace');
          setRecentRouterId(router.id);
          setJumperSearchInput(searchInput);
          setManualFieldValues(nextManual);
          const fieldKeysLower = new Set(module.fields.map((f) => f.key.toLowerCase()));
          const extraEntries = Object.entries(nextManual)
            .filter(([k, v]) => v && !fieldKeysLower.has(k.toLowerCase()))
            .map(([key, value]) => ({ key, value }));
          setCustomExtraParams(extraEntries);
          setSavedNotice(notice);
          setTimeout(() => setSavedNotice(null), 4000);
        }}
        onCopyUrl={(url) => onCopyLink(url)}
      />

      {/* PRE-SEEDED CONTEXT AI ASSISTANT DRAWER */}
      {showAssistantDrawer && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex justify-end">
          <div className="w-full max-w-2xl h-full bg-white shadow-2xl p-3 flex flex-col">
            <GeminiChatWidget
              isAdmin={isAdmin}
              onClose={() => setShowAssistantDrawer(false)}
              contextBanner={`${routerTitle} · ${activeModule.name} (${
                activeModule.status === 'maintenance' ? 'MAINTENANCE' : 'OPERATIONAL'
              })`}
              initialPrompt={`Analyze router ${routerTitle} (${activeModule.name}). Primary token (${activeModule.primaryTokenLabel}): ${
                extraction.extractedParams[activeModule.primaryFieldKey] || activeModule.exampleTokenValue
              }. Complete callback: ${exitUrls.complete}`}
            />
          </div>
        </div>
      )}
    </div>
  );
}
