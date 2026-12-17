import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  ChevronDown,
  ChevronUp,
  Copy,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { SCHEMA_LIMITS, type WebhookConfig } from '../types/survey';
import { BulkActionBar } from './BulkActionBar';

interface WebhookQuotaEvent {
  timestamp: string;
  event: string;
  outcome: 'delivered' | 'failed' | 'rate_limited' | 'quota_exceeded';
  httpStatus: number;
  latencyMs: number;
  reason?: string;
}

interface WebhookQuotaSnapshot {
  webhookId: string;
  name: string;
  active: boolean;
  rateLimitMaxPerMinute: number;
  burstLimit: number;
  dailyQuotaLimit: number;
  usagePerMinute: number;
  usageBurst10s: number;
  dailyCount: number;
  dailyDateKey: string;
  dailyRemaining: number;
  dailyPercentUsed: number;
  blockedRateLimitCount: number;
  blockedQuotaCount: number;
  totalBlockedCount: number;
  totalDeliveredCount: number;
  totalFailedCount: number;
  lastDispatchedAt: string | null;
  lastStatus: string;
  lastHttpStatus: number | null;
  recentEvents: WebhookQuotaEvent[];
}

interface QuotaSummary {
  totalDailyCount: number;
  totalDailyQuota: number;
  totalMinuteRate: number;
  totalBlockedCount: number;
  totalDeliveredCount: number;
}

interface WebhookConfigModalProps {
  ownerId: string;
  webhooks: WebhookConfig[];
  canEdit?: boolean;
  onSave: (payload: {
    id?: string;
    name: string;
    url: string;
    event: 'survey.completed' | 'response.received';
    active: boolean;
    rateLimitMaxPerMinute: number;
    burstLimit: number;
    dailyQuotaLimit: number;
  }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onBatchUpdate?: (
    ids: string[],
    patch: {
      active?: boolean;
      rateLimitMaxPerMinute?: number;
      burstLimit?: number;
      dailyQuotaLimit?: number;
    }
  ) => Promise<void>;
  onBatchDelete?: (ids: string[]) => Promise<void>;
  onClose: () => void;
}

const RATE_PRESETS = [
  {
    id: 'conservative',
    label: 'Conservative',
    rateLimitMaxPerMinute: 10,
    burstLimit: 3,
    dailyQuotaLimit: 150,
  },
  {
    id: 'standard',
    label: 'Standard',
    rateLimitMaxPerMinute: 30,
    burstLimit: 10,
    dailyQuotaLimit: 500,
  },
  {
    id: 'high',
    label: 'High Volume',
    rateLimitMaxPerMinute: 120,
    burstLimit: 30,
    dailyQuotaLimit: 5000,
  },
] as const;

export function WebhookConfigModal({
  ownerId,
  webhooks,
  canEdit = true,
  onSave,
  onDelete,
  onBatchUpdate,
  onBatchDelete,
  onClose,
}: WebhookConfigModalProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [event, setEvent] = useState<'survey.completed' | 'response.received'>('survey.completed');
  const [active, setActive] = useState(true);
  const [rateLimitMaxPerMinute, setRateLimitMaxPerMinute] = useState(30);
  const [burstLimit, setBurstLimit] = useState(10);
  const [dailyQuotaLimit, setDailyQuotaLimit] = useState(500);

  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [resettingId, setResettingId] = useState<string | null>(null);
  const [refreshingQuotas, setRefreshingQuotas] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ ok: boolean; throttled?: boolean; text: string } | null>(
    null
  );

