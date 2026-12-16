import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  RefreshCw,
  Search,
} from 'lucide-react';

interface TimeSeriesPoint {
  timestamp: string;
  label: string;
  trigger: 'cron' | 'manual' | 'startup' | 'batch';
  totalChecked: number;
  okCount: number;
  errorCount: number;
  errorRatePct: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
}

interface ModuleAnalyticsRow {
  id: string;
  name: string;
  provider: string;
  modulePath: string;
  url: string;
  totalChecks: number;
  okCount: number;
  errorCount: number;
  redirectCount: number;
  avgLatencyMs: number;
  minLatencyMs: number;
  maxLatencyMs: number;
  recentLatencies: number[];
  errorRatePct: number;
  uptimePct: number;
  lastHttpStatus: number;
  lastStatus: string;
  lastCheckedAt: string | null;
  lastError?: string;
}

interface AnalyticsPayload {
  overallSummary: {
    totalModules: number;
    checkedModules: number;
    reachableModules: number;
    degradedModules: number;
    totalChecks: number;
    avgLatencyMs: number;
    overallErrorRatePct: number;
    overallUptimePct: number;
    lastUpdatedAt: string | null;
  };
  timeSeries: TimeSeriesPoint[];
  moduleMetrics: ModuleAnalyticsRow[];
}

