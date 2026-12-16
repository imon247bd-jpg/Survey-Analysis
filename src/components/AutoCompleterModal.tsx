import { useState } from 'react';
import { Bot, CheckCircle2, Play, Sparkles, X } from 'lucide-react';
import type { DataSourceDoc, SurveyDoc, SurveyResponseDoc } from '../types/survey';
import { submitSurveyResponse } from '../lib/firestoreService';

interface AutoCompleterModalProps {
  survey: SurveyDoc;
  dataSources: DataSourceDoc[];
  onClose: () => void;
  onCompleted: () => void;
}

const PERSONA_NAMES = [
  'Alex Chen',
  'Sarah Jenkins',
  'Marcus Vance',
  'Elena Rostova',
  'David Kim',
  'Priya Patel',
  'Liam O\'Connor',
  'Zoe Alverez',
  'Hiroshi Tanaka',
  'Fatima Al-Farsi',
];

const FEEDBACK_POOL = [
  'Everything worked smoothly, loading times were fast.',
  'Would love to see more direct parameter mapping options.',
  'The routing experience was clean and straightforward.',
  'Had a brief issue with mobile viewport wrapping on question 2.',
  'Exceptional clarity in the question prompts.',
  'Integration with our panel provider worked on the first attempt.',
  'Please add more export formats like JSON or Parquet.',
];

