/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { CheckCircle2, X } from 'lucide-react';
import { auth, googleProvider } from './lib/firebase';
import {
  SYNCED_ADMIN_EMAILS,
  batchDeleteDataSources,
  batchDeleteSurveyResponses,
  batchDeleteSurveys,
  batchDeleteWebhooks,
  batchImportProviderSurveys,
  batchSaveAuthorizedDomains,
  batchSaveDataSources,
  batchUpdateDataSources,
  batchUpdateSurveys,
  batchUpdateWebhooks,
  checkUserAuthorization,
  deleteDataSource,
  deleteHostingConnection,
  deleteSurvey,
  deleteSurveyResponse,
  deleteWebhook,
  ensureUserProfile,
  isAdminEmail,
  listAuthorizedDomains,
  listHostingConnections,
  listRouterKeys,
  listUserDataSources,
  listUserSurveys,
  listWebhooks,
  loadStarterWorkspacePack,
  logSecurityEvent,
  saveAuthorizedDomain,
  saveDataSource,
  saveHostingConnection,
  saveRouterKeyDoc,
  saveSurvey,
  saveWebhook,
  subscribeHostingConnections,
  subscribeUserAuthorization,
  subscribeUserDataSources,
  subscribeUserSurveys,
  subscribeWebhooks,
} from './lib/firestoreService';
import {
  ROLE_DEFINITIONS,
  type DataSourceDoc,
  type HostingConnectionDoc,
  type RouterAccessMode,
  type SurveyDoc,
  type UserRole,
  type WebhookConfig,
  type WorkspaceTab,
} from './types/survey';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthLanding } from './components/AuthLanding';
import { WorkspaceLayout } from './components/WorkspaceLayout';
import { SurveysList } from './components/SurveysList';
import { SurveyBuilder } from './components/SurveyBuilder';
import { DataSourcesConsole } from './components/DataSourcesConsole';
import { AnalyticsDashboard } from './components/AnalyticsDashboard';
import { PublicSurveyRunner } from './components/PublicSurveyRunner';
import { WebhookConfigModal } from './components/WebhookConfigModal';
import { TeamRolesModal } from './components/TeamRolesModal';
import { JumperHubConsole, type JumperHubTab } from './components/JumperHubConsole';
import { JumperStudioDashboard, type JumperStudioMode } from './components/JumperStudioDashboard';
import { GlobalSearchBar } from './components/GlobalSearchBar';
import { GeminiChatWidget } from './components/GeminiChatWidget';
import { FaulAppConsole } from './components/FaulAppConsole';
import { ExportConfigsModal } from './components/ExportConfigsModal';
import { CloudHostingModal } from './components/CloudHostingModal';
import { RateLimitAndAuditConsole } from './components/RateLimitAndAuditConsole';
import { AccessGateScreen } from './components/AccessGateScreen';
import { SecurityAuditLogView } from './components/SecurityAuditLogView';