  // Multi-select bulk actions state
  const [selectedWebhookIds, setSelectedWebhookIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(false);

  useEffect(() => {
    const valid = new Set(webhooks.map((w) => w.id));
    setSelectedWebhookIds((prev) => {
      const next = new Set(Array.from(prev).filter((id) => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [webhooks]);

  const [quotaMap, setQuotaMap] = useState<Record<string, WebhookQuotaSnapshot>>({});
  const [summary, setSummary] = useState<QuotaSummary>({
    totalDailyCount: 0,
    totalDailyQuota: 0,
    totalMinuteRate: 0,
    totalBlockedCount: 0,
    totalDeliveredCount: 0,
  });
  const [expandedLogs, setExpandedLogs] = useState<Record<string, boolean>>({});

  // Live Test Dispatch Drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerWebhookId, setDrawerWebhookId] = useState<string>('');
  const [drawerScenario, setDrawerScenario] = useState<'complete' | 'terminate' | 'quotafull' | 'spectrum2'>('complete');
  const [drawerPayloadText, setDrawerPayloadText] = useState<string>(() =>
    JSON.stringify(
      {
        event: 'survey.completed',
        surveyId: 'srv_consumer_wave_1',
        surveyTitle: 'US Consumer Sentiment Tracker',
        responseId: 'rsp_sim_9042',
        completionOutcome: 'complete',
        durationSeconds: 184,
        routerParams: {
          pid: 'CNT-8421',
          psid: 'panelist_9042_us',
          mid: 'US',
          sid: 'S04',
        },
      },
      null,
      2
    )
  );
  const [drawerDispatching, setDrawerDispatching] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [drawerResponse, setDrawerResponse] = useState<{
    delivered: boolean;
    throttled?: boolean;
    httpStatus: number;
    latencyMs: number;
    responseHeaders?: Record<string, string>;
    responseBody?: string;
    sentPayload?: Record<string, unknown>;
    error?: string;
    retryAfterSeconds?: number;
    dispatchedAt: string;
  } | null>(null);

  const selectedDrawerWebhook =
    webhooks.find((w) => w.id === drawerWebhookId) || webhooks[0] || null;

  const applyDrawerScenario = (
    scenario: 'complete' | 'terminate' | 'quotafull' | 'spectrum2',
    wh?: WebhookConfig | null
  ) => {
    setDrawerScenario(scenario);
    const targetEvent = wh?.event || 'survey.completed';
    const base: Record<string, unknown> =
      scenario === 'spectrum2'
        ? {
            event: targetEvent,
            surveyId: 'srv_spec2_health_02',
            surveyTitle: 'PureSpectrum Health Study',
            responseId: `rsp_spec_${Math.floor(1000 + Math.random() * 9000)}`,
            completionOutcome: 'complete',
            durationSeconds: 215,
            routerParams: {
              RISN: '26900001',
              transaction_id: '323633826708',
              K2: 'k2_sig_9102',
              pid: 'SPEC-510',
              psid: 'sp_user_441',
            },
          }
        : {
            event: targetEvent,
            surveyId: 'srv_consumer_wave_1',
            surveyTitle: 'US Consumer Sentiment Tracker',
            responseId: `rsp_sim_${Math.floor(1000 + Math.random() * 9000)}`,
            completionOutcome: scenario,
            durationSeconds: scenario === 'complete' ? 184 : scenario === 'terminate' ? 42 : 19,
            routerParams: {
              pid: 'CNT-8421',
              psid: `panelist_${Math.floor(1000 + Math.random() * 9000)}_us`,
              mid: 'US',
              sid: 'S04',
            },
          };
    setDrawerPayloadText(JSON.stringify(base, null, 2));
    setDrawerError(null);
  };

  const openTestDrawerFor = (wh?: WebhookConfig) => {
    const target = wh || webhooks[0] || null;
    if (target) {
      setDrawerWebhookId(target.id);
    }
    setDrawerOpen(true);
    setDrawerError(null);
  };

  const handleDrawerDispatch = async () => {
    if (!selectedDrawerWebhook) {
      setDrawerError('Create or select a webhook endpoint first.');
      return;
    }
    let parsedPayload: Record<string, unknown>;
    try {
      const candidate = JSON.parse(drawerPayloadText);
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
        setDrawerError('Payload must be a valid JSON object.');
        return;
      }
      parsedPayload = candidate as Record<string, unknown>;
    } catch (err) {
      setDrawerError(err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON payload.');
      return;
    }

    setDrawerDispatching(true);
    setDrawerError(null);
    try {
      const resp = await fetch('/api/webhooks/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ownerId,
          webhookId: selectedDrawerWebhook.id,
          url: selectedDrawerWebhook.url,
          name: selectedDrawerWebhook.name,
          event:
            typeof parsedPayload.event === 'string'
              ? parsedPayload.event
              : selectedDrawerWebhook.event,
          rateLimitMaxPerMinute: selectedDrawerWebhook.rateLimitMaxPerMinute ?? 30,
          burstLimit: selectedDrawerWebhook.burstLimit ?? 10,
          dailyQuotaLimit: selectedDrawerWebhook.dailyQuotaLimit ?? 500,
          customPayload: parsedPayload,
        }),
      });
      const data = await resp.json();
      if (data.quota) {
        setQuotaMap((prev) => ({
          ...prev,
          [selectedDrawerWebhook.id]: data.quota as WebhookQuotaSnapshot,
        }));
      } else {
        void fetchQuotas(true);
      }

      setDrawerResponse({
        delivered: Boolean(data.delivered),
        throttled: Boolean(resp.status === 429 || data.throttled),
        httpStatus: Number(data.httpStatus ?? resp.status ?? 0),
        latencyMs: Number(data.latencyMs ?? 0),
        responseHeaders: data.responseHeaders,
        responseBody: data.responseBody ?? data.responseSnippet,
        sentPayload: data.sentPayload ?? parsedPayload,
        error: data.error,
        retryAfterSeconds: data.retryAfterSeconds,
        dispatchedAt: new Date().toISOString(),
      });
    } catch (err) {
      setDrawerError(err instanceof Error ? err.message : 'Test dispatch failed.');
    } finally {
      setDrawerDispatching(false);
    }
  };

  const fetchQuotas = useCallback(
    async (silent = false) => {
      if (!ownerId) return;
      if (!silent) setRefreshingQuotas(true);
      try {
        const resp = await fetch(
          `/api/webhooks/quotas?ownerId=${encodeURIComponent(ownerId)}`
        );
        if (!resp.ok) return;
        const data = await resp.json();
        if (Array.isArray(data.quotas)) {
          const nextMap: Record<string, WebhookQuotaSnapshot> = {};
          for (const q of data.quotas as WebhookQuotaSnapshot[]) {
            nextMap[q.webhookId] = q;
          }
          setQuotaMap(nextMap);
        }
        if (data.summary) {
          setSummary(data.summary as QuotaSummary);
        }
      } catch {
        // Ignore transient polling failures
      } finally {
        if (!silent) setRefreshingQuotas(false);
      }
    },
    [ownerId]
  );

  useEffect(() => {
    void fetchQuotas(true);
    const timer = setInterval(() => {
      void fetchQuotas(true);
    }, 5000);
    return () => clearInterval(timer);
  }, [fetchQuotas, webhooks.length]);

  const handleOpenCreate = () => {
    setEditingId(null);
    setName('');
    setUrl('');
    setEvent('survey.completed');
    setActive(true);
    setRateLimitMaxPerMinute(30);
    setBurstLimit(10);
    setDailyQuotaLimit(500);
    setSaveError(null);
  };

  const handleOpenEdit = (wh: WebhookConfig) => {
    setEditingId(wh.id);
    setName(wh.name);
    setUrl(wh.url);
    setEvent(wh.event);
    setActive(wh.active);
    setRateLimitMaxPerMinute(wh.rateLimitMaxPerMinute ?? 30);
    setBurstLimit(wh.burstLimit ?? 10);
    setDailyQuotaLimit(wh.dailyQuotaLimit ?? 500);
    setSaveError(null);
  };

  const applyPreset = (preset: (typeof RATE_PRESETS)[number]) => {
    setRateLimitMaxPerMinute(preset.rateLimitMaxPerMinute);
    setBurstLimit(preset.burstLimit);
    setDailyQuotaLimit(preset.dailyQuotaLimit);
  };

  const clampNum = (val: number, min: number, max: number) =>
    Math.min(max, Math.max(min, Math.round(Number.isFinite(val) ? val : min)));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setSaveError(null);
    if (!name.trim() || !url.trim()) {
      setSaveError('Endpoint name and valid HTTP(S) URL are required.');
      return;
    }

    const safeRate = clampNum(
      rateLimitMaxPerMinute,
      SCHEMA_LIMITS.WEBHOOK_RATE_MIN,
      SCHEMA_LIMITS.WEBHOOK_RATE_MAX
    );
    const safeBurst = clampNum(
      burstLimit,
      SCHEMA_LIMITS.WEBHOOK_BURST_MIN,
      SCHEMA_LIMITS.WEBHOOK_BURST_MAX
    );
    const safeQuota = clampNum(
      dailyQuotaLimit,
      SCHEMA_LIMITS.WEBHOOK_DAILY_QUOTA_MIN,
      SCHEMA_LIMITS.WEBHOOK_DAILY_QUOTA_MAX
    );

    if (safeBurst > safeRate) {
      setSaveError('10-second burst limit cannot exceed the per-minute rate limit.');
      return;
    }

    setSaving(true);
    try {
      await onSave({
        id: editingId || undefined,
        name,
        url,
        event,
        active,
        rateLimitMaxPerMinute: safeRate,
        burstLimit: safeBurst,
        dailyQuotaLimit: safeQuota,
      });
      handleOpenCreate();
      setTimeout(() => {
        void fetchQuotas(true);
      }, 300);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to save webhook.');
    } finally {
      setSaving(false);
    }
  };

  const handleTestWebhook = async (wh: WebhookConfig) => {
    setTestingId(wh.id);
    setTestResult({ ok: true, text: `Dispatching live test POST to ${wh.name}...` });
    try {
      const resp = await fetch('/api/webhooks/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ownerId,
          webhookId: wh.id,
          url: wh.url,
          name: wh.name,
          event: wh.event,
          rateLimitMaxPerMinute: wh.rateLimitMaxPerMinute ?? 30,
          burstLimit: wh.burstLimit ?? 10,
          dailyQuotaLimit: wh.dailyQuotaLimit ?? 500,
        }),
      });
      const data = await resp.json();
      if (data.quota) {
        setQuotaMap((prev) => ({
          ...prev,
          [wh.id]: data.quota as WebhookQuotaSnapshot,
        }));
      } else {
        void fetchQuotas(true);
      }

      if (resp.status === 429 || data.throttled) {
        setTestResult({
          ok: false,
          throttled: true,
          text: `HTTP 429 Throttled for ${wh.name}: ${data.error || 'Rate limit or daily quota reached.'}${
            data.retryAfterSeconds ? ` Retry in ~${data.retryAfterSeconds}s.` : ''
          }`,
        });
      } else if (data.delivered) {
        setTestResult({
          ok: true,
          text: `Delivered to ${wh.name}: HTTP ${data.httpStatus} (${data.latencyMs}ms)`,
        });
      } else {
        setTestResult({
          ok: false,
          text: `Delivery failed for ${wh.name}: ${data.error || `HTTP ${data.httpStatus}`}`,
        });
      }
    } catch (err) {
      setTestResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Webhook test request failed.',
      });
    } finally {
      setTestingId(null);
    }
  };

  const handleResetQuota = async (webhookId?: string) => {
    if (!ownerId) return;
    setResettingId(webhookId || '__all__');
    try {
      const resp = await fetch('/api/webhooks/quotas/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(webhookId ? { ownerId, webhookId } : { ownerId }),
      });
      if (resp.ok) {
        await fetchQuotas(false);
        setTestResult({
          ok: true,
          text: webhookId
            ? 'Rate window and daily quota counters reset for endpoint.'
            : 'All webhook rate and daily quota counters reset.',
        });
      }
    } catch {
      // ignore
    } finally {
      setResettingId(null);
    }
  };

  const getQuotaBarTone = (pct: number) => {
    if (pct >= 90) return 'bg-red-600';
    if (pct >= 70) return 'bg-amber-500';
    return 'bg-emerald-600';
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
      <div
        className={`bg-white border border-slate-200 rounded-xl w-full max-h-[92vh] overflow-hidden flex flex-col lg:flex-row transition-all ${
          drawerOpen ? 'max-w-6xl' : 'max-w-3xl'
        }`}
      >
        <div className="flex-1 min-w-0 overflow-y-auto p-6 space-y-6">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4 gap-3">
          <div className="flex items-center gap-2.5">
            <Bell className="w-5 h-5 text-slate-800" />
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Webhooks, Rate Limiting & Quota Monitor
              </h2>
              <p className="text-xs text-slate-500">
                Server-enforced sliding-window throttling, burst caps, and UTC daily request quotas
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => (drawerOpen ? setDrawerOpen(false) : openTestDrawerFor())}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border whitespace-nowrap cursor-pointer ${
                drawerOpen
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-emerald-50 text-emerald-900 border-emerald-200 hover:bg-emerald-100'
              }`}
            >
              <Terminal className="w-3.5 h-3.5" />
              <span>{drawerOpen ? 'Close Test Drawer' : 'Test Dispatch Drawer'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
              aria-label="Close webhooks modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Workspace Quota Summary Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
              <span>Requests Today (UTC)</span>
              <Activity className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <div className="text-lg font-bold text-slate-900 tabular-nums">
              {summary.totalDailyCount}
              <span className="text-xs font-normal text-slate-500">
                {' '}
                / {summary.totalDailyQuota || webhooks.reduce((s, w) => s + (w.dailyQuotaLimit ?? 500), 0)}
              </span>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
              <span>Current 1-Min Traffic</span>
              <Activity className="w-3.5 h-3.5 text-emerald-600" />
            </div>
            <div className="text-lg font-bold text-slate-900 tabular-nums">
              {summary.totalMinuteRate}
              <span className="text-xs font-normal text-slate-500"> req/min</span>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
              <span>Throttled / Blocked</span>
              <ShieldAlert
                className={`w-3.5 h-3.5 ${
                  summary.totalBlockedCount > 0 ? 'text-amber-600' : 'text-slate-400'
                }`}
              />
            </div>
            <div className="text-lg font-bold text-slate-900 tabular-nums">
              {summary.totalBlockedCount}
              <span className="text-xs font-normal text-slate-500">
                {' '}
                ({summary.totalDeliveredCount} ok)
              </span>
            </div>
          </div>
        </div>

        {testResult && (
          <div
            role="status"
            className={`text-xs rounded-lg px-3.5 py-2.5 font-mono border ${
              testResult.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : testResult.throttled
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            {testResult.text}
          </div>
        )}

        {/* Existing Webhooks List */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              {canEdit && webhooks.length > 0 && (
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={
                      webhooks.length > 0 &&
                      webhooks.every((w) => selectedWebhookIds.has(w.id))
                    }
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedWebhookIds(new Set(webhooks.map((w) => w.id)));
                      } else {
                        setSelectedWebhookIds(new Set());
                      }
                      setBulkDeleteConfirm(false);
                    }}
                    className="rounded border-slate-300 text-slate-900 cursor-pointer"
                    aria-label="Select all webhooks"
                  />
                  <span>Select All</span>
                </label>
              )}
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Configured Endpoints ({webhooks.length})
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void fetchQuotas(false)}
                disabled={refreshingQuotas}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingQuotas ? 'animate-spin' : ''}`} />
                <span>Refresh Quotas</span>
              </button>
              {canEdit && webhooks.length > 0 && (
                <button
                  type="button"
                  disabled={resettingId === '__all__'}
                  onClick={() => void handleResetQuota()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset All Counters</span>
                </button>
              )}
              {canEdit && (
                <button
                  type="button"
                  onClick={handleOpenCreate}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Webhook</span>
                </button>
              )}
            </div>
          </div>

          {webhooks.length === 0 ? (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-6 text-center text-xs text-slate-500">
              No webhook endpoints configured yet. Add one below to set rate limits and daily request quotas.
            </div>
          ) : (
            <div className="space-y-3">
              {webhooks.map((wh) => {
                const quota = quotaMap[wh.id];
                const rateRule = wh.rateLimitMaxPerMinute ?? 30;
                const burstRule = wh.burstLimit ?? 10;
                const dailyRule = wh.dailyQuotaLimit ?? 500;
                const usageMin = quota?.usagePerMinute ?? 0;
                const usageBurst = quota?.usageBurst10s ?? 0;
                const dailyCount = quota?.dailyCount ?? 0;
                const dailyPct = quota?.dailyPercentUsed ?? Math.min(100, Math.round((dailyCount / dailyRule) * 100));
                const blockedCount = quota?.totalBlockedCount ?? 0;
                const deliveredCount = quota?.totalDeliveredCount ?? 0;
                const recentEvents = quota?.recentEvents ?? [];
                const showLog = Boolean(expandedLogs[wh.id]);
                const isSelected = selectedWebhookIds.has(wh.id);

                return (
                  <div
                    key={wh.id}
                    className={`border rounded-lg p-4 space-y-3 transition-colors ${
                      isSelected
                        ? 'bg-white border-slate-900 ring-1 ring-slate-900/10'
                        : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          {canEdit && (
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={(e) => {
                                setSelectedWebhookIds((prev) => {
                                  const next = new Set(prev);
                                  if (e.target.checked) next.add(wh.id);
                                  else next.delete(wh.id);
                                  return next;
                                });
                                setBulkDeleteConfirm(false);
                              }}
                              aria-label={`Select ${wh.name}`}
                              className="rounded border-slate-300 text-slate-900 cursor-pointer"
                            />
                          )}
                          <span className="font-semibold text-slate-900 text-sm">{wh.name}</span>
                          <span className="text-slate-300">·</span>
                          <span
                            className={`font-semibold ${
                              wh.active ? 'text-emerald-700' : 'text-slate-500'
                            }`}
                          >
                            {wh.active ? 'Active' : 'Paused'}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="font-mono text-[11px] text-slate-600">{wh.event}</span>
                        </div>
                        <p className="font-mono text-xs text-slate-600 truncate">{wh.url}</p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          Rule: <span className="font-semibold text-slate-700">{rateRule} req/min</span> ·{' '}
                          <span className="font-semibold text-slate-700">{burstRule} / 10s burst</span> ·{' '}
                          <span className="font-semibold text-slate-700">{dailyRule.toLocaleString()} / day</span>
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openTestDrawerFor(wh)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 whitespace-nowrap cursor-pointer"
                        >
                          <Play className="w-3 h-3" />
                          <span>Payload Drawer</span>
                        </button>
                        <button
                          type="button"
                          disabled={testingId === wh.id}
                          onClick={() => void handleTestWebhook(wh)}
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          {testingId === wh.id ? 'Testing...' : 'Quick Ping'}
                        </button>
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              disabled={resettingId === wh.id}
                              onClick={() => void handleResetQuota(wh.id)}
                              title="Reset rate & daily counters"
                              className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                            >
                              Reset
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(wh)}
                              className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void onDelete(wh.id)}
                              className="p-1.5 text-slate-400 hover:text-red-600 rounded-md cursor-pointer"
                              aria-label={`Delete ${wh.name}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Live Quota & Rate Window Telemetry */}
                    <div className="bg-white border border-slate-200 rounded-md p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-3 tabular-nums">
                          <span className="text-slate-600">
                            Daily Quota:{' '}
                            <strong className="text-slate-900">
                              {dailyCount} / {dailyRule}
                            </strong>{' '}
                            <span className="text-slate-500">({dailyPct}%)</span>
                          </span>
                          <span className="text-slate-300">|</span>
                          <span className="text-slate-600">
                            1-Min Rate:{' '}
                            <strong
                              className={
                                usageMin >= rateRule ? 'text-red-600' : 'text-slate-900'
                              }
                            >
                              {usageMin} / {rateRule}
                            </strong>
                          </span>
                          <span className="text-slate-300">|</span>
                          <span className="text-slate-600">
                            10s Burst:{' '}
                            <strong
                              className={
                                usageBurst >= burstRule ? 'text-amber-600' : 'text-slate-900'
                              }
                            >
                              {usageBurst} / {burstRule}
                            </strong>
                          </span>
                        </div>

                        <div className="flex items-center gap-3 text-[11px] tabular-nums">
                          <span className="text-emerald-700 font-medium">{deliveredCount} sent</span>
                          <span
                            className={`font-medium ${
                              blockedCount > 0 ? 'text-amber-700' : 'text-slate-500'
                            }`}
                          >
                            {blockedCount} throttled
                          </span>
                        </div>
                      </div>

                      <div className="w-full h-2 bg-slate-100 rounded-sm overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 ${getQuotaBarTone(dailyPct)}`}
                          style={{ width: `${Math.min(100, Math.max(dailyCount > 0 ? 2 : 0, dailyPct))}%` }}
                        />
                      </div>

                      {recentEvents.length > 0 && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedLogs((prev) => ({ ...prev, [wh.id]: !prev[wh.id] }))
                            }
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            {showLog ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                            <span>Recent Dispatch & Throttle Log ({recentEvents.length})</span>
                          </button>

                          {showLog && (
                            <div className="mt-2 border-t border-slate-100 pt-2 space-y-1 max-h-36 overflow-y-auto">
                              {recentEvents.map((ev, idx) => (
                                <div
                                  key={`${ev.timestamp}-${idx}`}
                                  className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono py-0.5 border-b border-slate-50 last:border-0"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span
                                      className={`font-semibold ${
                                        ev.outcome === 'delivered'
                                          ? 'text-emerald-700'
                                          : ev.outcome === 'rate_limited' || ev.outcome === 'quota_exceeded'
                                          ? 'text-amber-700'
                                          : 'text-red-700'
                                      }`}
                                    >
                                      [{ev.outcome.toUpperCase()}]
                                    </span>
                                    <span className="text-slate-600">HTTP {ev.httpStatus}</span>
                                    {ev.reason && (
                                      <span className="text-slate-500 truncate max-w-xs">
                                        {ev.reason}
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-slate-400 tabular-nums shrink-0">
                                    {ev.latencyMs > 0 ? `${ev.latencyMs}ms · ` : ''}
                                    {new Date(ev.timestamp).toLocaleTimeString()}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {canEdit && selectedWebhookIds.size > 0 && (
                <BulkActionBar
                  selectedCount={selectedWebhookIds.size}
                  entityLabel="webhook(s)"
                  variant="light"
                  onClearSelection={() => {
                    setSelectedWebhookIds(new Set());
                    setBulkDeleteConfirm(false);
                  }}
                >
                  {onBatchUpdate && (
                    <>
                      <button
                        type="button"
                        disabled={bulkBusy}
                        onClick={async () => {
                          setBulkBusy(true);
                          try {
                            await onBatchUpdate(Array.from(selectedWebhookIds), { active: true });
                            setSelectedWebhookIds(new Set());
                          } finally {
                            setBulkBusy(false);
                          }
                        }}
                        className="px-2.5 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Enable Selected
                      </button>
                      <button
                        type="button"
                        disabled={bulkBusy}
                        onClick={async () => {
                          setBulkBusy(true);
                          try {
                            await onBatchUpdate(Array.from(selectedWebhookIds), { active: false });
                            setSelectedWebhookIds(new Set());
                          } finally {
                            setBulkBusy(false);
                          }
                        }}
                        className="px-2.5 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Pause Selected
                      </button>
                      {RATE_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          disabled={bulkBusy}
                          onClick={async () => {
                            setBulkBusy(true);
                            try {
                              await onBatchUpdate(Array.from(selectedWebhookIds), {
                                rateLimitMaxPerMinute: preset.rateLimitMaxPerMinute,
                                burstLimit: preset.burstLimit,
                                dailyQuotaLimit: preset.dailyQuotaLimit,
                              });
                              setSelectedWebhookIds(new Set());
                            } finally {
                              setBulkBusy(false);
                            }
                          }}
                          className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {preset.label} Rate
                        </button>
                      ))}
                    </>
                  )}
                  {onBatchDelete && (
                    bulkDeleteConfirm ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={bulkBusy}
                          onClick={async () => {
                            setBulkBusy(true);
                            try {
                              await onBatchDelete(Array.from(selectedWebhookIds));
                              setSelectedWebhookIds(new Set());
                              setBulkDeleteConfirm(false);
                            } finally {
                              setBulkBusy(false);
                            }
                          }}
                          className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {bulkBusy ? 'Deleting...' : `Confirm Delete (${selectedWebhookIds.size})`}
                        </button>
                        <button
                          type="button"
                          onClick={() => setBulkDeleteConfirm(false)}
                          className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setBulkDeleteConfirm(true)}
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
        </div>

        {/* Create/Edit Form */}
        {canEdit && (
          <form onSubmit={handleSubmit} className="border-t border-slate-200 pt-5 space-y-4">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              {editingId ? 'Edit Webhook & Rate Limit Rules' : 'Add New Webhook Endpoint'}
            </h3>

            {saveError && (
              <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg px-3.5 py-2">
                {saveError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Endpoint Name *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Slack Channel #research-alerts"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Trigger Event
                </label>
                <select
                  value={event}
                  onChange={(e) => setEvent(e.target.value as 'survey.completed' | 'response.received')}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="survey.completed">survey.completed</option>
                  <option value="response.received">response.received</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Webhook / Slack URL *
              </label>
              <input
                type="url"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://hooks.slack.com/services/..."
                className="w-full px-3 py-2 font-mono text-xs border border-slate-200 rounded-lg"
              />
            </div>

            {/* Rate Limiting & Quota Rule Configuration */}
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold text-slate-900">
                    Rate Limiting & Daily Quota Rules
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Excess requests are rejected with HTTP 429 before outbound dispatch.
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {RATE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md border whitespace-nowrap cursor-pointer ${
                        rateLimitMaxPerMinute === preset.rateLimitMaxPerMinute &&
                        burstLimit === preset.burstLimit &&
                        dailyQuotaLimit === preset.dailyQuotaLimit
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Max Requests / Min
                  </label>
                  <input
                    type="number"
                    min={SCHEMA_LIMITS.WEBHOOK_RATE_MIN}
                    max={SCHEMA_LIMITS.WEBHOOK_RATE_MAX}
                    value={rateLimitMaxPerMinute}
                    onChange={(e) => setRateLimitMaxPerMinute(Number(e.target.value))}
                    className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white tabular-nums"
                  />
                  <span className="text-[10px] text-slate-500">
                    Range: {SCHEMA_LIMITS.WEBHOOK_RATE_MIN}–{SCHEMA_LIMITS.WEBHOOK_RATE_MAX}
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    10-Second Burst Cap
                  </label>
                  <input
                    type="number"
                    min={SCHEMA_LIMITS.WEBHOOK_BURST_MIN}
                    max={SCHEMA_LIMITS.WEBHOOK_BURST_MAX}
                    value={burstLimit}
                    onChange={(e) => setBurstLimit(Number(e.target.value))}
                    className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white tabular-nums"
                  />
                  <span className="text-[10px] text-slate-500">
                    Range: {SCHEMA_LIMITS.WEBHOOK_BURST_MIN}–{SCHEMA_LIMITS.WEBHOOK_BURST_MAX}
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Daily Quota Limit (UTC)
                  </label>
                  <input
                    type="number"
                    min={SCHEMA_LIMITS.WEBHOOK_DAILY_QUOTA_MIN}
                    max={SCHEMA_LIMITS.WEBHOOK_DAILY_QUOTA_MAX}
                    value={dailyQuotaLimit}
                    onChange={(e) => setDailyQuotaLimit(Number(e.target.value))}
                    className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white tabular-nums"
                  />
                  <span className="text-[10px] text-slate-500">
                    Range: {SCHEMA_LIMITS.WEBHOOK_DAILY_QUOTA_MIN}–
                    {SCHEMA_LIMITS.WEBHOOK_DAILY_QUOTA_MAX.toLocaleString()}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="wh_active"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
              />
              <label htmlFor="wh_active" className="text-xs font-medium text-slate-700">
                Active (dispatch notifications on live survey completions)
              </label>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              {editingId && (
                <button
                  type="button"
                  onClick={handleOpenCreate}
                  className="px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancel Edit
                </button>
              )}
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Saving...' : editingId ? 'Update Webhook' : 'Save Webhook'}
              </button>
            </div>
          </form>
        )}
        </div>

        {/* Live Test Dispatch Drawer */}
        {drawerOpen && (
          <aside className="w-full lg:w-[440px] shrink-0 border-t lg:border-t-0 lg:border-l border-slate-200 bg-slate-50 overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Live Test Dispatch Drawer
                </h3>
                <p className="text-[11px] text-slate-500">
                  Send simulated completion payloads & inspect server HTTP responses
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
                aria-label="Close test dispatch drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Target Endpoint
              </label>
              {webhooks.length === 0 ? (
                <div className="text-xs text-slate-500 bg-white border border-slate-200 rounded-md p-2.5">
                  Save at least one webhook endpoint on the left to dispatch a simulated payload.
                </div>
              ) : (
                <select
                  value={selectedDrawerWebhook?.id || ''}
                  onChange={(e) => setDrawerWebhookId(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-md font-medium text-slate-900"
                >
                  {webhooks.map((wh) => (
                    <option key={wh.id} value={wh.id}>
                      {wh.name} ({wh.event})
                    </option>
                  ))}
                </select>
              )}
              {selectedDrawerWebhook && (
                <p className="font-mono text-[10px] text-slate-500 truncate mt-1">
                  POST {selectedDrawerWebhook.url}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-700">
                Simulation Scenario Preset
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { id: 'complete', label: 'Complete (Qualified)' },
                  { id: 'terminate', label: 'Screenout / Term' },
                  { id: 'quotafull', label: 'Quotafull Exit' },
                  { id: 'spectrum2', label: 'Spectrum 2 RISN' },
                ].map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() =>
                      applyDrawerScenario(
                        sc.id as 'complete' | 'terminate' | 'quotafull' | 'spectrum2',
                        selectedDrawerWebhook
                      )
                    }
                    className={`px-2.5 py-1.5 text-[11px] font-medium rounded-md border text-left whitespace-nowrap cursor-pointer ${
                      drawerScenario === sc.id
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {sc.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-700">
                  Simulated JSON Payload
                </label>
                <button
                  type="button"
                  onClick={() => applyDrawerScenario(drawerScenario, selectedDrawerWebhook)}
                  className="text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Regenerate IDs
                </button>
              </div>
              <textarea
                rows={10}
                value={drawerPayloadText}
                onChange={(e) => setDrawerPayloadText(e.target.value)}
                className="w-full px-3 py-2 font-mono text-[11px] bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-400"
              />
            </div>

            {drawerError && (
              <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-md px-3 py-2 font-mono">
                {drawerError}
              </div>
            )}

            <button
              type="button"
              disabled={drawerDispatching || !selectedDrawerWebhook}
              onClick={handleDrawerDispatch}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {drawerDispatching ? 'Dispatching via Server...' : 'Send Simulated Payload'}
              </span>
            </button>

            {drawerResponse && (
              <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2 text-xs">
                  <span className="font-semibold text-slate-900">Server Response Inspector</span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      drawerResponse.delivered
                        ? 'text-emerald-700'
                        : drawerResponse.throttled
                        ? 'text-amber-700'
                        : 'text-red-700'
                    }`}
                  >
                    HTTP {drawerResponse.httpStatus || 'ERR'} · {drawerResponse.latencyMs}ms
                  </span>
                </div>

                {drawerResponse.error && (
                  <p className="font-mono text-[11px] text-red-700">
                    {drawerResponse.error}
                    {drawerResponse.retryAfterSeconds
                      ? ` (Retry after ${drawerResponse.retryAfterSeconds}s)`
                      : ''}
                  </p>
                )}

                {drawerResponse.responseHeaders &&
                  Object.keys(drawerResponse.responseHeaders).length > 0 && (
                    <div className="space-y-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 block">
                        Response Headers
                      </span>
                      <div className="bg-slate-50 border border-slate-200 rounded p-2 max-h-28 overflow-y-auto space-y-0.5 font-mono text-[10px]">
                        {Object.entries(drawerResponse.responseHeaders).map(([k, v]) => (
                          <div key={k} className="truncate text-slate-700">
                            <span className="text-slate-500">{k}:</span> {v}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      Response Body
                    </span>
                    {drawerResponse.responseBody && (
                      <button
                        type="button"
                        onClick={() =>
                          void navigator.clipboard.writeText(drawerResponse.responseBody || '')
                        }
                        className="inline-flex items-center gap-1 text-[10px] text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </button>
                    )}
                  </div>
                  <pre className="bg-slate-900 text-slate-100 rounded p-2.5 text-[10px] font-mono max-h-40 overflow-auto whitespace-pre-wrap break-all">
                    {(() => {
                      const raw = drawerResponse.responseBody;
                      if (!raw) return '(Empty response body)';
                      try {
                        return JSON.stringify(JSON.parse(raw), null, 2);
                      } catch {
                        return raw;
                      }
                    })()}
                  </pre>
                </div>
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
