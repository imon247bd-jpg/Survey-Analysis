import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Globe,
  KeyRound,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import type { BaulRouterItem } from '../types/jumper';
import type { DataSourceDoc } from '../types/survey';
import { getModulesForRouter, type FaulCryptoAlgorithm, type FaulSubModuleSpec } from '../data/faulModulesData';
import { buildCustomModuleSpec, extractCustomFaulModules } from '../lib/faulCustomModules';
import {
  ALL_FAUL_MACRO_CHIPS,
  CORE_METHOD_TOGGLES,
  CORE_PRIORITY_PARAM_KEYS,
  buildFullMethodsCatalog,
  buildFullParamsCatalog,
  extractChecklistView,
  generateValueForParam,
  synthesizeParamsAndMethods,
  type MissingParamCrossCheck,
} from '../lib/paramsMethodsGenerator';
import { sanitizeWhiteLabelText } from '../lib/routerCompliance';

interface ParamsMethodsGeneratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  routers: BaulRouterItem[];
  userDataSources: DataSourceDoc[];
  currentRouter: BaulRouterItem;
  currentModule: FaulSubModuleSpec;
  initialInboundInput?: string;
  isAdmin: boolean;
  onApplyToSearchJumper: (payload: {
    router: BaulRouterItem;
    module: FaulSubModuleSpec;
    searchInput: string;
    manualValues: Record<string, string>;
    notice: string;
  }) => void;
  onOpenBaulDirectory?: (opts: {
    query: string;
    provider: string;
    sourceContextLabel: string;
  }) => void;
  onCopyUrl: (val: string) => void;
}