function AppWorkspace() {
  const [authReady, setAuthReady] = useState(false);
  const [authChecking, setAuthChecking] = useState(false);
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [authExpired, setAuthExpired] = useState(false);
  const [routerAccessMode, setRouterAccessMode] = useState<RouterAccessMode>('all');
  const [allowedRouterIds, setAllowedRouterIds] = useState<string[]>([]);
  const [accessExpiresAt, setAccessExpiresAt] = useState('');
  const [user, setUser] = useState<User | null>(null);
  const [userRole, setUserRole] = useState<UserRole>('regular_user');
  const [authError, setAuthError] = useState<string | null>(null);
  const loggedAuthStateRef = useRef<string | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('faul_app');

  const isAdmin = userRole === 'admin' || isAdminEmail(user?.email);

  useEffect(() => {
    if (!isAdmin && activeTab !== 'faul_app') {
      setActiveTab('faul_app');
    }
  }, [isAdmin, activeTab]);
  const [surveys, setSurveys] = useState<SurveyDoc[]>([]);
  const [dataSources, setDataSources] = useState<DataSourceDoc[]>([]);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const [webhooks, setWebhooks] = useState<WebhookConfig[]>([]);
  const [hostingConnections, setHostingConnections] = useState<HostingConnectionDoc[]>([]);
  const [showWebhooksModal, setShowWebhooksModal] = useState(false);
  const [showTeamRolesModal, setShowTeamRolesModal] = useState(false);
  const [showExportConfigsModal, setShowExportConfigsModal] = useState(false);
  const [showCloudHostingModal, setShowCloudHostingModal] = useState(false);
  const [token, setToken] = useState<string | null>(null);

  const [editingSurvey, setEditingSurvey] = useState<SurveyDoc | null>(null);
  const [analyticsSurveyId, setAnalyticsSurveyId] = useState<string>('');
  const [jumperInitialTab, setJumperInitialTab] = useState<JumperHubTab>('all');
  const [studioInitialMode, setStudioInitialMode] = useState<JumperStudioMode>('builder');
  const [studioInitialRouterId, setStudioInitialRouterId] = useState<string | undefined>(undefined);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(null), 3200);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  const syncWebhooksToServer = useCallback(
    async (uid: string, list: WebhookConfig[], sharedAdminGroup: boolean = false) => {
      try {
        await fetch('/api/webhooks/register-owner', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ownerId: uid,
            sharedAdminGroup,
            webhooks: list.map((w) => ({
              id: w.id,
              name: w.name,
              url: w.url,
              event: w.event,
              active: w.active,
              rateLimitMaxPerMinute: w.rateLimitMaxPerMinute,
              burstLimit: w.burstLimit,
              dailyQuotaLimit: w.dailyQuotaLimit,
            })),
          }),
        });
      } catch {
        // Non-blocking background sync
      }
    },
    []
  );

  const syncAdminSecurityRegistries = useCallback(
    async (uid: string, loadedSources: DataSourceDoc[]) => {
      try {
        const [persistedKeys, fsDomains, serverDomRes] = await Promise.all([
          listRouterKeys(uid, true).catch(() => []),
          listAuthorizedDomains(uid, true).catch(() => []),
          fetch('/api/security/domains').then((r) => r.json()).catch(() => ({ domains: [] })),
        ]);

        const keysSyncRes = await fetch('/api/routers/keys/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ownerId: uid,
            sharedAdminGroup: true,
            persistedKeys,
          }),
        })
          .then((r) => r.json())
          .catch(() => null);

        if (keysSyncRes && Array.isArray(keysSyncRes.keys)) {
          const persistedTargets = new Set(persistedKeys.map((p) => p.targetId));
          const missingKeys = keysSyncRes.keys.filter(
            (k: { targetId: string; activeHash?: string }) =>
              k.activeHash && !persistedTargets.has(k.targetId)
          );
          if (missingKeys.length > 0) {
            await Promise.all(
              missingKeys.slice(0, 40).map((k: Parameters<typeof saveRouterKeyDoc>[1]) =>
                saveRouterKeyDoc(uid, k, true).catch(() => undefined)
              )
            );
          }
        }

        const domainCandidates = new Map<
          string,
          {
            domain: string;
            origin: string;
            label: string;
            category: 'app_runtime' | 'router_partner' | 'oauth_origin' | 'custom';
            status: 'authorized' | 'revoked';
            addedBy: string;
          }
        >();

        if (Array.isArray(serverDomRes?.domains)) {
          for (const d of serverDomRes.domains) {
            if (!d?.domain || !d?.origin) continue;
            domainCandidates.set(String(d.domain).toLowerCase(), {
              domain: String(d.domain).toLowerCase(),
              origin: String(d.origin),
              label: String(d.label || d.domain),
              category:
                d.category === 'app_runtime' ||
                d.category === 'router_partner' ||
                d.category === 'oauth_origin'
                  ? d.category
                  : 'custom',
              status: d.status === 'revoked' ? 'revoked' : 'authorized',
              addedBy: String(d.addedBy || SYNCED_ADMIN_EMAILS.join(' & ')),
            });
          }
        }

        for (const ds of loadedSources) {
          if (!ds.baseUrl) continue;
          try {
            const u = new URL(ds.baseUrl);
            const host = u.host.toLowerCase();
            if (host && !domainCandidates.has(host)) {
              domainCandidates.set(host, {
                domain: host,
                origin: `${u.protocol}//${u.host}`,
                label: `${ds.name} (${ds.providerType})`,
                category: 'router_partner',
                status: 'authorized',
                addedBy: SYNCED_ADMIN_EMAILS.join(' & '),
              });
            }
          } catch {
            // ignore invalid URL
          }
        }

        for (const f of fsDomains) {
          domainCandidates.set(f.domain.toLowerCase(), {
            domain: f.domain.toLowerCase(),
            origin: f.origin,
            label: f.label,
            category: f.category,
            status: f.status,
            addedBy: f.addedBy,
          });
        }

        const mergedList = Array.from(domainCandidates.values());
        if (mergedList.length > 0) {
          await batchSaveAuthorizedDomains(uid, mergedList, fsDomains).catch(() => undefined);
          await fetch('/api/security/domains/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ domains: mergedList }),
          }).catch(() => undefined);
        }
      } catch {
        // Non-blocking background security sync
      }
    },
    []
  );

  const refreshWorkspace = useCallback(
    async (uid: string, sharedAdminFlag?: boolean) => {
      const effectiveSharedAdmin =
        sharedAdminFlag ?? (userRole === 'admin' || isAdminEmail(user?.email));
      setLoadingWorkspace(true);
      try {
        const [loadedSurveys, loadedSources, loadedWh, loadedHosting] = await Promise.all([
          listUserSurveys(uid, 50, effectiveSharedAdmin),
          listUserDataSources(uid, effectiveSharedAdmin),
          listWebhooks(uid, effectiveSharedAdmin),
          listHostingConnections(uid, effectiveSharedAdmin).catch(() => []),
        ]);
        setSurveys(loadedSurveys);
        setDataSources(loadedSources);
        setWebhooks(loadedWh);
        setHostingConnections(loadedHosting);
        void syncWebhooksToServer(uid, loadedWh, effectiveSharedAdmin);
        if (effectiveSharedAdmin) {
          void syncAdminSecurityRegistries(uid, loadedSources);
        }
        setAnalyticsSurveyId((prev) =>
          prev && loadedSurveys.some((s) => s.id === prev)
            ? prev
            : loadedSurveys[0]?.id || ''
        );
      } finally {
        setLoadingWorkspace(false);
      }
    },
    [syncWebhooksToServer, syncAdminSecurityRegistries, userRole, user?.email]
  );

  useEffect(() => {
    let unsubAuthCheck: (() => void) | null = null;
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (unsubAuthCheck) {
        unsubAuthCheck();
        unsubAuthCheck = null;
      }

      setUser(nextUser);
      setAuthReady(true);

      if (!nextUser) {
        loggedAuthStateRef.current = null;
        setAuthChecking(false);
        setIsAuthorized(false);
        setAuthExpired(false);
        setRouterAccessMode('all');
        setAllowedRouterIds([]);
        setAccessExpiresAt('');
        setUserRole('regular_user');
        setSurveys([]);
        setDataSources([]);
        setWebhooks([]);
        setHostingConnections([]);
        return;
      }

      setAuthChecking(true);
      const initialAuth = await checkUserAuthorization(nextUser);
      setIsAuthorized(initialAuth.authorized);
      setAuthExpired(initialAuth.expired);
      setRouterAccessMode(initialAuth.routerAccessMode);
      setAllowedRouterIds(initialAuth.allowedRouterIds);
      setAccessExpiresAt(initialAuth.accessExpiresAt);
      setUserRole(initialAuth.role);
      setAuthChecking(false);

      const sessionStateKey = `${nextUser.uid}:${initialAuth.authorized ? 'ok' : initialAuth.expired ? 'expired' : 'blocked'}:${initialAuth.role}`;
      if (loggedAuthStateRef.current !== sessionStateKey) {
        loggedAuthStateRef.current = sessionStateKey;
        void logSecurityEvent(nextUser.uid, {
          action: initialAuth.authorized ? 'auth.login_success' : 'auth.login_blocked',
          severity: initialAuth.authorized ? 'info' : 'warning',
          actorEmail: nextUser.email || '',
          targetEmail: nextUser.email || '',
          assignedRole: initialAuth.authorized ? initialAuth.role : undefined,
          summary: initialAuth.authorized
            ? `Authorized sign-in by ${nextUser.email} (${initialAuth.role})`
            : initialAuth.expired
            ? `Blocked expired login attempt by ${nextUser.email || nextUser.uid}`
            : `Blocked unlisted login attempt by ${nextUser.email || nextUser.uid} at Access Gate`,
          details: initialAuth.authorized
            ? initialAuth.isAdmin
              ? 'Synced Primary Admin full-studio access granted'
              : `FAUL.APP access verified (${
                  initialAuth.routerAccessMode === 'restricted'
                    ? `${initialAuth.allowedRouterIds.length} router(s)`
                    : 'all routers'
                })`
            : initialAuth.expired
            ? `Access expired on ${initialAuth.accessExpiresAt.slice(0, 10)}`
            : 'Account not listed in User & Permissions directory',
        });
      }

      if (initialAuth.authorized) {
        const profile = await ensureUserProfile(nextUser);
        setUserRole(initialAuth.isAdmin ? 'admin' : initialAuth.role || profile.role);
        await refreshWorkspace(nextUser.uid, initialAuth.isAdmin);
      }

      unsubAuthCheck = subscribeUserAuthorization(nextUser, async (liveAuth) => {
        setIsAuthorized(liveAuth.authorized);
        setAuthExpired(liveAuth.expired);
        setRouterAccessMode(liveAuth.routerAccessMode);
        setAllowedRouterIds(liveAuth.allowedRouterIds);
        setAccessExpiresAt(liveAuth.accessExpiresAt);
        setUserRole(liveAuth.role);
        const liveKey = `${nextUser.uid}:${liveAuth.authorized ? 'ok' : liveAuth.expired ? 'expired' : 'blocked'}:${liveAuth.role}`;
        if (liveAuth.authorized && loggedAuthStateRef.current !== liveKey) {
          loggedAuthStateRef.current = liveKey;
          void logSecurityEvent(nextUser.uid, {
            action: 'auth.login_success',
            actorEmail: nextUser.email || '',
            targetEmail: nextUser.email || '',
            assignedRole: liveAuth.role,
            summary: `Session unlocked for ${nextUser.email} (${liveAuth.role})`,
            details: 'Authorization granted via User & Permissions directory',
          });
          await ensureUserProfile(nextUser);
          await refreshWorkspace(nextUser.uid, liveAuth.isAdmin);
        }
      });
    });

    return () => {
      if (unsubAuthCheck) unsubAuthCheck();
      unsubscribe();
    };
  }, [refreshWorkspace]);

  const currentUid = user?.uid || '';

  // Real-time bounded Firestore sync across authorized accounts
  useEffect(() => {
    if (!authReady || authChecking || !isAuthorized || !currentUid) return;

    const unsubSurveys = subscribeUserSurveys(currentUid, isAdmin, (nextSurveys) => {
      setSurveys((prev) => {
        const countMap = new Map(prev.map((s) => [s.id, s.responseCount ?? 0]));
        return nextSurveys.map((s) => ({
          ...s,
          responseCount: countMap.get(s.id) ?? s.responseCount ?? 0,
        }));
      });
    });

    const unsubSources = subscribeUserDataSources(currentUid, isAdmin, (nextSources) => {
      setDataSources(nextSources);
    });

    const unsubWebhooks = subscribeWebhooks(currentUid, isAdmin, (nextWebhooks) => {
      setWebhooks(nextWebhooks);
      void syncWebhooksToServer(currentUid, nextWebhooks, isAdmin);
    });

    const unsubHosting = subscribeHostingConnections(currentUid, isAdmin, (nextConnections) => {
      setHostingConnections(nextConnections);
    });

    return () => {
      unsubSurveys();
      unsubSources();
      unsubWebhooks();
      unsubHosting();
    };
  }, [authReady, authChecking, isAuthorized, currentUid, isAdmin, syncWebhooksToServer]);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken) {
        setToken(credential.accessToken);
      }
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Unable to sign in with Google. Please allow popups and try again.'
      );
    }
  };

  const handleSignOut = async () => {
    if (user) {
      await logSecurityEvent(user.uid, {
        action: 'auth.sign_out',
        actorEmail: user.email || '',
        summary: `User ${user.email || user.uid} signed out`,
      });
    }
    await signOut(auth);
    setIsAuthorized(false);
    setActiveTab('faul_app');
    setEditingSurvey(null);
  };

  const handleCopyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      showToast('Shareable survey link copied to clipboard.');
    } catch {
      showToast('Link ready — copy from the URL bar.');
    }
  };

  const handleNewSurvey = () => {
    setEditingSurvey(null);
    setActiveTab('builder');
  };

  const handleLoadStarterPack = async () => {
    if (!user) return;
    setSeeding(true);
    try {
      const { surveyId } = await loadStarterWorkspacePack(user.uid);
      await refreshWorkspace(user.uid, isAdmin);
      setAnalyticsSurveyId(surveyId);
      showToast('Sample survey, 3 data sources, and 18 responses loaded.');
    } finally {
      setSeeding(false);
    }
  };

  if (!authReady || (user && authChecking)) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-xl px-6 py-4 text-sm text-slate-600">
          {user ? 'Verifying workspace authorization...' : 'Loading workspace...'}
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthLanding onSignIn={handleSignIn} errorMessage={authError} />;
  }

  if (!isAuthorized) {
    return (
      <AccessGateScreen
        user={user}
        expired={authExpired}
        accessExpiresAt={accessExpiresAt}
        onSignOut={handleSignOut}
      />
    );
  }

  const roleCapabilities = ROLE_DEFINITIONS[userRole] || ROLE_DEFINITIONS.regular_user;

  const sharedModalsAndToast = (
    <>
      {showWebhooksModal && (
        <WebhookConfigModal
          ownerId={user.uid}
          webhooks={webhooks}
          canEdit={roleCapabilities.canManageWebhooks}
          onSave={async (payload) => {
            const existing = payload.id ? webhooks.find((w) => w.id === payload.id) : undefined;
            await saveWebhook(user.uid, {
              ...payload,
              ownerId: existing?.ownerId || user.uid,
            });
            await refreshWorkspace(user.uid, isAdmin);
            showToast('Webhook endpoint saved.');
          }}
          onDelete={async (id) => {
            await deleteWebhook(id);
            await refreshWorkspace(user.uid, isAdmin);
            showToast('Webhook endpoint removed.');
          }}
          onBatchUpdate={async (ids, patch) => {
            const updatedCount = await batchUpdateWebhooks(ids, patch);
            await refreshWorkspace(user.uid, isAdmin);
            showToast(`Updated ${updatedCount} webhook endpoint(s).`);
          }}
          onBatchDelete={async (ids) => {
            const deletedCount = await batchDeleteWebhooks(ids);
            await refreshWorkspace(user.uid, isAdmin);
            showToast(`Deleted ${deletedCount} webhook endpoint(s).`);
          }}
          onClose={() => setShowWebhooksModal(false)}
        />
      )}

      {showExportConfigsModal && (
        <ExportConfigsModal
          userEmail={user.email || ''}
          dataSources={dataSources}
          surveys={surveys}
          webhooks={webhooks}
          onRestoreImport={async (bundle) => {
            const dsRes =
              bundle.dataSources.length > 0
                ? await batchSaveDataSources(user.uid, bundle.dataSources, dataSources)
                : { createdCount: 0, skippedCount: 0, createdSources: [] };

            const existingTitles = new Set(surveys.map((s) => s.title.trim().toLowerCase()));
            let surveysCreated = 0;
            for (const sv of bundle.surveys) {
              if (existingTitles.has(sv.title.trim().toLowerCase())) {
                continue;
              }
              await saveSurvey(user.uid, {
                title: sv.title,
                description: sv.description,
                status: sv.status,
                defaultSourceId: sv.defaultSourceId,
                completionMessage: sv.completionMessage,
                redirectUrl: sv.redirectUrl,
                externalUrl: sv.externalUrl || '',
                questions: sv.questions,
                themeAccentColor: 'slate',
                themeFont: 'sans',
                logoUrl: '',
              });
              existingTitles.add(sv.title.trim().toLowerCase());
              surveysCreated += 1;
            }

            await refreshWorkspace(user.uid, isAdmin);
            showToast(
              `Restored ${dsRes.createdCount} data source(s) and ${surveysCreated} survey(s).`
            );
            return {
              sourcesCreated: dsRes.createdCount,
              sourcesSkipped: dsRes.skippedCount,
              surveysCreated,
            };
          }}
          onClose={() => setShowExportConfigsModal(false)}
        />
      )}

      {showTeamRolesModal && (
        <TeamRolesModal
          currentUser={user}
          currentRole={userRole}
          onClose={() => setShowTeamRolesModal(false)}
          onRoleUpdated={async () => {
            const profile = await ensureUserProfile(user);
            setUserRole(profile.role);
            const sharedAdmin = profile.role === 'admin' || isAdminEmail(user.email);
            await refreshWorkspace(user.uid, sharedAdmin);
            showToast('Workspace permissions updated.');
          }}
        />
      )}

      {showCloudHostingModal && (
        <CloudHostingModal
          connections={hostingConnections}
          userEmail={user.email || ''}
          onSaveConnection={async (payload) => {
            const existing = payload.id
              ? hostingConnections.find((c) => c.id === payload.id)
              : undefined;
            await saveHostingConnection(user.uid, {
              ...payload,
              ownerId: existing?.ownerId || user.uid,
              addedBy: user.email || SYNCED_ADMIN_EMAILS[0],
            });
            showToast(`Saved ${payload.label} hosting connection.`);
          }}
          onDeleteConnection={async (connectionId) => {
            await deleteHostingConnection(connectionId);
            showToast('Hosting connection removed.');
          }}
          onAuthorizeOrigin={async (url, label) => {
            try {
              const candidate = /^https?:\/\//i.test(url) ? url : `https://${url}`;
              const parsed = new URL(candidate);
              const domain = parsed.host.toLowerCase();
              const origin = `${parsed.protocol}//${parsed.host}`;
              await saveAuthorizedDomain(user.uid, {
                domain,
                origin,
                label,
                category: 'app_runtime',
                status: 'authorized',
                addedBy: user.email || SYNCED_ADMIN_EMAILS.join(' & '),
              });
              await fetch('/api/security/domains/authorize', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  domain: origin,
                  label,
                  category: 'app_runtime',
                  addedBy: user.email || SYNCED_ADMIN_EMAILS.join(' & '),
                }),
              });
            } catch {
              // ignore malformed domain
            }
          }}
          onCopyText={(text, label) => {
            navigator.clipboard?.writeText(text).catch(() => undefined);
            showToast(label ? `${label} copied.` : 'Copied to clipboard.');
          }}
          onClose={() => setShowCloudHostingModal(false)}
        />
      )}

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 bg-slate-900 border border-slate-700 text-white text-sm px-4 py-3 rounded-lg shadow-lg flex items-center gap-3 max-w-sm"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="flex-1">{toastMessage}</span>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="text-slate-400 hover:text-white cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </>
  );

  if (activeTab === 'faul_app') {
    return (
      <>
        <FaulAppConsole
          user={user}
          userRole={userRole}
          isAdmin={isAdmin}
          routerAccessMode={routerAccessMode}
          allowedRouterIds={allowedRouterIds}
          accessExpiresAt={accessExpiresAt}
          userDataSources={dataSources}
          onSwitchWorkspaceTab={(tab, jumperSubTab) => {
            if (tab === 'jumpers' && jumperSubTab) {
              setJumperInitialTab(jumperSubTab);
            }
            setActiveTab(tab);
          }}
          onSaveDataSource={async (payload) => {
            await saveDataSource(user.uid, payload);
            await refreshWorkspace(user.uid, isAdmin);
            showToast(`Saved "${payload.name}" to Data Sources.`);
          }}
          onDeleteDataSource={async (sourceId) => {
            await deleteDataSource(sourceId);
            await refreshWorkspace(user.uid, isAdmin);
            showToast('Custom jumper deleted.');
          }}
          onBatchUpdateDataSources={async (sourceIds, patch) => {
            const count = await batchUpdateDataSources(sourceIds, patch, dataSources);
            await refreshWorkspace(user.uid, isAdmin);
            showToast(`Updated ${count} jumper(s).`);
          }}
          onBatchDeleteDataSources={async (sourceIds) => {
            const count = await batchDeleteDataSources(sourceIds);
            await refreshWorkspace(user.uid, isAdmin);
            showToast(`Deleted ${count} jumper(s).`);
          }}
          onOpenExportConfigs={() => setShowExportConfigsModal(true)}
          onOpenCloudHosting={() => setShowCloudHostingModal(true)}
          hostingConnectionsCount={hostingConnections.length}
          onCopyLink={handleCopyLink}
          onOpenWebhooks={() => setShowWebhooksModal(true)}
          onOpenTeamRoles={() => setShowTeamRolesModal(true)}
          onSignOut={handleSignOut}
        />
        {sharedModalsAndToast}
      </>
    );
  }

  const breadcrumb =
    activeTab === 'surveys'
      ? 'Workspace / Surveys'
      : activeTab === 'builder'
      ? `Workspace / Surveys / ${editingSurvey ? editingSurvey.title : 'New Survey'}`
      : activeTab === 'sources'
      ? 'Workspace / Data Sources'
      : activeTab === 'jumper_studio'
      ? 'Workspace / Interactive Jumper Studio'
      : activeTab === 'jumpers'
      ? isAdmin
        ? 'Workspace / SurveyDB-01 Jumper & Router Hub'
        : 'Workspace / Router Hub & E2E Studio'
      : activeTab === 'ratelimits'
      ? 'Workspace / Rate Limits & Chronological Audit Logs'
      : activeTab === 'security_audit'
      ? 'Workspace / Security & Access Audit Log'
      : activeTab === 'ai_chat'
      ? 'Workspace / Gemini AI Chat & Search'
      : 'Workspace / Analytics & Export';

  return (
    <WorkspaceLayout
      user={user}
      userRole={userRole}
      isAdmin={isAdmin}
      activeTab={activeTab}
      onSelectTab={(tab) => {
        if (tab !== 'builder') {
          setEditingSurvey(null);
        }
        if (tab === 'jumpers') {
          setJumperInitialTab('all');
        }
        setActiveTab(tab);
      }}
      breadcrumb={breadcrumb}
      onNewSurvey={handleNewSurvey}
      onOpenWebhooks={() => setShowWebhooksModal(true)}
      onOpenTeamRoles={() => setShowTeamRolesModal(true)}
      onOpenExportConfigs={() => setShowExportConfigsModal(true)}
      onOpenCloudHosting={() => setShowCloudHostingModal(true)}
      connectedHostingCount={hostingConnections.filter((c) => c.status === 'connected').length}
      onSignOut={handleSignOut}
      topSearchSlot={
        <GlobalSearchBar
          isAdmin={isAdmin}
          canManageSources={roleCapabilities.canManageDataSources}
          surveys={surveys}
          dataSources={dataSources}
          webhooks={webhooks}
          onOpenSurvey={(sv) => {
            setEditingSurvey(sv);
            setActiveTab('builder');
          }}
          onOpenSurveyAnalytics={(surveyId) => {
            setAnalyticsSurveyId(surveyId);
            setActiveTab('analytics');
          }}
          onOpenDataSources={() => setActiveTab('sources')}
          onOpenWebhooks={() => setShowWebhooksModal(true)}
          onOpenJumperHub={(tab) => {
            setJumperInitialTab(tab || 'all');
            setActiveTab('jumpers');
          }}
          onOpenJumperStudio={() => setActiveTab('jumper_studio')}
          onConnectRouterToDb={async (payload) => {
            await saveDataSource(user.uid, payload);
            await refreshWorkspace(user.uid, isAdmin);
            showToast(`Connected "${payload.name}" to Data Sources.`);
          }}
          onCopyLink={handleCopyLink}
        />
      }
      primaryAction={
        activeTab === 'surveys' && roleCapabilities.canManageSurveys
          ? { label: 'New Survey', onClick: handleNewSurvey }
          : undefined
      }
    >
      {activeTab === 'ratelimits' && (
        <RateLimitAndAuditConsole
          surveys={surveys}
          dataSources={dataSources}
          userEmail={user.email || ''}
          isAdmin={isAdmin}
          onOpenTeamRoles={() => setShowTeamRolesModal(true)}
          onCopyText={handleCopyLink}
        />
      )}

      {activeTab === 'security_audit' && isAdmin && (
        <SecurityAuditLogView
          isAdmin={isAdmin}
          onOpenTeamRoles={() => setShowTeamRolesModal(true)}
          onCopyText={handleCopyLink}
        />
      )}

      {activeTab === 'surveys' && (
        <SurveysList
          surveys={surveys}
          dataSources={dataSources}
          loading={loadingWorkspace}
          seeding={seeding}
          user={user}
          userRole={userRole}
          isAdmin={isAdmin}
          onCreateSurvey={handleNewSurvey}
          onSaveExternalSurvey={async (payload) => {
            const saved = await saveSurvey(user.uid, payload);
            await refreshWorkspace(user.uid, isAdmin);
            showToast(`External survey "${saved.title}" added.`);
            return saved;
          }}
          onLoadStarterPack={handleLoadStarterPack}
          onOpenProviderSurveys={() => {
            setJumperInitialTab('surveys');
            setActiveTab('jumpers');
          }}
          onOpenExportConfigs={() => setShowExportConfigsModal(true)}
          onEditSurvey={(survey) => {
            setEditingSurvey(survey);
            setActiveTab('builder');
          }}
          onOpenAnalytics={(surveyId) => {
            setAnalyticsSurveyId(surveyId);
            setActiveTab('analytics');
          }}
          onDeleteSurvey={async (surveyId) => {
            await deleteSurvey(surveyId);
            await refreshWorkspace(user.uid, isAdmin);
            showToast('Survey deleted.');
          }}
          onBatchUpdateSurveys={async (surveyIds, patch) => {
            const count = await batchUpdateSurveys(surveyIds, patch);
            await refreshWorkspace(user.uid, isAdmin);
            showToast(`Updated ${count} survey(s).`);
          }}
          onBatchDeleteSurveys={async (surveyIds) => {
            const count = await batchDeleteSurveys(surveyIds);
            await refreshWorkspace(user.uid, isAdmin);
            showToast(`Deleted ${count} survey(s).`);
          }}
          onCopyLink={handleCopyLink}
          onRefreshWorkspace={() => refreshWorkspace(user.uid, isAdmin)}
        />
      )}

      {activeTab === 'builder' && (
        <SurveyBuilder
          key={editingSurvey?.id || 'new'}
          initialSurvey={editingSurvey}
          dataSources={dataSources}
          onSave={async (payload) => {
            const existingOwnerId = editingSurvey?.ownerId;
            const saved = await saveSurvey(user.uid, {
              ...payload,
              ownerId: existingOwnerId || user.uid,
            });
            await refreshWorkspace(user.uid, isAdmin);
            setEditingSurvey(saved);
            showToast(
              saved.status === 'published'
                ? 'Survey published and live link ready.'
                : 'Survey draft saved.'
            );
            return saved;
          }}
          onBack={() => setActiveTab('surveys')}
          onCopyLink={handleCopyLink}
        />
      )}

      {activeTab === 'sources' && (
        <DataSourcesConsole
          dataSources={dataSources}
          surveys={surveys}
          loading={loadingWorkspace}
          user={user}
          userRole={userRole}
          onOpenJumperHub={() => {
            setJumperInitialTab('all');
            setActiveTab('jumpers');
          }}
          onOpenProviderSurveys={() => {
            setJumperInitialTab('surveys');
            setActiveTab('jumpers');
          }}
          onOpenExportConfigs={() => setShowExportConfigsModal(true)}
          onOpenCloudHosting={() => setShowCloudHostingModal(true)}
          hostingConnections={hostingConnections}
          onBatchImportSources={async (payloads) => {
            const res = await batchSaveDataSources(user.uid, payloads, dataSources);
            await refreshWorkspace(user.uid, isAdmin);
            showToast(
              `Imported ${res.createdCount} router module(s)${
                res.skippedCount > 0 ? ` (${res.skippedCount} duplicate skipped)` : ''
              }.`
            );
            return res;
          }}
          onBatchUpdateSources={async (sourceIds, patch) => {
            const count = await batchUpdateDataSources(sourceIds, patch, dataSources);
            await refreshWorkspace(user.uid, isAdmin);
            showToast(`Updated ${count} data source(s).`);
          }}
          onBatchDeleteSources={async (sourceIds) => {
            const count = await batchDeleteDataSources(sourceIds);
            await refreshWorkspace(user.uid, isAdmin);
            showToast(`Deleted ${count} data source(s).`);
          }}
          onSaveSource={async (payload) => {
            const existing = payload.id ? dataSources.find((d) => d.id === payload.id) : undefined;
            const saved = await saveDataSource(user.uid, {
              ...payload,
              ownerId: existing?.ownerId || user.uid,
            });
            await refreshWorkspace(user.uid, isAdmin);
            showToast('Data source module saved.');
            return saved;
          }}
          onDeleteSource={async (sourceId) => {
            await deleteDataSource(sourceId);
            await refreshWorkspace(user.uid, isAdmin);
            showToast('Data source removed.');
          }}
          onCopyLink={handleCopyLink}
        />
      )}

      {activeTab === 'jumper_studio' && (
        <JumperStudioDashboard
          isAdmin={isAdmin}
          userRole={userRole}
          currentUserId={user.uid}
          userDataSources={dataSources}
          initialMode={studioInitialMode}
          initialRouterId={studioInitialRouterId}
          onSaveDataSource={async (payload) => {
            await saveDataSource(user.uid, payload);
            await refreshWorkspace(user.uid, isAdmin);
            showToast(`Saved "${payload.name}" to Data Sources.`);
          }}
          onCopyLink={handleCopyLink}
          onOpenRouterHub={(tab) => {
            setJumperInitialTab(tab || 'all');
            setActiveTab('jumpers');
          }}
        />
      )}

      {activeTab === 'jumpers' && (
        <JumperHubConsole
          isAdmin={isAdmin}
          userRole={userRole}
          currentUserId={user.uid}
          userSurveys={surveys}
          userDataSources={dataSources}
          initialTab={jumperInitialTab}
          onOpenInStudio={(routerId, mode) => {
            setStudioInitialRouterId(routerId);
            setStudioInitialMode(mode);
            setActiveTab('jumper_studio');
          }}
          onImportToDatabase={async (payload) => {
            await saveDataSource(user.uid, payload);
            await refreshWorkspace(user.uid, isAdmin);
            showToast(`Connected "${payload.name}" in your Data Sources!`);
          }}
          onBatchImportToDatabase={async (payloads) => {
            const res = await batchSaveDataSources(user.uid, payloads, dataSources);
            await refreshWorkspace(user.uid, isAdmin);
            showToast(
              `Connected ${res.createdCount} router module(s) into your database${
                res.skippedCount > 0 ? ` (${res.skippedCount} already present)` : ''
              }!`
            );
          }}
          onImportProviderSurveys={async (templates) => {
            const res = await batchImportProviderSurveys(user.uid, templates, {
              existingSurveys: surveys,
              existingSources: dataSources,
              isAdmin,
            });
            await refreshWorkspace(user.uid, isAdmin);
            if (res.importedSurveyIds[0]) {
              setAnalyticsSurveyId(res.importedSurveyIds[0]);
            }
            showToast(
              `Imported ${res.importedSurveysCount} survey(s) & ${res.createdSourcesCount} linked router(s)!`
            );
            return res;
          }}
          onBatchUpdateDataSources={async (sourceIds, patch) => {
            const count = await batchUpdateDataSources(sourceIds, patch, dataSources);
            await refreshWorkspace(user.uid, isAdmin);
            showToast(`Updated ${count} data source(s).`);
          }}
          onBatchDeleteDataSources={async (sourceIds) => {
            const count = await batchDeleteDataSources(sourceIds);
            await refreshWorkspace(user.uid, isAdmin);
            showToast(`Deleted ${count} data source(s).`);
          }}
          onBatchUpdateSurveys={async (surveyIds, patch) => {
            const count = await batchUpdateSurveys(surveyIds, patch);
            await refreshWorkspace(user.uid, isAdmin);
            showToast(`Updated ${count} survey(s).`);
          }}
          onBatchDeleteSurveys={async (surveyIds) => {
            const count = await batchDeleteSurveys(surveyIds);
            await refreshWorkspace(user.uid, isAdmin);
            showToast(`Deleted ${count} survey(s).`);
          }}
          onCopyLink={handleCopyLink}
          onOpenSurvey={(surveyId) => {
            const found = surveys.find((s) => s.id === surveyId);
            if (found) {
              setEditingSurvey(found);
              setActiveTab('builder');
            }
          }}
          onRefreshWorkspace={() => refreshWorkspace(user.uid, isAdmin)}
        />
      )}

      {activeTab === 'analytics' && (
        <AnalyticsDashboard
          surveys={surveys}
          dataSources={dataSources}
          selectedSurveyId={analyticsSurveyId}
          userRole={userRole}
          token={token}
          onSelectSurvey={setAnalyticsSurveyId}
          onDeleteResponse={async (surveyId, responseId) => {
            await deleteSurveyResponse(surveyId, responseId);
            await refreshWorkspace(user.uid, isAdmin);
            showToast('Response record deleted.');
          }}
          onBatchDeleteResponses={async (surveyId, responseIds) => {
            const count = await batchDeleteSurveyResponses(surveyId, responseIds);
            await refreshWorkspace(user.uid, isAdmin);
            showToast(`Deleted ${count} response record(s).`);
          }}
          onOpenSurveys={() => setActiveTab('surveys')}
        />
      )}

      {activeTab === 'ai_chat' && (
        <GeminiChatWidget isAdmin={isAdmin} />
      )}

      {sharedModalsAndToast}
    </WorkspaceLayout>
  );
}

export default function App() {
  const publicSurveyId =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('survey')
      : null;

  return (
    <ErrorBoundary>
      {publicSurveyId ? (
        <PublicSurveyRunner surveyId={publicSurveyId} />
      ) : (
        <AppWorkspace />
      )}
    </ErrorBoundary>
  );
}
