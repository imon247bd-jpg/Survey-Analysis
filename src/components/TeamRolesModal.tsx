import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Plus,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  ROLE_DEFINITIONS,
  type AccessRequestDoc,
  type AssignableTeamRole,
  type RouterAccessMode,
  type TeamInviteDoc,
  type UserRole,
} from '../types/survey';
import { BAUL_ROUTER_MODULES } from '../data/baulRoutersData';
import { isInviteExpired, MAX_ALLOWED_ROUTERS } from '../lib/accessPolicy';
import {
  deleteAccessRequest,
  deleteTeamInvite,
  isAdminEmail,
  listTeamInvites,
  logSecurityEvent,
  PRIMARY_ADMIN_EMAIL,
  reviewAccessRequest,
  subscribeAllAccessRequests,
  SYNCED_ADMIN_EMAILS,
  upsertTeamInvite,
} from '../lib/firestoreService';
import { formatDateShort } from '../lib/urlRouter';

const ASSIGNABLE_ROUTERS = BAUL_ROUTER_MODULES.filter((r) => r.id !== 'baul_inicio');

function toEndOfDayIso(dateStr: string): string {
  const clean = dateStr.trim();
  if (!clean) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    return `${clean}T23:59:59.999Z`;
  }
  const parsed = Date.parse(clean);
  return Number.isNaN(parsed) ? '' : new Date(parsed).toISOString();
}

function toDateInputValue(iso?: string): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

interface TeamRolesModalProps {
  currentUser: { uid: string; email?: string | null; displayName?: string | null };
  currentRole: UserRole;
  onClose: () => void;
  onRoleUpdated: () => void;
}

const ALL_ROLES: AssignableTeamRole[] = ['team_admin', 'moderator', 'worker', 'regular_user'];

const CAPABILITY_ROWS: {
  key: keyof (typeof ROLE_DEFINITIONS)['admin'];
  label: string;
}[] = [
  { key: 'canManageSurveys', label: 'Create & publish surveys' },
  { key: 'canManageDataSources', label: 'Configure data source routers' },
  { key: 'canRunE2ETests', label: 'Run live HTTP probes & E2E jumper tests' },
  { key: 'canExportAnalytics', label: 'AI sentiment, cross-tabs & CSV export' },
  { key: 'canManageWebhooks', label: 'Manage & fire Slack/JSON webhooks' },
  { key: 'canManageRoles', label: 'Manage workspace users & roles' },
  { key: 'canViewUpstreamTelemetry', label: 'Upstream bridge telemetry (Admin only)' },
];