export function ParamsMethodsGeneratorModal({
  isOpen,
  onClose,
  routers,
  userDataSources,
  currentRouter,
  currentModule,
  initialInboundInput = '',
  isAdmin,
  onApplyToSearchJumper,
  onOpenBaulDirectory,
  onCopyUrl,
}: ParamsMethodsGeneratorModalProps) {
  const selectableRouters = useMemo(
    () => routers.filter((r) => r.id !== 'baul_inicio'),
    [routers]
  );

  const customByRouter = useMemo(
    () => extractCustomFaulModules(userDataSources),
    [userDataSources]
  );

  const paramsCatalog = useMemo(() => buildFullParamsCatalog(routers), [routers]);
  const methodsCatalog = useMemo(() => buildFullMethodsCatalog(routers), [routers]);

  const [selectedRouterId, setSelectedRouterId] = useState(currentRouter.id);
  const [selectedModuleId, setSelectedModuleId] = useState(currentModule.id);
  const [inboundText, setInboundText] = useState(initialInboundInput);
  const [paramSearch, setParamSearch] = useState('');
  const [methodSearch, setMethodSearch] = useState('');
  const [selectedParamKeys, setSelectedParamKeys] = useState<string[]>([
    'survey_id',
    'RISN',
    'transaction_id',
    'token',
    'K2',
    'supplier_code',
  ]);
  const [selectedMethodNames, setSelectedMethodNames] = useState<string[]>([
    'Gateway',
    'Transaction ID Mapping',
    'Event Callbacks',
  ]);
  const [manualValues, setManualValues] = useState<Record<string, string>>({});
  const [activeMacro, setActiveMacro] = useState('');
  const [customParamInput, setCustomParamInput] = useState('');
  const [cryptoAlgo, setCryptoAlgo] = useState<FaulCryptoAlgorithm>('hmac-sha256');
  const [cryptoSecret, setCryptoSecret] = useState('');
  const [computedHash, setComputedHash] = useState('');
  const [signingBusy, setSigningBusy] = useState(false);

  type CrossTabType =
    | 'missing_cross_check'
    | 'tips_check'
    | 'flow_example'
    | 'extract_macros'
    | 'baul_dir';

  const [crossTab, setCrossTab] = useState<CrossTabType>('missing_cross_check');
  const [missingFilterOnly, setMissingFilterOnly] = useState(true);
  const [autoCrossCheck, setAutoCrossCheck] = useState(true);
  const [liveCrossChecking, setLiveCrossChecking] = useState(false);
  const [liveBaulStatus, setLiveBaulStatus] = useState<{
    checkedAt?: string;
    detectedPatterns: string[];
    tipMatchedParams: string[];
    probes: { url: string; httpStatus: number; latencyMs: number; verified: boolean }[];
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [regenNonce, setRegenNonce] = useState(0);
  const [experienceMode, setExperienceMode] = useState<'guided' | 'advanced'>('guided');

  const activeRouter = useMemo(
    () => selectableRouters.find((r) => r.id === selectedRouterId) || currentRouter,
    [selectableRouters, selectedRouterId, currentRouter]
  );

  const routerModules = useMemo(() => {
    const builtIn = getModulesForRouter(activeRouter);
    const customList = customByRouter.get(activeRouter.id) || [];
    return [...builtIn, ...customList.map((m) => buildCustomModuleSpec(m, activeRouter))];
  }, [activeRouter, customByRouter]);

  const activeModule = useMemo(
    () => routerModules.find((m) => m.id === selectedModuleId) || routerModules[0],
    [routerModules, selectedModuleId]
  );

  // Sync defaults when opened from FAUL.APP
  useEffect(() => {
    if (!isOpen) return;
    setSelectedRouterId(currentRouter.id);
    setSelectedModuleId(currentModule.id);
    setInboundText(initialInboundInput);
    setLiveBaulStatus(null);
    setComputedHash('');

    const defaultParams = Array.from(
      new Set([
        currentModule.primaryFieldKey,
        ...currentModule.fields.map((f) => f.key),
        ...currentRouter.inputs.map((i) => i.param),
      ])
    ).filter(Boolean);
    setSelectedParamKeys(defaultParams);

    const defaultMethods = Array.from(
      new Set([
        'Gateway',
        ...currentRouter.methods.map((m) => m.name),
        'Event Callbacks',
      ])
    ).slice(0, 6);
    setSelectedMethodNames(defaultMethods);
    setManualValues({});
  }, [isOpen, currentRouter, currentModule, initialInboundInput]);

  // Update default param/method selections when user switches router inside modal
  const handleRouterSwitch = (nextRouterId: string) => {
    setSelectedRouterId(nextRouterId);
    const r = selectableRouters.find((x) => x.id === nextRouterId) || currentRouter;
    const mods = getModulesForRouter(r);
    const firstMod = mods[0];
    if (firstMod) setSelectedModuleId(firstMod.id);

    const nextParams = Array.from(
      new Set([
        ...(firstMod ? [firstMod.primaryFieldKey, ...firstMod.fields.map((f) => f.key)] : []),
        ...r.inputs.map((i) => i.param),
      ])
    ).filter(Boolean);
    setSelectedParamKeys(nextParams);

    const nextMethods = Array.from(
      new Set([...r.methods.map((m) => m.name), 'Event Callbacks'])
    );
    setSelectedMethodNames(nextMethods);
    setManualValues({});
    setComputedHash('');
  };

  const generated = useMemo(() => {
    // Include regenNonce in dependency via empty spread to force fresh random synthesis on click
    void regenNonce;
    return synthesizeParamsAndMethods({
      router: activeRouter,
      module: activeModule,
      routers,
      userDataSources,
      paramsCatalog,
      methodsCatalog,
      selectedParamKeys,
      selectedMethodNames,
      manualValues,
      inboundRawText: inboundText,
      activeMacro,
      isAdmin,
      computedHashOverride: computedHash || undefined,
    });
  }, [
    regenNonce,
    activeRouter,
    activeModule,
    routers,
    userDataSources,
    paramsCatalog,
    methodsCatalog,
    selectedParamKeys,
    selectedMethodNames,
    manualValues,
    inboundText,
    activeMacro,
    isAdmin,
    computedHash,
  ]);

  const checklist = useMemo(
    () => extractChecklistView(activeRouter, activeModule),
    [activeRouter, activeModule]
  );

  const filteredParamsCatalog = useMemo(() => {
    const q = paramSearch.trim().toLowerCase();
    if (!q) return paramsCatalog;
    return paramsCatalog.filter(
      (p) =>
        p.key.toLowerCase().includes(q) ||
        p.role.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
    );
  }, [paramsCatalog, paramSearch]);

  const filteredMethodsCatalog = useMemo(() => {
    const q = methodSearch.trim().toLowerCase();
    if (!q) return methodsCatalog;
    return methodsCatalog.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q)
    );
  }, [methodsCatalog, methodSearch]);

  const handleToggleParam = (key: string) => {
    setSelectedParamKeys((prev) =>
      prev.some((k) => k.toLowerCase() === key.toLowerCase())
        ? prev.filter((k) => k.toLowerCase() !== key.toLowerCase())
        : [...prev, key]
    );
  };

  const handleToggleMethod = (name: string) => {
    setSelectedMethodNames((prev) => {
      const exists = prev.includes(name);
      if (!exists) {
        if (name === 'MD5 Hash Verification') setCryptoAlgo('md5');
        else if (name === 'HASH' && cryptoAlgo === 'md5') setCryptoAlgo('hmac-sha256');
      }
      return exists ? prev.filter((n) => n !== name) : [...prev, name];
    });
  };

  const handleEnsureCoreSixParams = () => {
    setSelectedParamKeys((prev) => {
      const existingLower = new Set(prev.map((k) => k.toLowerCase()));
      const additions = CORE_PRIORITY_PARAM_KEYS.filter(
        (k) => !existingLower.has(k.toLowerCase())
      );
      return [...prev, ...additions];
    });
  };

  const handleRegenerateMissingOrAll = (all: boolean) => {
    if (all) {
      const next: Record<string, string> = {};
      generated.entries.forEach((e) => {
        next[e.key] = generateValueForParam(e.key, activeRouter, activeModule, activeMacro);
      });
      setManualValues(next);
      setComputedHash('');
    } else {
      const next = { ...manualValues };
      generated.entries.forEach((e) => {
        if (e.state !== 'present') {
          next[e.key] = generateValueForParam(e.key, activeRouter, activeModule, activeMacro);
        }
      });
      setManualValues(next);
    }
    setRegenNonce((n) => n + 1);
  };

  const handleSignWithCrypto = async () => {
    setSigningBusy(true);
    try {
      const res = await fetch('/api/faul/process-jumper', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: generated.reconstructedInputUrl,
          secretKey: cryptoSecret,
          hashAlgorithm: cryptoAlgo,
          hashPayload: generated.finalSummationString,
          inspectLive: false,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.signature) {
          setComputedHash(data.signature);
          const hashTarget = activeModule.signatureFieldKey || (selectedParamKeys.includes('K2') ? 'K2' : 'hash');
          setManualValues((prev) => ({ ...prev, [hashTarget]: data.signature }));
        }
      }
    } finally {
      setSigningBusy(false);
    }
  };

  const runBaulDirectoryCrossCheck = async (switchToMatchesTab: boolean) => {
    setLiveCrossChecking(true);
    if (switchToMatchesTab) {
      setCrossTab('baul_dir');
    }
    try {
      const urls = Array.from(
        new Set(generated.baulDirectoryMatches.slice(0, 4).map((m) => m.baulModuleUrl))
      );
      const res = await fetch('/api/faul/look-into-baul', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: generated.reconstructedInputUrl,
          routerId: activeRouter.id,
          moduleId: activeModule.id,
          useBaulTips: true,
          targetBaulUrls: urls,
          tipsHints: {
            paramHints: selectedParamKeys,
            summaryTips: checklist.tips.slice(0, 4),
          },
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setLiveBaulStatus({
          checkedAt: data.checkedAt,
          detectedPatterns: Array.isArray(data.detectedPatterns) ? data.detectedPatterns : [],
          tipMatchedParams: Array.isArray(data.tipMatchedParams) ? data.tipMatchedParams : [],
          probes: Array.isArray(data.baulEndpointProbes) ? data.baulEndpointProbes : [],
        });
      }
    } finally {
      setLiveCrossChecking(false);
    }
  };

  useEffect(() => {
    if (!isOpen || !autoCrossCheck) return;
    const timer = setTimeout(() => {
      void runBaulDirectoryCrossCheck(false);
    }, 450);
    return () => clearTimeout(timer);
    // Re-run automated cross-check whenever reconstructed URL, router, module, or method toggles change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, autoCrossCheck, generated.reconstructedInputUrl, activeRouter.id, activeModule.id]);

  const handleCrossCheckBaulLive = () => {
    void runBaulDirectoryCrossCheck(true);
  };

  const handleCopy = (k: string, val: string) => {
    onCopyUrl(val);
    setCopiedKey(k);
    setTimeout(() => setCopiedKey((prev) => (prev === k ? null : prev)), 1600);
  };

  if (!isOpen) return null;

  const directoryBrand = isAdmin ? 'baul.app' : 'SurveyDB-01';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Params and Methods Generator"
    >
      <div className="w-full max-w-6xl max-h-[92vh] rounded-2xl bg-[#0a1020] border border-slate-700/80 shadow-2xl flex flex-col overflow-hidden text-slate-200">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-800 bg-[#080d1a] flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles className="w-4 h-4 text-violet-400 shrink-0" />
              <h2 className="font-display text-sm sm:text-base font-bold text-white">
                Params &amp; Methods Generator
              </h2>
              <span className="px-2 py-0.5 rounded bg-violet-500/20 border border-violet-500/35 font-mono text-[10px] text-violet-200">
                {sanitizeWhiteLabelText(activeRouter.shortLabel || activeRouter.name, isAdmin)} · {activeModule.name}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Synthesize missing or disappeared IDs (survey_id, RISN, transaction_id, token, K2, supplier_code) across router methods &amp; macros, cross-checked with {directoryBrand} tips.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={autoCrossCheck}
              onClick={() => setAutoCrossCheck((p) => !p)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer whitespace-nowrap ${
                autoCrossCheck
                  ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-200'
                  : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
              title={`Automatically cross-check generated survey_id, RISN, transaction_id, and tokens against ${directoryBrand} directory`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  autoCrossCheck ? 'bg-emerald-400' : 'bg-slate-500'
                }`}
              />
              <span>Auto {directoryBrand}: {autoCrossCheck ? 'ON' : 'OFF'}</span>
            </button>
            {onOpenBaulDirectory && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenBaulDirectory({
                    query: generated.reconstructedInputUrl,
                    provider: activeRouter.provider,
                    sourceContextLabel: `Params & Methods (${sanitizeWhiteLabelText(activeRouter.shortLabel || activeRouter.name, isAdmin)})`,
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-emerald-400 text-xs font-semibold text-slate-100 cursor-pointer whitespace-nowrap"
                title={`Open Look into ${directoryBrand} search directory pre-loaded with generated URL & tips`}
              >
                <Search className="w-3.5 h-3.5 text-emerald-400" />
                <span>Open in {directoryBrand} Directory</span>
              </button>
            )}
            <button
              type="button"
              disabled={liveCrossChecking}
              onClick={handleCrossCheckBaulLive}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/25 border border-emerald-500/45 hover:bg-emerald-600/35 text-xs font-semibold text-emerald-200 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Globe className={`w-3.5 h-3.5 ${liveCrossChecking ? 'animate-spin' : ''}`} />
              <span>{liveCrossChecking ? 'Cross-Checking...' : `Cross-Check ${directoryBrand} Live`}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              aria-label="Close Params & Methods Generator"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Unified Experience Mode Switcher */}
        <div className="px-5 py-2 bg-slate-900/90 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-slate-400 font-medium">Generator Mode:</span>
            <div className="inline-flex rounded-lg bg-slate-950 p-0.5 border border-slate-800">
              <button
                type="button"
                onClick={() => setExperienceMode('guided')}
                className={`px-3 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                  experienceMode === 'guided'
                    ? 'bg-violet-600 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Quick Guided Mode (Non-Technical)
              </button>
              <button
                type="button"
                onClick={() => setExperienceMode('advanced')}
                className={`px-3 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                  experienceMode === 'advanced'
                    ? 'bg-violet-600 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Advanced Expert Mode (Technical)
              </button>
            </div>
          </div>
          <div className="text-[11px] text-slate-400">
            {experienceMode === 'guided' ? 'Simplified 3-step wizard with automated parameter recovery.' : 'Full parameter catalog, method toggles, and cryptographic tools.'}
          </div>
        </div>

        {/* Top Bar: Router / Module Selector + Partial/Despaired Input Recovery + Macros */}
        <div className="px-5 py-3 border-b border-slate-800/80 bg-[#0b1224] space-y-2.5">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <div className="md:col-span-3">
              <label className="block font-mono text-[10px] uppercase text-slate-400 mb-1">
                Router Source
              </label>
              <select
                value={activeRouter.id}
                onChange={(e) => handleRouterSwitch(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-[#060a15] border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-violet-400"
              >
                {selectableRouters.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.shortLabel || r.name} ({r.provider})
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label className="block font-mono text-[10px] uppercase text-slate-400 mb-1">
                Module / Mode
              </label>
              <select
                value={activeModule.id}
                onChange={(e) => setSelectedModuleId(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-[#060a15] border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-violet-400"
              >
                {routerModules.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.primaryFieldKey})
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-6">
              <label className="block font-mono text-[10px] uppercase text-slate-400 mb-1">
                Inbound URL / Partial or Missing Params Input (auto-detects &amp; fills missing IDs)
              </label>
              <input
                type="text"
                value={inboundText}
                onChange={(e) => setInboundText(e.target.value)}
                placeholder="Paste study URL or partial params (e.g. https://spectrumsurveys.com/v2/start?survey_id=SPEC2-9904)..."
                className="w-full px-3 py-2 rounded-lg bg-[#060a15] border border-slate-700/90 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
              />
            </div>
          </div>

          {/* All Macros Strip */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-mono text-[10px] uppercase text-slate-400 mr-1">
              Macros:
            </span>
            <button
              type="button"
              onClick={() => setActiveMacro('')}
              className={`px-2 py-0.5 rounded border font-mono text-[10px] cursor-pointer ${
                activeMacro === ''
                  ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-200'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              Generated Real IDs
            </button>
            {ALL_FAUL_MACRO_CHIPS.map((m) => (
              <button
                key={`${m.targetParam}:${m.macro}`}
                type="button"
                onClick={() => {
                  const next = activeMacro === m.macro ? '' : m.macro;
                  setActiveMacro(next);
                  if (next) {
                    if (!selectedParamKeys.some((k) => k.toLowerCase() === m.targetParam.toLowerCase())) {
                      setSelectedParamKeys((prev) => [...prev, m.targetParam]);
                    }
                    setManualValues((prev) => ({ ...prev, [m.targetParam]: next }));
                  }
                }}
                className={`px-2 py-0.5 rounded border font-mono text-[10px] cursor-pointer transition-colors ${
                  activeMacro === m.macro
                    ? 'bg-violet-600/30 border-violet-400 text-white'
                    : 'bg-[#060a15] border-slate-800 text-sky-300 hover:border-slate-600'
                }`}
                title={`Inject ${m.label}`}
              >
                {m.macro}
              </button>
            ))}
          </div>
        </div>

        {/* Main 2-Column Body */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-800/90 bg-[#070b14]">
          {/* LEFT COLUMN: Params Catalog + Methods Selection + Editable Generated Fields */}
          <div className="lg:col-span-6 p-4 space-y-4 overflow-y-auto">
            {experienceMode === 'guided' && (
              <div className="rounded-xl bg-gradient-to-br from-violet-950/40 via-[#0b1224] to-slate-900 border border-violet-500/30 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-violet-400" />
                    <span className="font-semibold text-white text-xs">Quick Guided Mode (Non-Technical Wizard)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setExperienceMode('advanced')}
                    className="text-[11px] text-violet-300 hover:underline cursor-pointer"
                  >
                    Switch to Advanced Mode →
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                  <div className="p-2.5 rounded-lg bg-slate-900/80 border border-slate-800 space-y-1">
                    <div className="font-bold text-violet-300">Step 1</div>
                    <div className="text-slate-300">Paste survey link or select router above.</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-900/80 border border-slate-800 space-y-1">
                    <div className="font-bold text-emerald-300">Step 2</div>
                    <div className="text-slate-300">Auto-detects missing IDs &amp; cross-checks directory.</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-900/80 border border-slate-800 space-y-1">
                    <div className="font-bold text-sky-300">Step 3</div>
                    <div className="text-slate-300">Test exit URLs or export SDK snippets instantly.</div>
                  </div>
                </div>
              </div>
            )}

            {/* 1. Params Selector */}
            <div className="rounded-xl bg-[#0b1224] border border-slate-800 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-amber-400" />
                    1. Params Directory ({selectedParamKeys.length} active)
                  </span>
                  <button
                    type="button"
                    onClick={handleEnsureCoreSixParams}
                    className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 hover:bg-amber-500/25 font-mono text-[10px] text-amber-200 cursor-pointer"
                    title="Select survey_id, RISN, transaction_id, token, K2, and supplier_code together"
                  >
                    + Core 6 IDs
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="relative">
                    <Search className="w-3 h-3 text-slate-500 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={paramSearch}
                      onChange={(e) => setParamSearch(e.target.value)}
                      placeholder="Filter params..."
                      className="w-32 pl-6 pr-2 py-1 rounded bg-[#060a15] border border-slate-800 text-[11px] text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-violet-400"
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={customParamInput}
                      onChange={(e) => setCustomParamInput(e.target.value)}
                      placeholder="+ custom key"
                      className="w-24 px-2 py-1 rounded bg-[#060a15] border border-slate-800 text-[11px] font-mono text-slate-200 placeholder:text-slate-600"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const clean = customParamInput.trim();
                        if (!clean) return;
                        if (!selectedParamKeys.includes(clean)) {
                          setSelectedParamKeys((prev) => [...prev, clean]);
                        }
                        setCustomParamInput('');
                      }}
                      className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                      title="Add custom param"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto pr-1">
                {filteredParamsCatalog.map((p) => {
                  const active = selectedParamKeys.some(
                    (k) => k.toLowerCase() === p.key.toLowerCase()
                  );
                  return (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => handleToggleParam(p.key)}
                      title={`${p.role}: ${p.description} (${p.formatHint})`}
                      className={`px-2 py-1 rounded-md border font-mono text-[11px] transition-colors cursor-pointer ${
                        active
                          ? 'bg-amber-500/20 border-amber-400/60 text-amber-200 font-semibold'
                          : 'bg-[#060a15] border-slate-800 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                      }`}
                    >
                      {p.key}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Methods Selector & Cryptographic Signer */}
            <div className="rounded-xl bg-[#0b1224] border border-slate-800 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                  <Code2 className="w-3.5 h-3.5 text-emerald-400" />
                  2. Methods Engine ({selectedMethodNames.length} enabled)
                </span>
                <div className="relative">
                  <Search className="w-3 h-3 text-slate-500 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={methodSearch}
                    onChange={(e) => setMethodSearch(e.target.value)}
                    placeholder="Filter methods..."
                    className="w-40 pl-6 pr-2 py-1 rounded bg-[#060a15] border border-slate-800 text-[11px] text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              {/* Dedicated Core Method Toggles */}
              <div className="rounded-lg bg-[#060a15] border border-slate-800/90 p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-wider text-emerald-300">
                  <span>Core Method Toggles</span>
                  <span className="text-slate-500">Click switch to inject/apply live</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {CORE_METHOD_TOGGLES.map((mt) => {
                    const enabled = selectedMethodNames.includes(mt.name);
                    return (
                      <button
                        key={mt.id}
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        onClick={() => handleToggleMethod(mt.name)}
                        title={mt.description}
                        className={`px-2.5 py-2 rounded-lg border flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                          enabled
                            ? 'bg-emerald-500/20 border-emerald-400/60 text-white'
                            : 'bg-[#0b1224] border-slate-800 text-slate-300 hover:border-slate-600'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-[11px] font-semibold truncate">{mt.shortLabel}</div>
                          <div className="font-mono text-[9px] text-slate-400 truncate">
                            {mt.badge}
                          </div>
                        </div>
                        <span
                          className={`w-8 h-4.5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                            enabled ? 'bg-emerald-500 justify-end' : 'bg-slate-700 justify-start'
                          }`}
                        >
                          <span className="w-3.5 h-3.5 rounded-full bg-white shadow" />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-1">
                {filteredMethodsCatalog.map((m) => {
                  const checked = selectedMethodNames.includes(m.name);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleToggleMethod(m.name)}
                      className={`p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                        checked
                          ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-100'
                          : 'bg-[#060a15] border-slate-800/90 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 text-[11px] font-semibold">
                        <span className="truncate">{m.name}</span>
                        <span className="font-mono text-[9px] text-slate-400 shrink-0">
                          {m.exitCodeHint || m.category}
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-400 line-clamp-1 mt-0.5">
                        {m.description}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Crypto Signing Row for HASH / MD5 / Gateway / K2 */}
              <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center gap-2">
                <KeyRound className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                <select
                  value={cryptoAlgo}
                  onChange={(e) => setCryptoAlgo(e.target.value as FaulCryptoAlgorithm)}
                  className="px-2 py-1 rounded bg-[#060a15] border border-slate-800 text-[11px] font-mono text-slate-200"
                >
                  <option value="hmac-sha256">HMAC-SHA256 (K2 / sig)</option>
                  <option value="md5">MD5 Hash Verification</option>
                  <option value="sha1">SHA-1 Checksum</option>
                  <option value="sha256">SHA-256 Digest</option>
                </select>
                <input
                  type="text"
                  value={cryptoSecret}
                  onChange={(e) => setCryptoSecret(e.target.value)}
                  placeholder="Optional secret key..."
                  className="flex-1 min-w-[120px] px-2.5 py-1 rounded bg-[#060a15] border border-slate-800 text-[11px] font-mono text-slate-100 placeholder:text-slate-600"
                />
                <button
                  type="button"
                  disabled={signingBusy}
                  onClick={handleSignWithCrypto}
                  className="px-2.5 py-1 rounded bg-violet-600 hover:bg-violet-500 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {signingBusy ? 'Signing...' : 'Compute HASH / K2'}
                </button>
              </div>
            </div>

            {/* 3. Resolved / Missing-Repaired Parameter Values */}
            <div className="rounded-xl bg-[#0b1224] border border-slate-800 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-300">
                  3. Resolved &amp; Synthesized IDs ({generated.entries.length})
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleRegenerateMissingOrAll(false)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500/20 border border-amber-500/40 hover:bg-amber-500/30 text-amber-200 text-[11px] font-semibold cursor-pointer"
                  >
                    <Wand2 className="w-3 h-3" />
                    <span>Fill Missing IDs</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRegenerateMissingOrAll(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-medium cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Regenerate All</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                {generated.entries.map((entry) => (
                  <div
                    key={entry.key}
                    className={`rounded-lg p-2 space-y-1.5 transition-colors ${
                      entry.state === 'missing_repaired'
                        ? 'bg-[#0a1224] border border-amber-500/40'
                        : 'bg-[#060a15] border border-slate-800/90'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px] font-mono">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-bold text-sky-300 truncate">{entry.key}</span>
                        <span className="text-[9px] text-slate-400">({entry.role})</span>
                      </div>
                      <span
                        className={`px-1.5 py-0.2 rounded uppercase ${
                          entry.state === 'present'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : entry.state === 'missing_repaired'
                            ? 'bg-amber-500/20 text-amber-200 font-semibold'
                            : entry.state === 'macro'
                            ? 'bg-violet-500/20 text-violet-200'
                            : 'bg-sky-500/15 text-sky-300'
                        }`}
                      >
                        {entry.state === 'present'
                          ? 'Present'
                          : entry.state === 'missing_repaired'
                          ? 'Repaired'
                          : entry.state === 'macro'
                          ? 'Macro'
                          : 'Generated'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={entry.value}
                        onChange={(e) =>
                          setManualValues((prev) => ({ ...prev, [entry.key]: e.target.value }))
                        }
                        className="flex-1 min-w-0 px-2 py-1 rounded bg-[#0c1428] border border-slate-800 font-mono text-[11px] text-slate-100 focus:outline-none focus:border-violet-400"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setManualValues((prev) => ({ ...prev, [entry.key]: `{${entry.key}}` }))
                        }
                        className="px-1.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-violet-300 font-mono text-[9px] cursor-pointer shrink-0"
                        title={`Set macro {${entry.key}}`}
                      >
                        {`{${entry.key}}`}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCrossTab('missing_cross_check')}
                        className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-emerald-300 font-mono text-[9px] cursor-pointer shrink-0"
                        title="Cross-check with directory tips & quick flow"
                      >
                        <Sparkles className="w-3 h-3 text-emerald-400" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: Generated Output + baul.app Directory Cross-Check */}
          <div className="lg:col-span-6 p-4 space-y-4 overflow-y-auto">
            {/* Search Jumper Cross-Check Validation + Entry & Exits */}
            <div className="rounded-xl bg-[#0b1224] border border-violet-500/30 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  {generated.jumperCheck.ready ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  )}
                  <span>
                    Search Jumper Verification: {generated.jumperCheck.bannerText}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const nextManual: Record<string, string> = {};
                    generated.entries.forEach((e) => {
                      nextManual[e.key] = e.value;
                    });
                    onApplyToSearchJumper({
                      router: activeRouter,
                      module: activeModule,
                      searchInput: generated.reconstructedInputUrl,
                      manualValues: nextManual,
                      notice: `Loaded ${generated.entries.length} generated Params & ${generated.appliedMethodNames.length} Methods for ${activeRouter.shortLabel || activeRouter.name} (${activeModule.name}).`,
                    });
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>Apply into Search Jumper</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Reconstructed Entry URL */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px] font-mono uppercase text-slate-400">
                  <span>Reconstructed Search Jumper URL</span>
                  <button
                    type="button"
                    onClick={() => handleCopy('entry', generated.reconstructedInputUrl)}
                    className="inline-flex items-center gap-1 text-sky-300 hover:text-white cursor-pointer"
                  >
                    {copiedKey === 'entry' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedKey === 'entry' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <div className="p-2.5 rounded-lg bg-[#050914] border border-slate-800 font-mono text-[11px] text-sky-300 break-all">
                  {generated.reconstructedInputUrl}
                </div>
              </div>

              {/* Exit & Postback URLs */}
              <div className="grid grid-cols-1 gap-2">
                {(
                  [
                    { key: 'complete', label: 'Complete Exit (Method Applied)', url: generated.exitUrls.complete, color: 'text-emerald-300' },
                    { key: 'terminate', label: 'Terminate Exit', url: generated.exitUrls.terminate, color: 'text-amber-300' },
                    { key: 'quotafull', label: 'Quotafull Exit', url: generated.exitUrls.quotafull, color: 'text-sky-300' },
                    { key: 'postback', label: 'S2S POSTBACK URL', url: generated.exitUrls.postbackUrl, color: 'text-violet-300' },
                  ] as const
                ).map((item) => (
                  <div key={item.key} className="rounded-lg bg-[#060a15] border border-slate-800/90 p-2 space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-mono">
                      <span className={`font-semibold ${item.color}`}>{item.label}</span>
                      <button
                        type="button"
                        onClick={() => handleCopy(item.key, item.url)}
                        className="text-slate-400 hover:text-white cursor-pointer"
                      >
                        {copiedKey === item.key ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <div className="font-mono text-[10px] text-slate-300 break-all">
                      {item.url}
                    </div>
                  </div>
                ))}
              </div>

              {/* Final Summation String */}
              <div className="rounded-lg bg-[#060a15] border border-slate-800/90 p-2 space-y-1">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className="text-amber-300 font-semibold">Final Summation &amp; POSTBACK Payload</span>
                  <button
                    type="button"
                    onClick={() => handleCopy('summation', generated.postbackPayloadJson)}
                    className="text-slate-400 hover:text-white cursor-pointer"
                  >
                    {copiedKey === 'summation' ? 'Copied JSON' : 'Copy POSTBACK JSON'}
                  </button>
                </div>
                <div className="font-mono text-[10px] text-slate-400 break-all">
                  {generated.finalSummationString}
                </div>
              </div>
            </div>

            {/* Directory Cross-Check Panel */}
            <div className="rounded-xl bg-[#07151a]/60 border border-emerald-500/30 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-display text-xs font-bold text-emerald-200 flex items-center gap-1.5">
                  <Globe className={`w-3.5 h-3.5 text-emerald-400 ${liveCrossChecking ? 'animate-spin' : ''}`} />
                  <span>{directoryBrand} Directory Cross-Check</span>
                  {liveCrossChecking && (
                    <span className="font-mono text-[10px] text-sky-300 font-normal">
                      Syncing...
                    </span>
                  )}
                </span>
                <div className="flex flex-wrap items-center gap-1 text-[10px] font-mono">
                  {(
                    [
                      {
                        id: 'missing_cross_check',
                        label: `Cross-Check Missing (${generated.repairedMissingKeys.length})`,
                      },
                      { id: 'tips_check', label: 'Tips & WHAT TO CHECK' },
                      { id: 'flow_example', label: 'QUICK FLOW & URL EXAMPLE' },
                      { id: 'extract_macros', label: 'How to extract' },
                      {
                        id: 'baul_dir',
                        label: `${directoryBrand} Matches (${generated.baulDirectoryMatches.length})`,
                      },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setCrossTab(t.id)}
                      className={`px-2 py-1 rounded border cursor-pointer ${
                        crossTab === t.id
                          ? 'bg-emerald-500/25 border-emerald-400 text-white font-semibold'
                          : 'bg-[#060f16] border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Automated Per-ID Directory Verification Summary (always visible) */}
              <div className="rounded-lg bg-[#050d15] border border-emerald-500/20 p-2.5 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono">
                  <span className="text-emerald-300 font-semibold uppercase">
                    Automated ID &amp; Token Cross-Check ({generated.directoryCoverage.length} params)
                  </span>
                  <span className="text-slate-400">
                    {liveBaulStatus?.checkedAt
                      ? `Directory synced ${new Date(liveBaulStatus.checkedAt).toLocaleTimeString()}`
                      : autoCrossCheck
                      ? 'Ready for live directory check'
                      : 'Manual check mode'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {generated.directoryCoverage.map((cov) => {
                    const liveMatched = liveBaulStatus?.tipMatchedParams.some(
                      (p) => p.toLowerCase() === cov.key.toLowerCase()
                    );
                    const verified = cov.verifiedInJumper || liveMatched || cov.matchedInRouterInputs;
                    return (
                      <span
                        key={cov.key}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border font-mono text-[10px] ${
                          verified
                            ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200'
                            : 'bg-amber-500/15 border-amber-500/35 text-amber-200'
                        }`}
                        title={`${cov.key}=${cov.value} (${cov.matchedRoutersCount} ${directoryBrand} matches)`}
                      >
                        <span>{cov.key}</span>
                        <span className="opacity-80">
                          {verified ? '✓' : '•'}
                        </span>
                      </span>
                    );
                  })}
                </div>
              </div>

              {crossTab === 'missing_cross_check' && (
                <div className="space-y-3 text-xs">
                  {/* Quick action bar */}
                  <div className="rounded-lg bg-[#050d18] border border-amber-500/30 p-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="font-semibold text-amber-200 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                        <span>
                          {generated.repairedMissingKeys.length > 0
                            ? `${generated.repairedMissingKeys.length} Missing / Repaired ID(s) detected in inbound query`
                            : 'All active router IDs present or synthesized'}
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-400">
                        Cross-check against {directoryBrand} tips, QUICK FLOW steps, URL examples, and search jumper macros.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const next = { ...manualValues };
                          generated.missingParamsCrossCheck.forEach((item) => {
                            if (item.matchedExampleToken) {
                              next[item.param] = item.matchedExampleToken;
                            }
                          });
                          setManualValues(next);
                          setRegenNonce((n) => n + 1);
                        }}
                        className="px-2.5 py-1 rounded bg-sky-600/25 border border-sky-500/40 hover:bg-sky-600/35 text-sky-200 text-[10px] font-semibold cursor-pointer whitespace-nowrap"
                        title="Auto-fill missing parameters using verified example tokens from the directory"
                      >
                        Auto-Fill Directory Examples
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const next = { ...manualValues };
                          generated.missingParamsCrossCheck.forEach((item) => {
                            if (item.recommendedMacro) {
                              next[item.param] = item.recommendedMacro.macro;
                            }
                          });
                          setManualValues(next);
                          setRegenNonce((n) => n + 1);
                        }}
                        className="px-2.5 py-1 rounded bg-violet-600/25 border border-violet-500/40 hover:bg-violet-600/35 text-violet-200 text-[10px] font-semibold cursor-pointer whitespace-nowrap"
                        title="Inject recommended search jumper macros for all missing IDs"
                      >
                        Inject All Macros
                      </button>

                      <button
                        type="button"
                        onClick={() => setMissingFilterOnly((p) => !p)}
                        className="px-2 py-1 rounded bg-slate-800 text-slate-300 hover:text-white text-[10px] font-mono cursor-pointer"
                      >
                        {missingFilterOnly ? 'Show All IDs' : 'Missing Only'}
                      </button>
                    </div>
                  </div>

                  {/* Parameter Cross-Check Cards */}
                  <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                    {(missingFilterOnly
                      ? generated.missingParamsCrossCheck.filter(
                          (c) => c.state !== 'present' || c.isRequiredByRouter || c.isRequiredByModule
                        )
                      : generated.missingParamsCrossCheck
                    ).map((item) => {
                      const isMissing = item.state !== 'present';
                      return (
                        <div
                          key={item.param}
                          className={`rounded-lg border p-3 space-y-2.5 transition-colors ${
                            isMissing
                              ? 'bg-[#0a1224] border-amber-500/40'
                              : 'bg-[#060e1c] border-slate-800'
                          }`}
                        >
                          {/* Row 1: Header + Value Input + Quick Actions */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-sm font-bold text-sky-300">
                                {item.param}
                              </span>
                              <span className="text-[10px] text-slate-400">({item.role})</span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] font-mono uppercase ${
                                  item.state === 'present'
                                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                    : item.state === 'missing_repaired'
                                    ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40 font-bold'
                                    : item.state === 'macro'
                                    ? 'bg-violet-500/20 text-violet-200 border border-violet-500/40'
                                    : 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                                }`}
                              >
                                {item.state === 'present'
                                  ? 'Inbound Present'
                                  : item.state === 'missing_repaired'
                                  ? 'Missing / Repaired'
                                  : item.state === 'macro'
                                  ? 'Macro Bound'
                                  : 'Generated'}
                              </span>
                              {item.isRequiredByRouter && (
                                <span className="text-[9px] font-mono text-rose-300 uppercase">
                                  Required
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5">
                              {onOpenBaulDirectory && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onClose();
                                    onOpenBaulDirectory({
                                      query: item.param,
                                      provider: activeRouter.provider,
                                      sourceContextLabel: `Param: ${item.param} (${activeRouter.shortLabel || activeRouter.name})`,
                                    });
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-[10px] font-semibold text-emerald-200 cursor-pointer"
                                  title={`Search ${directoryBrand} directory for ${item.param}`}
                                >
                                  <Search className="w-2.5 h-2.5 text-emerald-400" />
                                  <span>Search Directory</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Current Value field */}
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[10px] text-slate-400 shrink-0">Current Value:</span>
                            <input
                              type="text"
                              value={item.currentValue}
                              onChange={(e) =>
                                setManualValues((prev) => ({ ...prev, [item.param]: e.target.value }))
                              }
                              className="flex-1 px-2.5 py-1 rounded bg-[#060a15] border border-slate-700 text-xs font-mono text-slate-100 focus:outline-none focus:border-violet-400"
                            />
                          </div>

                          {/* Tips & Guidance */}
                          {item.matchedTips.length > 0 && (
                            <div className="space-y-1 pt-1.5 border-t border-slate-800/80">
                              <div className="font-mono text-[10px] uppercase text-emerald-300 font-semibold flex items-center gap-1">
                                <span>Directory Tips &amp; Rules:</span>
                              </div>
                              <ul className="space-y-0.5 text-[11px] text-slate-300 pl-2">
                                {item.matchedTips.map((tip, ti) => (
                                  <li key={ti} className="leading-relaxed">• {tip}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {/* QUICK FLOW Step */}
                          {item.matchedQuickFlowSteps.length > 0 && (
                            <div className="space-y-1 pt-1.5 border-t border-slate-800/80">
                              <div className="font-mono text-[10px] uppercase text-sky-300 font-semibold">
                                QUICK FLOW Alignment:
                              </div>
                              <div className="space-y-0.5 text-[11px] text-slate-300 pl-2 font-mono">
                                {item.matchedQuickFlowSteps.map((step, si) => (
                                  <div key={si} className="text-slate-200">
                                    → {step}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* URL Example & Search Jumper Macro Action Bar */}
                          <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[10px]">
                            <div className="flex flex-wrap items-center gap-2">
                              {item.matchedExampleToken && (
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono text-slate-400">Example:</span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setManualValues((prev) => ({ ...prev, [item.param]: item.matchedExampleToken }))
                                    }
                                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 font-mono border border-slate-700 cursor-pointer flex items-center gap-1"
                                    title="Click to copy this directory example value into current value"
                                  >
                                    <span>{item.matchedExampleToken}</span>
                                    <span className="text-[9px] text-slate-400">(Use)</span>
                                  </button>
                                </div>
                              )}
                              {item.recommendedMacro && (
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono text-slate-400">Macro:</span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setManualValues((prev) => ({
                                        ...prev,
                                        [item.param]: item.recommendedMacro!.macro,
                                      }))
                                    }
                                    className="px-2 py-0.5 rounded bg-violet-600/30 hover:bg-violet-600/45 text-violet-200 font-mono border border-violet-500/40 cursor-pointer flex items-center gap-1"
                                    title={`Inject Search Jumper macro ${item.recommendedMacro.macro}`}
                                  >
                                    <span>{item.recommendedMacro.macro}</span>
                                    <span className="text-[9px] text-violet-300">(Inject)</span>
                                  </button>
                                </div>
                              )}
                            </div>

                            <div className="text-slate-500 font-mono text-[9px]">
                              {item.matchedRoutersSummary}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {crossTab === 'tips_check' && (
                <div className="space-y-2.5 text-xs">
                  <div className="space-y-1">
                    <div className="font-mono text-[10px] uppercase text-emerald-300 font-bold">
                      Router &amp; Module Tips
                    </div>
                    <ul className="space-y-1 text-slate-300">
                      {checklist.tips.slice(0, 4).map((tip, i) => (
                        <li key={i} className="leading-relaxed">• {tip}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="space-y-1 pt-2 border-t border-emerald-500/20">
                    <div className="font-mono text-[10px] uppercase text-amber-300 font-bold">
                      WHAT TO CHECK
                    </div>
                    <ul className="space-y-1 text-slate-300">
                      {checklist.whatToCheck.map((w, i) => (
                        <li key={i}>
                          <strong className="text-white">{w.label}</strong>
                          {w.code && (
                            <code className="mx-1 px-1.5 py-0.2 rounded bg-slate-900 font-mono text-[10px] text-sky-300">
                              {w.code}
                            </code>
                          )}
                          — {w.detail}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}

              {crossTab === 'flow_example' && (
                <div className="space-y-2.5 text-xs">
                  <div className="space-y-1">
                    <div className="font-mono text-[10px] uppercase text-emerald-300 font-bold">
                      QUICK FLOW
                    </div>
                    <ul className="space-y-1 text-slate-300">
                      {checklist.quickFlow.map((q, i) => (
                        <li key={i}>• {q}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="space-y-1 pt-2 border-t border-emerald-500/20">
                    <div className="font-mono text-[10px] uppercase text-sky-300 font-bold">
                      URL EXAMPLE
                    </div>
                    <div className="p-2 rounded bg-[#050b16] border border-slate-800 font-mono text-[11px] text-sky-300 break-all">
                      {checklist.exampleUrl}
                    </div>
                  </div>
                </div>
              )}

              {crossTab === 'extract_macros' && (
                <div className="space-y-2.5 text-xs">
                  <div className="font-mono text-[10px] uppercase text-emerald-300 font-bold">
                    How to extract &amp; Per-Param Directory Audit
                  </div>
                  <ul className="space-y-1 text-slate-300">
                    {checklist.howToExtract.map((h, i) => (
                      <li key={i}>• {h}</li>
                    ))}
                  </ul>
                  <div className="pt-2 border-t border-emerald-500/20 space-y-1.5">
                    <div className="font-mono text-[10px] uppercase text-sky-300 font-bold">
                      Search Jumper &amp; Macro Cross-Check ({generated.entries.length} Params)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {generated.entries.map((entry) => {
                        const extractedHit =
                          generated.jumperCheck.extractedParams[entry.key] ||
                          generated.jumperCheck.extractedParams[entry.key.toLowerCase()];
                        return (
                          <div
                            key={entry.key}
                            className="px-2 py-1.5 rounded bg-[#060f16] border border-slate-800/90 flex items-center justify-between gap-2 font-mono text-[10px]"
                          >
                            <span className="text-sky-300 truncate">{entry.key}</span>
                            <span
                              className={
                                extractedHit
                                  ? 'text-emerald-300 shrink-0'
                                  : 'text-amber-300 shrink-0'
                              }
                            >
                              {extractedHit ? 'Verified ✓' : 'Manual/Macro'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  <div className="pt-1 font-mono text-[10px] text-amber-200">
                    Present: {generated.presentKeys.join(', ') || 'None'} · Repaired/Generated:{' '}
                    {generated.entries
                      .filter((e) => e.state !== 'present')
                      .map((e) => e.key)
                      .join(', ') || 'None'}
                  </div>
                </div>
              )}

              {crossTab === 'baul_dir' && (
                <div className="space-y-2 text-xs">
                  {liveBaulStatus && (
                    <div className="p-2 rounded bg-[#06111c] border border-sky-500/30 text-[11px] font-mono text-sky-200 space-y-1">
                      <div>
                        Live Cross-Check Patterns:{' '}
                        {liveBaulStatus.detectedPatterns.join(', ') || 'Standard Host/Param Rules'} · Matched Params:{' '}
                        {liveBaulStatus.tipMatchedParams.join(', ') || selectedParamKeys.slice(0, 4).join(', ')}
                      </div>
                      {liveBaulStatus.probes.map((p, idx) => (
                        <div key={`${idx}:${p.url}`} className="flex items-center gap-1.5 text-[10px] text-slate-300">
                          <Activity className="w-3 h-3 text-emerald-400" />
                          <span className="truncate">{sanitizeWhiteLabelText(p.url, isAdmin)}</span>
                          <span className="text-emerald-300 shrink-0">
                            HTTP {p.httpStatus || 'ERR'} ({p.latencyMs}ms)
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {generated.baulDirectoryMatches.map((m) => (
                    <div
                      key={m.id}
                      className="p-2.5 rounded-lg bg-[#060f16] border border-slate-800 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">
                          {sanitizeWhiteLabelText(m.routerLabel, isAdmin)} · <span className="text-amber-300">{m.module.name}</span>
                        </div>
                        <div className="font-mono text-[10px] text-emerald-300 truncate">
                          {m.matchReasons.join(' · ')}
                        </div>
                        <div className="font-mono text-[10px] text-slate-400 truncate">
                          {isAdmin ? m.baulModuleUrl : `SurveyDB-01 · ${(m.router.routerCode || m.router.id).toUpperCase()}`}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setInboundText(m.module.exampleUrl)}
                          className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-sky-200 text-[10px] font-medium cursor-pointer"
                          title={`Load this matched ${directoryBrand} example URL into Inbound Input to cross-check & repair missing IDs`}
                        >
                          Use Example
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedRouterId(m.router.id);
                            setSelectedModuleId(m.module.id);
                          }}
                          className="px-2.5 py-1 rounded bg-emerald-600/25 border border-emerald-500/40 hover:bg-emerald-600/35 text-emerald-200 text-[10px] font-semibold cursor-pointer"
                        >
                          Switch Target
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
