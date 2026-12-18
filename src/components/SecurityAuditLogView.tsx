import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Filter,
  Lock,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  AccessRequestDoc,
  SecurityAuditCategory,
  SecurityAuditLogDoc,
  SecurityAuditSeverity,
} from '../types/survey';
import {
  deleteSecurityAuditLog,
  subscribeAllAccessRequests,
  subscribeSecurityAuditLogs,
} from '../lib/firestoreService';
import { triggerCsvDownload } from '../lib/urlRouter';

interface SecurityAuditLogViewProps {
  isAdmin: boolean;
  onOpenTeamRoles?: () => void;
  onCopyText?: (text: string, label?: string) => void;
}

function safeCsvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  const formulaSafe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(formulaSafe)
    ? `"${formulaSafe.replace(/"/g, '""')}"`
    : formulaSafe;
}

function toIsoTimestamp(ts: unknown): string {
  if (!ts) return new Date().toISOString();
  if (typeof ts === 'string') return ts;
  if (ts instanceof Date) return ts.toISOString();
  if (
    typeof ts === 'object' &&
    ts !== null &&
    'toDate' in ts &&
    typeof (ts as { toDate: () => Date }).toDate === 'function'
  ) {
    return (ts as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

function actionBadgeStyle(action: string): string {
  if (action === 'auth.login_success' || action === 'access_request.approved' || action === 'role.assigned') {
    return 'bg-emerald-50 text-emerald-800 border-emerald-200';
  }
  if (action === 'auth.login_blocked' || action === 'access_request.rejected' || action === 'role.revoked') {
    return 'bg-rose-50 text-rose-800 border-rose-200';
  }
  if (action === 'access_request.created') {
    return 'bg-amber-50 text-amber-800 border-amber-200';
  }
  return 'bg-slate-100 text-slate-800 border-slate-200';
}

export function SecurityAuditLogView({
  isAdmin,
  onOpenTeamRoles,
  onCopyText,
}: SecurityAuditLogViewProps) {
  const [firestoreLogs, setFirestoreLogs] = useState<SecurityAuditLogDoc[]>([]);
  const [serverLogs, setServerLogs] = useState<SecurityAuditLogDoc[]>([]);
  const [accessRequests, setAccessRequests] = useState<AccessRequestDoc[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | SecurityAuditCategory>('all');
  const [severityFilter, setSeverityFilter] = useState<'all' | SecurityAuditSeverity>('all');
  const [selectedEvent, setSelectedEvent] = useState<SecurityAuditLogDoc | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const fetchServerAuditBuffer = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const resp = await fetch('/api/security/audit-logs?limit=200');
      if (!resp.ok) return;
      const data = await resp.json();
      if (Array.isArray(data?.logs)) {
        setServerLogs(data.logs);
      }
    } catch {
      // Non-blocking fallback
    }
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) {
      setFirestoreLogs([]);
      setAccessRequests([]);
      setServerLogs([]);
      return;
    }

    const unsubLogs = subscribeSecurityAuditLogs(isAdmin, (items) => {
      setFirestoreLogs(items);
    });
    const unsubRequests = subscribeAllAccessRequests(isAdmin, (items) => {
      setAccessRequests(items);
    });
    void fetchServerAuditBuffer();

    const interval = setInterval(() => {
      void fetchServerAuditBuffer();
    }, 10000);

    return () => {
      unsubLogs();
      unsubRequests();
      clearInterval(interval);
    };
  }, [isAdmin, fetchServerAuditBuffer]);

  const mergedLogs = useMemo(() => {
    const map = new Map<string, SecurityAuditLogDoc>();
    for (const item of serverLogs) {
      if (item?.id) map.set(item.id, item);
    }
    for (const item of firestoreLogs) {
      if (item?.id) map.set(item.id, item);
    }
    return Array.from(map.values()).sort(
      (a, b) =>
        new Date(toIsoTimestamp(b.timestamp)).getTime() -
        new Date(toIsoTimestamp(a.timestamp)).getTime()
    );
  }, [firestoreLogs, serverLogs]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mergedLogs.filter((log) => {
      if (categoryFilter !== 'all' && log.category !== categoryFilter) return false;
      if (severityFilter !== 'all' && log.severity !== severityFilter) return false;
      if (!q) return true;
      return (
        log.action.toLowerCase().includes(q) ||
        (log.actorEmail || '').toLowerCase().includes(q) ||
        (log.targetEmail || '').toLowerCase().includes(q) ||
        log.summary.toLowerCase().includes(q) ||
        (log.details || '').toLowerCase().includes(q)
      );
    });
  }, [mergedLogs, searchQuery, categoryFilter, severityFilter]);

  const metrics = useMemo(() => {
    const authorizedLogins = mergedLogs.filter((l) => l.action === 'auth.login_success').length;
    const blockedAttempts = mergedLogs.filter((l) => l.action === 'auth.login_blocked').length;
    const pendingRequests = accessRequests.filter((r) => r.status === 'pending').length;
    const reviewedRequests = accessRequests.filter((r) => r.status !== 'pending').length;
    return {
      totalEvents: mergedLogs.length,
      authorizedLogins,
      blockedAttempts,
      pendingRequests,
      reviewedRequests,
    };
  }, [mergedLogs, accessRequests]);

  const handleExportCsv = () => {
    if (filteredLogs.length === 0) return;
    const headers = [
      'Timestamp',
      'Action',
      'Category',
      'Severity',
      'Actor Email',
      'Target Email',
      'Assigned Role',
      'Summary',
      'Details',
      'Origin',
    ];
    const rows = filteredLogs.map((item) =>
      [
        toIsoTimestamp(item.timestamp),
        item.action,
        item.category,
        item.severity,
        item.actorEmail,
        item.targetEmail || '',
        item.assignedRole || '',
        item.summary,
        item.details || '',
        item.origin || '',
      ]
        .map(safeCsvCell)
        .join(',')
    );
    triggerCsvDownload(
      `security_audit_logs_${new Date().toISOString().slice(0, 10)}.csv`,
      `\uFEFF${[headers.map(safeCsvCell).join(','), ...rows].join('\r\n')}`
    );
  };

  if (!isAdmin) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
        <Lock className="w-8 h-8 text-slate-400 mx-auto" />
        <h2 className="font-display text-base font-bold text-slate-900">
          Administrator Clearance Required
        </h2>
        <p className="text-xs text-slate-600">
          Security audit logs and perimeter access request records are restricted to Synced Primary Admins.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900 tracking-tight">
            Security &amp; Access Audit Log
          </h1>
          <p className="text-xs text-slate-600 mt-1">
            Real-time log of authorized dashboard logins, blocked gate attempts, access requests, and team role updates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenTeamRoles && (
            <button
              type="button"
              onClick={onOpenTeamRoles}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>
                Review Access Queue
                {metrics.pendingRequests > 0 ? ` (${metrics.pendingRequests})` : ''}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={async () => {
              setRefreshing(true);
              await fetchServerAuditBuffer();
              setTimeout(() => setRefreshing(false), 400);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              Security Events
            </span>
            <Shield className="w-4 h-4 text-slate-500" />
          </div>
          <p className="text-2xl font-bold font-mono text-slate-900 tabular-nums">
            {metrics.totalEvents}
          </p>
          <p className="text-[11px] text-slate-500">Synced Firestore + Server trail</p>
        </div>

        <div className="bg-white border border-emerald-200 rounded-xl p-4 shadow-xs space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-emerald-700 uppercase tracking-wider">
              Authorized Logins
            </span>
            <UserCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold font-mono text-emerald-700 tabular-nums">
            {metrics.authorizedLogins}
          </p>
          <p className="text-[11px] text-emerald-700">Verified team &amp; admin sessions</p>
        </div>

        <div className="bg-white border border-rose-200 rounded-xl p-4 shadow-xs space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-rose-700 uppercase tracking-wider">
              Blocked Gate Attempts
            </span>
            <ShieldAlert className="w-4 h-4 text-rose-600" />
          </div>
          <p className="text-2xl font-bold font-mono text-rose-700 tabular-nums">
            {metrics.blockedAttempts}
          </p>
          <p className="text-[11px] text-rose-700">Unlisted sign-ins held at gate</p>
        </div>

        <div className="bg-white border border-amber-200 rounded-xl p-4 shadow-xs space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-amber-700 uppercase tracking-wider">
              Access Requests
            </span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-bold font-mono text-amber-700 tabular-nums">
            {metrics.pendingRequests} pending
          </p>
          <p className="text-[11px] text-slate-600 tabular-nums">
            {metrics.reviewedRequests} reviewed total
          </p>
        </div>
      </div>

      {/* Filters & Export */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
        <div className="relative flex-1 max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by email, action, or summary..."
            className="w-full pl-8 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Filter className="w-3.5 h-3.5 text-slate-400" />
          <select
            value={categoryFilter}
            onChange={(e) =>
              setCategoryFilter(e.target.value as 'all' | SecurityAuditCategory)
            }
            className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
            aria-label="Filter security logs by category"
          >
            <option value="all">All Event Types</option>
            <option value="auth">Login &amp; Auth Gate</option>
            <option value="access_request">Access Requests</option>
            <option value="permission">Role &amp; Permission Changes</option>
          </select>

          <select
            value={severityFilter}
            onChange={(e) =>
              setSeverityFilter(e.target.value as 'all' | SecurityAuditSeverity)
            }
            className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
            aria-label="Filter security logs by severity"
          >
            <option value="all">All Severities</option>
            <option value="info">Info</option>
            <option value="warning">Warning / Blocked</option>
            <option value="critical">Critical</option>
          </select>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredLogs.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Security Event Feed */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
            Chronological Security Events ({filteredLogs.length})
          </h2>
          <span className="text-[11px] font-mono text-slate-500">
            Immutable Audit Stream
          </span>
        </div>

        <div className="divide-y divide-slate-200 max-h-[560px] overflow-y-auto">
          {filteredLogs.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <ShieldCheck className="w-7 h-7 text-slate-300 mx-auto" />
              <p className="text-xs text-slate-500">
                No security or access events recorded matching your filters yet.
              </p>
            </div>
          ) : (
            filteredLogs.map((log) => {
              const isWarning = log.severity === 'warning' || log.severity === 'critical';
              return (
                <div
                  key={log.id}
                  className="p-4 hover:bg-slate-50/70 flex items-start justify-between gap-4"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedEvent(log)}
                    className="flex-1 min-w-0 flex items-start gap-3 text-left cursor-pointer"
                  >
                    <div
                      className={`p-2 rounded-lg border shrink-0 mt-0.5 ${
                        isWarning
                          ? 'bg-rose-50 border-rose-200 text-rose-700'
                          : 'bg-slate-100 border-slate-200 text-slate-700'
                      }`}
                    >
                      {isWarning ? (
                        <AlertTriangle className="w-4 h-4" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded border text-[10px] font-mono font-semibold ${actionBadgeStyle(
                            log.action
                          )}`}
                        >
                          {log.action}
                        </span>
                        {log.assignedRole && (
                          <span className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10px] font-mono">
                            role: {log.assignedRole}
                          </span>
                        )}
                        <span className="text-[11px] font-mono text-slate-500 tabular-nums ml-auto">
                          {new Date(toIsoTimestamp(log.timestamp)).toLocaleString()}
                        </span>
                      </div>

                      <p className="text-xs font-semibold text-slate-900">
                        {log.summary}
                      </p>

                      {log.details && (
                        <p className="text-[11px] text-slate-600 truncate">
                          {log.details}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 font-mono">
                        <span>Actor: {log.actorEmail || log.actorUid}</span>
                        {log.targetEmail && <span>Target: {log.targetEmail}</span>}
                      </div>
                    </div>
                  </button>

                  <div className="shrink-0">
                    {confirmDeleteId === log.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteSecurityAuditLog(log.id).catch(() => undefined);
                            setConfirmDeleteId(null);
                          }}
                          className="px-2 py-1 text-[11px] font-semibold bg-red-600 text-white rounded hover:bg-red-700 cursor-pointer"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 text-[11px] text-slate-600 hover:text-slate-900 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(log.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                        aria-label={`Delete audit entry ${log.id}`}
                        title="Delete audit entry"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Event Detail Modal */}
      {selectedEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <span
                  className={`inline-block px-2 py-0.5 rounded border text-[10px] font-mono font-semibold ${actionBadgeStyle(
                    selectedEvent.action
                  )}`}
                >
                  {selectedEvent.action}
                </span>
                <h3 className="font-display text-base font-bold text-slate-900 mt-1.5">
                  Security Event Metadata
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                className="p-1 text-slate-400 hover:text-slate-900 rounded cursor-pointer"
                aria-label="Close security event details"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <span className="text-slate-500 block text-[11px]">Summary</span>
                <p className="font-semibold text-slate-900">{selectedEvent.summary}</p>
              </div>
              {selectedEvent.details && (
                <div>
                  <span className="text-slate-500 block text-[11px]">Details</span>
                  <p className="font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                    {selectedEvent.details}
                  </p>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <span className="text-slate-500 block text-[11px]">Actor Email</span>
                  <p className="font-mono text-slate-900 break-all">
                    {selectedEvent.actorEmail || '—'}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500 block text-[11px]">Actor UID</span>
                  <p className="font-mono text-slate-900 break-all">
                    {selectedEvent.actorUid}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500 block text-[11px]">Target Email</span>
                  <p className="font-mono text-slate-900 break-all">
                    {selectedEvent.targetEmail || '—'}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500 block text-[11px]">Timestamp</span>
                  <p className="font-mono text-slate-900">
                    {new Date(toIsoTimestamp(selectedEvent.timestamp)).toLocaleString()}
                  </p>
                </div>
              </div>
              {selectedEvent.origin && (
                <div>
                  <span className="text-slate-500 block text-[11px]">Origin</span>
                  <p className="font-mono text-slate-700 break-all">{selectedEvent.origin}</p>
                </div>
              )}
              {selectedEvent.userAgent && (
                <div>
                  <span className="text-slate-500 block text-[11px]">User Agent</span>
                  <p className="font-mono text-[11px] text-slate-600 break-all">
                    {selectedEvent.userAgent}
                  </p>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
              {onCopyText && (
                <button
                  type="button"
                  onClick={() =>
                    onCopyText(JSON.stringify(selectedEvent, null, 2), 'Audit JSON')
                  }
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                >
                  Copy Event JSON
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