export function TeamRolesModal({
  currentUser,
  currentRole,
  onClose,
  onRoleUpdated,
}: TeamRolesModalProps) {
  const isAdmin =
    isAdminEmail(currentUser.email) ||
    currentRole === 'admin';

  const [invites, setInvites] = useState<TeamInviteDoc[]>([]);
  const [accessRequests, setAccessRequests] = useState<AccessRequestDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');

  const [targetEmail, setTargetEmail] = useState('');
  const [selectedRole, setSelectedRole] = useState<AssignableTeamRole>('team_admin');
  const [notes, setNotes] = useState('');
  const [routerAccessMode, setRouterAccessMode] = useState<RouterAccessMode>('all');
  const [allowedRouterIds, setAllowedRouterIds] = useState<string[]>([]);
  const [accessExpiresDate, setAccessExpiresDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [editingScopeInviteId, setEditingScopeInviteId] = useState<string | null>(null);
  const [editScopeMode, setEditScopeMode] = useState<RouterAccessMode>('all');
  const [editScopeRouters, setEditScopeRouters] = useState<string[]>([]);
  const [editScopeExpiresDate, setEditScopeExpiresDate] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [activeSection, setActiveSection] = useState<'directory' | 'requests' | 'matrix'>('directory');

  const [requestRoleOverrides, setRequestRoleOverrides] = useState<Record<string, AssignableTeamRole>>({});
  const [requestRouterModes, setRequestRouterModes] = useState<Record<string, RouterAccessMode>>({});
  const [requestAllowedRouters, setRequestAllowedRouters] = useState<Record<string, string[]>>({});
  const [requestNotes, setRequestNotes] = useState<Record<string, string>>({});
  const [processingRequestId, setProcessingRequestId] = useState<string | null>(null);

  const loadInvites = useCallback(async () => {
    setLoading(true);
    try {
      const docs = await listTeamInvites();
      setInvites(docs);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load persisted team permissions.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInvites();
  }, [loadInvites]);

  useEffect(() => {
    if (!isAdmin) {
      setAccessRequests([]);
      return;
    }
    const unsub = subscribeAllAccessRequests(isAdmin, (items) => {
      setAccessRequests(items);
    });
    return () => unsub();
  }, [isAdmin]);

  const pendingRequestsCount = useMemo(
    () => accessRequests.filter((r) => r.status === 'pending').length,
    [accessRequests]
  );

  const filteredInvites = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return invites.filter((inv) => {
      if (roleFilter !== 'all' && inv.role !== roleFilter) return false;
      if (!q) return true;
      return (
        inv.email.toLowerCase().includes(q) ||
        inv.role.toLowerCase().includes(q) ||
        (inv.notes || '').toLowerCase().includes(q)
      );
    });
  }, [invites, searchQuery, roleFilter]);

  const handleAssignRole = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = targetEmail.trim().toLowerCase();
    if (!cleaned || !cleaned.includes('@')) {
      setFeedback({ type: 'error', text: 'Enter a valid teammate email address.' });
      return;
    }
    if (isAdminEmail(cleaned)) {
      setFeedback({
        type: 'error',
        text: 'Synced administrator roles are permanently bound to the owner accounts.',
      });
      return;
    }

    if (routerAccessMode === 'restricted' && allowedRouterIds.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Select at least 1 allowed router when using Restricted Router scope.',
      });
      return;
    }

    const alreadyListed = invites.some((i) => i.email.toLowerCase() === cleaned);
    setSaving(true);
    setFeedback(null);
    try {
      const expiresIso = toEndOfDayIso(accessExpiresDate);
      await upsertTeamInvite({
        email: cleaned,
        role: selectedRole,
        assignedBy: currentUser.email || PRIMARY_ADMIN_EMAIL,
        notes,
        routerAccessMode,
        allowedRouterIds,
        accessExpiresAt: expiresIso,
      });
      void logSecurityEvent(currentUser.uid, {
        action: alreadyListed ? 'role.updated' : 'role.assigned',
        actorEmail: currentUser.email || PRIMARY_ADMIN_EMAIL,
        targetEmail: cleaned,
        assignedRole: selectedRole,
        summary: `${alreadyListed ? 'Updated' : 'Assigned'} "${selectedRole}" FAUL.APP access (${
          routerAccessMode === 'restricted' ? `${allowedRouterIds.length} router(s)` : 'all routers'
        }) for ${cleaned}`,
        details: notes || 'Managed via User & Permissions directory',
      });
      await loadInvites();
      setTargetEmail('');
      setNotes('');
      setRouterAccessMode('all');
      setAllowedRouterIds([]);
      setAccessExpiresDate('');
      setFeedback({
        type: 'success',
        text: `Saved "${ROLE_DEFINITIONS[selectedRole].label}" (${
          routerAccessMode === 'restricted' ? `${allowedRouterIds.length} router(s)` : 'all routers'
        }) for ${cleaned}.`,
      });
      onRoleUpdated();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to persist role assignment.',
      });
    } finally {
      setSaving(false);
    }
  };

  const openScopeEditor = (invite: TeamInviteDoc) => {
    setEditingScopeInviteId(invite.id);
    setEditScopeMode(invite.routerAccessMode === 'restricted' ? 'restricted' : 'all');
    setEditScopeRouters(invite.allowedRouterIds ? [...invite.allowedRouterIds] : []);
    setEditScopeExpiresDate(toDateInputValue(invite.accessExpiresAt));
  };

  const handleSaveScopeEditor = async (invite: TeamInviteDoc) => {
    if (editScopeMode === 'restricted' && editScopeRouters.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Select at least 1 router for restricted scope or switch to All Routers.',
      });
      return;
    }
    setUpdatingId(invite.id);
    setFeedback(null);
    try {
      const expiresIso = toEndOfDayIso(editScopeExpiresDate);
      await upsertTeamInvite({
        email: invite.email,
        role: invite.role,
        assignedBy: currentUser.email || PRIMARY_ADMIN_EMAIL,
        notes: invite.notes,
        routerAccessMode: editScopeMode,
        allowedRouterIds: editScopeRouters,
        accessExpiresAt: expiresIso,
      });
      void logSecurityEvent(currentUser.uid, {
        action: 'role.updated',
        actorEmail: currentUser.email || PRIMARY_ADMIN_EMAIL,
        targetEmail: invite.email,
        assignedRole: invite.role,
        summary: `Updated router limits for ${invite.email}: ${
          editScopeMode === 'restricted' ? `${editScopeRouters.length} router(s)` : 'All routers'
        }${expiresIso ? ` (expires ${expiresIso.slice(0, 10)})` : ''}`,
        details: invite.notes || '',
      });
      setEditingScopeInviteId(null);
      await loadInvites();
      setFeedback({
        type: 'success',
        text: `Updated router scope for ${invite.email}.`,
      });
      onRoleUpdated();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update router scope.',
      });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleInlineRoleChange = async (invite: TeamInviteDoc, nextRole: AssignableTeamRole) => {
    setUpdatingId(invite.id);
    setFeedback(null);
    try {
      await upsertTeamInvite({
        email: invite.email,
        role: nextRole,
        assignedBy: currentUser.email || PRIMARY_ADMIN_EMAIL,
        notes: invite.notes,
        routerAccessMode: invite.routerAccessMode,
        allowedRouterIds: invite.allowedRouterIds,
        accessExpiresAt: invite.accessExpiresAt,
      });
      void logSecurityEvent(currentUser.uid, {
        action: 'role.updated',
        actorEmail: currentUser.email || PRIMARY_ADMIN_EMAIL,
        targetEmail: invite.email,
        assignedRole: nextRole,
        summary: `Changed ${invite.email} role from "${invite.role}" to "${nextRole}"`,
        details: invite.notes || '',
      });
      await loadInvites();
      setFeedback({
        type: 'success',
        text: `Updated ${invite.email} to ${ROLE_DEFINITIONS[nextRole].label}.`,
      });
      onRoleUpdated();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update member role.',
      });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleRevoke = async (invite: TeamInviteDoc) => {
    setUpdatingId(invite.id);
    setFeedback(null);
    try {
      await deleteTeamInvite(invite.id);
      void logSecurityEvent(currentUser.uid, {
        action: 'role.revoked',
        actorEmail: currentUser.email || PRIMARY_ADMIN_EMAIL,
        targetEmail: invite.email,
        assignedRole: invite.role,
        summary: `Revoked dashboard access for ${invite.email}`,
        details: `Previous role: ${invite.role}`,
      });
      setConfirmRevokeId(null);
      await loadInvites();
      setFeedback({
        type: 'success',
        text: `Revoked access permissions for ${invite.email}.`,
      });
      onRoleUpdated();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to revoke permissions.',
      });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleReviewRequest = async (
    req: AccessRequestDoc,
    decision: 'approved' | 'rejected'
  ) => {
    const mode = requestRouterModes[req.id] || 'all';
    const pickedRouters = requestAllowedRouters[req.id] || [];
    if (decision === 'approved' && mode === 'restricted' && pickedRouters.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Select at least 1 router or switch scope to All Routers before approving.',
      });
      return;
    }
    setProcessingRequestId(req.id);
    setFeedback(null);
    try {
      const assignedRole = requestRoleOverrides[req.id] || req.requestedRole || 'regular_user';
      const reviewerNote = requestNotes[req.id] || '';
      await reviewAccessRequest({
        request: req,
        decision,
        assignedRole,
        routerAccessMode: mode,
        allowedRouterIds: pickedRouters,
        reviewerUid: currentUser.uid,
        reviewerEmail: currentUser.email || PRIMARY_ADMIN_EMAIL,
        reviewerNote,
      });
      await loadInvites();
      setFeedback({
        type: 'success',
        text:
          decision === 'approved'
            ? `Approved ${req.email} as ${ROLE_DEFINITIONS[assignedRole].label} (${
                mode === 'restricted' ? `${pickedRouters.length} router(s)` : 'all routers'
              }).`
            : `Declined access request for ${req.email}.`,
      });
      onRoleUpdated();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to process access request.',
      });
    } finally {
      setProcessingRequestId(null);
    }
  };

  const activeRoleSpec = ROLE_DEFINITIONS[currentRole] || ROLE_DEFINITIONS.regular_user;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
      <div className="bg-white border border-slate-200 rounded-xl max-w-4xl w-full max-h-[92vh] overflow-y-auto p-6 space-y-6">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
              <Shield className="w-4 h-4 text-slate-800" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                User &amp; Permissions Management
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Persisted role-based access control backed by Firestore security rules. Only listed members may sign into the FAUL.APP dashboard.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
            aria-label="Close User and Permissions modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Active Signed-In Session Banner */}
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <UserCheck className="w-4 h-4 text-emerald-700 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 truncate">
                {currentUser.email || currentUser.displayName}
              </p>
              <p className="text-[11px] text-slate-600">{activeRoleSpec.summary}</p>
            </div>
          </div>
          <span className="font-mono text-xs font-semibold text-slate-900 bg-white border border-slate-200 px-2.5 py-1 rounded shrink-0">
            {activeRoleSpec.label} ({currentRole})
          </span>
        </div>

        {/* Section Switcher */}
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setActiveSection('directory')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              activeSection === 'directory'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Team Directory ({invites.length + SYNCED_ADMIN_EMAILS.length})</span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => setActiveSection('requests')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                activeSection === 'requests'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Access Requests ({accessRequests.length})</span>
              {pendingRequestsCount > 0 && (
                <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-amber-100 text-amber-900 font-bold">
                  {pendingRequestsCount} pending
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveSection('matrix')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              activeSection === 'matrix'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            <span>Role Capability Matrix</span>
          </button>
        </div>

        {feedback && (
          <div
            role="status"
            className={`text-xs rounded-lg px-3.5 py-2.5 font-medium border ${
              feedback.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {activeSection === 'directory' && (
          <div className="space-y-5">
            {isAdmin && (
              <form
                onSubmit={handleAssignRole}
                className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    Grant or Update Workspace Access
                  </h3>
                  <span className="text-[11px] text-slate-500">
                    Applied automatically when user signs in with Google
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  <div className="md:col-span-5">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Google Account Email *
                    </label>
                    <input
                      type="email"
                      required
                      value={targetEmail}
                      onChange={(e) => setTargetEmail(e.target.value)}
                      placeholder="colleague@company.com"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
                    />
                  </div>

                  <div className="md:col-span-3">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Workspace Role
                    </label>
                    <select
                      value={selectedRole}
                      onChange={(e) => setSelectedRole(e.target.value as AssignableTeamRole)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
                    >
                      {ALL_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_DEFINITIONS[r].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-4">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Access Note (Optional)
                    </label>
                    <input
                      type="text"
                      maxLength={300}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="e.g., QA Lead, Panel Ops"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
                    />
                  </div>
                </div>

                {/* Router Access Scope & Expiry */}
                <div className="border-t border-slate-200 pt-3 grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
                  <div className="md:col-span-5">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      FAUL.APP Router Access Scope
                    </label>
                    <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                      <button
                        type="button"
                        onClick={() => setRouterAccessMode('all')}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                          routerAccessMode === 'all'
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        All Routers ({ASSIGNABLE_ROUTERS.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setRouterAccessMode('restricted')}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                          routerAccessMode === 'restricted'
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Restricted List
                      </button>
                    </div>
                  </div>

                  <div className="md:col-span-4">
                    <label
                      htmlFor="assign-access-expiry"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Access Expiry Date (Optional)
                    </label>
                    <input
                      id="assign-access-expiry"
                      type="date"
                      value={accessExpiresDate}
                      onChange={(e) => setAccessExpiresDate(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                    />
                  </div>

                  <div className="md:col-span-3 flex items-end justify-end h-full">
                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{saving ? 'Saving...' : 'Assign Permission'}</span>
                    </button>
                  </div>
                </div>

                {routerAccessMode === 'restricted' && (
                  <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-slate-800">
                        Select Permitted Routers ({allowedRouterIds.length}/{MAX_ALLOWED_ROUTERS})
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setAllowedRouterIds(ASSIGNABLE_ROUTERS.slice(0, 5).map((r) => r.id))
                          }
                          className="text-indigo-700 hover:underline font-medium cursor-pointer"
                        >
                          Select Top 5
                        </button>
                        <button
                          type="button"
                          onClick={() => setAllowedRouterIds([])}
                          className="text-slate-500 hover:underline cursor-pointer"
                        >
                          Clear
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5 max-h-36 overflow-y-auto pr-1">
                      {ASSIGNABLE_ROUTERS.map((r) => {
                        const checked = allowedRouterIds.includes(r.id);
                        return (
                          <label
                            key={r.id}
                            className={`flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] cursor-pointer ${
                              checked
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  if (allowedRouterIds.length < MAX_ALLOWED_ROUTERS) {
                                    setAllowedRouterIds((prev) => [...prev, r.id]);
                                  }
                                } else {
                                  setAllowedRouterIds((prev) => prev.filter((id) => id !== r.id));
                                }
                              }}
                              className="sr-only"
                            />
                            <span className="truncate">{r.shortLabel || r.name}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                <p className="text-[11px] text-slate-500">
                  Selected tier: {ROLE_DEFINITIONS[selectedRole].summary} All non-admin teammates remain confined strictly inside FAUL.APP.
                </p>
              </form>
            )}

            {/* Filter Controls */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search team email or note..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                />
              </div>

              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as 'all' | UserRole)}
                className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800"
                aria-label="Filter team members by role"
              >
                <option value="all">All Roles</option>
                {ALL_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_DEFINITIONS[r].label}
                  </option>
                ))}
              </select>
            </div>

            {/* Persisted Roster Table */}
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                      <th className="py-2.5 px-4">Member Email</th>
                      <th className="py-2.5 px-4">Role</th>
                      <th className="py-2.5 px-4">Router Scope &amp; Expiry</th>
                      <th className="py-2.5 px-4">Notes</th>
                      <th className="py-2.5 px-4">Updated</th>
                      {isAdmin && <th className="py-2.5 px-4 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {/* Pinned Synced Admin Rows */}
                    {SYNCED_ADMIN_EMAILS.map((adminEmail, idx) => (
                      <tr key={adminEmail} className="bg-slate-50/50">
                        <td className="py-3 px-4">
                          <p className="font-mono font-semibold text-slate-900">{adminEmail}</p>
                          <p className="text-[11px] text-slate-500">
                            {idx === 0 ? 'Synced Build Owner (Primary)' : 'Synced Build Owner'}
                          </p>
                        </td>
                        <td className="py-3 px-4 font-mono font-semibold text-slate-900">
                          Synced Admin
                        </td>
                        <td className="py-3 px-4 text-[11px] text-slate-700 font-medium">
                          Full Studio + All Routers
                        </td>
                        <td className="py-3 px-4 text-slate-600">
                          Full telemetry, cross-account Firestore &amp; role administration
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-500 tabular-nums">
                          Pinned
                        </td>
                        {isAdmin && (
                          <td className="py-3 px-4 text-right text-[11px] text-slate-400">
                            Protected
                          </td>
                        )}
                      </tr>
                    ))}

                    {loading ? (
                      <tr>
                        <td colSpan={isAdmin ? 6 : 5} className="py-6 px-4 text-center text-slate-500">
                          Loading persisted role assignments...
                        </td>
                      </tr>
                    ) : filteredInvites.length === 0 ? (
                      <tr>
                        <td colSpan={isAdmin ? 6 : 5} className="py-6 px-4 text-center text-slate-500">
                          {invites.length === 0
                            ? 'No additional teammates assigned yet.'
                            : 'No teammates match your search filter.'}
                        </td>
                      </tr>
                    ) : (
                      filteredInvites.map((inv) => {
                        const busy = updatingId === inv.id;
                        const expired = isInviteExpired(inv);
                        const restricted = inv.routerAccessMode === 'restricted';
                        const allowedCount = inv.allowedRouterIds?.length || 0;
                        const isEditingScope = editingScopeInviteId === inv.id;

                        return (
                          <React.Fragment key={inv.id}>
                            <tr className="hover:bg-slate-50/70">
                              <td className="py-3 px-4">
                                <p className="font-mono font-medium text-slate-900">{inv.email}</p>
                                <p className="text-[11px] text-slate-500">
                                  Granted by {inv.assignedBy}
                                </p>
                              </td>
                              <td className="py-3 px-4">
                                {isAdmin ? (
                                  <select
                                    value={inv.role}
                                    disabled={busy}
                                    onChange={(e) =>
                                      handleInlineRoleChange(inv, e.target.value as AssignableTeamRole)
                                    }
                                    className="px-2.5 py-1 text-xs font-medium bg-white border border-slate-200 rounded-md text-slate-900"
                                    aria-label={`Change role for ${inv.email}`}
                                  >
                                    {ALL_ROLES.map((r) => (
                                      <option key={r} value={r}>
                                        {ROLE_DEFINITIONS[r].label}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <span className="font-mono text-slate-800">
                                    {ROLE_DEFINITIONS[inv.role]?.label || inv.role}
                                  </span>
                                )}
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                <div className="flex flex-col gap-0.5">
                                  <span className="text-[11px] font-medium text-slate-800">
                                    FAUL Only ·{' '}
                                    {restricted
                                      ? `${allowedCount} router${allowedCount === 1 ? '' : 's'}`
                                      : 'All Routers'}
                                  </span>
                                  {inv.accessExpiresAt && (
                                    <span
                                      className={`text-[10px] font-mono ${
                                        expired ? 'text-rose-700 font-semibold' : 'text-slate-500'
                                      }`}
                                    >
                                      {expired
                                        ? `Expired ${inv.accessExpiresAt.slice(0, 10)}`
                                        : `Exp ${inv.accessExpiresAt.slice(0, 10)}`}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-4 text-slate-600 max-w-[180px] truncate">
                                {inv.notes || '—'}
                              </td>
                              <td className="py-3 px-4 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                                {formatDateShort(inv.updatedAt)}
                              </td>
                              {isAdmin && (
                                <td className="py-3 px-4 text-right whitespace-nowrap">
                                  {confirmRevokeId === inv.id ? (
                                    <div className="inline-flex items-center gap-2">
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => handleRevoke(inv)}
                                        className="px-2 py-1 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded cursor-pointer"
                                      >
                                        Confirm
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmRevokeId(null)}
                                        className="px-2 py-1 text-[11px] text-slate-600 hover:text-slate-900 cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() =>
                                          isEditingScope
                                            ? setEditingScopeInviteId(null)
                                            : openScopeEditor(inv)
                                        }
                                        className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                                      >
                                        {isEditingScope ? 'Close' : 'Edit Scope'}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => setConfirmRevokeId(inv.id)}
                                        className="p-1.5 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                                        title={`Revoke access for ${inv.email}`}
                                        aria-label={`Revoke access for ${inv.email}`}
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </td>
                              )}
                            </tr>

                            {isAdmin && isEditingScope && (
                              <tr className="bg-slate-50/90">
                                <td colSpan={6} className="p-4 border-t border-slate-200 space-y-3">
                                  <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div className="flex items-center gap-2">
                                      <span className="text-xs font-semibold text-slate-900">
                                        Router Limits for {inv.email}:
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => setEditScopeMode('all')}
                                        className={`px-2.5 py-1 text-xs font-medium rounded border cursor-pointer ${
                                          editScopeMode === 'all'
                                            ? 'bg-slate-900 text-white border-slate-900'
                                            : 'bg-white text-slate-700 border-slate-200'
                                        }`}
                                      >
                                        All Routers
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditScopeMode('restricted')}
                                        className={`px-2.5 py-1 text-xs font-medium rounded border cursor-pointer ${
                                          editScopeMode === 'restricted'
                                            ? 'bg-slate-900 text-white border-slate-900'
                                            : 'bg-white text-slate-700 border-slate-200'
                                        }`}
                                      >
                                        Restricted ({editScopeRouters.length})
                                      </button>
                                    </div>

                                    <div className="flex items-center gap-2">
                                      <label className="text-[11px] text-slate-600">
                                        Expiry:
                                        <input
                                          type="date"
                                          value={editScopeExpiresDate}
                                          onChange={(e) => setEditScopeExpiresDate(e.target.value)}
                                          className="ml-1.5 px-2 py-1 text-xs bg-white border border-slate-200 rounded text-slate-900"
                                        />
                                      </label>
                                      {editScopeExpiresDate && (
                                        <button
                                          type="button"
                                          onClick={() => setEditScopeExpiresDate('')}
                                          className="text-[11px] text-slate-500 hover:underline cursor-pointer"
                                        >
                                          Clear
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => handleSaveScopeEditor(inv)}
                                        className="px-3 py-1 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded cursor-pointer"
                                      >
                                        Save Scope
                                      </button>
                                    </div>
                                  </div>

                                  {editScopeMode === 'restricted' && (
                                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-1.5 max-h-32 overflow-y-auto">
                                      {ASSIGNABLE_ROUTERS.map((r) => {
                                        const checked = editScopeRouters.includes(r.id);
                                        return (
                                          <label
                                            key={r.id}
                                            className={`flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] cursor-pointer ${
                                              checked
                                                ? 'bg-slate-900 text-white border-slate-900'
                                                : 'bg-white text-slate-700 border-slate-200'
                                            }`}
                                          >
                                            <input
                                              type="checkbox"
                                              checked={checked}
                                              onChange={(e) => {
                                                if (e.target.checked) {
                                                  if (editScopeRouters.length < MAX_ALLOWED_ROUTERS) {
                                                    setEditScopeRouters((prev) => [...prev, r.id]);
                                                  }
                                                } else {
                                                  setEditScopeRouters((prev) =>
                                                    prev.filter((id) => id !== r.id)
                                                  );
                                                }
                                              }}
                                              className="sr-only"
                                            />
                                            <span className="truncate">{r.shortLabel || r.name}</span>
                                          </label>
                                        );
                                      })}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {activeSection === 'requests' && isAdmin && (
          <div className="space-y-4">
            <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg px-4 py-3">
              <div>
                <h3 className="text-xs font-semibold text-slate-900">
                  Inbound Access Request Queue
                </h3>
                <p className="text-[11px] text-slate-600">
                  Approve requests to automatically authorize users into the Team Directory and unlock FAUL.APP.
                </p>
              </div>
              <span className="font-mono text-xs font-semibold text-slate-700">
                {pendingRequestsCount} pending
              </span>
            </div>

            {accessRequests.length === 0 ? (
              <div className="border border-slate-200 rounded-xl p-10 text-center space-y-2">
                <CheckCircle2 className="w-7 h-7 text-slate-300 mx-auto" />
                <p className="text-xs text-slate-500">
                  No access requests have been submitted yet.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {accessRequests.map((req) => {
                  const busy = processingRequestId === req.id;
                  const roleChoice =
                    requestRoleOverrides[req.id] || req.requestedRole || 'regular_user';
                  return (
                    <div
                      key={req.id}
                      className="border border-slate-200 rounded-xl p-4 bg-white space-y-3"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-slate-900">
                              {req.email}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold border ${
                                req.status === 'pending'
                                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                                  : req.status === 'approved'
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                  : 'bg-rose-50 border-rose-200 text-rose-800'
                              }`}
                            >
                              {req.status}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {req.displayName} · Requested{' '}
                            <span className="font-mono font-medium text-slate-700">
                              {ROLE_DEFINITIONS[req.requestedRole]?.label || req.requestedRole}
                            </span>{' '}
                            · {formatDateShort(req.updatedAt)}
                          </p>
                        </div>

                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            await deleteAccessRequest(req.id).catch(() => undefined);
                          }}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded self-start cursor-pointer"
                          title="Delete request record"
                          aria-label={`Delete access request for ${req.email}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {req.reason && (
                        <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                          {req.reason}
                        </p>
                      )}

                      {req.status === 'pending' ? (
                        <div className="space-y-2.5 pt-1">
                          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
                            <div className="md:col-span-3">
                              <select
                                value={roleChoice}
                                disabled={busy}
                                onChange={(e) =>
                                  setRequestRoleOverrides((prev) => ({
                                    ...prev,
                                    [req.id]: e.target.value as AssignableTeamRole,
                                  }))
                                }
                                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                                aria-label={`Select approval role for ${req.email}`}
                              >
                                {ALL_ROLES.map((r) => (
                                  <option key={r} value={r}>
                                    Role: {ROLE_DEFINITIONS[r].label}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="md:col-span-3">
                              <select
                                value={requestRouterModes[req.id] || 'all'}
                                disabled={busy}
                                onChange={(e) =>
                                  setRequestRouterModes((prev) => ({
                                    ...prev,
                                    [req.id]: e.target.value as RouterAccessMode,
                                  }))
                                }
                                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                                aria-label={`Select router access scope for ${req.email}`}
                              >
                                <option value="all">Scope: All FAUL Routers</option>
                                <option value="restricted">Scope: Restricted Routers</option>
                              </select>
                            </div>
                            <div className="md:col-span-3">
                              <input
                                type="text"
                                maxLength={200}
                                disabled={busy}
                                value={requestNotes[req.id] ?? ''}
                                onChange={(e) =>
                                  setRequestNotes((prev) => ({
                                    ...prev,
                                    [req.id]: e.target.value,
                                  }))
                                }
                                placeholder="Optional reviewer note..."
                                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                              />
                            </div>
                            <div className="md:col-span-3 flex items-center justify-end gap-2">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleReviewRequest(req, 'rejected')}
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Reject</span>
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleReviewRequest(req, 'approved')}
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>{busy ? 'Saving...' : 'Approve'}</span>
                              </button>
                            </div>
                          </div>

                          {(requestRouterModes[req.id] || 'all') === 'restricted' && (
                            <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 space-y-1.5">
                              <p className="text-[11px] font-semibold text-slate-700">
                                Permitted Routers for {req.email} ({(requestAllowedRouters[req.id] || []).length} selected):
                              </p>
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 max-h-28 overflow-y-auto">
                                {ASSIGNABLE_ROUTERS.map((r) => {
                                  const selectedIds = requestAllowedRouters[req.id] || [];
                                  const checked = selectedIds.includes(r.id);
                                  return (
                                    <label
                                      key={r.id}
                                      className={`flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] cursor-pointer ${
                                        checked
                                          ? 'bg-slate-900 text-white border-slate-900'
                                          : 'bg-white text-slate-700 border-slate-200'
                                      }`}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={(e) => {
                                          setRequestAllowedRouters((prev) => {
                                            const cur = prev[req.id] || [];
                                            if (e.target.checked) {
                                              if (cur.length >= MAX_ALLOWED_ROUTERS) return prev;
                                              return { ...prev, [req.id]: [...cur, r.id] };
                                            }
                                            return { ...prev, [req.id]: cur.filter((id) => id !== r.id) };
                                          });
                                        }}
                                        className="sr-only"
                                      />
                                      <span className="truncate">{r.shortLabel || r.name}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-3">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            Reviewed by {req.reviewerEmail || PRIMARY_ADMIN_EMAIL}
                          </span>
                          {req.assignedRole && (
                            <span className="font-mono text-slate-700">
                              Granted: {ROLE_DEFINITIONS[req.assignedRole]?.label || req.assignedRole}
                            </span>
                          )}
                          {req.reviewerNote && <span>Note: {req.reviewerNote}</span>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeSection === 'matrix' && (
          /* Role Capability Matrix */
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-3 px-4">Workspace Capability</th>
                    {(['admin', 'team_admin', 'moderator', 'worker', 'regular_user'] as UserRole[]).map(
                      (r) => (
                        <th key={r} className="py-3 px-3 text-center whitespace-nowrap">
                          {ROLE_DEFINITIONS[r].label}
                        </th>
                      )
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {CAPABILITY_ROWS.map((cap) => (
                    <tr key={cap.key} className="hover:bg-slate-50/60">
                      <td className="py-3 px-4 font-medium text-slate-800">{cap.label}</td>
                      {(['admin', 'team_admin', 'moderator', 'worker', 'regular_user'] as UserRole[]).map(
                        (r) => {
                          const allowed = Boolean(ROLE_DEFINITIONS[r][cap.key]);
                          return (
                            <td key={r} className="py-3 px-3 text-center">
                              {allowed ? (
                                <Check className="w-4 h-4 text-emerald-700 mx-auto" />
                              ) : (
                                <span className="text-slate-300 font-mono">—</span>
                              )}
                            </td>
                          );
                        }
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
