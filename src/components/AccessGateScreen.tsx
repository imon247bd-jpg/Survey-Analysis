import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Lock,
  LogOut,
  Send,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  ROLE_DEFINITIONS,
  type AccessRequestDoc,
  type AssignableTeamRole,
} from '../types/survey';
import {
  submitAccessRequest,
  subscribeAccessRequest,
} from '../lib/firestoreService';

interface AccessGateScreenProps {
  user: User;
  expired?: boolean;
  accessExpiresAt?: string;
  onSignOut: () => Promise<void> | void;
}

const REQUESTABLE_ROLES: AssignableTeamRole[] = [
  'regular_user',
  'worker',
  'moderator',
  'team_admin',
];

function formatRequestTime(ts: unknown): string {
  if (!ts) return 'Just now';
  if (ts instanceof Date) return ts.toLocaleString();
  if (
    typeof ts === 'object' &&
    ts !== null &&
    'toDate' in ts &&
    typeof (ts as { toDate: () => Date }).toDate === 'function'
  ) {
    return (ts as { toDate: () => Date }).toDate().toLocaleString();
  }
  return 'Recorded';
}

export function AccessGateScreen({
  user,
  expired = false,
  accessExpiresAt,
  onSignOut,
}: AccessGateScreenProps) {
  const [existingRequest, setExistingRequest] = useState<AccessRequestDoc | null>(null);
  const [loadingRequest, setLoadingRequest] = useState(true);
  const [requestedRole, setRequestedRole] = useState<AssignableTeamRole>('worker');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [editingRejected, setEditingRejected] = useState(false);

  useEffect(() => {
    setLoadingRequest(true);
    const unsub = subscribeAccessRequest(user, (req) => {
      setExistingRequest(req);
      if (req) {
        setRequestedRole(req.requestedRole || 'worker');
        setReason(req.reason || '');
      }
      setLoadingRequest(false);
    });
    return () => unsub();
  }, [user]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      await submitAccessRequest(user, {
        requestedRole,
        reason: reason.trim() || 'Requesting authorized access to FAUL.APP workspace.',
      });
      setEditingRejected(false);
      setSuccessMsg(
        'Access request submitted. An administrator will review your account in Team & Permissions.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to submit access request. Please verify your connection and retry.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const showForm =
    !existingRequest ||
    (expired && existingRequest.status === 'approved') ||
    (existingRequest.status === 'rejected' && editingRejected);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-xl w-full mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <p className="font-display text-base font-bold text-slate-900 tracking-tight">
                FAUL.APP &amp; Studio Access Gate
              </p>
              <p className="text-[11px] text-slate-500">
                Restricted Workspace Perimeter
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void onSignOut()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
          <div className="p-6 border-b border-slate-200 bg-slate-900 text-white">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-400/30 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5 text-amber-300" />
              </div>
              <div className="space-y-1 min-w-0">
                <h1 className="font-display text-lg font-bold tracking-tight">
                  {expired ? 'Workspace Access Expired' : 'Authorization Required'}
                </h1>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Signed in as{' '}
                  <span className="font-mono text-white font-semibold">
                    {user.email}
                  </span>
                  .{' '}
                  {expired ? (
                    <>
                      Your temporary workspace pass expired{' '}
                      <span className="font-mono text-amber-200">
                        {accessExpiresAt ? accessExpiresAt.slice(0, 10) : 'recently'}
                      </span>
                      . Submit a renewal request below for an administrator to extend your FAUL.APP access.
                    </>
                  ) : (
                    <>
                      Only accounts explicitly listed in the administrator{' '}
                      <span className="text-white font-medium">User &amp; Permissions</span>{' '}
                      directory can enter the dashboard.
                    </>
                  )}
                </p>
              </div>
            </div>
          </div>

          <div className="p-6 space-y-5">
            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800"
              >
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div
                role="status"
                className="flex items-start gap-2.5 p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{successMsg}</span>
              </div>
            )}

            {loadingRequest ? (
              <div className="py-8 text-center text-xs text-slate-500">
                Checking access request status...
              </div>
            ) : existingRequest && !showForm ? (
              <div className="space-y-4">
                {existingRequest.status === 'pending' && (
                  <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                        <Clock className="w-4 h-4 text-amber-600" />
                        Request Pending Administrator Approval
                      </span>
                      <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold">
                        Pending
                      </span>
                    </div>
                    <p className="text-xs text-amber-800 leading-relaxed">
                      Your request has been logged for review. Once an administrator grants your role in Team &amp; Permissions, your workspace will unlock automatically.
                    </p>
                    <div className="pt-2 border-t border-amber-200/70 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-amber-900">
                      <div>
                        <span className="text-amber-700 block">Requested Role</span>
                        <span className="font-mono font-semibold">
                          {ROLE_DEFINITIONS[existingRequest.requestedRole]?.label ||
                            existingRequest.requestedRole}
                        </span>
                      </div>
                      <div>
                        <span className="text-amber-700 block">Last Updated</span>
                        <span className="font-mono">
                          {formatRequestTime(existingRequest.updatedAt)}
                        </span>
                      </div>
                    </div>
                    {existingRequest.reason && (
                      <div className="text-[11px] bg-white/80 border border-amber-200/80 rounded-lg p-2.5 text-slate-700">
                        <span className="font-semibold text-slate-900">Note sent:</span>{' '}
                        {existingRequest.reason}
                      </div>
                    )}
                  </div>
                )}

                {existingRequest.status === 'approved' && (
                  <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-900">
                      <ShieldCheck className="w-4 h-4 text-emerald-600" />
                      <span>Access Approved — Synchronizing Workspace...</span>
                    </div>
                    <p className="text-xs text-emerald-800">
                      Your request was approved by {existingRequest.reviewerEmail || 'Administrator'}. If the dashboard does not appear automatically within a moment, sign out and sign back in.
                    </p>
                  </div>
                )}

                {existingRequest.status === 'rejected' && (
                  <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-rose-900">
                        Previous Access Request Declined
                      </span>
                      <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-rose-100 text-rose-900 font-semibold">
                        Rejected
                      </span>
                    </div>
                    {existingRequest.reviewerNote && (
                      <p className="text-xs text-rose-800 bg-white/80 border border-rose-200 rounded-lg p-2.5">
                        <span className="font-semibold">Reviewer note:</span>{' '}
                        {existingRequest.reviewerNote}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => setEditingRejected(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Submit Updated Request</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Request Dashboard Access
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Send an access request directly to workspace administrators. Authorized non-admin members receive dedicated access to the FAUL.APP console.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="requested-role-select"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Requested Workspace Role
                  </label>
                  <select
                    id="requested-role-select"
                    value={requestedRole}
                    onChange={(e) =>
                      setRequestedRole(e.target.value as AssignableTeamRole)
                    }
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
                  >
                    {REQUESTABLE_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_DEFINITIONS[r].label} — {ROLE_DEFINITIONS[r].summary}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="access-request-reason"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Reason / Team Context *
                  </label>
                  <textarea
                    id="access-request-reason"
                    required
                    rows={3}
                    maxLength={400}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Briefly explain your team or project need (e.g., Fieldwork QA team, Router link testing)..."
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
                  />
                  <p className="text-[11px] text-slate-400 mt-1 text-right tabular-nums">
                    {reason.length} / 400
                  </p>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  {editingRejected && (
                    <button
                      type="button"
                      onClick={() => setEditingRejected(false)}
                      className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {submitting ? 'Submitting Request...' : 'Submit Access Request'}
                    </span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
