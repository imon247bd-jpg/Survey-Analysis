import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bot,
  Code,
  Copy,
  Database,
  Download,
  ExternalLink,
  FilePlus2,
  Link2,
  Pencil,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { ROLE_DEFINITIONS, type DataSourceDoc, type SurveyDoc, type SurveyQuestion, type SurveyStatus, type UserRole } from '../types/survey';
import { isAdminEmail } from '../lib/firestoreService';
import {
  buildWorkspaceConfigBundle,
  downloadJsonBundle,
  exportCatalogToCsvTables,
} from '../lib/configExporter';
import { buildTrackedSurveyUrl, formatDateShort } from '../lib/urlRouter';
import { AutoCompleterModal } from './AutoCompleterModal';
import { BulkActionBar } from './BulkActionBar';
import { ExternalSurveyModal } from './ExternalSurveyModal';
import { LiveActivityTicker } from './LiveActivityTicker';
import { BaulSyncConsoleWidget } from './BaulSyncConsoleWidget';

interface SurveysListProps {
  surveys: SurveyDoc[];
  dataSources: DataSourceDoc[];
  loading: boolean;
  seeding: boolean;
  user?: User | null;
  userRole?: UserRole;
  isAdmin?: boolean;
  onCreateSurvey: () => void;
  onSaveExternalSurvey?: (payload: {
    title: string;
    description: string;
    status: SurveyStatus;
    defaultSourceId: string;
    completionMessage: string;
    redirectUrl: string;
    externalUrl: string;
    questions: SurveyQuestion[];
    themeAccentColor: string;
    themeFont: string;
    logoUrl: string;
  }) => Promise<SurveyDoc>;
  onLoadStarterPack: () => void;
  onOpenProviderSurveys?: () => void;
  onOpenExportConfigs?: () => void;
  onEditSurvey: (survey: SurveyDoc) => void;
  onOpenAnalytics: (surveyId: string) => void;
  onDeleteSurvey: (surveyId: string) => Promise<void>;
  onBatchUpdateSurveys?: (
    surveyIds: string[],
    patch: {
      status?: SurveyStatus;
      defaultSourceId?: string;
      completionMessage?: string;
      redirectUrl?: string;
    }
  ) => Promise<void>;
  onBatchDeleteSurveys?: (surveyIds: string[]) => Promise<void>;
  onCopyLink: (url: string) => void;
  onRefreshWorkspace: () => void;
}

const STATUS_FILTERS: { id: 'all' | SurveyStatus; label: string }[] = [
  { id: 'all', label: 'All Surveys' },
  { id: 'published', label: 'Published' },
  { id: 'draft', label: 'Draft' },
  { id: 'archived', label: 'Archived' },
];

