/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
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
  PRIMARY_ADMIN_EMAIL,
  batchImportProviderSurveys,
  batchSaveDataSources,
  deleteDataSource,
  deleteSurvey,
  deleteSurveyResponse,
  deleteWebhook,
  ensureUserProfile,
  listUserDataSources,
  listUserSurveys,
  listWebhooks,
  loadStarterWorkspacePack,
  saveDataSource,
  saveSurvey,
  saveWebhook,
} from './lib/firestoreService';
import {
  ROLE_DEFINITIONS,
  type DataSourceDoc,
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

function AppWorkspace() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [userRole, setUserRole] = useState<UserRole>('regular_user');
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('faul_app');
  const [surveys, setSurveys] = useState<SurveyDoc[]>([]);
  const [dataSources, setDataSources] = useState<DataSourceDoc[]>([]);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const [webhooks, setWebhooks] = useState<WebhookConfig[]>([]);
  const [showWebhooksModal, setShowWebhooksModal] = useState(false);
  const [showTeamRolesModal, setShowTeamRolesModal] = useState(false);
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

  const syncWebhooksToServer = useCallback(async (uid: string, list: WebhookConfig[]) => {
    try {
      await fetch('/api/webhooks/register-owner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ownerId: uid,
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
  }, []);

  const refreshWorkspace = useCallback(async (uid: string) => {
    setLoadingWorkspace(true);
    try {
      const [loadedSurveys, loadedSources, loadedWh] = await Promise.all([
        listUserSurveys(uid),
        listUserDataSources(uid),
        listWebhooks(uid),
      ]);
      setSurveys(loadedSurveys);
      setDataSources(loadedSources);
      setWebhooks(loadedWh);
      void syncWebhooksToServer(uid, loadedWh);
      setAnalyticsSurveyId((prev) =>
        prev && loadedSurveys.some((s) => s.id === prev)
          ? prev
          : loadedSurveys[0]?.id || ''
      );
    } finally {
      setLoadingWorkspace(false);
    }
  }, [syncWebhooksToServer]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        const profile = await ensureUserProfile(nextUser);
        setUserRole(profile.role);
        await refreshWorkspace(nextUser.uid);
      } else {
        setUserRole('regular_user');
        setSurveys([]);
        setDataSources([]);
        setWebhooks([]);
      }
    });
    return unsubscribe;
  }, [refreshWorkspace]);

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
    await signOut(auth);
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
      await refreshWorkspace(user.uid);
      setAnalyticsSurveyId(surveyId);
      showToast('Sample survey, 3 data sources, and 18 responses loaded.');
    } finally {
      setSeeding(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-xl px-6 py-4 text-sm text-slate-600">
          Loading workspace...
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthLanding onSignIn={handleSignIn} errorMessage={authError} />;
  }

  const isAdmin =
    userRole === 'admin' || (user.email || '').toLowerCase() === PRIMARY_ADMIN_EMAIL;
  const roleCapabilities = ROLE_DEFINITIONS[userRole] || ROLE_DEFINITIONS.regular_user;

  const sharedModalsAndToast = (
    <>
      {showWebhooksModal && (
        <WebhookConfigModal
          ownerId={user.uid}
          webhooks={webhooks}
          canEdit={roleCapabilities.canManageWebhooks}
          onSave={async (payload) => {
            await saveWebhook(user.uid, payload);
            await refreshWorkspace(user.uid);
            showToast('Webhook endpoint saved.');
          }}
          onDelete={async (id) => {
            await deleteWebhook(id);
            await refreshWorkspace(user.uid);
            showToast('Webhook endpoint removed.');
          }}
          onClose={() => setShowWebhooksModal(false)}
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
            await refreshWorkspace(user.uid);
            showToast('Workspace permissions updated.');
          }}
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
          userDataSources={dataSources}
          onSwitchWorkspaceTab={(tab, jumperSubTab) => {
            if (tab === 'jumpers' && jumperSubTab) {
              setJumperInitialTab(jumperSubTab);
            }
            setActiveTab(tab);
          }}
          onSaveDataSource={async (payload) => {
            await saveDataSource(user.uid, payload);
            await refreshWorkspace(user.uid);
            showToast(`Saved "${payload.name}" to Data Sources.`);
          }}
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
        ? 'Workspace / FAUL.APP Jumper & Router Hub'
        : 'Workspace / Router Hub & E2E Studio'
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
            await refreshWorkspace(user.uid);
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
            await refreshWorkspace(user.uid);
            showToast(`External survey "${saved.title}" added.`);
            return saved;
          }}
          onLoadStarterPack={handleLoadStarterPack}
          onOpenProviderSurveys={() => {
            setJumperInitialTab('surveys');
            setActiveTab('jumpers');
          }}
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
            await refreshWorkspace(user.uid);
            showToast('Survey deleted.');
          }}
          onCopyLink={handleCopyLink}
          onRefreshWorkspace={() => refreshWorkspace(user.uid)}
        />
      )}

      {activeTab === 'builder' && (
        <SurveyBuilder
          key={editingSurvey?.id || 'new'}
          initialSurvey={editingSurvey}
          dataSources={dataSources}
          onSave={async (payload) => {
            const saved = await saveSurvey(user.uid, payload);
            await refreshWorkspace(user.uid);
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
          onBatchImportSources={async (payloads) => {
            const res = await batchSaveDataSources(user.uid, payloads, dataSources);
            await refreshWorkspace(user.uid);
            showToast(
              `Imported ${res.createdCount} router module(s)${
                res.skippedCount > 0 ? ` (${res.skippedCount} duplicate skipped)` : ''
              }.`
            );
            return res;
          }}
          onSaveSource={async (payload) => {
            const saved = await saveDataSource(user.uid, payload);
            await refreshWorkspace(user.uid);
            showToast('Data source module saved.');
            return saved;
          }}
          onDeleteSource={async (sourceId) => {
            await deleteDataSource(sourceId);
            await refreshWorkspace(user.uid);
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
            await refreshWorkspace(user.uid);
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
            await refreshWorkspace(user.uid);
            showToast(`Connected "${payload.name}" in your Data Sources!`);
          }}
          onBatchImportToDatabase={async (payloads) => {
            const res = await batchSaveDataSources(user.uid, payloads, dataSources);
            await refreshWorkspace(user.uid);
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
            await refreshWorkspace(user.uid);
            if (res.importedSurveyIds[0]) {
              setAnalyticsSurveyId(res.importedSurveyIds[0]);
            }
            showToast(
              `Imported ${res.importedSurveysCount} survey(s) & ${res.createdSourcesCount} linked router(s)!`
            );
            return res;
          }}
          onCopyLink={handleCopyLink}
          onOpenSurvey={(surveyId) => {
            const found = surveys.find((s) => s.id === surveyId);
            if (found) {
              setEditingSurvey(found);
              setActiveTab('builder');
            }
          }}
          onRefreshWorkspace={() => refreshWorkspace(user.uid)}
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
            await refreshWorkspace(user.uid);
            showToast('Response record deleted.');
          }}
          onOpenSurveys={() => setActiveTab('surveys')}
        />
      )}

      {activeTab === 'ai_chat' && (
        <GeminiChatWidget />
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
