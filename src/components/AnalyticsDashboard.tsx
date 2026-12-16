import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import { Bot, CheckSquare, Download, Filter, Grid, RotateCcw, Search, Sparkles, Trash2, Users } from 'lucide-react';
import {
  ROLE_DEFINITIONS,
  type SurveyDoc,
  type SurveyQuestion,
  type SurveyResponseDoc,
  type UserRole,
} from '../types/survey';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  formatDateShort,
  formatTimestampIso,
  generateCsvFromResponses,
  triggerCsvDownload,
} from '../lib/urlRouter';
import { CrossTabulationView } from './CrossTabulationView';
import { ContactsTasksPanel } from './ContactsTasksPanel';

interface AnalyticsDashboardProps {
  surveys: SurveyDoc[];
  selectedSurveyId: string;
  userRole?: UserRole;
  token?: string | null;
  onSelectSurvey: (surveyId: string) => void;
  onDeleteResponse: (surveyId: string, responseId: string) => Promise<void>;
  onOpenSurveys: () => void;
}

interface SentimentResult {
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  summary: string;
  keyThemes: { theme: string; sentiment: 'positive' | 'neutral' | 'negative'; count: number }[];
}

export function AnalyticsDashboard({
  surveys,
  selectedSurveyId,
  userRole = 'regular_user',
  token,
  onSelectSurvey,
  onDeleteResponse,
  onOpenSurveys,
}: AnalyticsDashboardProps) {
  const canExportCsv = ROLE_DEFINITIONS[userRole]?.canExportAnalytics ?? true;
  const [responses, setResponses] = useState<SurveyResponseDoc[]>([]);
  const [loading, setLoading] = useState(false);
  const [viewTab, setViewTab] = useState<'metrics' | 'sentiment' | 'crosstab' | 'workspace'>('metrics');

  // AI Sentiment State
  const [sentimentData, setSentimentData] = useState<SentimentResult | null>(null);
  const [analyzingSentiment, setAnalyzingSentiment] = useState(false);
  const [sentimentError, setSentimentError] = useState<string | null>(null);

  // Advanced Filtering State
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [dateRangePreset, setDateRangePreset] = useState<'all' | '7d' | '30d' | 'custom'>('all');
  const [customStartDate, setCustomStartDate] = useState<string>('');
  const [customEndDate, setCustomEndDate] = useState<string>('');
  const [minRatingThreshold, setMinRatingThreshold] = useState<number>(0);
  const [routerParamKey, setRouterParamKey] = useState<string>('pid');
  const [routerParamVal, setRouterParamVal] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const activeSurvey = useMemo(
    () => surveys.find((s) => s.id === selectedSurveyId) || surveys[0] || null,
    [surveys, selectedSurveyId]
  );

  const activeSurveyId = activeSurvey?.id || '';

  // Real-time bounded listener for live response metrics & charts
  useEffect(() => {
    if (!activeSurveyId) {
      setResponses([]);
      setSentimentData(null);
      return;
    }

    setLoading(true);
    const path = `surveys/${activeSurveyId}/responses`;
    const liveQuery = query(
      collection(db, 'surveys', activeSurveyId, 'responses'),
      orderBy('submittedAt', 'desc'),
      limit(500)
    );

    const unsubscribe = onSnapshot(
      liveQuery,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => d.data() as SurveyResponseDoc);
        setResponses(docs);
        setLoading(false);
        setSentimentData(null); // Reset sentiment cache on response update
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );

    return unsubscribe;
  }, [activeSurveyId]);

  const uniqueSources = useMemo(() => {
    const names = new Set<string>();
    responses.forEach((r) => names.add(r.sourceName || 'Direct Link'));
    return Array.from(names).sort();
  }, [responses]);

  const filteredResponses = useMemo(() => {
    const now = Date.now();
    const cutoff =
      dateRangePreset === '7d'
        ? now - 7 * 86400 * 1000
        : dateRangePreset === '30d'
        ? now - 30 * 86400 * 1000
        : 0;

    const startMs = customStartDate ? new Date(customStartDate).getTime() : 0;
    const endMs = customEndDate ? new Date(customEndDate).getTime() + 86400000 : 0;
    const term = searchTerm.trim().toLowerCase();
    const paramSearch = routerParamVal.trim().toLowerCase();

    return responses.filter((r) => {
      if (sourceFilter !== 'all' && (r.sourceName || 'Direct Link') !== sourceFilter) {
        return false;
      }
      const iso = formatTimestampIso(r.submittedAt);
      const ms = iso ? new Date(iso).getTime() : 0;

      if (dateRangePreset === 'custom') {
        if (startMs > 0 && ms < startMs) return false;
        if (endMs > 0 && ms > endMs) return false;
      } else if (cutoff > 0) {
        if (ms > 0 && ms < cutoff) return false;
      }

      if (minRatingThreshold > 0 && activeSurvey) {
        const ratingQuestions = activeSurvey.questions.filter((q) => q.type === 'rating');
        if (ratingQuestions.length > 0) {
          const satisfiesRating = ratingQuestions.some((q) => {
            const val = r.answers?.[q.id];
            return typeof val === 'number' && val >= minRatingThreshold;
          });
          if (!satisfiesRating) return false;
        }
      }

      if (paramSearch) {
        const rp = r.routerParams || {};
        const paramVal = String(rp[routerParamKey] || '').toLowerCase();
        if (!paramVal.includes(paramSearch)) {
          return false;
        }
      }

      if (term) {
        const answersText = Object.values(r.answers || {})
          .map((v) => (Array.isArray(v) ? v.join(' ') : String(v)))
          .join(' ')
          .toLowerCase();
        const paramsText = Object.values(r.routerParams || {})
          .join(' ')
          .toLowerCase();
        const sourceText = (r.sourceName || '').toLowerCase();
        if (
          !answersText.includes(term) &&
          !paramsText.includes(term) &&
          !sourceText.includes(term)
        ) {
          return false;
        }
      }

      return true;
    });
  }, [
    responses,
    sourceFilter,
    dateRangePreset,
    customStartDate,
    customEndDate,
    minRatingThreshold,
    routerParamKey,
    routerParamVal,
    searchTerm,
    activeSurvey,
  ]);

  // Trigger AI Sentiment Analysis
  useEffect(() => {
    if (viewTab !== 'sentiment' || !activeSurvey) return;
    if (sentimentData && !analyzingSentiment) return;

    // Gather all text verbatims
    const textQuestionIds = activeSurvey.questions
      .filter((q) => q.type === 'text')
      .map((q) => q.id);

    const verbatims: string[] = [];
    filteredResponses.forEach((r) => {
      textQuestionIds.forEach((qid) => {
        const val = r.answers?.[qid];
        if (typeof val === 'string' && val.trim()) {
          verbatims.push(val.trim());
        }
      });
    });

    if (verbatims.length === 0) {
      setSentimentData({
        positiveCount: 0,
        neutralCount: 0,
        negativeCount: 0,
        summary: 'No open-ended text verbatims found in the filtered responses.',
        keyThemes: [],
      });
      return;
    }

    setAnalyzingSentiment(true);
    setSentimentError(null);

    fetch('/api/analyze-sentiment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts: verbatims }),
    })
      .then((res) => {
        if (!res.ok) throw new Error('Sentiment analysis request failed.');
        return res.json();
      })
      .then((data) => {
        setSentimentData(data);
      })
      .catch((err) => {
        setSentimentError(err instanceof Error ? err.message : 'Analysis error.');
      })
      .finally(() => {
        setAnalyzingSentiment(false);
      });
  }, [viewTab, activeSurvey, filteredResponses]);

  const handleResetFilters = () => {
    setSourceFilter('all');
    setDateRangePreset('all');
    setCustomStartDate('');
    setCustomEndDate('');
    setMinRatingThreshold(0);
    setRouterParamKey('pid');
    setRouterParamVal('');
    setSearchTerm('');
  };

  const hasActiveFilters =
    sourceFilter !== 'all' ||
    dateRangePreset !== 'all' ||
    Boolean(customStartDate) ||
    Boolean(customEndDate) ||
    minRatingThreshold > 0 ||
    Boolean(routerParamVal) ||
    Boolean(searchTerm);

  // Summary KPIs
  const kpis = useMemo(() => {
    const total = filteredResponses.length;
    const completes = filteredResponses.filter((r) => r.completionOutcome === 'complete').length;
    const completionRate = total > 0 ? Math.round((completes / total) * 100) : 0;
    const avgDuration =
      total > 0
        ? Math.round(
            filteredResponses.reduce((acc, r) => acc + (r.durationSeconds || 0), 0) / total
          )
        : 0;

    const ratingQuestions = (activeSurvey?.questions || []).filter((q) => q.type === 'rating');
    let ratingSum = 0;
    let ratingCount = 0;
    filteredResponses.forEach((r) => {
      ratingQuestions.forEach((q) => {
        const v = r.answers?.[q.id];
        if (typeof v === 'number' && !Number.isNaN(v)) {
          ratingSum += v;
          ratingCount += 1;
        }
      });
    });
    const avgRating = ratingCount > 0 ? (ratingSum / ratingCount).toFixed(2) : '—';

    return { total, completionRate, avgDuration, avgRating };
  }, [filteredResponses, activeSurvey]);

  // Source attribution breakdown
  const sourceBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    filteredResponses.forEach((r) => {
      const name = r.sourceName || 'Direct Link';
      counts.set(name, (counts.get(name) || 0) + 1);
    });
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  }, [filteredResponses]);

  // Daily volume breakdown
  const dailyTrend = useMemo(() => {
    const buckets = new Map<string, number>();
    filteredResponses.forEach((r) => {
      const iso = formatTimestampIso(r.submittedAt);
      const day = iso ? iso.slice(0, 10) : 'Today';
      buckets.set(day, (buckets.get(day) || 0) + 1);
    });
    return Array.from(buckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-10)
      .map(([day, count]) => ({
        day: day === 'Today' ? 'Today' : day.slice(5),
        count,
      }));
  }, [filteredResponses]);

  const handleExportCsv = () => {
    if (!activeSurvey) return;
    const csv = generateCsvFromResponses(activeSurvey, filteredResponses);
    const safeTitle = activeSurvey.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 40) || 'survey';
    triggerCsvDownload(`${safeTitle}_filtered_responses.csv`, csv);
  };

  if (surveys.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
        <h1 className="font-display text-xl font-bold text-slate-900 mb-2">
          No surveys available for analytics
        </h1>
        <p className="text-sm text-slate-600 max-w-md mx-auto mb-6">
          Create a survey or load the starter sample dataset in Surveys to explore live charts and CSV exports.
        </p>
        <button
          type="button"
          onClick={onOpenSurveys}
          className="px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
        >
          Go to Surveys
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Export Action */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            Response Analytics & AI Sentiment
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Monitor response metrics, filter records, and summarize open verbatims with Gemini sentiment analysis.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <select
            value={activeSurvey?.id || ''}
            onChange={(e) => {
              onSelectSurvey(e.target.value);
              setSourceFilter('all');
            }}
            className="px-3.5 py-2 text-sm font-medium bg-white border border-slate-200 rounded-lg text-slate-900 max-w-xs"
            aria-label="Select survey for analytics"
          >
            {surveys.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>

          {canExportCsv && (
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!activeSurvey || filteredResponses.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Export CSV ({filteredResponses.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* Main View Tab Switcher */}
      <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg flex-wrap">
        <button
          type="button"
          onClick={() => setViewTab('metrics')}
          className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
            viewTab === 'metrics'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Charts & Response Ledger
        </button>
        <button
          type="button"
          onClick={() => setViewTab('sentiment')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
            viewTab === 'sentiment'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 text-amber-600" />
          <span>AI Sentiment Analysis</span>
        </button>
        <button
          type="button"
          onClick={() => setViewTab('crosstab')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
            viewTab === 'crosstab'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Grid className="w-3.5 h-3.5 text-slate-700" />
          <span>Cross-Tabulation Matrix</span>
        </button>
        <button
          type="button"
          onClick={() => setViewTab('workspace')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
            viewTab === 'workspace'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Users className="w-3.5 h-3.5 text-blue-600" />
          <span>Google Contacts & Tasks</span>
        </button>
      </div>

      {/* Advanced Filtering Control Center */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Filter className="w-4 h-4 text-slate-700" />
            <span>Filter Responses</span>
            {hasActiveFilters && (
              <span className="text-xs font-mono text-emerald-700">
                · Filters Active
              </span>
            )}
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset All Filters</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Data Source Attribution
            </label>
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:bg-white focus:outline-none"
            >
              <option value="all">All Data Sources</option>
              {uniqueSources.map((src) => (
                <option key={src} value={src}>
                  {src}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Date Range Filter
            </label>
            <select
              value={dateRangePreset}
              onChange={(e) => {
                const val = e.target.value as 'all' | '7d' | '30d' | 'custom';
                setDateRangePreset(val);
                if (val !== 'custom') {
                  setCustomStartDate('');
                  setCustomEndDate('');
                }
              }}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:bg-white focus:outline-none"
            >
              <option value="all">All Time Records</option>
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
              <option value="custom">Custom Date Range...</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Minimum Rating Threshold
            </label>
            <select
              value={minRatingThreshold}
              onChange={(e) => setMinRatingThreshold(Number(e.target.value))}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:bg-white focus:outline-none"
            >
              <option value="0">Any Rating Score</option>
              <option value="3">3+ Stars / Score (Good+)</option>
              <option value="4">4+ Stars / Score (Very Good+)</option>
              <option value="5">5 Stars / Max Score Only</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Router Parameter Match
            </label>
            <div className="flex items-center gap-1.5">
              <select
                value={routerParamKey}
                onChange={(e) => setRouterParamKey(e.target.value)}
                className="w-20 px-2 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg font-mono text-slate-800"
              >
                <option value="pid">pid</option>
                <option value="psid">psid</option>
                <option value="mid">mid</option>
                <option value="sid">sid</option>
                <option value="hash">hash</option>
              </select>
              <input
                type="text"
                value={routerParamVal}
                onChange={(e) => setRouterParamVal(e.target.value)}
                placeholder="Value..."
                className="flex-1 px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none"
              />
            </div>
          </div>
        </div>

        {dateRangePreset === 'custom' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Start Date (UTC)
              </label>
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                End Date (UTC)
              </label>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
              />
            </div>
          </div>
        )}

        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-4">
          <span className="text-xs text-slate-500 tabular-nums">
            Showing <strong className="text-slate-900">{filteredResponses.length}</strong> of{' '}
            {responses.length} total response records
          </span>

          <div className="relative w-full max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Keyword search answers..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Filtered Responses</p>
          <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {kpis.total}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Completion Rate</p>
          <p className="font-mono text-2xl font-bold text-emerald-700 tabular-nums mt-1">
            {kpis.completionRate}%
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Mean Rating Score</p>
          <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {kpis.avgRating}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Avg. Completion Time</p>
          <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {kpis.avgDuration}s
          </p>
        </div>
      </div>

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 space-y-4">
          <div className="h-5 w-48 bg-slate-100 rounded animate-pulse" />
          <div className="h-36 bg-slate-100 rounded animate-pulse" />
        </div>
      ) : viewTab === 'crosstab' ? (
        activeSurvey ? (
          <CrossTabulationView survey={activeSurvey} responses={filteredResponses} />
        ) : null
      ) : viewTab === 'workspace' ? (
        <ContactsTasksPanel token={token ?? null} />
      ) : viewTab === 'sentiment' ? (
        /* AI Sentiment Analysis Tab View */
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-5 h-5 text-amber-600" />
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Gemini AI Sentiment Analysis
                </h2>
                <p className="text-xs text-slate-500">
                  Summarizes open-ended text verbatims into positive, neutral, and negative sentiment.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSentimentData(null)}
              disabled={analyzingSentiment}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Re-Analyze
            </button>
          </div>

          {sentimentError && (
            <div className="bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg px-4 py-3">
              {sentimentError}
            </div>
          )}

          {analyzingSentiment ? (
            <div className="py-16 text-center space-y-3">
              <Sparkles className="w-8 h-8 text-amber-600 animate-spin mx-auto" />
              <p className="text-sm font-medium text-slate-700">
                Gemini is analyzing open-text verbatims...
              </p>
            </div>
          ) : sentimentData ? (
            <div className="space-y-6">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Executive Summary
                </span>
                <p className="text-sm text-slate-800 leading-relaxed font-medium">
                  {sentimentData.summary}
                </p>
              </div>

              {/* Sentiment Distribution Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {(() => {
                  const total =
                    sentimentData.positiveCount +
                    sentimentData.neutralCount +
                    sentimentData.negativeCount;
                  const posPct = total > 0 ? Math.round((sentimentData.positiveCount / total) * 100) : 0;
                  const neuPct = total > 0 ? Math.round((sentimentData.neutralCount / total) * 100) : 0;
                  const negPct = total > 0 ? Math.round((sentimentData.negativeCount / total) * 100) : 0;

                  return (
                    <>
                      <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-5">
                        <p className="text-xs font-semibold text-emerald-800">Positive</p>
                        <p className="font-mono text-3xl font-bold text-emerald-900 tabular-nums mt-1">
                          {sentimentData.positiveCount} <span className="text-sm font-sans font-normal">({posPct}%)</span>
                        </p>
                      </div>
                      <div className="bg-slate-100 border border-slate-200 rounded-xl p-5">
                        <p className="text-xs font-semibold text-slate-700">Neutral</p>
                        <p className="font-mono text-3xl font-bold text-slate-900 tabular-nums mt-1">
                          {sentimentData.neutralCount} <span className="text-sm font-sans font-normal">({neuPct}%)</span>
                        </p>
                      </div>
                      <div className="bg-rose-50 border border-rose-200 rounded-xl p-5">
                        <p className="text-xs font-semibold text-rose-800">Negative</p>
                        <p className="font-mono text-3xl font-bold text-rose-900 tabular-nums mt-1">
                          {sentimentData.negativeCount} <span className="text-sm font-sans font-normal">({negPct}%)</span>
                        </p>
                      </div>
                    </>
                  );
                })()}
              </div>

              {/* Key Themes Breakdown */}
              <div className="space-y-3">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Key Thematic Takeaways
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {(sentimentData.keyThemes || []).map((t, idx) => (
                    <div
                      key={idx}
                      className="bg-white border border-slate-200 rounded-xl p-4 flex items-center justify-between gap-3"
                    >
                      <span className="text-sm font-medium text-slate-800">{t.theme}</span>
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
                            t.sentiment === 'positive'
                              ? 'bg-emerald-100 text-emerald-800'
                              : t.sentiment === 'negative'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-slate-100 text-slate-800'
                          }`}
                        >
                          {t.sentiment}
                        </span>
                        <span className="font-mono text-xs text-slate-500 tabular-nums">
                          {t.count}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : filteredResponses.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <h2 className="font-display text-base font-semibold text-slate-900 mb-1.5">
            No matching responses found
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto mb-4">
            No response records match your current date range, rating threshold, or parameter filters.
          </p>
          <button
            type="button"
            onClick={handleResetFilters}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <>
          {/* Top Overview Charts Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Source Attribution Chart */}
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h2 className="font-display text-sm font-semibold text-slate-900 mb-1">
                Data Source Attribution
              </h2>
              <p className="text-xs text-slate-500 mb-5">
                Volume breakdown across filtered responses.
              </p>
              <div className="space-y-3.5">
                {sourceBreakdown.map((item) => {
                  const pct =
                    filteredResponses.length > 0
                      ? Math.round((item.count / filteredResponses.length) * 100)
                      : 0;
                  return (
                    <div key={item.name} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-800 truncate pr-3">
                          {item.name}
                        </span>
                        <span className="font-mono text-slate-600 tabular-nums shrink-0">
                          {item.count} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-slate-900 rounded-full transition-all duration-300"
                          style={{ width: `${Math.max(2, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Response Volume SVG Column Chart */}
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h2 className="font-display text-sm font-semibold text-slate-900 mb-1">
                Response Collection Timeline
              </h2>
              <p className="text-xs text-slate-500 mb-4">
                Filtered submissions grouped by date (UTC).
              </p>
              {(() => {
                const maxCount = Math.max(...dailyTrend.map((d) => d.count), 1);
                const chartW = 460;
                const chartH = 150;
                const barSlot = chartW / Math.max(dailyTrend.length, 1);
                const barWidth = Math.min(36, Math.max(14, barSlot * 0.52));

                return (
                  <svg
                    viewBox={`0 0 ${chartW} ${chartH + 28}`}
                    className="w-full h-44 overflow-visible"
                    role="img"
                    aria-label="Daily response volume chart"
                  >
                    <line
                      x1={0}
                      y1={chartH}
                      x2={chartW}
                      y2={chartH}
                      stroke="#E2E8F0"
                      strokeWidth="1"
                    />
                    {dailyTrend.map((d, idx) => {
                      const barH = Math.max(4, Math.round((d.count / maxCount) * (chartH - 22)));
                      const x = idx * barSlot + (barSlot - barWidth) / 2;
                      const y = chartH - barH;
                      return (
                        <g key={`${d.day}_${idx}`}>
                          <rect
                            x={x}
                            y={y}
                            width={barWidth}
                            height={barH}
                            rx={3}
                            fill="#0F172A"
                          />
                          <text
                            x={x + barWidth / 2}
                            y={y - 6}
                            textAnchor="middle"
                            className="fill-slate-600 text-[10px] font-mono tabular-nums"
                          >
                            {d.count}
                          </text>
                          <text
                            x={x + barWidth / 2}
                            y={chartH + 16}
                            textAnchor="middle"
                            className="fill-slate-500 text-[10px] font-mono"
                          >
                            {d.day}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                );
              })()}
            </div>
          </div>

          {/* Question-by-Question Visualizations */}
          <div className="space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Question Breakdown (Filtered)
            </h2>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {(activeSurvey?.questions || []).map((question, idx) => (
                <QuestionAnalyticsCard
                  key={question.id}
                  index={idx}
                  question={question}
                  responses={filteredResponses}
                />
              ))}
            </div>
          </div>

          {/* Individual Response Ledger */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Filtered Response Records
                </h2>
                <p className="text-xs text-slate-500">
                  Showing {filteredResponses.length} records.
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-5">Response ID</th>
                    <th className="py-2.5 px-4">Data Source</th>
                    <th className="py-2.5 px-4">Router Params (pid / psid / sid)</th>
                    <th className="py-2.5 px-4 text-right">Duration</th>
                    <th className="py-2.5 px-4">Submitted</th>
                    <th className="py-2.5 px-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {filteredResponses.slice(0, 50).map((resp) => {
                    const rp = resp.routerParams || {};
                    return (
                      <tr key={resp.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-5 font-mono text-slate-900">
                          {resp.id}
                          {resp.isSample && (
                            <span className="text-slate-400 ml-1.5 font-sans">· Sample</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-700">{resp.sourceName}</td>
                        <td className="py-3 px-4 font-mono text-slate-600">
                          {[rp.pid, rp.psid, rp.sid].filter(Boolean).join(' · ') || '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-700 tabular-nums">
                          {resp.durationSeconds}s
                        </td>
                        <td className="py-3 px-4 text-slate-500 tabular-nums">
                          {formatDateShort(resp.submittedAt)}
                        </td>
                        <td className="py-3 px-5 text-right">
                          <button
                            type="button"
                            disabled={deletingId === resp.id}
                            onClick={async () => {
                              if (!activeSurvey) return;
                              setDeletingId(resp.id);
                              try {
                                await onDeleteResponse(activeSurvey.id, resp.id);
                              } finally {
                                setDeletingId(null);
                              }
                            }}
                            className="p-1.5 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                            title="Delete response record"
                            aria-label={`Delete response ${resp.id}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function QuestionAnalyticsCard({
  index,
  question,
  responses,
}: {
  index: number;
  question: SurveyQuestion;
  responses: SurveyResponseDoc[];
}) {
  if (question.type === 'multiple_choice') {
    const counts = new Map<string, number>();
    (question.options || []).forEach((opt) => counts.set(opt, 0));

    let totalSelections = 0;
    responses.forEach((r) => {
      const val = r.answers?.[question.id];
      if (Array.isArray(val)) {
        val.forEach((item) => {
          counts.set(item, (counts.get(item) || 0) + 1);
          totalSelections += 1;
        });
      } else if (typeof val === 'string' && val) {
        counts.set(val, (counts.get(val) || 0) + 1);
        totalSelections += 1;
      }
    });

    const entries = Array.from(counts.entries());
    const denominator = Math.max(totalSelections, 1);

    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div>
          <p className="text-xs text-slate-500 mb-1">
            Q{index + 1} · Multiple Choice · {totalSelections} selections
          </p>
          <h3 className="font-display text-sm font-semibold text-slate-900">
            {question.label}
          </h3>
        </div>
        <div className="space-y-3">
          {entries.map(([option, count]) => {
            const pct = Math.round((count / denominator) * 100);
            return (
              <div key={option} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-700 truncate pr-2">{option}</span>
                  <span className="font-mono text-slate-600 tabular-nums shrink-0">
                    {count} ({pct}%)
                  </span>
                </div>
                <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-slate-800 rounded-full transition-all duration-300"
                    style={{ width: `${count === 0 ? 0 : Math.max(3, pct)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (question.type === 'rating') {
    const min = question.minRating ?? 1;
    const max = question.maxRating ?? 5;
    const buckets = Array.from({ length: max - min + 1 }, (_, i) => min + i);
    const counts = new Map<number, number>();
    buckets.forEach((b) => counts.set(b, 0));

    const vals: number[] = [];
    responses.forEach((r) => {
      const v = r.answers?.[question.id];
      if (typeof v === 'number' && !Number.isNaN(v)) {
        vals.push(v);
        counts.set(v, (counts.get(v) || 0) + 1);
      }
    });

    const avg =
      vals.length > 0
        ? (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2)
        : '0.00';
    const maxBar = Math.max(...Array.from(counts.values()), 1);

    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs text-slate-500 mb-1">
              Q{index + 1} · Rating Scale ({min}–{max}) · {vals.length} ratings
            </p>
            <h3 className="font-display text-sm font-semibold text-slate-900">
              {question.label}
            </h3>
          </div>
          <div className="text-right shrink-0">
            <span className="text-[11px] text-slate-500 block">Mean</span>
            <span className="font-mono text-lg font-bold text-slate-900 tabular-nums">
              {avg}
            </span>
          </div>
        </div>

        <svg
          viewBox="0 0 360 120"
          className="w-full h-32 overflow-visible"
          role="img"
          aria-label={`Rating distribution for ${question.label}`}
        >
          <line x1={0} y1={96} x2={360} y2={96} stroke="#E2E8F0" strokeWidth="1" />
          {buckets.map((score, idx) => {
            const count = counts.get(score) || 0;
            const slot = 360 / buckets.length;
            const barW = Math.min(36, slot * 0.55);
            const barH = count === 0 ? 2 : Math.max(6, Math.round((count / maxBar) * 74));
            const x = idx * slot + (slot - barW) / 2;
            const y = 96 - barH;
            return (
              <g key={score}>
                <rect
                  x={x}
                  y={y}
                  width={barW}
                  height={barH}
                  rx={3}
                  fill={count === 0 ? '#E2E8F0' : '#0F172A'}
                />
                <text
                  x={x + barW / 2}
                  y={y - 5}
                  textAnchor="middle"
                  className="fill-slate-600 text-[10px] font-mono tabular-nums"
                >
                  {count}
                </text>
                <text
                  x={x + barW / 2}
                  y={112}
                  textAnchor="middle"
                  className="fill-slate-500 text-[11px] font-mono tabular-nums"
                >
                  {score}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    );
  }

  // Open-Text Verbatims
  const verbatims = responses
    .map((r) => ({
      id: r.id,
      source: r.sourceName,
      text: typeof r.answers?.[question.id] === 'string' ? (r.answers[question.id] as string).trim() : '',
    }))
    .filter((v) => v.text.length > 0);

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
      <div>
        <p className="text-xs text-slate-500 mb-1">
          Q{index + 1} · Text Input · {verbatims.length} verbatims
        </p>
        <h3 className="font-display text-sm font-semibold text-slate-900">
          {question.label}
        </h3>
      </div>

      {verbatims.length === 0 ? (
        <p className="text-xs text-slate-500 py-4">No written responses submitted yet.</p>
      ) : (
        <div className="divide-y divide-slate-200 max-h-56 overflow-y-auto pr-1">
          {verbatims.slice(0, 15).map((item) => (
            <div key={item.id} className="py-2.5 first:pt-0 last:pb-0">
              <p className="text-sm text-slate-800 leading-relaxed">{item.text}</p>
              <p className="text-[11px] text-slate-400 mt-0.5 font-mono">
                {item.source} · {item.id}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
