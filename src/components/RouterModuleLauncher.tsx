import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  AppWindow,
  Box,
  Carrot,
  ChevronDown,
  ChevronRight,
  Compass,
  Crown,
  Flame,
  FlaskConical,
  Gauge,
  Globe,
  Grid2x2,
  Home,
  Layers,
  Leaf,
  Lock,
  Mail,
  MessageSquare,
  Mic,
  Microscope,
  Network,
  Radio,
  Rocket,
  Search,
  Send,
  Shield,
  Shuffle,
  SlidersHorizontal,
  Sprout,
  Star,
  TrendingUp,
  Users,
  Waves,
  Zap,
} from 'lucide-react';
import { getModulesForRouter } from '../data/faulModulesData';
import type { BaulRouterItem, RouterCapabilityMode } from '../types/jumper';

interface RouterVisualMeta {
  icon: React.ComponentType<{ className?: string }>;
  tileBg: string;
  tileText: string;
  dropdownText: string;
}

const ROUTER_VISUALS: Record<string, RouterVisualMeta> = {
  baul_inicio: {
    icon: Home,
    tileBg: 'bg-slate-100 border-slate-200',
    tileText: 'text-slate-700',
    dropdownText: 'text-slate-700',
  },
  baul_cint: {
    icon: TrendingUp,
    tileBg: 'bg-indigo-50 border-indigo-200',
    tileText: 'text-indigo-700',
    dropdownText: 'text-emerald-700',
  },
  baul_cint_v2: {
    icon: SlidersHorizontal,
    tileBg: 'bg-violet-50 border-violet-200',
    tileText: 'text-violet-700',
    dropdownText: 'text-violet-700',
  },
  baul_enrutadores_adicionales: {
    icon: Layers,
    tileBg: 'bg-emerald-50 border-emerald-200',
    tileText: 'text-emerald-700',
    dropdownText: 'text-emerald-700',
  },
  baul_ssi_dkr: {
    icon: Shield,
    tileBg: 'bg-amber-50 border-amber-200',
    tileText: 'text-amber-700',
    dropdownText: 'text-orange-600',
  },
  baul_ssi_dkr2: {
    icon: Lock,
    tileBg: 'bg-yellow-50 border-yellow-200',
    tileText: 'text-amber-800',
    dropdownText: 'text-orange-600',
  },
  baul_toluna: {
    icon: Users,
    tileBg: 'bg-fuchsia-50 border-fuchsia-200',
    tileText: 'text-fuchsia-700',
    dropdownText: 'text-fuchsia-700',
  },
  baul_samplicio: {
    icon: FlaskConical,
    tileBg: 'bg-emerald-50 border-emerald-200',
    tileText: 'text-emerald-700',
    dropdownText: 'text-emerald-700',
  },
  baul_spectrum: {
    icon: Radio,
    tileBg: 'bg-teal-50 border-teal-200',
    tileText: 'text-teal-700',
    dropdownText: 'text-violet-700',
  },
  baul_spectrum_2: {
    icon: Activity,
    tileBg: 'bg-cyan-50 border-cyan-200',
    tileText: 'text-cyan-700',
    dropdownText: 'text-violet-700',
  },
  baul_research_today: {
    icon: Microscope,
    tileBg: 'bg-sky-50 border-sky-200',
    tileText: 'text-sky-700',
    dropdownText: 'text-violet-700',
  },
  baul_prodege: {
    icon: Star,
    tileBg: 'bg-blue-50 border-blue-200',
    tileText: 'text-blue-700',
    dropdownText: 'text-blue-700',
  },
  baul_samplecube: {
    icon: Box,
    tileBg: 'bg-rose-50 border-rose-200',
    tileText: 'text-rose-700',
    dropdownText: 'text-rose-600',
  },
  baul_opinion_network: {
    icon: MessageSquare,
    tileBg: 'bg-pink-50 border-pink-200',
    tileText: 'text-pink-700',
    dropdownText: 'text-rose-600',
  },
  baul_jumpers_internos: {
    icon: Shuffle,
    tileBg: 'bg-orange-50 border-orange-200',
    tileText: 'text-orange-700',
    dropdownText: 'text-cyan-700',
  },
  baul_edgeapi: {
    icon: Zap,
    tileBg: 'bg-sky-50 border-sky-200',
    tileText: 'text-sky-700',
    dropdownText: 'text-amber-600',
  },
  baul_paradigsample: {
    icon: Network,
    tileBg: 'bg-purple-50 border-purple-200',
    tileText: 'text-purple-700',
    dropdownText: 'text-slate-700',
  },
  baul_samplicity: {
    icon: Grid2x2,
    tileBg: 'bg-emerald-50 border-emerald-200',
    tileText: 'text-emerald-700',
    dropdownText: 'text-emerald-700',
  },
  baul_wisesample: {
    icon: Sprout,
    tileBg: 'bg-teal-50 border-teal-200',
    tileText: 'text-teal-700',
    dropdownText: 'text-emerald-700',
  },
  baul_emi_rs: {
    icon: Mail,
    tileBg: 'bg-indigo-50 border-indigo-200',
    tileText: 'text-indigo-700',
    dropdownText: 'text-emerald-700',
  },
  baul_eliteopinio: {
    icon: Crown,
    tileBg: 'bg-purple-50 border-purple-200',
    tileText: 'text-purple-700',
    dropdownText: 'text-emerald-700',
  },
  baul_dashmr: {
    icon: Gauge,
    tileBg: 'bg-sky-50 border-sky-200',
    tileText: 'text-sky-700',
    dropdownText: 'text-emerald-700',
  },
  baul_mindsharesurveys: {
    icon: Send,
    tileBg: 'bg-teal-50 border-teal-200',
    tileText: 'text-teal-700',
    dropdownText: 'text-emerald-700',
  },
  baul_gowebsurveys: {
    icon: Globe,
    tileBg: 'bg-emerald-50 border-emerald-200',
    tileText: 'text-emerald-700',
    dropdownText: 'text-emerald-700',
  },
  baul_roirocket: {
    icon: Rocket,
    tileBg: 'bg-rose-50 border-rose-200',
    tileText: 'text-rose-700',
    dropdownText: 'text-emerald-700',
  },
  baul_sayso: {
    icon: Mic,
    tileBg: 'bg-violet-50 border-violet-200',
    tileText: 'text-violet-700',
    dropdownText: 'text-emerald-700',
  },
  baul_cpx: {
    icon: Flame,
    tileBg: 'bg-amber-50 border-amber-200',
    tileText: 'text-amber-700',
    dropdownText: 'text-amber-600',
  },
  baul_qualtrics: {
    icon: Compass,
    tileBg: 'bg-blue-50 border-blue-200',
    tileText: 'text-blue-700',
    dropdownText: 'text-blue-700',
  },
  baul_dynata_v2: {
    icon: Carrot,
    tileBg: 'bg-orange-50 border-orange-200',
    tileText: 'text-orange-700',
    dropdownText: 'text-orange-600',
  },
  baul_bitlabs: {
    icon: Leaf,
    tileBg: 'bg-emerald-50 border-emerald-200',
    tileText: 'text-emerald-700',
    dropdownText: 'text-emerald-700',
  },
  baul_theoremreach: {
    icon: Waves,
    tileBg: 'bg-cyan-50 border-cyan-200',
    tileText: 'text-cyan-700',
    dropdownText: 'text-cyan-700',
  },
};

