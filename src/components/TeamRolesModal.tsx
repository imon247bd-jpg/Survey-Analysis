import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Plus, Search, Shield, Trash2, UserCheck, Users, X } from 'lucide-react';
import {
  ROLE_DEFINITIONS,
  type TeamInviteDoc,
  type UserRole,
} from '../types/survey';
import {
  deleteTeamInvite,
  isAdminEmail,
  listTeamInvites,
  PRIMARY_ADMIN_EMAIL,
  SYNCED_ADMIN_EMAILS,
  upsertTeamInvite,
} from '../lib/firestoreService';
import { formatDateShort } from '../lib/urlRouter';

interface TeamRolesModalProps {
  currentUser: { uid: string; email?: string | null; displayName?: string | null };
  currentRole: UserRole;
  onClose: () => void;
  onRoleUpdated: () => void;
}

const ALL_ROLES: UserRole[] = ['team_admin', 'moderator', 'worker', 'regular_user'];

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
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');

  const [targetEmail, setTargetEmail] = useState('');
  const [selectedRole, setSelectedRole] = useState<UserRole>('team_admin');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [activeSection, setActiveSection] = useState<'directory' | 'matrix'>('directory');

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

    setSaving(true);
    setFeedback(null);
    try {
      await upsertTeamInvite({
        email: cleaned,
        role: selectedRole,
        assignedBy: currentUser.email || PRIMARY_ADMIN_EMAIL,
        notes,
      });
      await loadInvites();
      setTargetEmail('');
      setNotes('');
      setFeedback({
        type: 'success',
        text: `Saved "${ROLE_DEFINITIONS[selectedRole].label}" permission for ${cleaned} in Firestore.`,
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

  const handleInlineRoleChange = async (invite: TeamInviteDoc, nextRole: UserRole) => {
    setUpdatingId(invite.id);
    setFeedback(null);
    try {
      await upsertTeamInvite({
        email: invite.email,
        role: nextRole,
        assignedBy: currentUser.email || PRIMARY_ADMIN_EMAIL,
        notes: invite.notes,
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
      setConfirmRevokeId(null);
      await loadInvites();
      setFeedback({
        type: 'success',
        text: `Revoked elevated permissions for ${invite.email}.`,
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
                User & Permissions Management
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Persisted role-based access control backed by Firestore security rules. Non-admin roles receive a white-labeled workspace.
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
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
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

        {activeSection === 'directory' ? (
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
                      onChange={(e) => setSelectedRole(e.target.value as UserRole)}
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

                <div className="flex items-center justify-between gap-4 pt-1">
                  <p className="text-[11px] text-slate-500">
                    Selected tier: {ROLE_DEFINITIONS[selectedRole].summary}
                  </p>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{saving ? 'Saving...' : 'Assign Permission'}</span>
                  </button>
                </div>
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
                        <td className="py-3 px-4 text-slate-600">
                          Full telemetry, cross-account Firestore & role administration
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
                        <td colSpan={isAdmin ? 5 : 4} className="py-6 px-4 text-center text-slate-500">
                          Loading persisted role assignments...
                        </td>
                      </tr>
                    ) : filteredInvites.length === 0 ? (
                      <tr>
                        <td colSpan={isAdmin ? 5 : 4} className="py-6 px-4 text-center text-slate-500">
                          {invites.length === 0
                            ? 'No additional teammates assigned yet.'
                            : 'No teammates match your search filter.'}
                        </td>
                      </tr>
                    ) : (
                      filteredInvites.map((inv) => {
                        const busy = updatingId === inv.id;
                        return (
                          <tr key={inv.id} className="hover:bg-slate-50/70">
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
                                    handleInlineRoleChange(inv, e.target.value as UserRole)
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
                            <td className="py-3 px-4 text-slate-600 max-w-[200px] truncate">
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
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : (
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
