import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Play,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type { S2SLedgerMatchStatus, S2SLedgerSnapshot } from '../lib/s2sLedger';

interface S2SLedgerPanelProps {
  selectedRouterId: string;
  selectedRouterLabel: string;
  providerLabel: string;
  onCopyText: (text: string) => void;
}

const MATCH_FILTERS: { id: 'all' | S2SLedgerMatchStatus; label: string }[] = [
  { id: 'all', label: 'All Events' },
  { id: 'matched', label: 'Matched' },
  { id: 'pending', label: 'Pending' },
  { id: 'duplicate_blocked', label: 'Duplicates Blocked' },
  { id: 'speeder_flagged', label: 'Speeders' },
  { id: 'unmatched', label: 'Unmatched' },
];

function statusStyle(status: S2SLedgerMatchStatus): string {
  switch (status) {
    case 'matched':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35';
    case 'pending':
      return 'bg-sky-500/15 text-sky-300 border-sky-500/35';
    case 'duplicate_blocked':
      return 'bg-rose-500/15 text-rose-300 border-rose-500/35';
    case 'speeder_flagged':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/35';
    default:
      return 'bg-slate-800 text-slate-300 border-slate-700';
  }
}

export function S2SLedgerPanel({
  selectedRouterId,
  selectedRouterLabel,
  providerLabel,
  onCopyText,
}: S2SLedgerPanelProps) {
  const [ledger, setLedger] = useState<S2SLedgerSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [filterStatus, setFilterStatus] = useState<'all' | S2SLedgerMatchStatus>('all');
  const [subView, setSubView] = useState<'sessions' | 'callbacks'>('sessions');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://redirect.local';
  const callbackBaseUrl = `${origin}/api/s2s/callback/${encodeURIComponent(selectedRouterId || 'global')}`;
  const callbackTemplateUrl = `${callbackBaseUrl}?status=complete&transaction_id={transaction_id}&psid={psid}&RISN={RISN}&rid={rid}`;

  const fetchLedger = useCallback(async () => {
    try {
      const res = await fetch('/api/s2s/ledger');
      if (!res.ok) return;
      const data = (await res.json()) as { ok: boolean } & S2SLedgerSnapshot;
      if (data?.ok) {
        setLedger({
          sessions: data.sessions || [],
          callbacks: data.callbacks || [],
          stats: data.stats,
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchLedger();
  }, [fetchLedger]);

  const copyLocal = (id: string, value: string) => {
    onCopyText(value);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  };

  const handleRegisterSampleSession = async () => {
    setBusy(true);
    setBannerMsg(null);
    try {
      const stamp = Date.now().toString(36).toUpperCase();
      const res = await fetch('/api/s2s/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetId: selectedRouterId,
          targetName: selectedRouterLabel,
          provider: providerLabel,
          transactionId: `TX-${stamp}`,
          risn: `RISN-${stamp}`,
          psid: `PSID-${stamp}`,
          rid: `RID-${stamp}`,
          minLoiSeconds: 30,
        }),
      });
      const data = await res.json();
      if (data?.ok && data.ledger) {
        setLedger(data.ledger);
        setBannerMsg(`Registered outbound session ${data.session.transactionId} (${selectedRouterLabel}).`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleFireCallback = async (mode: 'complete' | 'speeder' | 'duplicate') => {
    setBusy(true);
    setBannerMsg(null);
    try {
      const latestSession = ledger?.sessions[0];
      const txId = latestSession?.transactionId || `TX-ORPHAN-${Date.now().toString(36).toUpperCase()}`;
      const loi = mode === 'speeder' ? '6' : '75';
      const qs = new URLSearchParams({
        status: 'complete',
        transaction_id: txId,
        loi,
      });
      if (latestSession?.psid) qs.set('psid', latestSession.psid);
      if (latestSession?.risn) qs.set('RISN', latestSession.risn);

      const res = await fetch(`/api/s2s/callback/${encodeURIComponent(selectedRouterId)}?${qs.toString()}`);
      const data = await res.json();
      await fetchLedger();
      if (data?.receipt) {
        setBannerMsg(
          `Callback received (${data.receipt.matchStatus.replace(/_/g, ' ')}) for ${txId}.`
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleClearLedger = async () => {
    setBusy(true);
    setBannerMsg(null);
    try {
      const res = await fetch('/api/s2s/ledger/clear', { method: 'POST' });
      const data = await res.json();
      if (data?.ok) {
        setLedger({
          sessions: data.sessions || [],
          callbacks: data.callbacks || [],
          stats: data.stats,
        });
        setBannerMsg('Cleared S2S session & callback ledger.');
      }
    } finally {
      setBusy(false);
    }
  };

  const stats = ledger?.stats || {
    totalSessions: 0,
    matchedCount: 0,
    pendingCount: 0,
    duplicateBlockedCount: 0,
    speederCount: 0,
    unmatchedCount: 0,
    totalCallbacks: 0,
  };

  const filteredSessions = (ledger?.sessions || []).filter((s) =>
    filterStatus === 'all' ? true : s.matchStatus === filterStatus
  );
  const filteredCallbacks = (ledger?.callbacks || []).filter((c) =>
    filterStatus === 'all' ? true : c.matchStatus === filterStatus
  );

  return (
    <div className="space-y-4">
      <div className="bg-[#0c1220] border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-400" />
              <h2 className="font-display text-base font-bold text-white">
                Live S2S Callback Listener &amp; Reconciliation Ledger
              </h2>
            </div>
            <p className="text-xs text-slate-400">
              Listens for real-time GET/POST S2S callbacks, reconciles outbound router tokens, blocks duplicate completions, and flags under-LOI speeders.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleRegisterSampleSession}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Register Session</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleFireCallback('complete')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Fire Callback (LOI 75s)</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleFireCallback('speeder')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-200 hover:bg-amber-500/30 disabled:opacity-50 cursor-pointer"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Test Speeder (6s)</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void fetchLedger()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-slate-900 border border-slate-700 text-slate-200 hover:border-slate-500 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
            <a
              href="/api/s2s/ledger/export?format=csv"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-slate-900 border border-slate-700 text-slate-200 hover:border-slate-500"
            >
              <Download className="w-3.5 h-3.5 text-sky-400" />
              <span>Export CSV</span>
            </a>
            <button
              type="button"
              disabled={busy}
              onClick={handleClearLedger}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-slate-900 border border-slate-700 text-rose-300 hover:border-rose-500/40 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          </div>
        </div>

        {/* Copyable S2S Callback Endpoint */}
        <div className="bg-[#070b14] border border-slate-800 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
              Active S2S Postback / Redirect Endpoint ({selectedRouterLabel})
            </p>
            <p className="font-mono text-xs text-emerald-300 break-all mt-0.5">
              {callbackTemplateUrl}
            </p>
          </div>
          <button
            type="button"
            onClick={() => copyLocal('endpoint', callbackTemplateUrl)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-slate-900 border border-slate-700 text-slate-200 hover:border-slate-500 shrink-0 cursor-pointer"
          >
            {copiedId === 'endpoint' ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Endpoint</span>
              </>
            )}
          </button>
        </div>

        {bannerMsg && (
          <div
            role="status"
            className="text-xs px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-200"
          >
            {bannerMsg}
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <div className="bg-[#080d19] border border-slate-800 rounded-lg p-3">
            <p className="text-[11px] text-slate-400">Sessions</p>
            <p className="font-mono text-lg font-bold text-white tabular-nums">{stats.totalSessions}</p>
          </div>
          <div className="bg-[#080d19] border border-slate-800 rounded-lg p-3">
            <p className="text-[11px] text-slate-400">Matched</p>
            <p className="font-mono text-lg font-bold text-emerald-400 tabular-nums">{stats.matchedCount}</p>
          </div>
          <div className="bg-[#080d19] border border-slate-800 rounded-lg p-3">
            <p className="text-[11px] text-slate-400">Pending</p>
            <p className="font-mono text-lg font-bold text-sky-400 tabular-nums">{stats.pendingCount}</p>
          </div>
          <div className="bg-[#080d19] border border-slate-800 rounded-lg p-3">
            <p className="text-[11px] text-slate-400">Duplicates</p>
            <p className="font-mono text-lg font-bold text-rose-400 tabular-nums">{stats.duplicateBlockedCount}</p>
          </div>
          <div className="bg-[#080d19] border border-slate-800 rounded-lg p-3">
            <p className="text-[11px] text-slate-400">Speeders</p>
            <p className="font-mono text-lg font-bold text-amber-400 tabular-nums">{stats.speederCount}</p>
          </div>
          <div className="bg-[#080d19] border border-slate-800 rounded-lg p-3">
            <p className="text-[11px] text-slate-400">Orphans</p>
            <p className="font-mono text-lg font-bold text-slate-300 tabular-nums">{stats.unmatchedCount}</p>
          </div>
        </div>
      </div>

      {/* Filter & Subview Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-[#0c1220] border border-slate-800 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setSubView('sessions')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              subView === 'sessions'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Outbound Sessions ({filteredSessions.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView('callbacks')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              subView === 'callbacks'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Inbound Callbacks ({filteredCallbacks.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {MATCH_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilterStatus(f.id)}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md border cursor-pointer ${
                filterStatus === f.id
                  ? 'bg-violet-600/25 border-violet-500/50 text-violet-200'
                  : 'bg-[#0c1220] border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Ledger Data Table */}
      <div className="bg-[#0c1220] border border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-400">
            Loading S2S reconciliation ledger...
          </div>
        ) : subView === 'sessions' ? (
          filteredSessions.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <ShieldAlert className="w-7 h-7 text-slate-600 mx-auto" />
              <p className="text-xs text-slate-400">
                No tracked outbound sessions yet. Click &ldquo;Register Session&rdquo; or generate a router link and trigger a live S2S callback.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 bg-[#080d19] text-[11px] font-mono text-slate-400">
                    <th className="py-2.5 px-4">Router</th>
                    <th className="py-2.5 px-4">Transaction / Tokens</th>
                    <th className="py-2.5 px-4">Reconciliation</th>
                    <th className="py-2.5 px-4">Outcome</th>
                    <th className="py-2.5 px-4">LOI</th>
                    <th className="py-2.5 px-4">Hits</th>
                    <th className="py-2.5 px-4">Flags</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {filteredSessions.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-900/50">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-white">{s.targetName}</p>
                        <p className="text-[11px] text-slate-400">{s.provider}</p>
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-300 space-y-0.5">
                        <div>tx={s.transactionId}</div>
                        {s.psid && <div className="text-slate-400">psid={s.psid}</div>}
                        {s.risn && <div className="text-slate-400">RISN={s.risn}</div>}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-mono font-semibold ${statusStyle(
                            s.matchStatus
                          )}`}
                        >
                          {s.matchStatus}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-200">{s.outcome}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-300">
                        {s.loiSeconds !== undefined ? `${s.loiSeconds}s` : '—'}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-300">
                        {s.callbackCount}
                      </td>
                      <td className="py-3 px-4 text-[11px] text-amber-300 font-mono">
                        {s.flags.length > 0 ? s.flags.join(', ') : 'clean'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : filteredCallbacks.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Activity className="w-7 h-7 text-slate-600 mx-auto" />
            <p className="text-xs text-slate-400">
              No inbound S2S callbacks recorded yet. Send a GET or POST request to the callback URL above.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-[#080d19] text-[11px] font-mono text-slate-400">
                  <th className="py-2.5 px-4">Method &amp; Target</th>
                  <th className="py-2.5 px-4">Match Status</th>
                  <th className="py-2.5 px-4">Outcome (Raw)</th>
                  <th className="py-2.5 px-4">Identifiers</th>
                  <th className="py-2.5 px-4">Received</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {filteredCallbacks.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-900/50">
                    <td className="py-3 px-4 font-mono text-slate-200">
                      {c.method} · {c.targetId}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-mono font-semibold ${statusStyle(
                          c.matchStatus
                        )}`}
                      >
                        {c.matchStatus}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-200">
                      {c.outcome} ({c.rawStatus})
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-300">
                      {[
                        c.identifiers.transactionId && `tx=${c.identifiers.transactionId}`,
                        c.identifiers.risn && `RISN=${c.identifiers.risn}`,
                        c.identifiers.psid && `psid=${c.identifiers.psid}`,
                        c.identifiers.rid && `rid=${c.identifiers.rid}`,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'none'}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-400 whitespace-nowrap">
                      {new Date(c.receivedAt).toLocaleTimeString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