function getVisualForRouter(id: string): RouterVisualMeta {
  return (
    ROUTER_VISUALS[id] || {
      icon: Layers,
      tileBg: 'bg-slate-100 border-slate-200',
      tileText: 'text-slate-700',
      dropdownText: 'text-slate-700',
    }
  );
}

function getModeButtonClass(mode: RouterCapabilityMode, isSelectedRouter: boolean): string {
  if (mode === 'Generator') {
    return isSelectedRouter
      ? 'bg-emerald-700 text-white border-emerald-700 hover:bg-emerald-800'
      : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100';
  }
  if (mode === 'Basic') {
    return 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100';
  }
  if (mode === 'High') {
    return 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100';
  }
  if (mode === 'Sname') {
    return 'bg-violet-50 text-violet-800 border-violet-200 hover:bg-violet-100';
  }
  return 'bg-slate-100 text-slate-800 border-slate-200 hover:bg-slate-200';
}

function cleanDisplayLabel(router: BaulRouterItem, isAdmin: boolean): string {
  const raw = router.shortLabel || router.name.split(' - ')[0] || router.name;
  if (isAdmin) return raw;
  return raw
    .replace(/baul\.app/gi, 'Router')
    .replace(/Baul/gi, 'Router');
}

interface RouterDropdownSelectProps {
  routers: BaulRouterItem[];
  selectedRouterId?: string;
  isAdmin: boolean;
  onSelectRouter: (router: BaulRouterItem) => void;
  buttonLabel?: string;
  align?: 'left' | 'right';
}