export function SurveysList({
  surveys,
  dataSources,
  loading,
  seeding,
  user,
  userRole = 'regular_user',
  isAdmin: isAdminProp,
  onCreateSurvey,
  onSaveExternalSurvey,
  onLoadStarterPack,
  onOpenProviderSurveys,
  onOpenExportConfigs,
  onEditSurvey,
  onOpenAnalytics,
  onDeleteSurvey,
  onBatchUpdateSurveys,
  onBatchDeleteSurveys,
  onCopyLink,
  onRefreshWorkspace,
}: SurveysListProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | SurveyStatus>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Multi-select bulk actions state
  const [selectedSurveyIds, setSelectedSurveyIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkSourceId, setBulkSourceId] = useState('');
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(false);
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkEditStatus, setBulkEditStatus] = useState<'skip' | SurveyStatus>('skip');
  const [bulkEditSourceId, setBulkEditSourceId] = useState<'__skip__' | string>('__skip__');
  const [bulkEditCompletionMessage, setBulkEditCompletionMessage] = useState('');
  const [bulkEditRedirectUrl, setBulkEditRedirectUrl] = useState('');

  // Embed Modal State
  const [embedModalSurvey, setEmbedModalSurvey] = useState<SurveyDoc | null>(null);
  const [embedWidth, setEmbedWidth] = useState('100%');
  const [embedHeight, setEmbedHeight] = useState('650px');
  const [embedOrigin, setEmbedOrigin] = useState(
    typeof window !== 'undefined' ? window.location.origin : ''
  );
  const [embedBrand, setEmbedBrand] = useState('');
  const [embedCompactMode, setEmbedCompactMode] = useState(true);

  // Auto-Completer Modal State
  const [completerSurvey, setCompleterSurvey] = useState<SurveyDoc | null>(null);

  // External URL Survey Modal State
  const [showExternalModal, setShowExternalModal] = useState(false);

  useEffect(() => {
    const valid = new Set(surveys.map((s) => s.id));
    setSelectedSurveyIds((prev) => {
      const next = new Set(Array.from(prev).filter((id) => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [surveys]);

  const sourceMap = useMemo(() => {
    const map = new Map<string, DataSourceDoc>();
    dataSources.forEach((s) => map.set(s.id, s));
    return map;
  }, [dataSources]);

  const filteredSurveys = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return surveys.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (!term) return true;
      return (
        s.title.toLowerCase().includes(term) ||
        s.description.toLowerCase().includes(term)
      );
    });
  }, [surveys, searchTerm, statusFilter]);

  const handleConfirmDelete = async (surveyId: string) => {
    setDeletingId(surveyId);
    try {
      await onDeleteSurvey(surveyId);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-10 bg-white border border-slate-200 rounded-lg animate-pulse" />
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
          {[1, 2, 3].map((n) => (
            <div key={n} className="p-5 flex items-center justify-between gap-4">
              <div className="space-y-2 flex-1">
                <div className="h-4 w-64 bg-slate-100 rounded animate-pulse" />
                <div className="h-3 w-40 bg-slate-100 rounded animate-pulse" />
              </div>
              <div className="h-8 w-36 bg-slate-100 rounded animate-pulse" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  const cleanEmbedOrigin = (embedOrigin || window.location.origin).replace(/\/+$/, '');
  const embedBrandQuery = embedBrand.trim()
    ? `&brand=${encodeURIComponent(embedBrand.trim())}`
    : '';
  const embedModeQuery = embedCompactMode ? '&embed=1' : '';
  const embedSnippet = embedModalSurvey
    ? `<iframe src="${cleanEmbedOrigin}/?survey=${embedModalSurvey.id}${embedModeQuery}${embedBrandQuery}" width="${embedWidth}" height="${embedHeight}" frameborder="0" style="border:none;max-width:900px;margin:0 auto;display:block;border-radius:12px;box-shadow:0 4px 12px rgba(0,0,0,0.08);" title="${embedModalSurvey.title.replace(/"/g, '&quot;')}"></iframe>`
    : '';

  const isAdmin =
    isAdminProp ?? (isAdminEmail(user?.email) || userRole === 'admin');
  const canManageSurveys = ROLE_DEFINITIONS[userRole]?.canManageSurveys ?? true;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            Surveys
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Create questionnaires, attach data source routers, and publish live respondent links.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {onOpenExportConfigs && (
            <button
              type="button"
              onClick={onOpenExportConfigs}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-4 h-4 text-slate-600" />
              <span>Export Configs</span>
            </button>
          )}
          {canManageSurveys && (
            <>
              {onSaveExternalSurvey && (
                <button
                  type="button"
                  onClick={() => setShowExternalModal(true)}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-semibold text-slate-900 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Link2 className="w-4 h-4 text-indigo-600" />
                  <span>Add External Survey (URL)</span>
                </button>
              )}
              {onOpenProviderSurveys && (
                <button
                  type="button"
                  onClick={onOpenProviderSurveys}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-semibold text-slate-900 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-4 h-4 text-slate-600" />
                  <span>Import Provider Surveys</span>
                </button>
              )}
              <button
                type="button"
                onClick={onLoadStarterPack}
                disabled={seeding}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Database className="w-4 h-4 text-slate-500" />
                <span>{seeding ? 'Loading Sample Data...' : 'Load Sample Dataset'}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Realtime Activity Ticker & Baul Sync Console (Admin Only) */}
      {isAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-12">
            <LiveActivityTicker surveys={surveys} dataSources={dataSources} />
          </div>
          <div className="lg:col-span-12">
            <BaulSyncConsoleWidget />
          </div>
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
          {STATUS_FILTERS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search surveys..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-400"
          />
        </div>
      </div>

      {surveys.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <h2 className="font-display text-lg font-semibold text-slate-900 mb-2">
            No surveys created yet
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto mb-6">
            Start by building a blank survey from scratch or load the sample survey, router modules, and 18 pre-populated responses to test analytics and CSV export right away.
          </p>
          {canManageSurveys && (
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={onCreateSurvey}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <FilePlus2 className="w-4 h-4" />
                <span>Create Blank Survey</span>
              </button>
              {onSaveExternalSurvey && (
                <button
                  type="button"
                  onClick={() => setShowExternalModal(true)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-900 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <Link2 className="w-4 h-4 text-indigo-600" />
                  <span>Add External Survey (URL)</span>
                </button>
              )}
              {onOpenProviderSurveys && (
                <button
                  type="button"
                  onClick={onOpenProviderSurveys}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-900 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Import Provider Surveys</span>
                </button>
              )}
              <button
                type="button"
                onClick={onLoadStarterPack}
                disabled={seeding}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Database className="w-4 h-4" />
                <span>{seeding ? 'Loading Sample Data...' : 'Load Sample Survey & Data'}</span>
              </button>
            </div>
          )}
        </div>
      ) : filteredSurveys.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
          <p className="text-sm text-slate-600">
            No surveys match your current search or status filter.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-3 pl-5 pr-2 w-9">
                      <input
                        type="checkbox"
                        checked={
                          filteredSurveys.length > 0 &&
                          filteredSurveys.every((s) => selectedSurveyIds.has(s.id))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedSurveyIds(new Set(filteredSurveys.map((s) => s.id)));
                          } else {
                            setSelectedSurveyIds(new Set());
                          }
                          setBulkDeleteConfirm(false);
                        }}
                        aria-label="Select all visible surveys"
                        className="rounded border-slate-300 text-slate-900 cursor-pointer"
                      />
                    </th>
                    <th className="py-3 px-4">Survey</th>
                    <th className="py-3 px-4 whitespace-nowrap">Status</th>
                    <th className="py-3 px-4 whitespace-nowrap">Data Source</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Questions</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Responses</th>
                    <th className="py-3 px-4 whitespace-nowrap">Updated</th>
                    <th className="py-3 px-5 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filteredSurveys.map((survey) => {
                    const defaultSource = survey.defaultSourceId
                      ? sourceMap.get(survey.defaultSourceId)
                      : undefined;
                    const shareUrl = buildTrackedSurveyUrl(survey.id, defaultSource);
                    const isSelected = selectedSurveyIds.has(survey.id);

                    const statusStyle =
                      survey.status === 'published'
                        ? 'text-emerald-700'
                        : survey.status === 'draft'
                        ? 'text-amber-700'
                        : 'text-slate-500';
                    const statusLabel =
                      survey.status === 'published'
                        ? 'Published'
                        : survey.status === 'draft'
                        ? 'Draft'
                        : 'Archived';

                    return (
                      <tr
                        key={survey.id}
                        className={`hover:bg-slate-50/70 transition-colors ${
                          isSelected ? 'bg-slate-50' : ''
                        }`}
                      >
                        <td className="py-3.5 pl-5 pr-2 align-top">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={(e) => {
                              setSelectedSurveyIds((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(survey.id);
                                else next.delete(survey.id);
                                return next;
                              });
                              setBulkDeleteConfirm(false);
                            }}
                            aria-label={`Select ${survey.title}`}
                            className="rounded border-slate-300 text-slate-900 cursor-pointer mt-1"
                          />
                        </td>
                        <td className="py-3.5 px-4 min-w-[240px]">
                          <div className="flex items-center gap-2 flex-wrap">
                            <button
                              type="button"
                              onClick={() => onEditSurvey(survey)}
                              className="font-medium text-slate-900 hover:underline text-left cursor-pointer"
                            >
                              {survey.title}
                            </button>
                            {survey.externalUrl && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-mono text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded">
                                <Link2 className="w-3 h-3" />
                                External URL
                              </span>
                            )}
                          </div>
                          {survey.externalUrl && (
                            <p className="text-[11px] font-mono text-slate-500 truncate max-w-md mt-0.5">
                              {survey.externalUrl}
                            </p>
                          )}
                          {survey.description && (
                            <p className="text-xs text-slate-500 truncate max-w-md mt-0.5">
                              {survey.description}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className={`text-xs font-semibold ${statusStyle}`}>
                            {statusLabel}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                          {defaultSource ? defaultSource.name : 'Direct Link'}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-700 tabular-nums">
                          {survey.questions.length}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-xs font-medium text-slate-900 tabular-nums">
                          {survey.responseCount ?? 0}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-500 whitespace-nowrap tabular-nums">
                          {formatDateShort(survey.updatedAt)}
                        </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        {confirmDeleteId === survey.id ? (
                          <div className="inline-flex items-center gap-2">
                            <span className="text-xs text-red-700 font-medium">Delete?</span>
                            <button
                              type="button"
                              onClick={() => handleConfirmDelete(survey.id)}
                              disabled={deletingId === survey.id}
                              className="px-2.5 py-1 text-xs font-medium text-white bg-red-600 rounded hover:bg-red-700 cursor-pointer"
                            >
                              {deletingId === survey.id ? '...' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            {canManageSurveys && (
                              <button
                                type="button"
                                onClick={() => onEditSurvey(survey)}
                                className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                                title="Edit survey"
                                aria-label={`Edit ${survey.title}`}
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onOpenAnalytics(survey.id)}
                              className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                              title="View analytics"
                              aria-label={`View analytics for ${survey.title}`}
                            >
                              <BarChart3 className="w-4 h-4" />
                            </button>
                            {canManageSurveys && (
                              <button
                                type="button"
                                onClick={() => setCompleterSurvey(survey)}
                                className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                                title="Auto-complete / Simulate survey responses"
                                aria-label={`Simulate responses for ${survey.title}`}
                              >
                                <Bot className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setEmbedModalSurvey(survey)}
                              className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                              title="Generate iframe embed code"
                              aria-label={`Embed ${survey.title}`}
                            >
                              <Code className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onCopyLink(shareUrl)}
                              className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                              title="Copy live shareable link"
                              aria-label={`Copy shareable link for ${survey.title}`}
                            >
                              <Copy className="w-4 h-4" />
                            </button>
                            <a
                              href={shareUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                              title="Open live survey runner"
                              aria-label={`Open live runner for ${survey.title}`}
                            >
                              <ExternalLink className="w-4 h-4" />
                            </a>
                            {canManageSurveys && (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(survey.id)}
                                className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors cursor-pointer"
                                title="Delete survey"
                                aria-label={`Delete ${survey.title}`}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {selectedSurveyIds.size > 0 && (
          <BulkActionBar
            selectedCount={selectedSurveyIds.size}
            entityLabel="survey(s)"
            variant="light"
            onClearSelection={() => {
              setSelectedSurveyIds(new Set());
              setBulkDeleteConfirm(false);
            }}
          >
            {canManageSurveys && onBatchUpdateSurveys && (
              <>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={async () => {
                    setBulkBusy(true);
                    try {
                      await onBatchUpdateSurveys(Array.from(selectedSurveyIds), {
                        status: 'published',
                      });
                      setSelectedSurveyIds(new Set());
                    } finally {
                      setBulkBusy(false);
                    }
                  }}
                  className="px-2.5 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Publish
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={async () => {
                    setBulkBusy(true);
                    try {
                      await onBatchUpdateSurveys(Array.from(selectedSurveyIds), {
                        status: 'draft',
                      });
                      setSelectedSurveyIds(new Set());
                    } finally {
                      setBulkBusy(false);
                    }
                  }}
                  className="px-2.5 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Set Draft
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={async () => {
                    setBulkBusy(true);
                    try {
                      await onBatchUpdateSurveys(Array.from(selectedSurveyIds), {
                        status: 'archived',
                      });
                      setSelectedSurveyIds(new Set());
                    } finally {
                      setBulkBusy(false);
                    }
                  }}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Archive
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => {
                    setBulkEditStatus('skip');
                    setBulkEditSourceId('__skip__');
                    setBulkEditCompletionMessage('');
                    setBulkEditRedirectUrl('');
                    setBulkEditOpen(true);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Bulk Edit...</span>
                </button>
                {dataSources.length > 0 && (
                  <div className="inline-flex items-center gap-1">
                    <select
                      value={bulkSourceId}
                      onChange={(e) => setBulkSourceId(e.target.value)}
                      aria-label="Bulk assign default data source"
                      className="px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 max-w-[160px]"
                    >
                      <option value="">Assign Source...</option>
                      {dataSources.map((ds) => (
                        <option key={ds.id} value={ds.id}>
                          {ds.name}
                        </option>
                      ))}
                    </select>
                    {bulkSourceId && (
                      <button
                        type="button"
                        disabled={bulkBusy}
                        onClick={async () => {
                          setBulkBusy(true);
                          try {
                            await onBatchUpdateSurveys(Array.from(selectedSurveyIds), {
                              defaultSourceId: bulkSourceId,
                            });
                            setBulkSourceId('');
                            setSelectedSurveyIds(new Set());
                          } finally {
                            setBulkBusy(false);
                          }
                        }}
                        className="px-2.5 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Assign
                      </button>
                    )}
                  </div>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => {
                const selected = surveys.filter((s) => selectedSurveyIds.has(s.id));
                const bundle = buildWorkspaceConfigBundle({
                  exportedBy: user?.email || 'admin',
                  dataSources: [],
                  surveys: selected,
                  webhooks: [],
                  routers: [],
                });
                downloadJsonBundle(bundle, `selected-surveys-${selected.length}.json`);
              }}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Export JSON
            </button>
            <button
              type="button"
              onClick={() => {
                const selected = surveys.filter((s) => selectedSurveyIds.has(s.id));
                exportCatalogToCsvTables({
                  table: 'surveys',
                  dataSources,
                  surveys: selected,
                  webhooks: [],
                });
              }}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Export CSV
            </button>

            {canManageSurveys && onBatchDeleteSurveys && (
              bulkDeleteConfirm ? (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={async () => {
                      setBulkBusy(true);
                      try {
                        await onBatchDeleteSurveys(Array.from(selectedSurveyIds));
                        setSelectedSurveyIds(new Set());
                        setBulkDeleteConfirm(false);
                      } finally {
                        setBulkBusy(false);
                      }
                    }}
                    className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {bulkBusy ? 'Deleting...' : `Confirm Delete (${selectedSurveyIds.size})`}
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

      {/* Embed Survey Modal */}
      {embedModalSurvey && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white border border-slate-200 rounded-xl max-w-xl w-full p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <Code className="w-5 h-5 text-slate-700" />
                <h2 className="font-display text-base font-bold text-slate-900">
                  Embed Survey on External Website
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setEmbedModalSurvey(null)}
                className="p-1 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-sm text-slate-600 leading-relaxed">
              Copy and paste this HTML iframe snippet into any web page or blog to render the live survey seamlessly.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Custom Domain Origin
                </label>
                <input
                  type="url"
                  value={embedOrigin}
                  onChange={(e) => setEmbedOrigin(e.target.value)}
                  placeholder="https://surveys.yourdomain.com"
                  className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-md font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Custom Header Brand (Optional)
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={embedBrand}
                  onChange={(e) => setEmbedBrand(e.target.value)}
                  placeholder="e.g., Research Panel"
                  className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Width
                </label>
                <input
                  type="text"
                  value={embedWidth}
                  onChange={(e) => setEmbedWidth(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-md font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Height
                </label>
                <input
                  type="text"
                  value={embedHeight}
                  onChange={(e) => setEmbedHeight(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-md font-mono"
                />
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={embedCompactMode}
                onChange={(e) => setEmbedCompactMode(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Compact frameless iframe mode (&amp;embed=1)</span>
            </label>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                HTML Embed Snippet
              </label>
              <textarea
                rows={4}
                readOnly
                value={embedSnippet}
                className="w-full p-3 font-mono text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 select-all"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setEmbedModalSurvey(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => onCopyLink(embedSnippet)}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                <Copy className="w-4 h-4" />
                <span>Copy Embed Code</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Auto-Completer Modal */}
      {completerSurvey && (
        <AutoCompleterModal
          survey={completerSurvey}
          dataSources={dataSources}
          onClose={() => setCompleterSurvey(null)}
          onCompleted={() => {
            onRefreshWorkspace();
          }}
        />
      )}

      {/* Bulk Edit Surveys Modal */}
      {bulkEditOpen && onBatchUpdateSurveys && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Bulk Edit {selectedSurveyIds.size} Survey(s)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Leave any field unchanged to preserve each survey&apos;s current setting.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkEditOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
                aria-label="Close bulk edit modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Status Override
                </label>
                <select
                  value={bulkEditStatus}
                  onChange={(e) => setBulkEditStatus(e.target.value as 'skip' | SurveyStatus)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="skip">Keep existing status</option>
                  <option value="published">Published</option>
                  <option value="draft">Draft</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Default Data Source
                </label>
                <select
                  value={bulkEditSourceId}
                  onChange={(e) => setBulkEditSourceId(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="__skip__">Keep existing source</option>
                  <option value="">Direct Link (Unlink Source)</option>
                  {dataSources.map((ds) => (
                    <option key={ds.id} value={ds.id}>
                      {ds.name} ({ds.status})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Completion Redirect URL (optional)
              </label>
              <input
                type="url"
                value={bulkEditRedirectUrl}
                onChange={(e) => setBulkEditRedirectUrl(e.target.value)}
                placeholder="https://router.example.com/complete?psid={psid}"
                className="w-full px-3 py-2 font-mono text-xs border border-slate-200 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Completion Message Override (optional)
              </label>
              <textarea
                rows={2}
                value={bulkEditCompletionMessage}
                onChange={(e) => setBulkEditCompletionMessage(e.target.value)}
                placeholder="Leave blank to keep existing completion message"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setBulkEditOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={async () => {
                  const patch: Parameters<typeof onBatchUpdateSurveys>[1] = {};
                  if (bulkEditStatus !== 'skip') patch.status = bulkEditStatus;
                  if (bulkEditSourceId !== '__skip__') patch.defaultSourceId = bulkEditSourceId;
                  if (bulkEditRedirectUrl.trim()) patch.redirectUrl = bulkEditRedirectUrl.trim();
                  if (bulkEditCompletionMessage.trim()) {
                    patch.completionMessage = bulkEditCompletionMessage.trim();
                  }
                  if (Object.keys(patch).length === 0) {
                    setBulkEditOpen(false);
                    return;
                  }
                  setBulkBusy(true);
                  try {
                    await onBatchUpdateSurveys(Array.from(selectedSurveyIds), patch);
                    setBulkEditOpen(false);
                    setSelectedSurveyIds(new Set());
                  } finally {
                    setBulkBusy(false);
                  }
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {bulkBusy ? 'Updating...' : `Apply to ${selectedSurveyIds.size} Survey(s)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add External Survey Modal */}
      {showExternalModal && onSaveExternalSurvey && (
        <ExternalSurveyModal
          dataSources={dataSources}
          onSaveExternalSurvey={onSaveExternalSurvey}
          onClose={() => setShowExternalModal(false)}
        />
      )}
    </div>
  );
}