export function AutoCompleterModal({
  survey,
  dataSources,
  onClose,
  onCompleted,
}: AutoCompleterModalProps) {
  const [count, setCount] = useState<number>(10);
  const [mode, setMode] = useState<'preset' | 'ai'>('preset');
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [successCount, setSuccessCount] = useState<number | null>(null);

  const handleRunCompleter = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    setError(null);
    setProgress(0);
    setSuccessCount(null);

    try {
      const activeSources =
        dataSources.length > 0
          ? dataSources
          : [
              {
                id: 'src_default',
                name: 'Cint Global Panel',
                providerType: 'Cint' as const,
              },
            ];

      let generatedData: {
        answers: Record<string, any>;
        sourceId: string;
        sourceName: string;
        routerParams: Record<string, string>;
        durationSeconds: number;
      }[] = [];

      if (mode === 'ai') {
        // Call backend AI generator to produce realistic synthetic answers
        const promptText = `Generate ${count} realistic and diverse survey response profiles for the survey titled "${survey.title}" with questions: ${JSON.stringify(
          survey.questions.map((q) => ({ id: q.id, label: q.label, type: q.type, options: q.options }))
        )}. Return a JSON array of ${count} response objects, where each object has "answers" (keyed by question id with realistic values matching question types), "durationSeconds" (number between 45 and 300). Strictly valid JSON array.`;

        try {
          const res = await fetch('/api/generate-survey', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt: promptText }),
          });
          const raw = await res.json();
          if (Array.isArray(raw)) {
            generatedData = raw.slice(0, count).map((item, i) => {
              const src = activeSources[i % activeSources.length];
              return {
                answers: item.answers || {},
                sourceId: src.id,
                sourceName: src.name,
                routerParams: {
                  pid: `AI_PID_${100 + i}`,
                  psid: `ai_resp_${Math.random().toString(36).slice(2, 8)}`,
                  mid: 'US_EN',
                  sid: `S_${200 + i}`,
                },
                durationSeconds: item.durationSeconds || 90 + (i * 7) % 120,
              };
            });
          }
        } catch {
          // Fallback to preset if AI generation encounters network issue
        }
      }

      // If AI mode didn't return enough records, fill with robust preset generator
      if (generatedData.length < count) {
        const needed = count - generatedData.length;
        for (let i = 0; i < needed; i++) {
          const src = activeSources[i % activeSources.length];
          const answers: Record<string, any> = {};

          survey.questions.forEach((q) => {
            if (q.type === 'multiple_choice' && q.options && q.options.length > 0) {
              if (q.allowMultiple) {
                const pickCount = 1 + (i % Math.min(2, q.options.length));
                const shuffled = [...q.options].sort(() => 0.5 - Math.random());
                answers[q.id] = shuffled.slice(0, pickCount);
              } else {
                answers[q.id] = q.options[i % q.options.length];
              }
            } else if (q.type === 'rating') {
              const min = q.minRating ?? 1;
              const max = q.maxRating ?? 5;
              answers[q.id] = min + ((i * 3) % (max - min + 1));
            } else if (q.type === 'text') {
              answers[q.id] = FEEDBACK_POOL[(i + Math.floor(Math.random() * 3)) % FEEDBACK_POOL.length];
            }
          });

          generatedData.push({
            answers,
            sourceId: src.id,
            sourceName: src.name,
            routerParams: {
              pid: `SIM_PID_${800 + i}`,
              psid: `sim_panel_${Math.random().toString(36).slice(2, 8)}`,
              mid: 'US_EN',
              sid: `W_${10 + i}`,
              hash: `h${Math.abs(Math.sin(i) * 1000000).toString(16).slice(0, 8)}`,
            },
            durationSeconds: 50 + (i * 17) % 180,
          });
        }
      }

      // Submit sequentially with progress updates
      let completed = 0;
      for (const item of generatedData) {
        await submitSurveyResponse(survey, {
          answers: item.answers,
          sourceId: item.sourceId,
          sourceName: item.sourceName,
          routerParams: item.routerParams,
          durationSeconds: item.durationSeconds,
          isSample: true,
        });
        completed += 1;
        setProgress(Math.round((completed / generatedData.length) * 100));
      }

      setSuccessCount(generatedData.length);
      onCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Simulation failed.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
      <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-5">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <Bot className="w-5 h-5 text-slate-900" />
            <h2 className="font-display text-base font-bold text-slate-900">
              Automatic Survey Completer (Fieldwork Simulator)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={generating}
            className="p-1 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {successCount !== null ? (
          <div className="py-6 text-center space-y-4">
            <CheckCircle2 className="w-11 h-11 text-emerald-600 mx-auto" />
            <h3 className="font-display text-lg font-bold text-slate-900">
              Successfully Generated {successCount} Responses!
            </h3>
            <p className="text-sm text-slate-600">
              All simulated responses with router parameters have been recorded. You can view them instantly in Analytics.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              Done & View Analytics
            </button>
          </div>
        ) : (
          <form onSubmit={handleRunCompleter} className="space-y-4">
            <p className="text-sm text-slate-600 leading-relaxed">
              Instantly populate simulated survey responses complete with router attribution parameters (<code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">pid</code>, <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">psid</code>, <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">mid</code>) to test charts and CSV exports.
            </p>

            {error && (
              <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg px-3.5 py-2.5">
                {error}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Number of Responses to Simulate
              </label>
              <select
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
                disabled={generating}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900"
              >
                <option value={5}>5 responses (Quick Test)</option>
                <option value={10}>10 responses (Standard Wave)</option>
                <option value={25}>25 responses (Large Batch)</option>
                <option value={50}>50 responses (Full Panel Test)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Generation Engine
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setMode('preset')}
                  className={`p-3 text-left border rounded-lg cursor-pointer transition-colors ${
                    mode === 'preset'
                      ? 'border-slate-900 bg-slate-50'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <p className="text-xs font-semibold text-slate-900">Preset & Persona Pool</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Realistic distributed choices & verbatims
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setMode('ai')}
                  className={`p-3 text-left border rounded-lg cursor-pointer transition-colors ${
                    mode === 'ai'
                      ? 'border-slate-900 bg-slate-50'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                    <p className="text-xs font-semibold text-slate-900">Gemini AI Synthesis</p>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Context-aware synthetic respondents
                  </p>
                </button>
              </div>
            </div>

            {generating && (
              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>Simulating fieldwork...</span>
                  <span className="font-mono tabular-nums">{progress}%</span>
                </div>
                <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-slate-900 transition-all duration-200 rounded-full"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
              <button
                type="button"
                onClick={onClose}
                disabled={generating}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={generating}
                className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>{generating ? 'Simulating...' : 'Run Auto-Completer'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
