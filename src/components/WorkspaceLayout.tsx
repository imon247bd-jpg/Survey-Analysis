import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Activity,
  AppWindow,
  BarChart3,
  Bell,
  Bot,
  Cloud,
  Download,
  FileSpreadsheet,
  GitBranch,
  LogOut,
  Menu,
  Plus,
  Shield,
  SlidersHorizontal,
  X,
  Zap,
} from 'lucide-react';
import { ROLE_DEFINITIONS, type UserRole, type WorkspaceTab } from '../types/survey';

interface WorkspaceLayoutProps {
  user: User;
  userRole: UserRole;
  isAdmin: boolean;
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  breadcrumb: string;
  primaryAction?: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
  };
  secondaryAction?: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
  };
  onNewSurvey: () => void;
  onOpenWebhooks?: () => void;
  onOpenTeamRoles?: () => void;
  onOpenExportConfigs?: () => void;
  onOpenCloudHosting?: () => void;
  connectedHostingCount?: number;
  onSignOut: () => void;
  topSearchSlot?: React.ReactNode;
  children: React.ReactNode;
}

const BASE_NAV_ITEMS: { id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'faul_app', label: 'SurveyDB-01', icon: AppWindow },
  { id: 'surveys', label: 'Surveys', icon: FileSpreadsheet },
  { id: 'sources', label: 'Data Sources', icon: GitBranch },
  { id: 'jumper_studio', label: 'Jumper Studio', icon: SlidersHorizontal },
  { id: 'jumpers', label: 'Router Hub', icon: Zap },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'ratelimits', label: 'Rate Limits & Audits', icon: Activity },
  { id: 'security_audit', label: 'Security & Logins', icon: Shield },
  { id: 'ai_chat', label: 'Gemini AI Chat', icon: Bot },
];

export function WorkspaceLayout({
  user,
  userRole,
  isAdmin,
  activeTab,
  onSelectTab,
  breadcrumb,
  primaryAction,
  secondaryAction,
  onNewSurvey,
  onOpenWebhooks,
  onOpenTeamRoles,
  onOpenExportConfigs,
  onOpenCloudHosting,
  connectedHostingCount = 0,
  onSignOut,
  topSearchSlot,
  children,
}: WorkspaceLayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const roleSpec = ROLE_DEFINITIONS[userRole] || ROLE_DEFINITIONS.regular_user;

  const initials = (user.displayName || user.email || 'U')
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
            onSelectTab('surveys');
            setMobileMenuOpen(false);
          }}
          className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
        >
          SurveySource Studio
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
          aria-label="Close navigation menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {isAdmin && roleSpec.canManageSurveys && (
        <div className="p-4">
          <button
            type="button"
            onClick={() => {
              onNewSurvey();
              setMobileMenuOpen(false);
            }}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>New Survey</span>
          </button>
        </div>
      )}

      <nav className="px-3 space-y-1 flex-1 pt-2" aria-label="Workspace navigation">
        {BASE_NAV_ITEMS.filter((item) => isAdmin || item.id === 'faul_app').map((item) => {
          const Icon = item.icon;
          const label =
            item.id === 'jumpers' && isAdmin
              ? 'Jumper Hub'
              : item.id === 'faul_app' && isAdmin
              ? 'FAUL.APP'
              : item.label;
          const isActive =
            activeTab === item.id || (activeTab === 'builder' && item.id === 'surveys');
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                isActive
                  ? 'bg-slate-100 text-slate-900'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{label}</span>
            </button>
          );
        })}

        {onOpenWebhooks && (
          <button
            type="button"
            onClick={() => {
              onOpenWebhooks();
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center gap-3 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 rounded-lg transition-colors whitespace-nowrap cursor-pointer mt-4"
          >
            <Bell className="w-4 h-4 shrink-0 text-slate-500" />
            <span>Webhooks & Slack</span>
          </button>
        )}

        {onOpenTeamRoles && (
          <button
            type="button"
            onClick={() => {
              onOpenTeamRoles();
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center gap-3 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Shield className="w-4 h-4 shrink-0 text-slate-500" />
            <span>User & Permissions</span>
          </button>
        )}

        {onOpenCloudHosting && (
          <button
            type="button"
            onClick={() => {
              onOpenCloudHosting();
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <span className="inline-flex items-center gap-3">
              <Cloud className="w-4 h-4 shrink-0 text-sky-500" />
              <span>Cloud Hosting</span>
            </span>
            {connectedHostingCount > 0 && (
              <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-emerald-100 text-emerald-700">
                {connectedHostingCount}
              </span>
            )}
          </button>
        )}
      </nav>

      <div className="p-4 border-t border-slate-200">
        <div className="flex items-center gap-3 mb-3">
          {user.photoURL ? (
            <img
              src={user.photoURL}
              alt={user.displayName || 'Workspace user'}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-full border border-slate-200 object-cover shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded-full bg-slate-900 text-white text-xs font-semibold flex items-center justify-center shrink-0">
              {initials}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-slate-900 truncate">
              {user.displayName || 'Researcher'}
            </p>
            <p className="text-[11px] font-mono text-slate-500 truncate">
              {roleSpec.label}
            </p>
            <p className="text-xs text-slate-500 truncate">{user.email}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 bg-white border-r border-slate-200 shrink-0 sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-white border-r border-slate-200 h-full z-10">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0 shrink">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-medium text-slate-600 truncate hidden md:inline">
              {breadcrumb}
            </span>
          </div>

          {topSearchSlot}

          <div className="flex items-center gap-3 shrink-0">
            {onOpenExportConfigs && (
              <button
                type="button"
                onClick={onOpenExportConfigs}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-slate-500" />
                <span className="hidden sm:inline">Export Configs</span>
              </button>
            )}
            {secondaryAction && (
              <button
                type="button"
                onClick={secondaryAction.onClick}
                disabled={secondaryAction.disabled}
                className="px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {secondaryAction.label}
              </button>
            )}
            {primaryAction && (
              <button
                type="button"
                onClick={primaryAction.onClick}
                disabled={primaryAction.disabled}
                className="px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {primaryAction.label}
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1320px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