interface RouterAnalyticsTabProps {
  isAdmin: boolean;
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

function MiniSparkline({ values }: { values: number[] }) {
  if (!values || values.length === 0) {
    return <span className="font-mono text-[10px] text-slate-400">—</span>;
  }
  const w = 72;
  const h = 22;
  const max = Math.max(...values, 10);
  const min = Math.min(...values);
  const span = Math.max(1, max - min);
  const points = values
    .map((v, idx) => {
      const x = values.length === 1 ? w / 2 : (idx / (values.length - 1)) * (w - 4) + 2;
      const y = h - 3 - ((v - min) / span) * (h - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="inline-block align-middle">
      <polyline
        fill="none"
        stroke="#0f172a"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

export function RouterAnalyticsTab({ isAdmin }: RouterAnalyticsTabProps) {
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningSample, setRunningSample] = useState(false);
  const [probingModuleId, setProbingModuleId] = useState<string | null>(null);
  const [filterText, setFilterText] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'reachable' | 'degraded' | 'pending'>('all');
  const [sortBy, setSortBy] = useState<'latency' | 'errorRate' | 'name'>('latency');

  const fetchAnalytics = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const resp = await fetch('/api/baul/analytics');
      if (!resp.ok) return;
      const json = (await resp.json()) as AnalyticsPayload;
      setData(json);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchAnalytics(false);
    const timer = setInterval(() => void fetchAnalytics(true), 20000);
    return () => clearInterval(timer);
  }, [fetchAnalytics]);

  const handleRunProbeRound = async () => {
    setRunningSample(true);
    try {
      await fetch('/api/cron/baul-sync/run', { method: 'POST' });
      await fetchAnalytics(true);
    } finally {
      setRunningSample(false);
    }
  };

  const handleReprobeModule = async (mod: ModuleAnalyticsRow) => {
    setProbingModuleId(mod.id);
    try {
      await fetch('/api/baul/check-endpoint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: mod.id,
          url: mod.url,
          name: mod.name,
          provider: mod.provider,
        }),
      });
      await fetchAnalytics(true);
    } finally {
      setProbingModuleId(null);
    }
  };

  const visibleModules = useMemo(() => {
    const raw = data?.moduleMetrics || [];
    const q = filterText.trim().toLowerCase();

    return raw
      .filter((m) => {
        if (!isAdmin && (m.id.includes('menuprincipal') || m.id.includes('adicionales'))) {
          return false;
        }
        if (statusFilter === 'reachable') {
          if (m.lastStatus !== 'connected' && m.lastStatus !== 'redirect') return false;
        } else if (statusFilter === 'degraded') {
          if (m.lastStatus !== 'degraded' && m.lastStatus !== 'unreachable' && m.errorCount === 0) {
            return false;
          }
        } else if (statusFilter === 'pending') {
          if (m.totalChecks > 0) return false;
        }
        if (!q) return true;
        const hay = `${scrubWhiteLabel(m.name, isAdmin)} ${scrubWhiteLabel(m.provider, isAdmin)} ${scrubWhiteLabel(m.modulePath, isAdmin)}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => {
        if (sortBy === 'errorRate') return b.errorRatePct - a.errorRatePct || b.avgLatencyMs - a.avgLatencyMs;
        if (sortBy === 'name') return a.name.localeCompare(b.name);
        return b.avgLatencyMs - a.avgLatencyMs;
      });
  }, [data, filterText, statusFilter, sortBy, isAdmin]);

  const series = data?.timeSeries || [];
  const summary = data?.overallSummary;

  // Latency Chart SVG coordinates
  const chartW = 540;
  const chartH = 170;
  const padL = 38;
  const padR = 14;
  const padT = 16;
  const padB = 26;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;
  const maxLatency = Math.max(200, ...series.map((p) => Math.max(p.p95LatencyMs, p.avgLatencyMs)));

  const avgPoints = series
    .map((p, idx) => {
      const x = series.length <= 1 ? padL + innerW / 2 : padL + (idx / (series.length - 1)) * innerW;
      const y = padT + innerH - (p.avgLatencyMs / maxLatency) * innerH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const p95Points = series
    .map((p, idx) => {
      const x = series.length <= 1 ? padL + innerW / 2 : padL + (idx / (series.length - 1)) * innerW;
      const y = padT + innerH - (p.p95LatencyMs / maxLatency) * innerH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-mono text-emerald-700 mb-1">
            {isAdmin ? 'Baul.app SIS2 & Router Telemetry Engine' : 'Router Endpoint Telemetry Analytics'}
          </p>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Router Latency Trends & Error Rate Analytics
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Track real-time response latencies, P95 tails, uptime %, and HTTP error rates across all{' '}
            {summary?.totalModules ?? 34} router modules over hourly & manual probe intervals.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={runningSample}
            onClick={() => void handleRunProbeRound()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${runningSample ? 'animate-spin' : ''}`} />
            <span>{runningSample ? 'Probing All Modules...' : 'Record New Probe Sample'}</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <span className="text-xs font-medium text-slate-500 block">Tracked Modules</span>
          <span className="text-2xl font-bold text-slate-900 tabular-nums mt-1 block">
            {summary?.reachableModules ?? 0}
            <span className="text-sm font-normal text-slate-500">
              {' '}
              / {summary?.totalModules ?? 34} ok
            </span>
          </span>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <span className="text-xs font-medium text-slate-500 block">Mean Probe Latency</span>
          <span className="text-2xl font-bold text-slate-900 tabular-nums mt-1 block">
            {summary?.avgLatencyMs ?? 0} <span className="text-sm font-normal text-slate-500">ms</span>
          </span>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <span className="text-xs font-medium text-slate-500 block">Overall Error Rate</span>
          <span
            className={`text-2xl font-bold tabular-nums mt-1 block ${
              (summary?.overallErrorRatePct ?? 0) > 15 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {summary?.overallErrorRatePct ?? 0}%
            <span className="text-xs font-normal text-slate-500 ml-2">
              ({summary?.overallUptimePct ?? 100}% ok)
            </span>
          </span>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <span className="text-xs font-medium text-slate-500 block">Total Probe Checks</span>
          <span className="text-2xl font-bold text-slate-900 tabular-nums mt-1 block">
            {summary?.totalChecks ?? 0}
            <span className="text-xs font-normal text-slate-500 ml-2">
              ({series.length} snapshots)
            </span>
          </span>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Latency Trend SVG */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Latency Trend Over Time (ms)
              </h3>
              <p className="text-[11px] text-slate-500">
                Mean latency (solid) vs P95 tail latency (dashed) per probe sweep
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-mono">
              <span className="text-slate-900 font-semibold">— Avg</span>
              <span className="text-emerald-700">-- P95</span>
            </div>
          </div>

          {series.length === 0 ? (
            <div className="h-44 flex items-center justify-center bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-500">
              {loading
                ? 'Loading latency telemetry...'
                : 'No time-series samples yet. Click "Record New Probe Sample" above to capture baseline.'}
            </div>
          ) : (
            <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-44">
              {[0, 0.5, 1].map((ratio) => {
                const y = padT + innerH - ratio * innerH;
                const val = Math.round(maxLatency * ratio);
                return (
                  <g key={ratio}>
                    <line
                      x1={padL}
                      x2={chartW - padR}
                      y1={y}
                      y2={y}
                      stroke="#e2e8f0"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={padL - 6}
                      y={y + 3}
                      textAnchor="end"
                      className="fill-slate-400 text-[9px] font-mono"
                    >
                      {val}
                    </text>
                  </g>
                );
              })}

              {series.length > 1 && (
                <>
                  <polyline
                    fill="none"
                    stroke="#059669"
                    strokeWidth="1.5"
                    strokeDasharray="4 3"
                    points={p95Points}
                  />
                  <polyline
                    fill="none"
                    stroke="#0f172a"
                    strokeWidth="2"
                    points={avgPoints}
                  />
                </>
              )}

              {series.map((pt, idx) => {
                const x =
                  series.length <= 1 ? padL + innerW / 2 : padL + (idx / (series.length - 1)) * innerW;
                const yAvg = padT + innerH - (pt.avgLatencyMs / maxLatency) * innerH;
                return (
                  <g key={`${pt.timestamp}-${idx}`}>
                    <circle cx={x} cy={yAvg} r="3.5" fill="#0f172a">
                      <title>{`${pt.label} (${pt.trigger}): Avg ${pt.avgLatencyMs}ms, P95 ${pt.p95LatencyMs}ms`}</title>
                    </circle>
                    {(idx === 0 || idx === series.length - 1 || series.length <= 6) && (
                      <text
                        x={x}
                        y={chartH - 6}
                        textAnchor="middle"
                        className="fill-slate-500 text-[9px] font-mono"
                      >
                        {pt.label.slice(0, 5)}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          )}
        </div>

        {/* Error Rate Trend SVG */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900">
                HTTP Error Rate (%) Over Time
              </h3>
              <p className="text-[11px] text-slate-500">
                Percentage of modules returning HTTP 4xx/5xx or timeout per sweep
              </p>
            </div>
            <BarChart3 className="w-4 h-4 text-slate-400" />
          </div>

          {series.length === 0 ? (
            <div className="h-44 flex items-center justify-center bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-500">
              {loading ? 'Loading error rate metrics...' : 'Waiting for probe run data.'}
            </div>
          ) : (
            <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-44">
              {[0, 50, 100].map((pct) => {
                const y = padT + innerH - (pct / 100) * innerH;
                return (
                  <g key={pct}>
                    <line
                      x1={padL}
                      x2={chartW - padR}
                      y1={y}
                      y2={y}
                      stroke="#e2e8f0"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={padL - 6}
                      y={y + 3}
                      textAnchor="end"
                      className="fill-slate-400 text-[9px] font-mono"
                    >
                      {pct}%
                    </text>
                  </g>
                );
              })}

              {series.map((pt, idx) => {
                const slotW = innerW / Math.max(series.length, 1);
                const barW = Math.min(28, Math.max(6, slotW * 0.55));
                const x = padL + idx * slotW + (slotW - barW) / 2;
                const barH = Math.max(2, (pt.errorRatePct / 100) * innerH);
                const y = padT + innerH - barH;
                const fill =
                  pt.errorRatePct > 25 ? '#dc2626' : pt.errorRatePct > 0 ? '#d97706' : '#10b981';

                return (
                  <g key={`${pt.timestamp}-err-${idx}`}>
                    <rect x={x} y={y} width={barW} height={barH} rx="2" fill={fill}>
                      <title>{`${pt.label}: ${pt.errorRatePct}% errors (${pt.errorCount}/${pt.totalChecked})`}</title>
                    </rect>
                    {(idx === 0 || idx === series.length - 1 || series.length <= 6) && (
                      <text
                        x={x + barW / 2}
                        y={chartH - 6}
                        textAnchor="middle"
                        className="fill-slate-500 text-[9px] font-mono"
                      >
                        {pt.errorRatePct}%
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          )}
        </div>
      </div>

      {/* Per-Router / Per-Module Telemetry Breakdown Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Router & Module Latency Breakdown ({visibleModules.length})
            </h3>
            <p className="text-[11px] text-slate-500">
              Per-module latency window, uptime percentage, and live HTTP check trigger
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filter module or provider..."
                className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md w-48"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | 'reachable' | 'degraded' | 'pending')
              }
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              aria-label="Filter module health status"
            >
              <option value="all">All Statuses</option>
              <option value="reachable">Reachable (2xx/3xx)</option>
              <option value="degraded">Errors / Degraded</option>
              <option value="pending">Unchecked</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'latency' | 'errorRate' | 'name')}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              aria-label="Sort module metrics"
            >
              <option value="latency">Sort: Highest Latency</option>
              <option value="errorRate">Sort: Error Rate</option>
              <option value="name">Sort: Module Name</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                <th className="py-2.5 px-4">Module / Router</th>
                <th className="py-2.5 px-3">Last HTTP</th>
                <th className="py-2.5 px-3">Avg Latency</th>
                <th className="py-2.5 px-3">Min / Max</th>
                <th className="py-2.5 px-3">Trend</th>
                <th className="py-2.5 px-3">Error Rate</th>
                <th className="py-2.5 px-3">Uptime</th>
                <th className="py-2.5 px-4 text-right">Probe</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {visibleModules.map((mod) => (
                <tr key={mod.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 min-w-[200px]">
                    <p className="font-semibold text-slate-900">
                      {scrubWhiteLabel(mod.name, isAdmin)}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500 truncate max-w-xs">
                      {scrubWhiteLabel(mod.provider, isAdmin)} ·{' '}
                      {scrubWhiteLabel(mod.modulePath, isAdmin)}
                    </p>
                  </td>
                  <td className="py-3 px-3 font-mono whitespace-nowrap">
                    {mod.totalChecks === 0 ? (
                      <span className="text-slate-400">Pending</span>
                    ) : (
                      <span
                        className={`font-semibold ${
                          mod.lastStatus === 'connected' || mod.lastStatus === 'redirect'
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                        }`}
                      >
                        HTTP {mod.lastHttpStatus || 'ERR'}
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-slate-900 whitespace-nowrap">
                    {mod.totalChecks > 0 ? `${mod.avgLatencyMs}ms` : '—'}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                    {mod.totalChecks > 0
                      ? `${mod.minLatencyMs} / ${mod.maxLatencyMs}ms`
                      : '—'}
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <MiniSparkline values={mod.recentLatencies} />
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                    <span
                      className={
                        mod.errorRatePct > 0 ? 'text-amber-700 font-semibold' : 'text-slate-600'
                      }
                    >
                      {mod.errorRatePct}%
                    </span>
                    <span className="text-[10px] text-slate-400 ml-1">
                      ({mod.errorCount}/{mod.totalChecks})
                    </span>
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                    {mod.uptimePct}%
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      disabled={probingModuleId === mod.id}
                      onClick={() => void handleReprobeModule(mod)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                    >
                      <Activity
                        className={`w-3 h-3 ${probingModuleId === mod.id ? 'animate-spin' : ''}`}
                      />
                      <span>{probingModuleId === mod.id ? 'Probing...' : 'Re-Probe'}</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
