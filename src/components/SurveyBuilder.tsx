import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  GripVertical,
  ListChecks,
  Monitor,
  Palette,
  Plus,
  Smartphone,
  Sparkles,
  Star,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import {
  SCHEMA_LIMITS,
  type AnswerValue,
  type DataSourceDoc,
  type QuestionType,
  type SurveyDoc,
  type SurveyQuestion,
  type SurveyStatus,
} from '../types/survey';
import { buildTrackedSurveyUrl } from '../lib/urlRouter';

interface SurveyBuilderProps {
  initialSurvey: SurveyDoc | null;
  dataSources: DataSourceDoc[];
  onSave: (payload: {
    id?: string;
    createdAt?: unknown;
    title: string;
    description: string;
    status: SurveyStatus;
    defaultSourceId: string;
    completionMessage: string;
    redirectUrl: string;
    externalUrl?: string;
    questions: SurveyQuestion[];
    themeAccentColor: string;
    themeFont: string;
    logoUrl: string;
  }) => Promise<SurveyDoc>;
  onBack: () => void;
  onCopyLink: (url: string) => void;
}

const QUESTION_TYPES: {
  type: QuestionType;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    type: 'multiple_choice',
    label: 'Multiple Choice',
    description: 'Single or multi-select options',
    icon: ListChecks,
  },
  {
    type: 'text',
    label: 'Text Input',
    description: 'Short answer or paragraph',
    icon: Type,
  },
  {
    type: 'rating',
    label: 'Rating Scale',
    description: 'Configurable 1–5 or 1–10 scale',
    icon: Star,
  },
];

const ACCENT_COLORS = [
  { id: 'slate', label: 'Slate Dark', bg: 'bg-slate-900' },
  { id: 'indigo', label: 'Royal Indigo', bg: 'bg-indigo-600' },
  { id: 'emerald', label: 'Forest Emerald', bg: 'bg-emerald-600' },
  { id: 'rose', label: 'Vibrant Rose', bg: 'bg-rose-600' },
  { id: 'amber', label: 'Warm Amber', bg: 'bg-amber-600' },
];

const FONT_OPTIONS = [
  { id: 'sans', label: 'Public Sans (Modern Sans)' },
  { id: 'display', label: 'Plus Jakarta Sans (Geometric)' },
  { id: 'mono', label: 'JetBrains Mono (Technical)' },
];

