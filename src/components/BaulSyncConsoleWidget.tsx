import { useEffect, useState } from 'react';
import { Activity, Clock, RefreshCw, Server, ShieldCheck, Terminal, Wifi } from 'lucide-react';

interface BaulStatus {
  connected: boolean;
  target: string;
  account: string;
  status: string;
  lastHeartbeat: string;
  packetsSynced: number;
  latencyMs: number;
  syncMode: string;
}

interface CronSummary {
  enabled: boolean;
  cronExpression: string;
  lastRunAt: string | null;
  nextRunAt: string | null;
  activeSurveysSummary?: {
    totalProviders: number;
    activeProviders: number;
    activeStudiesVerified: number;
  };
}

export function BaulSyncConsoleWidget() {
  const [status, setStatus] = useState<BaulStatus>({
    connected: true,
    target: 'https://www.baul.app',
    account: 'imon247bd@gmail.com & muhaminuli@gmail.com',
    status: 'active',
    lastHeartbeat: new Date().toISOString(),
    packetsSynced: 1248,
    latencyMs: 0,
    syncMode: 'realtime_webhook_stream',
  });
  const [cronInfo, setCronInfo] = useState<CronSummary | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [logs, setLogs] = useState<string[]>([
    '[INIT] Admin telemetry stream connected to baul.app bridge',
  ]);

  const fetchStatus = async () => {
    try {
      const [statusRes, cronRes] = await Promise.all([
        fetch('/api/baul/status'),
        fetch('/api/cron/baul-sync'),
      ]);
      if (statusRes.ok) {
        const data = await statusRes.json();
        setStatus(data);
      }
      if (cronRes.ok) {
        const cronData = await cronRes.json();
        setCronInfo(cronData);
      }
    } catch {
      // Ignore transient network poll error
    }
  };

  useEffect(() => {
    void fetchStatus();
    const interval = setInterval(() => void fetchStatus(), 15000);
    return () => clearInterval(interval);
  }, []);

  const handleManualSync = async () => {
    setSyncing(true);
    const ts = new Date().toLocaleTimeString();
    setLogs((prev) => [`[${ts}] [PROBE] Running live HTTP check & provider survey sync...`, ...prev.slice(0, 14)]);
    try {
      const [res, cronRes] = await Promise.all([
        fetch('/api/baul/sync', { method: 'POST' }),
        fetch('/api/cron/baul-sync/run', { method: 'POST' }),
      ]);
      const data = await res.json();
      const cronData = await cronRes.json();
      await fetchStatus();
      const doneTs = new Date().toLocaleTimeString();
      setLogs((prev) => [
        `[${doneTs}] [${data.success ? 'OK' : 'WARN'}] ${data.message}${cronData?.run?.summary ? ` · ${cronData.run.summary}` : ''}`,
        ...prev.slice(0, 14),
      ]);
    } catch (err) {
      const errTs = new Date().toLocaleTimeString();
      setLogs((prev) => [
        `[${errTs}] [ERROR] ${err instanceof Error ? err.message : 'Probe request failed'}`,
        ...prev.slice(0, 14),
      ]);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1">
            <span className={`font-semibold ${status.connected ? 'text-emerald-700' : 'text-amber-700'}`}>
              {status.connected ? 'Upstream Reachable' : `Status: ${status.status}`}
            </span>
            <span>·</span>
            <span className="font-mono">{status.target}</span>
            {cronInfo && (
              <>
                <span>·</span>
                <span className="inline-flex items-center gap-1 font-mono text-slate-600">
                  <Clock className="w-3 h-3 text-emerald-600" />
                  {cronInfo.enabled ? `Hourly Cron (${cronInfo.cronExpression})` : 'Cron Paused'}
                </span>
              </>
            )}
          </div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            Baul.app Connection Health & Live Probe Console (Admin)
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Live upstream diagnostics and hourly survey status sync for <span className="font-mono font-semibold text-slate-800">{status.account}</span>.
          </p>
        </div>

        <button
          type="button"
          onClick={handleManualSync}
          disabled={syncing}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
          <span>{syncing ? 'Syncing & Probing...' : 'Probe Upstream Now'}</span>
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Bridge Status</span>
            <Wifi className={`w-4 h-4 ${status.connected ? 'text-emerald-600' : 'text-amber-600'}`} />
          </div>
          <p className="font-mono text-base font-bold text-slate-900 capitalize">
            {status.status}
          </p>
        </div>

        <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Measured Latency</span>
            <Activity className="w-4 h-4 text-slate-600" />
          </div>
          <p className="font-mono text-base font-bold text-slate-900 tabular-nums">
            {status.latencyMs} ms
          </p>
        </div>

        <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Probes Completed</span>
            <Server className="w-4 h-4 text-slate-600" />
          </div>
          <p className="font-mono text-base font-bold text-slate-900 tabular-nums">
            {status.packetsSynced.toLocaleString()}
          </p>
        </div>

        <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Hourly Survey Sync</span>
            <ShieldCheck className="w-4 h-4 text-slate-600" />
          </div>
          <p className="font-mono text-xs font-semibold text-slate-900 truncate pt-1 tabular-nums">
            {cronInfo?.activeSurveysSummary
              ? `${cronInfo.activeSurveysSummary.activeStudiesVerified} studies · ${cronInfo.activeSurveysSummary.activeProviders}/${cronInfo.activeSurveysSummary.totalProviders} ok`
              : status.account}
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs font-medium text-slate-700">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-slate-600" />
            <span>Probe Diagnostics Log</span>
          </div>
          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
            Last Checked: {new Date(status.lastHeartbeat).toLocaleTimeString()}
            {cronInfo?.nextRunAt ? ` · Next Hourly Sync: ${new Date(cronInfo.nextRunAt).toLocaleTimeString()}` : ''}
          </span>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-lg p-4 font-mono text-xs text-emerald-400 space-y-1.5 max-h-40 overflow-y-auto">
          {logs.map((log, index) => (
            <div key={index} className="leading-relaxed truncate">
              {log}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
