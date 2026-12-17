import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import {
  Bot,
  Building2,
  Calendar,
  CheckSquare,
  Download,
  Filter,
  Flag,
  Grid,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  ROLE_DEFINITIONS,
  SCHEMA_LIMITS,
  type CompletionOutcome,
  type DataSourceDoc,
  type ResponsePriority,
  type SurveyDoc,
  type SurveyQuestion,
  type SurveyResponseDoc,
  type UserRole,
} from '../types/survey';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  batchUpdateResponseLabels,
  updateResponseLabels,
} from '../lib/firestoreService';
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
  dataSources?: DataSourceDoc[];
  selectedSurveyId: string;
  userRole?: UserRole;
  token?: string | null;
  onSelectSurvey: (surveyId: string) => void;
  onDeleteResponse: (surveyId: string, responseId: string) => Promise<void>;
  onBatchDeleteResponses?: (surveyId: string, responseIds: string[]) => Promise<void>;
  onOpenSurveys: () => void;
}

interface SentimentResult {
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  summary: string;
  keyThemes: { theme: string; sentiment: 'positive' | 'neutral' | 'negative'; count: number }[];
}

const PRIORITY_META: Record<
  ResponsePriority,
  { label: string; badgeClass: string; selectClass: string }
> = {
  urgent: {
    label: 'Urgent',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
    selectClass: 'text-rose-800 bg-rose-50 border-rose-200',
  },
  high: {
    label: 'High',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    selectClass: 'text-amber-800 bg-amber-50 border-amber-200',
  },
  medium: {
    label: 'Medium',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    selectClass: 'text-indigo-800 bg-indigo-50 border-indigo-200',
  },
  low: {
    label: 'Low',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    selectClass: 'text-slate-700 bg-slate-50 border-slate-200',
  },
};

const DEPARTMENT_PRESETS = [
  'Product',
  'Engineering',
  'Research & Ops',
  'Customer Success',
  'Marketing',
  'Sales',
  'Executive',
];

const QUICK_TAG_PRESETS = [
  'Bug',
  'Feature Request',
  'UX Friction',
  'Pricing',
  'Praise',
  'Follow-up',
];