function createDefaultQuestion(type: QuestionType): SurveyQuestion {
  const id = `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  if (type === 'multiple_choice') {
    return {
      id,
      type,
      label: 'Which option best fits your preference?',
      required: true,
      allowMultiple: false,
      options: ['Option A', 'Option B', 'Option C'],
    };
  }
  if (type === 'text') {
    return {
      id,
      type,
      label: 'Please share additional details below.',
      required: false,
      multiline: true,
      placeholder: 'Type your response here...',
    };
  }
  return {
    id,
    type,
    label: 'How would you rate your overall experience?',
    required: true,
    minRating: 1,
    maxRating: 5,
    lowLabel: 'Poor',
    highLabel: 'Excellent',
  };
}

export function SurveyBuilder({
  initialSurvey,
  dataSources,
  onSave,
  onBack,
  onCopyLink,
}: SurveyBuilderProps) {
  const [savedSurvey, setSavedSurvey] = useState<SurveyDoc | null>(initialSurvey);
  const [title, setTitle] = useState(initialSurvey?.title || 'Untitled Survey');
  const [description, setDescription] = useState(initialSurvey?.description || '');
  const [status, setStatus] = useState<SurveyStatus>(initialSurvey?.status || 'draft');
  const [defaultSourceId, setDefaultSourceId] = useState(initialSurvey?.defaultSourceId || '');
  const [completionMessage, setCompletionMessage] = useState(
    initialSurvey?.completionMessage || 'Thank you for completing this survey.'
  );
  const [redirectUrl, setRedirectUrl] = useState(initialSurvey?.redirectUrl || '');
  const [externalUrl, setExternalUrl] = useState(initialSurvey?.externalUrl || '');
  const [questions, setQuestions] = useState<SurveyQuestion[]>(
    initialSurvey?.questions && initialSurvey.questions.length > 0
      ? initialSurvey.questions
      : initialSurvey?.externalUrl
      ? []
      : [createDefaultQuestion('multiple_choice')]
  );

  // Branding & Theme State
  const [themeAccentColor, setThemeAccentColor] = useState(initialSurvey?.themeAccentColor || 'slate');
  const [themeFont, setThemeFont] = useState(initialSurvey?.themeFont || 'sans');
  const [logoUrl, setLogoUrl] = useState(initialSurvey?.logoUrl || '');

  const [mode, setMode] = useState<'build' | 'preview'>('build');
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // AI Prompt Generator Modal State
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiPromptInput, setAiPromptInput] = useState('');
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Drag-and-drop state
  const [draggedQuestionIndex, setDraggedQuestionIndex] = useState<number | null>(null);
  const [draggedPaletteType, setDraggedPaletteType] = useState<QuestionType | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);

  // Preview interactive state
  const [previewAnswers, setPreviewAnswers] = useState<Record<string, AnswerValue>>({});
  const [previewSubmitted, setPreviewSubmitted] = useState(false);
  const [previewValidationError, setPreviewValidationError] = useState<string | null>(null);

  const activeSource = useMemo(
    () => dataSources.find((s) => s.id === defaultSourceId) || null,
    [dataSources, defaultSourceId]
  );

  const liveShareUrl = useMemo(() => {
    if (!savedSurvey?.id) return '';
    return buildTrackedSurveyUrl(savedSurvey.id, activeSource);
  }, [savedSurvey?.id, activeSource]);

  const addQuestionAt = (type: QuestionType, index?: number) => {
    if (questions.length >= SCHEMA_LIMITS.MAX_QUESTIONS) return;
    const nextQ = createDefaultQuestion(type);
    setQuestions((prev) => {
      const copy = [...prev];
      if (typeof index === 'number' && index >= 0 && index <= copy.length) {
        copy.splice(index, 0, nextQ);
      } else {
        copy.push(nextQ);
      }
      return copy;
    });
  };

  const updateQuestion = (index: number, patch: Partial<SurveyQuestion>) => {
    setQuestions((prev) => prev.map((q, i) => (i === index ? { ...q, ...patch } : q)));
  };

  const removeQuestion = (index: number) => {
    setQuestions((prev) => prev.filter((_, i) => i !== index));
  };

  const moveQuestion = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= questions.length || fromIdx === toIdx) return;
    setQuestions((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  };

  const handlePaletteDragStart = (e: React.DragEvent, type: QuestionType) => {
    setDraggedPaletteType(type);
    setDraggedQuestionIndex(null);
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setData('text/plain', `palette:${type}`);
  };

  const handleQuestionDragStart = (e: React.DragEvent, index: number) => {
    setDraggedQuestionIndex(index);
    setDraggedPaletteType(null);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', `question:${index}`);
  };

  const handleDropAt = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault();
    const raw = e.dataTransfer.getData('text/plain');

    if (draggedPaletteType || raw.startsWith('palette:')) {
      const qType = (draggedPaletteType || raw.replace('palette:', '')) as QuestionType;
      addQuestionAt(qType, targetIndex);
    } else if (draggedQuestionIndex !== null || raw.startsWith('question:')) {
      const from =
        draggedQuestionIndex !== null
          ? draggedQuestionIndex
          : Number(raw.replace('question:', ''));
      if (!Number.isNaN(from) && from !== targetIndex) {
        setQuestions((prev) => {
          const next = [...prev];
          const [moved] = next.splice(from, 1);
          const adjustedTarget = from < targetIndex ? targetIndex - 1 : targetIndex;
          next.splice(adjustedTarget, 0, moved);
          return next;
        });
      }
    }

    setDraggedPaletteType(null);
    setDraggedQuestionIndex(null);
    setDropTargetIndex(null);
  };

  const handleGenerateWithAi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiPromptInput.trim()) return;

    setAiGenerating(true);
    setAiError(null);
    try {
      const res = await fetch('/api/generate-survey', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: aiPromptInput.trim() }),
      });
      if (!res.ok) {
        throw new Error('Failed to generate survey questions via AI.');
      }
      const data = await res.json();
      if (data.title) setTitle(data.title);
      if (data.description) setDescription(data.description);
      if (Array.isArray(data.questions) && data.questions.length > 0) {
        const mappedQuestions: SurveyQuestion[] = data.questions.map((q: any, i: number) => ({
          id: q.id || `ai_q_${i}_${Math.random().toString(36).slice(2, 6)}`,
          type: q.type || 'multiple_choice',
          label: q.label || `Question ${i + 1}`,
          required: q.required ?? true,
          options: Array.isArray(q.options) ? q.options : ['Option 1', 'Option 2'],
          allowMultiple: Boolean(q.allowMultiple),
          multiline: Boolean(q.multiline),
          placeholder: q.placeholder || '',
          minRating: q.minRating ?? 1,
          maxRating: q.maxRating ?? 5,
          lowLabel: q.lowLabel || 'Poor',
          highLabel: q.highLabel || 'Excellent',
        }));
        setQuestions(mappedQuestions);
      }
      setAiModalOpen(false);
      setAiPromptInput('');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI generation error.');
    } finally {
      setAiGenerating(false);
    }
  };

  const handlePersist = async (nextStatus?: SurveyStatus) => {
    setSaveError(null);
    if (!title.trim()) {
      setSaveError('Please enter a survey title before saving.');
      return;
    }
    if (!externalUrl.trim() && questions.length === 0) {
      setSaveError('Add at least one question or provide an External Survey URL before saving.');
      return;
    }

    setSaving(true);
    try {
      const targetStatus = nextStatus || status;
      const result = await onSave({
        id: savedSurvey?.id,
        createdAt: savedSurvey?.createdAt,
        title,
        description,
        status: targetStatus,
        defaultSourceId,
        completionMessage,
        redirectUrl,
        externalUrl: externalUrl.trim(),
        questions,
        themeAccentColor,
        themeFont,
        logoUrl,
      });
      setSavedSurvey(result);
      setStatus(targetStatus);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save survey.');
    } finally {
      setSaving(false);
    }
  };

  const handlePreviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPreviewValidationError(null);

    for (const q of questions) {
      if (!q.required) continue;
      const val = previewAnswers[q.id];
      const missing =
        val === undefined ||
        val === '' ||
        (Array.isArray(val) && val.length === 0);
      if (missing) {
        setPreviewValidationError(`Please answer the required question: "${q.label}"`);
        return;
      }
    }
    setPreviewSubmitted(true);
  };

  const isHexColor = (c: string) => typeof c === 'string' && c.startsWith('#');
  const accentStyle = isHexColor(themeAccentColor) ? { backgroundColor: themeAccentColor } : undefined;
  const accentBgClass = isHexColor(themeAccentColor)
    ? 'hover:opacity-90'
    : themeAccentColor === 'indigo'
    ? 'bg-indigo-600 hover:bg-indigo-700'
    : themeAccentColor === 'emerald'
    ? 'bg-emerald-600 hover:bg-emerald-700'
    : themeAccentColor === 'rose'
    ? 'bg-rose-600 hover:bg-rose-700'
    : themeAccentColor === 'amber'
    ? 'bg-amber-600 hover:bg-amber-700'
    : 'bg-slate-900 hover:bg-slate-800';

  const fontClass =
    themeFont === 'display'
      ? 'font-display'
      : themeFont === 'mono'
      ? 'font-mono'
      : 'font-sans';

  return (
    <div className="space-y-6">
      {/* Top Action & Mode Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors shrink-0 cursor-pointer"
            aria-label="Back to Surveys"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="font-display text-lg font-bold text-slate-900 truncate">
                {title || 'Untitled Survey'}
              </h1>
              <span className="text-xs text-slate-400">·</span>
              <span
                className={`text-xs font-semibold ${
                  status === 'published'
                    ? 'text-emerald-700'
                    : status === 'draft'
                    ? 'text-amber-700'
                    : 'text-slate-500'
                }`}
              >
                {status === 'published' ? 'Published' : status === 'draft' ? 'Draft' : 'Archived'}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {questions.length} {questions.length === 1 ? 'question' : 'questions'} · Drag blocks or use AI to draft questions
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setAiModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-600" />
            <span>Generate with Gemini AI</span>
          </button>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setMode('build');
                setPreviewSubmitted(false);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'build'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Build Editor
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('preview');
                setPreviewSubmitted(false);
                setPreviewValidationError(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'preview'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Preview</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => handlePersist()}
            disabled={saving}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Draft'}
          </button>

          <button
            type="button"
            onClick={() => handlePersist('published')}
            disabled={saving}
            style={accentStyle}
            className={`px-4 py-2 text-sm font-semibold text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer ${accentBgClass}`}
          >
            {status === 'published' && savedSurvey ? 'Update & Keep Live' : 'Publish Survey'}
          </button>
        </div>
      </div>

      {saveError && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg px-4 py-3"
        >
          {saveError}
        </div>
      )}

      {/* Shareable Live URL Banner when published */}
      {savedSurvey && status === 'published' && liveShareUrl && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 mb-1">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Live Survey Runner Active</span>
            </div>
            <p className="font-mono text-xs text-slate-700 truncate bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
              {liveShareUrl}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onCopyLink(liveShareUrl)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy Link</span>
            </button>
            <a
              href={liveShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={accentStyle}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white rounded-lg transition-colors whitespace-nowrap ${accentBgClass}`}
            >
              <span>Open Live Survey</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      )}

      {mode === 'build' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Question Palette & Settings */}
          <div className="lg:col-span-4 space-y-5 lg:sticky lg:top-24">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between mb-1">
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Question Blocks
                </h2>
                <button
                  type="button"
                  onClick={() => setAiModalOpen(true)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 hover:text-amber-800 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>AI Generator</span>
                </button>
              </div>
              <p className="text-xs text-slate-500 mb-4">
                Drag a block onto the canvas or click to append.
              </p>

              <div className="space-y-2.5">
                {QUESTION_TYPES.map((qt) => {
                  const Icon = qt.icon;
                  return (
                    <div
                      key={qt.type}
                      draggable
                      onDragStart={(e) => handlePaletteDragStart(e, qt.type)}
                      onDragEnd={() => {
                        setDraggedPaletteType(null);
                        setDropTargetIndex(null);
                      }}
                      className="group flex items-center justify-between gap-3 p-3 bg-slate-50 border border-slate-200 rounded-lg hover:border-slate-300 hover:bg-white transition-colors cursor-grab active:cursor-grabbing"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-md bg-white border border-slate-200 flex items-center justify-center text-slate-700 shrink-0">
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900">{qt.label}</p>
                          <p className="text-xs text-slate-500 truncate">{qt.description}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => addQuestionAt(qt.type)}
                        className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors shrink-0 cursor-pointer"
                        title={`Add ${qt.label}`}
                        aria-label={`Add ${qt.label}`}
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Branding & Theme Panel */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Palette className="w-4 h-4 text-slate-700" />
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Branding & Theme
                </h2>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Accent Color & Brand Palette
                </label>
                <div className="grid grid-cols-5 gap-2 mb-2.5">
                  {ACCENT_COLORS.map((col) => (
                    <button
                      key={col.id}
                      type="button"
                      onClick={() => setThemeAccentColor(col.id)}
                      className={`h-8 rounded-lg ${col.bg} transition-all cursor-pointer flex items-center justify-center ${
                        themeAccentColor === col.id ? 'ring-2 ring-offset-2 ring-slate-900' : 'opacity-80 hover:opacity-100'
                      }`}
                      title={col.label}
                      aria-label={col.label}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={isHexColor(themeAccentColor) ? themeAccentColor : '#2563eb'}
                    onChange={(e) => setThemeAccentColor(e.target.value)}
                    className="w-8 h-8 rounded-lg border border-slate-200 cursor-pointer p-0.5 bg-white shrink-0"
                    title="Pick custom hex color"
                  />
                  <input
                    type="text"
                    maxLength={7}
                    value={themeAccentColor}
                    onChange={(e) => setThemeAccentColor(e.target.value)}
                    placeholder="#2563eb or preset name"
                    className="flex-1 px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Typography Font
                </label>
                <select
                  value={themeFont}
                  onChange={(e) => setThemeFont(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                >
                  {FONT_OPTIONS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Company Logo & Preset Picker
                </label>
                <div className="space-y-2">
                  <input
                    type="url"
                    maxLength={SCHEMA_LIMITS.URL_MAX}
                    value={logoUrl}
                    onChange={(e) => setLogoUrl(e.target.value)}
                    placeholder="https://example.com/logo.png"
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: 'TechPulse', url: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=150&auto=format&fit=crop&q=80' },
                      { label: 'Acme Corp', url: 'https://images.unsplash.com/photo-1620712943543-bcc4688e7485?w=150&auto=format&fit=crop&q=80' },
                      { label: 'Nova Global', url: 'https://images.unsplash.com/photo-1557683316-973673baf926?w=150&auto=format&fit=crop&q=80' },
                    ].map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => setLogoUrl(p.url)}
                        className="px-2.5 py-1 text-[11px] font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md cursor-pointer transition-colors"
                      >
                        {p.label}
                      </button>
                    ))}
                    {logoUrl && (
                      <button
                        type="button"
                        onClick={() => setLogoUrl('')}
                        className="px-2 py-1 text-[11px] font-medium text-red-600 hover:bg-red-50 rounded-md cursor-pointer transition-colors"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Survey & Router Settings
              </h2>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Default Data Source Module
                </label>
                <select
                  value={defaultSourceId}
                  onChange={(e) => setDefaultSourceId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-400"
                >
                  <option value="">Direct Link (no router preset)</option>
                  {dataSources.map((src) => (
                    <option key={src.id} value={src.id}>
                      {src.name} ({src.providerType})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Survey Status
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as SurveyStatus)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-400"
                >
                  <option value="draft">Draft (private)</option>
                  <option value="published">Published (live shareable link)</option>
                  <option value="archived">Archived</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Completion Message
                </label>
                <textarea
                  rows={2}
                  maxLength={SCHEMA_LIMITS.COMPLETION_MSG_MAX}
                  value={completionMessage}
                  onChange={(e) => setCompletionMessage(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-400"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Exit Redirect URL (Optional)
                </label>
                <input
                  type="url"
                  maxLength={SCHEMA_LIMITS.URL_MAX}
                  value={redirectUrl}
                  onChange={(e) => setRedirectUrl(e.target.value)}
                  placeholder="https://router.example.com/complete?psid={psid}"
                  className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-400"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Supports tokens like {'{pid}'}, {'{psid}'}, {'{mid}'}, {'{sid}'}.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  External Survey URL (Optional)
                </label>
                <input
                  type="url"
                  maxLength={SCHEMA_LIMITS.URL_MAX}
                  value={externalUrl}
                  onChange={(e) => setExternalUrl(e.target.value)}
                  placeholder="https://survey.cmix.com/..."
                  className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-400"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  When set, respondents are routed to this external survey link with tracked URL params.
                </p>
              </div>
            </div>
          </div>

          {/* Right Survey Canvas */}
          <div className="lg:col-span-8 space-y-4">
            {/* Survey Header Card */}
            <div className={`bg-white border border-slate-200 rounded-xl p-6 space-y-4 ${fontClass}`}>
              {logoUrl && (
                <div className="mb-2">
                  <img
                    src={logoUrl}
                    alt="Survey logo"
                    className="h-10 object-contain rounded"
                    onError={(e) => {
                      (e.target as HTMLElement).style.display = 'none';
                    }}
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1.5">
                  Survey Title
                </label>
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.TITLE_MAX}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Enter survey title..."
                  className="w-full font-display text-xl font-bold text-slate-900 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-slate-400"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1.5">
                  Introductory Description
                </label>
                <textarea
                  rows={2}
                  maxLength={SCHEMA_LIMITS.DESCRIPTION_MAX}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Briefly explain the purpose of this survey to respondents..."
                  className="w-full text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2 focus:bg-white focus:outline-none focus:border-slate-400"
                />
              </div>
            </div>

            {/* Questions Stack with Drop Zones */}
            <div className="space-y-2">
              {questions.map((question, idx) => (
                <React.Fragment key={question.id}>
                  {/* Top Drop Slot */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDropTargetIndex(idx);
                    }}
                    onDragLeave={() => {
                      if (dropTargetIndex === idx) setDropTargetIndex(null);
                    }}
                    onDrop={(e) => handleDropAt(e, idx)}
                    className={`transition-all rounded-lg ${
                      dropTargetIndex === idx
                        ? 'h-10 border-2 border-dashed border-slate-900 bg-slate-100 flex items-center justify-center text-xs font-medium text-slate-700'
                        : draggedPaletteType || draggedQuestionIndex !== null
                        ? 'h-4 border border-dashed border-slate-300'
                        : 'h-1'
                    }`}
                  >
                    {dropTargetIndex === idx && 'Drop question block here'}
                  </div>

                  <div
                    draggable
                    onDragStart={(e) => handleQuestionDragStart(e, idx)}
                    onDragEnd={() => {
                      setDraggedQuestionIndex(null);
                      setDropTargetIndex(null);
                    }}
                    className={`bg-white border rounded-xl p-5 transition-colors ${fontClass} ${
                      draggedQuestionIndex === idx
                        ? 'border-slate-900 opacity-60'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3 mb-4">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="p-1 text-slate-400 hover:text-slate-700 cursor-grab active:cursor-grabbing shrink-0"
                          title="Drag to reorder"
                        >
                          <GripVertical className="w-4 h-4" />
                        </span>
                        <span className="font-mono text-xs font-semibold text-slate-500 tabular-nums shrink-0">
                          Q{idx + 1}
                        </span>
                        <span className="text-xs text-slate-400">·</span>
                        <span className="text-xs font-medium text-slate-600">
                          {question.type === 'multiple_choice'
                            ? 'Multiple Choice'
                            : question.type === 'text'
                            ? 'Text Input'
                            : 'Rating Scale'}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 mr-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={question.required}
                            onChange={(e) =>
                              updateQuestion(idx, { required: e.target.checked })
                            }
                            className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                          />
                          <span>Required</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => moveQuestion(idx, idx - 1)}
                          disabled={idx === 0}
                          className="p-1.5 text-slate-500 hover:text-slate-900 disabled:opacity-30 rounded cursor-pointer"
                          title="Move up"
                          aria-label="Move question up"
                        >
                          <ArrowUp className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveQuestion(idx, idx + 1)}
                          disabled={idx === questions.length - 1}
                          className="p-1.5 text-slate-500 hover:text-slate-900 disabled:opacity-30 rounded cursor-pointer"
                          title="Move down"
                          aria-label="Move question down"
                        >
                          <ArrowDown className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeQuestion(idx)}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                          title="Remove question"
                          aria-label="Remove question"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-4">
                      <input
                        type="text"
                        maxLength={240}
                        value={question.label}
                        onChange={(e) => updateQuestion(idx, { label: e.target.value })}
                        placeholder="Enter question prompt..."
                        className="w-full text-sm font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2 focus:bg-white focus:outline-none focus:border-slate-400"
                      />

                      {question.type === 'multiple_choice' && (
                        <div className="space-y-3 pt-1">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-slate-500">
                              Answer Choices
                            </span>
                            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(question.allowMultiple)}
                                onChange={(e) =>
                                  updateQuestion(idx, { allowMultiple: e.target.checked })
                                }
                                className="rounded border-slate-300 text-slate-900"
                              />
                              <span>Allow multiple selections</span>
                            </label>
                          </div>

                          <div className="space-y-2">
                            {(question.options || []).map((opt, optIdx) => (
                              <div key={optIdx} className="flex items-center gap-2">
                                <span className="font-mono text-xs text-slate-400 w-5 text-right tabular-nums">
                                  {optIdx + 1}.
                                </span>
                                <input
                                  type="text"
                                  maxLength={120}
                                  value={opt}
                                  onChange={(e) => {
                                    const nextOpts = [...(question.options || [])];
                                    nextOpts[optIdx] = e.target.value;
                                    updateQuestion(idx, { options: nextOpts });
                                  }}
                                  className="flex-1 text-sm text-slate-800 bg-white border border-slate-200 rounded-lg px-3 py-1.5 focus:outline-none focus:border-slate-400"
                                />
                                <button
                                  type="button"
                                  disabled={(question.options || []).length <= 2}
                                  onClick={() => {
                                    const nextOpts = (question.options || []).filter(
                                      (_, i) => i !== optIdx
                                    );
                                    updateQuestion(idx, { options: nextOpts });
                                  }}
                                  className="p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-30 cursor-pointer"
                                  aria-label="Remove option"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>

                          {(question.options || []).length < SCHEMA_LIMITS.MAX_OPTIONS && (
                            <button
                              type="button"
                              onClick={() => {
                                const nextOpts = [
                                  ...(question.options || []),
                                  `Option ${(question.options || []).length + 1}`,
                                ];
                                updateQuestion(idx, { options: nextOpts });
                              }}
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Add Option</span>
                            </button>
                          )}
                        </div>
                      )}

                      {question.type === 'text' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                          <div>
                            <label className="block text-xs text-slate-500 mb-1">
                              Input Format
                            </label>
                            <select
                              value={question.multiline ? 'long' : 'short'}
                              onChange={(e) =>
                                updateQuestion(idx, {
                                  multiline: e.target.value === 'long',
                                })
                              }
                              className="w-full px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-800"
                            >
                              <option value="short">Single-line short text</option>
                              <option value="long">Multi-line paragraph</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs text-slate-500 mb-1">
                              Placeholder Hint
                            </label>
                            <input
                              type="text"
                              maxLength={120}
                              value={question.placeholder || ''}
                              onChange={(e) =>
                                updateQuestion(idx, { placeholder: e.target.value })
                              }
                              placeholder="Type your response..."
                              className="w-full px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-800"
                            />
                          </div>
                        </div>
                      )}

                      {question.type === 'rating' && (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                          <div>
                            <label className="block text-xs text-slate-500 mb-1">
                              Scale Range
                            </label>
                            <select
                              value={question.maxRating === 10 ? '10' : '5'}
                              onChange={(e) =>
                                updateQuestion(idx, {
                                  minRating: 1,
                                  maxRating: Number(e.target.value),
                                })
                              }
                              className="w-full px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-800"
                            >
                              <option value="5">1 to 5 scale</option>
                              <option value="10">1 to 10 scale</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs text-slate-500 mb-1">
                              Low Anchor Label
                            </label>
                            <input
                              type="text"
                              maxLength={60}
                              value={question.lowLabel || ''}
                              onChange={(e) =>
                                updateQuestion(idx, { lowLabel: e.target.value })
                              }
                              placeholder="Poor"
                              className="w-full px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-800"
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-slate-500 mb-1">
                              High Anchor Label
                            </label>
                            <input
                              type="text"
                              maxLength={60}
                              value={question.highLabel || ''}
                              onChange={(e) =>
                                updateQuestion(idx, { highLabel: e.target.value })
                              }
                              placeholder="Excellent"
                              className="w-full px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-800"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </React.Fragment>
              ))}

              {/* Bottom Drop Zone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDropTargetIndex(questions.length);
                }}
                onDragLeave={() => {
                  if (dropTargetIndex === questions.length) setDropTargetIndex(null);
                }}
                onDrop={(e) => handleDropAt(e, questions.length)}
                className={`rounded-xl border-2 border-dashed p-5 text-center text-xs transition-colors ${
                  dropTargetIndex === questions.length
                    ? 'border-slate-900 bg-slate-100 text-slate-900 font-medium'
                    : 'border-slate-200 text-slate-500 hover:border-slate-300'
                }`}
              >
                Drag any question block here to add to the end, or click a block type on the left.
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Interactive Live Preview Mode */
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Interactive Preview (test validation without saving test data)
            </span>
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setPreviewDevice('desktop')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  previewDevice === 'desktop'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>Desktop</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewDevice('mobile')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  previewDevice === 'mobile'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Mobile</span>
              </button>
            </div>
          </div>

          <div
            className={`mx-auto bg-white border border-slate-200 rounded-xl p-6 sm:p-8 transition-all ${fontClass} ${
              previewDevice === 'mobile' ? 'max-w-[390px]' : 'max-w-2xl'
            }`}
          >
            {logoUrl && (
              <div className="mb-4">
                <img src={logoUrl} alt="Logo" className="h-10 object-contain rounded" />
              </div>
            )}
            {previewSubmitted ? (
              <div className="py-8 text-center space-y-4">
                <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
                <h2 className="font-display text-xl font-bold text-slate-900">
                  Preview Submission Passed
                </h2>
                <p className="text-sm text-slate-600 max-w-md mx-auto">
                  {completionMessage}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewSubmitted(false);
                    setPreviewAnswers({});
                  }}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Reset Preview
                </button>
              </div>
            ) : (
              <form onSubmit={handlePreviewSubmit} className="space-y-6">
                <div className="border-b border-slate-200 pb-5">
                  <h2 className="font-display text-2xl font-bold text-slate-900">
                    {title || 'Untitled Survey'}
                  </h2>
                  {description && (
                    <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                      {description}
                    </p>
                  )}
                </div>

                {previewValidationError && (
                  <div className="bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg px-4 py-3">
                    {previewValidationError}
                  </div>
                )}

                <div className="space-y-6">
                  {questions.map((q, idx) => {
                    const currentVal = previewAnswers[q.id];
                    return (
                      <div key={q.id} className="space-y-2.5">
                        <label className="block text-sm font-medium text-slate-900">
                          <span className="font-mono text-xs text-slate-400 mr-2 tabular-nums">
                            {idx + 1}.
                          </span>
                          {q.label}
                          {q.required && <span className="text-red-600 ml-1">*</span>}
                        </label>

                        {q.type === 'multiple_choice' && (
                          <div className="space-y-2">
                            {(q.options || []).map((opt) => {
                              const checked = q.allowMultiple
                                ? Array.isArray(currentVal) && currentVal.includes(opt)
                                : currentVal === opt;
                              return (
                                <label
                                  key={opt}
                                  className={`flex items-center gap-3 p-3 border rounded-lg cursor-pointer transition-colors ${
                                    checked
                                      ? 'border-slate-900 bg-slate-50'
                                      : 'border-slate-200 hover:border-slate-300'
                                  }`}
                                >
                                  <input
                                    type={q.allowMultiple ? 'checkbox' : 'radio'}
                                    name={`preview_${q.id}`}
                                    checked={checked}
                                    onChange={() => {
                                      if (q.allowMultiple) {
                                        const arr = Array.isArray(currentVal) ? currentVal : [];
                                        const next = arr.includes(opt)
                                          ? arr.filter((item) => item !== opt)
                                          : [...arr, opt];
                                        setPreviewAnswers((p) => ({ ...p, [q.id]: next }));
                                      } else {
                                        setPreviewAnswers((p) => ({ ...p, [q.id]: opt }));
                                      }
                                    }}
                                    className="text-slate-900 border-slate-300"
                                  />
                                  <span className="text-sm text-slate-800">{opt}</span>
                                </label>
                              );
                            })}
                          </div>
                        )}

                        {q.type === 'text' && (
                          q.multiline ? (
                            <textarea
                              rows={3}
                              value={typeof currentVal === 'string' ? currentVal : ''}
                              onChange={(e) =>
                                setPreviewAnswers((p) => ({ ...p, [q.id]: e.target.value }))
                              }
                              placeholder={q.placeholder || 'Type your response...'}
                              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-400"
                            />
                          ) : (
                            <input
                              type="text"
                              value={typeof currentVal === 'string' ? currentVal : ''}
                              onChange={(e) =>
                                setPreviewAnswers((p) => ({ ...p, [q.id]: e.target.value }))
                              }
                              placeholder={q.placeholder || 'Type your response...'}
                              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-400"
                            />
                          )
                        )}

                        {q.type === 'rating' && (() => {
                          const min = q.minRating ?? 1;
                          const max = q.maxRating ?? 5;
                          const nums = Array.from({ length: max - min + 1 }, (_, i) => min + i);
                          return (
                            <div className="space-y-1.5">
                              <div className="grid grid-flow-col auto-cols-fr gap-2">
                                {nums.map((num) => {
                                  const selected = currentVal === num;
                                  return (
                                    <button
                                      key={num}
                                      type="button"
                                      onClick={() =>
                                        setPreviewAnswers((p) => ({ ...p, [q.id]: num }))
                                      }
                                      className={`py-2.5 text-sm font-mono font-semibold border rounded-lg transition-colors tabular-nums cursor-pointer ${
                                        selected
                                          ? `text-white ${accentBgClass}`
                                          : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                                      }`}
                                    >
                                      {num}
                                    </button>
                                  );
                                })}
                              </div>
                              {(q.lowLabel || q.highLabel) && (
                                <div className="flex items-center justify-between text-xs text-slate-500">
                                  <span>{q.lowLabel}</span>
                                  <span>{q.highLabel}</span>
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    );
                  })}
                </div>

                <div className="pt-4 border-t border-slate-200 flex justify-end">
                  <button
                    type="submit"
                    className={`px-5 py-2.5 text-sm font-semibold text-white rounded-lg transition-colors cursor-pointer ${accentBgClass}`}
                  >
                    Submit Preview Response
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* AI Prompt Generator Modal */}
      {aiModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-amber-600" />
                <h2 className="font-display text-base font-bold text-slate-900">
                  Generate Survey with Gemini AI
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setAiModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-sm text-slate-600 leading-relaxed">
              Describe your survey topic, target audience, or research goals. Gemini will automatically design professional survey questions.
            </p>

            {aiError && (
              <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg px-3.5 py-2.5">
                {aiError}
              </div>
            )}

            <form onSubmit={handleGenerateWithAi} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Topic / Research Brief
                </label>
                <textarea
                  rows={3}
                  required
                  value={aiPromptInput}
                  onChange={(e) => setAiPromptInput(e.target.value)}
                  placeholder="e.g., Customer satisfaction exit survey for B2B SaaS platform churn..."
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-slate-400"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setAiModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={aiGenerating}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-amber-400" />
                  <span>{aiGenerating ? 'Generating Questions...' : 'Generate Questions'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