export function RouterDropdownSelect({
  routers,
  selectedRouterId,
  isAdmin,
  onSelectRouter,
  buttonLabel = 'Select the router',
  align = 'left',
}: RouterDropdownSelectProps) {
  const [open, setOpen] = useState(false);
  const [filterText, setFilterText] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [open]);

  const activeRouter = useMemo(
    () => routers.find((r) => r.id === selectedRouterId) || null,
    [routers, selectedRouterId]
  );

  const filteredRouters = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return routers;
    return routers.filter((r) => {
      const hay = `${r.routerCode || ''} ${r.shortLabel || ''} ${r.name} ${r.provider} ${
        isAdmin ? r.relativeModulePath || '' : ''
      }`.toLowerCase();
      return hay.includes(q);
    });
  }, [routers, filterText, isAdmin]);

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="listbox"
        className="inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <AppWindow className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
        <span className="truncate max-w-[180px]">
          {activeRouter ? cleanDisplayLabel(activeRouter, isAdmin) : buttonLabel}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className={`absolute ${
            align === 'right' ? 'right-0' : 'left-0'
          } mt-1.5 w-72 sm:w-80 bg-white border border-slate-200 rounded-xl shadow-lg z-40 overflow-hidden`}
        >
          <div className="p-2 border-b border-slate-100 bg-slate-50">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filter routers..."
                autoFocus
                className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:border-slate-400"
              />
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto py-1 divide-y divide-slate-50">
            {filteredRouters.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-slate-500">
                No router matches &ldquo;{filterText}&rdquo;
              </div>
            ) : (
              filteredRouters.map((router) => {
                const visual = getVisualForRouter(router.id);
                const Icon = visual.icon;
                const isSelected = router.id === selectedRouterId;
                const label = cleanDisplayLabel(router, isAdmin);
                return (
                  <button
                    key={router.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onSelectRouter(router);
                      setOpen(false);
                      setFilterText('');
                    }}
                    className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-xs transition-colors cursor-pointer ${
                      isSelected ? 'bg-slate-100 font-semibold text-slate-900' : 'hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className={`w-3.5 h-3.5 shrink-0 ${visual.dropdownText}`} />
                      <span className="truncate">{label}</span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 shrink-0">
                      {isAdmin && router.relativeModulePath
                        ? router.relativeModulePath.replace('../', '').replace('/modulo.php', '')
                        : router.category}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface AvailableModulesGridProps {
  routers: BaulRouterItem[];
  selectedRouterId?: string;
  isAdmin: boolean;
  recentRouterId?: string;
  onSelectModule: (router: BaulRouterItem, mode?: RouterCapabilityMode) => void;
  title?: string;
  compact?: boolean;
}

export function AvailableModulesGrid({
  routers,
  selectedRouterId,
  isAdmin,
  recentRouterId,
  onSelectModule,
  title = 'Available Modules',
  compact = false,
}: AvailableModulesGridProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [showExtendedCatalog, setShowExtendedCatalog] = useState(false);

  const visibleGridRouters = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    // Keep INICIO inside dropdown, show modular operational routers in the launcher cards
    const baseList = routers.filter((r) => r.id !== 'baul_inicio');
    const filtered = baseList.filter((r) => {
      if (!q) {
        if (!showExtendedCatalog && !compact) {
          // Core 24 grid modules + CINT V2 first; additional platforms revealed with toggle or search
          const isExtended = [
            'baul_wisesample',
            'baul_qualtrics',
            'baul_dynata_v2',
            'baul_bitlabs',
            'baul_theoremreach',
            'baul_pollfish',
            'baul_ipsos',
            'baul_kantar',
            'baul_innovatemr',
          ].includes(r.id);
          return !isExtended;
        }
        return true;
      }
      const hay = [
        r.shortLabel || '',
        r.routerCode || '',
        r.name,
        r.provider,
        r.category,
        ...(r.moduleModes || []),
        isAdmin ? r.relativeModulePath || '' : '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
    return filtered;
  }, [routers, searchTerm, showExtendedCatalog, compact, isAdmin]);

  const effectiveRecentId = recentRouterId || 'baul_spectrum';

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-slate-700 shrink-0" />
            <h2 className="font-display text-sm font-bold text-slate-900">
              {title}
            </h2>
          </div>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span className="font-mono text-xs text-slate-500 tabular-nums">
            {visibleGridRouters.length} modules
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <RouterDropdownSelect
            routers={routers}
            selectedRouterId={selectedRouterId}
            isAdmin={isAdmin}
            onSelectRouter={(router) => onSelectModule(router)}
            buttonLabel="Select the router"
            align="right"
          />
          <button
            type="button"
            onClick={() => setShowExtendedCatalog((prev) => !prev)}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            {showExtendedCatalog ? 'Core Modules' : `All (${Math.max(routers.length - 1, 0)})`}
          </button>
        </div>
      </div>

      {/* Search Modules Bar */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Search modules..."
          className="w-full pl-10 pr-4 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-slate-400"
        />
      </div>

      {/* Responsive Module Cards Grid */}
      {visibleGridRouters.length === 0 ? (
        <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
          No router modules match &ldquo;{searchTerm}&rdquo;.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {visibleGridRouters.map((router) => {
            const visual = getVisualForRouter(router.id);
            const Icon = visual.icon;
            const isSelected = router.id === selectedRouterId;
            const isRecent = router.id === effectiveRecentId;
            const label = cleanDisplayLabel(router, isAdmin);
            const modes: RouterCapabilityMode[] =
              router.moduleModes && router.moduleModes.length > 0
                ? router.moduleModes
                : ['Hostname', 'Generator'];
            const maintCount = getModulesForRouter(router).filter(
              (m) => m.status === 'maintenance'
            ).length;

            return (
              <div
                key={router.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectModule(router)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectModule(router);
                  }
                }}
                className={`group rounded-xl border p-3.5 transition-colors cursor-pointer flex flex-col justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
                  isSelected
                    ? 'bg-slate-50 border-slate-900'
                    : maintCount > 0
                    ? 'bg-amber-50/30 border-amber-200 hover:border-amber-300'
                    : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/70'
                }`}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${visual.tileBg}`}
                    >
                      <Icon className={`w-4 h-4 ${visual.tileText}`} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="font-display text-xs font-bold text-slate-900 truncate">
                          {label}
                        </h3>
                        {isRecent && (
                          <span className="text-[10px] font-semibold text-indigo-700 shrink-0">
                            Recent
                          </span>
                        )}
                        {maintCount > 0 && (
                          <span
                            className="inline-flex items-center gap-0.5 text-[10px] font-mono font-semibold text-amber-800 bg-amber-100 border border-amber-300 px-1.5 py-0.2 rounded shrink-0"
                            title={`${maintCount} sub-module(s) flagged for maintenance (still editable & testable)`}
                          >
                            <AlertTriangle className="w-2.5 h-2.5 text-amber-700" />
                            <span>Maint ({maintCount})</span>
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 truncate">
                        {isAdmin && router.relativeModulePath
                          ? router.relativeModulePath
                          : router.category}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-700 shrink-0 mt-0.5 transition-transform group-hover:translate-x-0.5" />
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {modes.map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectModule(router, mode);
                      }}
                      className={`px-2 py-0.5 text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap cursor-pointer ${getModeButtonClass(
                        mode,
                        isSelected
                      )}`}
                      title={`Open ${label} in ${mode} mode`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