export function AnalyticsDashboard({
  surveys,
  dataSources = [],
  selectedSurveyId,
  userRole = 'regular_user',
  token,
  onSelectSurvey,
  onDeleteResponse,
  onBatchDeleteResponses,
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
  const [selectedSourceTags, setSelectedSourceTags] = useState<string[]>([]);
  const [selectedOutcomes, setSelectedOutcomes] = useState<CompletionOutcome[]>([]);
  const [priorityFilter, setPriorityFilter] = useState<'all' | 'unassigned' | ResponsePriority>('all');
  const [departmentFilter, setDepartmentFilter] = useState<'all' | 'unassigned' | string>('all');
  const [selectedCustomTags, setSelectedCustomTags] = useState<string[]>([]);
  const [trafficFilter, setTrafficFilter] = useState<'all' | 'live' | 'sample'>('all');
  const [dateRangePreset, setDateRangePreset] = useState<'all' | '24h' | '7d' | '30d' | '90d' | 'custom'>('all');
  const [customStartDate, setCustomStartDate] = useState<string>('');
  const [customEndDate, setCustomEndDate] = useState<string>('');
  const [minRatingThreshold, setMinRatingThreshold] = useState<number>(0);
  const [routerParamKey, setRouterParamKey] = useState<string>('pid');
  const [routerParamVal, setRouterParamVal] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Response Tagging & Bulk Triage State
  const [selectedResponseIds, setSelectedResponseIds] = useState<Set<string>>(new Set());
  const [tagPopoverRespId, setTagPopoverRespId] = useState<string | null>(null);
  const [tagDraftInput, setTagDraftInput] = useState<string>('');
  const [bulkPriority, setBulkPriority] = useState<'skip' | '' | ResponsePriority>('skip');
  const [bulkDepartment, setBulkDepartment] = useState<string>('__skip__');
  const [bulkTagMode, setBulkTagMode] = useState<'add' | 'replace' | 'clear'>('add');
  const [bulkTagInput, setBulkTagInput] = useState<string>('');
  const [bulkSaving, setBulkSaving] = useState<boolean>(false);
  const [confirmBulkDeleteResponses, setConfirmBulkDeleteResponses] = useState<boolean>(false);
  const [bulkDeletingResponses, setBulkDeletingResponses] = useState<boolean>(false);
  const [savingRowId, setSavingRowId] = useState<string | null>(null);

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
      limit(150)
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

  const sourceLookup = useMemo(() => {
    const map = new Map<string, DataSourceDoc>();
    dataSources.forEach((ds) => map.set(ds.id, ds));
    return map;
  }, [dataSources]);

  // Build available data source tags (source names + provider tags) with counts
  const dataSourceTagOptions = useMemo(() => {
    const tagCounts = new Map<string, { tag: string; kind: 'source' | 'provider'; count: number }>();

    responses.forEach((r) => {
      const srcName = r.sourceName || 'Direct Link';
      const existingSrc = tagCounts.get(`src:${srcName}`);
      tagCounts.set(`src:${srcName}`, {
        tag: srcName,
        kind: 'source',
        count: (existingSrc?.count || 0) + 1,
      });

      const linkedDs = r.sourceId ? sourceLookup.get(r.sourceId) : undefined;
      const inferredProvider =
        linkedDs?.providerType ||
        (/cint/i.test(srcName)
          ? 'Cint'
          : /samplicio|lucid/i.test(srcName)
          ? 'Samplicio'
          : /spectrum/i.test(srcName)
          ? 'Spectrum'
          : /qualtrics/i.test(srcName)
          ? 'Qualtrics'
          : /dynata|ssi/i.test(srcName)
          ? 'Dynata'
          : '');

      if (inferredProvider && inferredProvider !== srcName) {
        const provKey = `prov:${inferredProvider}`;
        const existingProv = tagCounts.get(provKey);
        tagCounts.set(provKey, {
          tag: `Provider: ${inferredProvider}`,
          kind: 'provider',
          count: (existingProv?.count || 0) + 1,
        });
      }
    });

    return Array.from(tagCounts.values()).sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'provider' ? -1 : 1;
      return b.count - a.count;
    });
  }, [responses, sourceLookup]);

  const outcomeCounts = useMemo(() => {
    const counts: Record<CompletionOutcome, number> = {
      complete: 0,
      terminate: 0,
      quotafull: 0,
    };
    responses.forEach((r) => {
      const outcome = r.completionOutcome || 'complete';
      counts[outcome] = (counts[outcome] || 0) + 1;
    });
    return counts;
  }, [responses]);

  const availableDepartments = useMemo(() => {
    const set = new Set<string>(DEPARTMENT_PRESETS);
    responses.forEach((r) => {
      if (r.department && r.department.trim()) {
        set.add(r.department.trim());
      }
    });
    return Array.from(set);
  }, [responses]);

  const customFeedbackTagOptions = useMemo(() => {
    const counts = new Map<string, number>();
    responses.forEach((r) => {
      (r.tags || []).forEach((t) => {
        const clean = t.trim();
        if (clean) counts.set(clean, (counts.get(clean) || 0) + 1);
      });
    });
    return Array.from(counts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count);
  }, [responses]);

  const filteredResponses = useMemo(() => {
    const now = Date.now();
    const cutoff =
      dateRangePreset === '24h'
        ? now - 86400 * 1000
        : dateRangePreset === '7d'
        ? now - 7 * 86400 * 1000
        : dateRangePreset === '30d'
        ? now - 30 * 86400 * 1000
        : dateRangePreset === '90d'
        ? now - 90 * 86400 * 1000
        : 0;

    const startMs = customStartDate ? new Date(customStartDate).getTime() : 0;
    const endMs = customEndDate ? new Date(customEndDate).getTime() + 86400000 : 0;
    const term = searchTerm.trim().toLowerCase();
    const paramSearch = routerParamVal.trim().toLowerCase();

    return responses.filter((r) => {
      // Multi-tag Data Source filter
      if (selectedSourceTags.length > 0) {
        const srcName = r.sourceName || 'Direct Link';
        const linkedDs = r.sourceId ? sourceLookup.get(r.sourceId) : undefined;
        const inferredProvider =
          linkedDs?.providerType ||
          (/cint/i.test(srcName)
            ? 'Cint'
            : /samplicio|lucid/i.test(srcName)
            ? 'Samplicio'
            : /spectrum/i.test(srcName)
            ? 'Spectrum'
            : /qualtrics/i.test(srcName)
            ? 'Qualtrics'
            : /dynata|ssi/i.test(srcName)
            ? 'Dynata'
            : '');

        const matchesAnyTag = selectedSourceTags.some((tag) => {
          if (tag.startsWith('Provider: ')) {
            const targetProv = tag.replace('Provider: ', '').trim();
            return inferredProvider === targetProv;
          }
          return srcName === tag;
        });

        if (!matchesAnyTag) return false;
      }

      // Completion Status filter
      if (selectedOutcomes.length > 0) {
        const outcome = r.completionOutcome || 'complete';
        if (!selectedOutcomes.includes(outcome)) {
          return false;
        }
      }

      // Traffic Origin filter
      if (trafficFilter === 'live' && r.isSample) return false;
      if (trafficFilter === 'sample' && !r.isSample) return false;

      // Priority filter
      if (priorityFilter === 'unassigned' && r.priority) return false;
      if (priorityFilter !== 'all' && priorityFilter !== 'unassigned' && r.priority !== priorityFilter) {
        return false;
      }

      // Department filter
      if (departmentFilter === 'unassigned' && r.department?.trim()) return false;
      if (
        departmentFilter !== 'all' &&
        departmentFilter !== 'unassigned' &&
        (r.department || '').trim() !== departmentFilter
      ) {
        return false;
      }

      // Custom feedback tags filter
      if (selectedCustomTags.length > 0) {
        const rTags = new Set((r.tags || []).map((t) => t.trim().toLowerCase()));
        const matchesCustom = selectedCustomTags.some((t) => rTags.has(t.toLowerCase()));
        if (!matchesCustom) return false;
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
        const outcomeText = (r.completionOutcome || 'complete').toLowerCase();
        const labelText = [r.priority || '', r.department || '', ...(r.tags || [])]
          .join(' ')
          .toLowerCase();
        if (
          !answersText.includes(term) &&
          !paramsText.includes(term) &&
          !sourceText.includes(term) &&
          !outcomeText.includes(term) &&
          !labelText.includes(term)
        ) {
          return false;
        }
      }

      return true;
    });
  }, [
    responses,
    selectedSourceTags,
    selectedOutcomes,
    priorityFilter,
    departmentFilter,
    selectedCustomTags,
    trafficFilter,
    sourceLookup,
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

  const toggleSourceTag = (tag: string) => {
    setSelectedSourceTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const toggleOutcome = (outcome: CompletionOutcome) => {
    setSelectedOutcomes((prev) =>
      prev.includes(outcome) ? prev.filter((o) => o !== outcome) : [...prev, outcome]
    );
  };

  const toggleCustomTagFilter = (tag: string) => {
    setSelectedCustomTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleSaveRowLabels = async (
    responseId: string,
    patch: { priority?: ResponsePriority | ''; department?: string; tags?: string[] }
  ) => {
    if (!activeSurveyId) return;
    setSavingRowId(responseId);
    try {
      await updateResponseLabels(activeSurveyId, responseId, patch);
    } finally {
      setSavingRowId(null);
    }
  };

  const handleAddTagToRow = async (resp: SurveyResponseDoc, rawTag: string) => {
    const clean = rawTag.trim().slice(0, SCHEMA_LIMITS.TAG_MAX_LEN);
    if (!clean) return;
    const current = resp.tags || [];
    if (current.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      setTagDraftInput('');
      return;
    }
    await handleSaveRowLabels(resp.id, {
      tags: [...current, clean].slice(0, SCHEMA_LIMITS.MAX_RESPONSE_TAGS),
    });
    setTagDraftInput('');
  };

  const handleRemoveTagFromRow = async (resp: SurveyResponseDoc, tagToRemove: string) => {
    const next = (resp.tags || []).filter((t) => t !== tagToRemove);
    await handleSaveRowLabels(resp.id, { tags: next });
  };

  const handleApplyBulkTriage = async () => {
    if (!activeSurveyId || selectedResponseIds.size === 0) return;
    const ids = Array.from(selectedResponseIds);
    const parsedTags = bulkTagInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (
      bulkPriority === 'skip' &&
      bulkDepartment === '__skip__' &&
      bulkTagMode !== 'clear' &&
      !(bulkTagMode === 'replace' && parsedTags.length > 0) &&
      parsedTags.length === 0
    ) {
      return;
    }

    setBulkSaving(true);
    try {
      await batchUpdateResponseLabels(
        activeSurveyId,
        ids,
        {
          priority: bulkPriority === 'skip' ? undefined : bulkPriority,
          department: bulkDepartment === '__skip__' ? undefined : bulkDepartment,
          addTags: bulkTagMode === 'add' && parsedTags.length > 0 ? parsedTags : undefined,
          replaceTags: bulkTagMode === 'replace' && parsedTags.length > 0 ? parsedTags : undefined,
          clearTags: bulkTagMode === 'clear' ? true : undefined,
        },
        responses
      );
      setBulkPriority('skip');
      setBulkDepartment('__skip__');
      setBulkTagMode('add');
      setBulkTagInput('');
      setConfirmBulkDeleteResponses(false);
      setSelectedResponseIds(new Set());
    } finally {
      setBulkSaving(false);
    }
  };

  const handleConfirmBulkDeleteResponses = async () => {
    if (!activeSurveyId || !onBatchDeleteResponses || selectedResponseIds.size === 0) return;
    setBulkDeletingResponses(true);
    try {
      await onBatchDeleteResponses(activeSurveyId, Array.from(selectedResponseIds));
      setConfirmBulkDeleteResponses(false);
      setSelectedResponseIds(new Set());
    } finally {
      setBulkDeletingResponses(false);
    }
  };

  const handleResetFilters = () => {
    setSelectedSourceTags([]);
    setSelectedOutcomes([]);
    setPriorityFilter('all');
    setDepartmentFilter('all');
    setSelectedCustomTags([]);
    setTrafficFilter('all');
    setDateRangePreset('all');
    setCustomStartDate('');
    setCustomEndDate('');
    setMinRatingThreshold(0);
    setRouterParamKey('pid');
    setRouterParamVal('');
    setSearchTerm('');
  };

  const hasActiveFilters =
    selectedSourceTags.length > 0 ||
    selectedOutcomes.length > 0 ||
    priorityFilter !== 'all' ||
    departmentFilter !== 'all' ||
    selectedCustomTags.length > 0 ||
    trafficFilter !== 'all' ||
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
              setSelectedSourceTags([]);
              setSelectedOutcomes([]);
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
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Filter className="w-4 h-4 text-slate-700" />
            <span>Advanced Analytics Filters</span>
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

        {/* Row 1: Date Range Presets, Completion Status, Traffic & Router Params */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Date Range Filter */}
          <div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-500" />
              <span>Date Range</span>
            </label>
            <select
              value={dateRangePreset}
              onChange={(e) => {
                const val = e.target.value as 'all' | '24h' | '7d' | '30d' | '90d' | 'custom';
                setDateRangePreset(val);
                if (val !== 'custom') {
                  setCustomStartDate('');
                  setCustomEndDate('');
                }
              }}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:bg-white focus:outline-none"
            >
              <option value="all">All Time Records</option>
              <option value="24h">Last 24 Hours</option>
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
              <option value="90d">Last 90 Days</option>
              <option value="custom">Custom Date Range...</option>
            </select>
          </div>

          {/* Completion Status Multi-Toggle */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Completion Status
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              {([
                { id: 'complete' as const, label: 'Complete', activeClass: 'bg-emerald-700 text-white border-emerald-700' },
                { id: 'terminate' as const, label: 'Terminate', activeClass: 'bg-rose-700 text-white border-rose-700' },
                { id: 'quotafull' as const, label: 'Quotafull', activeClass: 'bg-amber-700 text-white border-amber-700' },
              ]).map((st) => {
                const isSelected = selectedOutcomes.includes(st.id);
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => toggleOutcome(st.id)}
                    className={`px-2.5 py-1.5 text-[11px] font-semibold border rounded-lg transition-colors cursor-pointer tabular-nums ${
                      isSelected
                        ? st.activeClass
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {st.label} ({outcomeCounts[st.id] || 0})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Traffic Type & Minimum Rating */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Traffic Origin & Min Rating
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={trafficFilter}
                onChange={(e) => setTrafficFilter(e.target.value as 'all' | 'live' | 'sample')}
                className="w-full px-2.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:bg-white focus:outline-none"
                aria-label="Filter by traffic origin"
              >
                <option value="all">All Traffic</option>
                <option value="live">Live Only</option>
                <option value="sample">Sample Only</option>
              </select>
              <select
                value={minRatingThreshold}
                onChange={(e) => setMinRatingThreshold(Number(e.target.value))}
                className="w-full px-2.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:bg-white focus:outline-none"
                aria-label="Minimum rating threshold"
              >
                <option value="0">Any Rating</option>
                <option value="3">3+ Stars</option>
                <option value="4">4+ Stars</option>
                <option value="5">5 Stars Only</option>
              </select>
            </div>
          </div>

          {/* Router Parameter Match */}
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
                <option value="rid">rid</option>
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

        {/* Custom UTC Date Picker Row */}
        {dateRangePreset === 'custom' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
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

        {/* Row 2: Multi-Select Data Source Tags */}
        <div className="pt-3 border-t border-slate-100 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
              <Tag className="w-3.5 h-3.5 text-slate-500" />
              <span>Data Source Tags (Multi-Select)</span>
            </label>
            {selectedSourceTags.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedSourceTags([])}
                className="text-[11px] font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                Clear source tags ({selectedSourceTags.length})
              </button>
            )}
          </div>

          {dataSourceTagOptions.length === 0 ? (
            <p className="text-xs text-slate-400">
              No data source tags recorded yet for this survey.
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedSourceTags([])}
                className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                  selectedSourceTags.length === 0
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                All Sources ({responses.length})
              </button>
              {dataSourceTagOptions.map((item) => {
                const isActive = selectedSourceTags.includes(item.tag);
                return (
                  <button
                    key={item.tag}
                    type="button"
                    onClick={() => toggleSourceTag(item.tag)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer tabular-nums ${
                      isActive
                        ? 'bg-slate-900 text-white border-slate-900'
                        : item.kind === 'provider'
                        ? 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span>{item.tag}</span>
                    <span className={`font-mono text-[10px] ${isActive ? 'text-slate-300' : 'text-slate-400'}`}>
                      {item.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Row 3: Priority, Department & Custom Feedback Tags */}
        <div className="pt-3 border-t border-slate-100 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-3">
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-1.5">
              <Flag className="w-3.5 h-3.5 text-slate-500" />
              <span>Feedback Priority</span>
            </label>
            <select
              value={priorityFilter}
              onChange={(e) =>
                setPriorityFilter(e.target.value as 'all' | 'unassigned' | ResponsePriority)
              }
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:bg-white focus:outline-none"
            >
              <option value="all">All Priorities</option>
              <option value="urgent">Urgent Priority</option>
              <option value="high">High Priority</option>
              <option value="medium">Medium Priority</option>
              <option value="low">Low Priority</option>
              <option value="unassigned">Unassigned Priority</option>
            </select>
          </div>

          <div className="lg:col-span-3">
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-1.5">
              <Building2 className="w-3.5 h-3.5 text-slate-500" />
              <span>Department Label</span>
            </label>
            <select
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:bg-white focus:outline-none"
            >
              <option value="all">All Departments</option>
              <option value="unassigned">Unassigned Department</option>
              {availableDepartments.map((dept) => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-6 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                <Tag className="w-3.5 h-3.5 text-slate-500" />
                <span>Custom Feedback Tags</span>
              </label>
              {selectedCustomTags.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedCustomTags([])}
                  className="text-[11px] font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Clear ({selectedCustomTags.length})
                </button>
              )}
            </div>
            {customFeedbackTagOptions.length === 0 ? (
              <p className="text-xs text-slate-400 py-1">
                No custom feedback tags applied yet — tag responses in the ledger below.
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5">
                {customFeedbackTagOptions.map((item) => {
                  const isActive = selectedCustomTags.includes(item.tag);
                  return (
                    <button
                      key={item.tag}
                      type="button"
                      onClick={() => toggleCustomTagFilter(item.tag)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer tabular-nums ${
                        isActive
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <span>#{item.tag}</span>
                      <span className={`font-mono text-[10px] ${isActive ? 'text-slate-300' : 'text-slate-400'}`}>
                        {item.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Active Filter Summary Chips + Search */}
        <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
            <span>
              Showing <strong className="text-slate-900">{filteredResponses.length}</strong> of{' '}
              {responses.length} total response records
            </span>
            {selectedOutcomes.map((out) => (
              <button
                key={out}
                type="button"
                onClick={() => toggleOutcome(out)}
                className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-slate-100 text-slate-800 rounded hover:bg-slate-200 cursor-pointer"
              >
                <span>Status: {out}</span>
                <X className="w-3 h-3" />
              </button>
            ))}
            {dateRangePreset !== 'all' && (
              <button
                type="button"
                onClick={() => {
                  setDateRangePreset('all');
                  setCustomStartDate('');
                  setCustomEndDate('');
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-slate-100 text-slate-800 rounded hover:bg-slate-200 cursor-pointer"
              >
                <span>Date: {dateRangePreset}</span>
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Keyword search answers, params, tags..."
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
                  availableDepartments={availableDepartments}
                  onUpdateLabels={handleSaveRowLabels}
                  onAddTag={handleAddTagToRow}
                  onRemoveTag={handleRemoveTagFromRow}
                />
              ))}
            </div>
          </div>

          {/* Individual Response Ledger with Custom Tagging & Labeling */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Filtered Response Records & Feedback Triage
                </h2>
                <p className="text-xs text-slate-500">
                  Showing {filteredResponses.length} records. Categorize individual or bulk responses by priority, department, and custom tags.
                </p>
              </div>
              {selectedResponseIds.size > 0 && (
                <span className="text-xs font-semibold text-slate-900 bg-slate-100 px-2.5 py-1 rounded-md">
                  {selectedResponseIds.size} selected
                </span>
              )}
            </div>

            {/* Bulk Categorization & Delete Action Bar */}
            {selectedResponseIds.size > 0 && (
              <div className="px-6 py-3.5 bg-slate-50 border-b border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-slate-800 mr-1">
                    Bulk Triage ({selectedResponseIds.size}):
                  </span>
                  <div className="inline-flex items-center gap-1 flex-wrap">
                    <span className="text-[11px] font-medium text-slate-500 mr-0.5">
                      Quick Priority:
                    </span>
                    {(['urgent', 'high', 'medium', 'low'] as ResponsePriority[]).map((prio) => (
                      <button
                        key={prio}
                        type="button"
                        disabled={bulkSaving || bulkDeletingResponses}
                        onClick={async () => {
                          if (!activeSurveyId) return;
                          setBulkSaving(true);
                          try {
                            await batchUpdateResponseLabels(
                              activeSurveyId,
                              Array.from(selectedResponseIds),
                              { priority: prio },
                              responses
                            );
                          } finally {
                            setBulkSaving(false);
                          }
                        }}
                        className={`px-2 py-1 text-[11px] font-semibold border rounded-md transition-opacity hover:opacity-85 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer ${PRIORITY_META[prio].badgeClass}`}
                      >
                        {PRIORITY_META[prio].label}
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled={bulkSaving || bulkDeletingResponses}
                      onClick={async () => {
                        if (!activeSurveyId) return;
                        setBulkSaving(true);
                        try {
                          await batchUpdateResponseLabels(
                            activeSurveyId,
                            Array.from(selectedResponseIds),
                            { priority: '' },
                            responses
                          );
                        } finally {
                          setBulkSaving(false);
                        }
                      }}
                      className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Clear Priority
                    </button>
                  </div>

                  <span className="text-slate-300 hidden sm:inline">|</span>

                  <div className="inline-flex items-center gap-1 flex-wrap">
                    <span className="text-[11px] font-medium text-slate-500 mr-0.5">
                      Quick Tags:
                    </span>
                    {['urgent-review', 'verified-clean', 'fraud-check', 'escalated', 'resolved'].map(
                      (presetTag) => (
                        <button
                          key={presetTag}
                          type="button"
                          disabled={bulkSaving || bulkDeletingResponses}
                          onClick={async () => {
                            if (!activeSurveyId) return;
                            setBulkSaving(true);
                            try {
                              await batchUpdateResponseLabels(
                                activeSurveyId,
                                Array.from(selectedResponseIds),
                                { addTags: [presetTag] },
                                responses
                              );
                            } finally {
                              setBulkSaving(false);
                            }
                          }}
                          className="px-2 py-1 text-[11px] font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-md hover:bg-indigo-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          + {presetTag}
                        </button>
                      )
                    )}
                    <button
                      type="button"
                      disabled={bulkSaving || bulkDeletingResponses}
                      onClick={async () => {
                        if (!activeSurveyId) return;
                        setBulkSaving(true);
                        try {
                          await batchUpdateResponseLabels(
                            activeSurveyId,
                            Array.from(selectedResponseIds),
                            { clearTags: true },
                            responses
                          );
                        } finally {
                          setBulkSaving(false);
                        }
                      }}
                      className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Clear Tags
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    value={bulkPriority}
                    onChange={(e) =>
                      setBulkPriority(e.target.value as 'skip' | '' | ResponsePriority)
                    }
                    className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800"
                    aria-label="Bulk priority"
                  >
                    <option value="skip">Priority (No change)</option>
                    <option value="urgent">Set Urgent</option>
                    <option value="high">Set High</option>
                    <option value="medium">Set Medium</option>
                    <option value="low">Set Low</option>
                    <option value="">Clear Priority</option>
                  </select>
                  <select
                    value={bulkDepartment}
                    onChange={(e) => setBulkDepartment(e.target.value)}
                    className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800"
                    aria-label="Bulk department"
                  >
                    <option value="__skip__">Department (No change)</option>
                    {availableDepartments.map((dept) => (
                      <option key={dept} value={dept}>
                        {dept}
                      </option>
                    ))}
                    <option value="">Clear Department</option>
                  </select>
                  <select
                    value={bulkTagMode}
                    onChange={(e) => setBulkTagMode(e.target.value as 'add' | 'replace' | 'clear')}
                    className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800"
                    aria-label="Bulk tag mode"
                  >
                    <option value="add">Add Tags</option>
                    <option value="replace">Replace Tags</option>
                    <option value="clear">Clear All Tags</option>
                  </select>
                  {bulkTagMode !== 'clear' && (
                    <input
                      type="text"
                      value={bulkTagInput}
                      onChange={(e) => setBulkTagInput(e.target.value)}
                      placeholder={
                        bulkTagMode === 'replace'
                          ? 'Replace with tags (comma-separated)...'
                          : 'Add tags (comma-separated)...'
                      }
                      className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 w-52"
                    />
                  )}
                  <button
                    type="button"
                    onClick={handleApplyBulkTriage}
                    disabled={bulkSaving || bulkDeletingResponses}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <CheckSquare className="w-3.5 h-3.5" />
                    <span>{bulkSaving ? 'Applying...' : 'Apply to Selected'}</span>
                  </button>

                  {onBatchDeleteResponses && (
                    confirmBulkDeleteResponses ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={bulkDeletingResponses}
                          onClick={() => void handleConfirmBulkDeleteResponses()}
                          className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {bulkDeletingResponses
                            ? 'Deleting...'
                            : `Confirm Delete (${selectedResponseIds.size})`}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmBulkDeleteResponses(false)}
                          className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmBulkDeleteResponses(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Selected</span>
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedResponseIds(new Set());
                      setConfirmBulkDeleteResponses(false);
                    }}
                    className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer ml-auto"
                  >
                    Clear Selection
                  </button>
                </div>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-2.5 pl-5 pr-2 w-9">
                      <input
                        type="checkbox"
                        checked={
                          filteredResponses.slice(0, 50).length > 0 &&
                          filteredResponses.slice(0, 50).every((r) => selectedResponseIds.has(r.id))
                        }
                        onChange={(e) => {
                          const visible = filteredResponses.slice(0, 50);
                          if (e.target.checked) {
                            setSelectedResponseIds(new Set(visible.map((r) => r.id)));
                          } else {
                            setSelectedResponseIds(new Set());
                          }
                        }}
                        aria-label="Select all visible responses"
                        className="rounded border-slate-300 text-slate-900 cursor-pointer"
                      />
                    </th>
                    <th className="py-2.5 px-3">Response ID</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Priority & Department</th>
                    <th className="py-2.5 px-3">Custom Tags</th>
                    <th className="py-2.5 px-3">Data Source</th>
                    <th className="py-2.5 px-3">Router Params</th>
                    <th className="py-2.5 px-3 text-right">Duration</th>
                    <th className="py-2.5 px-3">Submitted</th>
                    <th className="py-2.5 px-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {filteredResponses.slice(0, 50).map((resp) => {
                    const rp = resp.routerParams || {};
                    const outcome = resp.completionOutcome || 'complete';
                    const outcomeBadgeClass =
                      outcome === 'complete'
                        ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                        : outcome === 'terminate'
                        ? 'text-rose-700 bg-rose-50 border-rose-200'
                        : 'text-amber-700 bg-amber-50 border-amber-200';
                    const priorityCfg = resp.priority ? PRIORITY_META[resp.priority] : null;
                    const isChecked = selectedResponseIds.has(resp.id);
                    const isPopoverOpen = tagPopoverRespId === resp.id;

                    return (
                      <tr key={resp.id} className={`hover:bg-slate-50/70 align-top ${isChecked ? 'bg-slate-50/90' : ''}`}>
                        <td className="py-3 pl-5 pr-2">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={(e) => {
                              setSelectedResponseIds((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(resp.id);
                                else next.delete(resp.id);
                                return next;
                              });
                            }}
                            aria-label={`Select response ${resp.id}`}
                            className="rounded border-slate-300 text-slate-900 cursor-pointer mt-0.5"
                          />
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-900 whitespace-nowrap">
                          {resp.id}
                          {resp.isSample && (
                            <span className="text-slate-400 ml-1.5 font-sans">· Sample</span>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`inline-block px-2 py-0.5 text-[11px] font-semibold capitalize border rounded ${outcomeBadgeClass}`}
                          >
                            {outcome}
                          </span>
                        </td>
                        <td className="py-3 px-3 min-w-[205px]">
                          <div className="flex flex-col gap-1.5">
                            <select
                              value={resp.priority || ''}
                              disabled={savingRowId === resp.id}
                              onChange={(e) =>
                                void handleSaveRowLabels(resp.id, {
                                  priority: e.target.value as '' | ResponsePriority,
                                })
                              }
                              aria-label={`Priority for ${resp.id}`}
                              className={`px-2 py-1 text-[11px] font-semibold border rounded cursor-pointer focus:outline-none ${
                                priorityCfg
                                  ? priorityCfg.selectClass
                                  : 'bg-white text-slate-600 border-slate-200'
                              }`}
                            >
                              <option value="">Priority: None</option>
                              <option value="urgent">Priority: Urgent</option>
                              <option value="high">Priority: High</option>
                              <option value="medium">Priority: Medium</option>
                              <option value="low">Priority: Low</option>
                            </select>

                            <select
                              value={resp.department || ''}
                              disabled={savingRowId === resp.id}
                              onChange={(e) =>
                                void handleSaveRowLabels(resp.id, {
                                  department: e.target.value,
                                })
                              }
                              aria-label={`Department for ${resp.id}`}
                              className="px-2 py-1 text-[11px] font-medium bg-white border border-slate-200 rounded text-slate-700 cursor-pointer focus:outline-none"
                            >
                              <option value="">Dept: Unassigned</option>
                              {availableDepartments.map((dept) => (
                                <option key={dept} value={dept}>
                                  {dept}
                                </option>
                              ))}
                            </select>
                          </div>
                        </td>
                        <td className="py-3 px-3 min-w-[210px]">
                          <div className="flex flex-wrap items-center gap-1">
                            {(resp.tags || []).map((tag) => (
                              <span
                                key={tag}
                                className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-slate-100 text-slate-800 border border-slate-200 rounded"
                              >
                                <span>#{tag}</span>
                                <button
                                  type="button"
                                  disabled={savingRowId === resp.id}
                                  onClick={() => void handleRemoveTagFromRow(resp, tag)}
                                  className="text-slate-400 hover:text-rose-600 cursor-pointer"
                                  aria-label={`Remove tag ${tag}`}
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </span>
                            ))}
                            <button
                              type="button"
                              onClick={() => {
                                setTagPopoverRespId(isPopoverOpen ? null : resp.id);
                                setTagDraftInput('');
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-slate-600 bg-white border border-dashed border-slate-300 rounded hover:border-slate-500 hover:text-slate-900 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              <span>Tag</span>
                            </button>
                          </div>

                          {isPopoverOpen && (
                            <div className="mt-2 p-2.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  maxLength={SCHEMA_LIMITS.TAG_MAX_LEN}
                                  value={tagDraftInput}
                                  onChange={(e) => setTagDraftInput(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      void handleAddTagToRow(resp, tagDraftInput);
                                    }
                                  }}
                                  placeholder="Custom label..."
                                  className="flex-1 min-w-0 px-2 py-1 text-[11px] bg-white border border-slate-200 rounded text-slate-900"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleAddTagToRow(resp, tagDraftInput)}
                                  disabled={!tagDraftInput.trim() || savingRowId === resp.id}
                                  className="px-2 py-1 text-[11px] font-semibold text-white bg-slate-900 rounded hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                                >
                                  Add
                                </button>
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {QUICK_TAG_PRESETS.map((preset) => (
                                  <button
                                    key={preset}
                                    type="button"
                                    onClick={() => void handleAddTagToRow(resp, preset)}
                                    className="px-1.5 py-0.5 text-[10px] font-medium bg-white border border-slate-200 rounded text-slate-600 hover:border-slate-400 hover:text-slate-900 cursor-pointer"
                                  >
                                    + {preset}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-slate-700 whitespace-nowrap">{resp.sourceName}</td>
                        <td className="py-3 px-3 font-mono text-slate-600 whitespace-nowrap">
                          {[rp.pid, rp.psid, rp.sid].filter(Boolean).join(' · ') || '—'}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                          {resp.durationSeconds}s
                        </td>
                        <td className="py-3 px-3 text-slate-500 tabular-nums whitespace-nowrap">
                          {formatDateShort(resp.submittedAt)}
                        </td>
                        <td className="py-3 px-5 text-right whitespace-nowrap">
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
  availableDepartments,
  onUpdateLabels,
  onAddTag,
  onRemoveTag,
}: {
  index: number;
  question: SurveyQuestion;
  responses: SurveyResponseDoc[];
  availableDepartments: string[];
  onUpdateLabels: (
    responseId: string,
    patch: { priority?: ResponsePriority | ''; department?: string; tags?: string[] }
  ) => Promise<void>;
  onAddTag: (resp: SurveyResponseDoc, rawTag: string) => Promise<void>;
  onRemoveTag: (resp: SurveyResponseDoc, tagToRemove: string) => Promise<void>;
}) {
  const [editingVerbatimId, setEditingVerbatimId] = useState<string | null>(null);
  const [verbatimTagDraft, setVerbatimTagDraft] = useState<string>('');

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

  // Open-Text Verbatims with inline Priority, Department & Tag Categorization
  const verbatims = responses
    .map((r) => ({
      resp: r,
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
        <div className="divide-y divide-slate-200 max-h-72 overflow-y-auto pr-1">
          {verbatims.slice(0, 15).map((item) => {
            const r = item.resp;
            const isEditing = editingVerbatimId === item.id;
            return (
              <div key={item.id} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                <p className="text-sm text-slate-800 leading-relaxed">{item.text}</p>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-400 font-mono">
                      {item.source} · {item.id}
                    </span>
                    {r.priority && (
                      <span
                        className={`px-1.5 py-0.5 text-[10px] font-semibold border rounded capitalize ${PRIORITY_META[r.priority].badgeClass}`}
                      >
                        {PRIORITY_META[r.priority].label}
                      </span>
                    )}
                    {r.department && (
                      <span className="px-1.5 py-0.5 text-[10px] font-medium bg-slate-100 text-slate-700 border border-slate-200 rounded">
                        {r.department}
                      </span>
                    )}
                    {(r.tags || []).map((t) => (
                      <span
                        key={t}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium bg-slate-50 text-slate-700 border border-slate-200 rounded"
                      >
                        #{t}
                        <button
                          type="button"
                          onClick={() => void onRemoveTag(r, t)}
                          className="text-slate-400 hover:text-rose-600 cursor-pointer"
                          aria-label={`Remove tag ${t}`}
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingVerbatimId(isEditing ? null : item.id);
                      setVerbatimTagDraft('');
                    }}
                    className="text-[11px] font-medium text-slate-600 hover:text-slate-900 underline cursor-pointer"
                  >
                    {isEditing ? 'Done' : 'Categorize'}
                  </button>
                </div>

                {isEditing && (
                  <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2 mt-1">
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={r.priority || ''}
                        onChange={(e) =>
                          void onUpdateLabels(r.id, {
                            priority: e.target.value as '' | ResponsePriority,
                          })
                        }
                        className="px-2 py-1 text-[11px] bg-white border border-slate-200 rounded text-slate-800"
                      >
                        <option value="">Priority: None</option>
                        <option value="urgent">Urgent</option>
                        <option value="high">High</option>
                        <option value="medium">Medium</option>
                        <option value="low">Low</option>
                      </select>
                      <select
                        value={r.department || ''}
                        onChange={(e) =>
                          void onUpdateLabels(r.id, { department: e.target.value })
                        }
                        className="px-2 py-1 text-[11px] bg-white border border-slate-200 rounded text-slate-800"
                      >
                        <option value="">Dept: Unassigned</option>
                        {availableDepartments.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        maxLength={SCHEMA_LIMITS.TAG_MAX_LEN}
                        value={verbatimTagDraft}
                        onChange={(e) => setVerbatimTagDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void onAddTag(r, verbatimTagDraft).then(() => setVerbatimTagDraft(''));
                          }
                        }}
                        placeholder="Add custom tag..."
                        className="flex-1 px-2 py-1 text-[11px] bg-white border border-slate-200 rounded"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void onAddTag(r, verbatimTagDraft).then(() => setVerbatimTagDraft(''))
                        }
                        disabled={!verbatimTagDraft.trim()}
                        className="px-2.5 py-1 text-[11px] font-semibold text-white bg-slate-900 rounded hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                      >
                        Add
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
