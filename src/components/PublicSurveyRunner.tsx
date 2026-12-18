import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, ExternalLink } from 'lucide-react';
import type { AnswerValue, SurveyDoc } from '../types/survey';
import { getSurveyById, submitSurveyResponse } from '../lib/firestoreService';
import { resolveOutcomeRedirectUrl, sanitizeHttpUrl } from '../lib/urlRouter';

interface PublicSurveyRunnerProps {
  surveyId: string;
}

export function PublicSurveyRunner({ surveyId }: PublicSurveyRunnerProps) {
  const [survey, setSurvey] = useState<SurveyDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const startedAtRef = useRef<number>(Date.now());

  const { sourceId, isEmbedMode, customBrandName, routerParams } = useMemo(() => {
    const sp = new URLSearchParams(window.location.search);
    const captured: Record<string, string> = {};
    let src = 'direct';
    const embedFlag = sp.get('embed') === '1' || sp.get('embed') === 'true';
    const brandName = (sp.get('brand') || '').trim().slice(0, 60);
    sp.forEach((value, key) => {
      if (key === 'survey' || key === 'embed' || key === 'brand') return;
      if (key === 'source') {
        src = value || 'direct';
      } else if (value) {
        captured[key] = value;
      }
    });
    return {
      sourceId: src,
      isEmbedMode: embedFlag,
      customBrandName: brandName,
      routerParams: captured,
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    getSurveyById(surveyId, { publicAccess: true })
      .then((doc) => {
        if (!active) return;
        if (!doc) {
          setError('This survey is currently private, unavailable, or no longer published.');
        } else {
          setSurvey(doc);
        }
      })
      .catch(() => {
        if (!active) return;
        setError('This survey is currently private or unavailable.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [surveyId]);

  const resolvedRedirectUrl = useMemo(() => {
    if (!survey?.redirectUrl) return '';
    return resolveOutcomeRedirectUrl(survey.redirectUrl, routerParams, 'complete');
  }, [survey?.redirectUrl, routerParams]);

  const forwardedExternalSurveyUrl = useMemo(() => {
    if (!survey?.externalUrl) return '';
    const safe = sanitizeHttpUrl(survey.externalUrl);
    if (!safe) return '';
    try {
      const parsed = new URL(safe);
      Object.entries(routerParams).forEach(([k, v]) => {
        if (v && !parsed.searchParams.has(k)) {
          parsed.searchParams.set(k, v);
        }
      });
      return parsed.toString();
    } catch {
      return safe;
    }
  }, [survey?.externalUrl, routerParams]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!survey) return;
    setValidationError(null);

    for (const q of survey.questions) {
      if (!q.required) continue;
      const val = answers[q.id];
      const missing =
        val === undefined ||
        val === '' ||
        (Array.isArray(val) && val.length === 0);
      if (missing) {
        setValidationError(`Please answer the required question: "${q.label}"`);
        return;
      }
    }

    setSubmitting(true);
    try {
      const durationSeconds = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
      const inferredSourceName =
        sourceId !== 'direct'
          ? routerParams.pid
            ? `Router (${routerParams.pid})`
            : sourceId
          : 'Direct Link';

      const savedResponse = await submitSurveyResponse(survey, {
        answers,
        sourceId,
        sourceName: inferredSourceName,
        routerParams,
        durationSeconds,
        isSample: false,
      });

      // Fire server-side webhooks asynchronously without blocking respondent confirmation
      void fetch('/api/webhooks/dispatch-survey-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          surveyOwnerId: survey.ownerId,
          surveyId: survey.id,
          surveyTitle: survey.title,
          responseId: savedResponse.id,
          sourceId,
          sourceName: inferredSourceName,
          routerParams,
          durationSeconds,
          completionOutcome: 'complete',
          isTest: false,
        }),
      }).catch(() => undefined);

      setSubmitted(true);
    } catch (err) {
      setValidationError(
        err instanceof Error ? err.message : 'Unable to submit survey response. Please retry.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className={`${isEmbedMode ? 'py-6 px-3' : 'min-h-screen bg-slate-50 flex items-center justify-center p-6'}`}>
        <div className="max-w-xl mx-auto w-full bg-white border border-slate-200 rounded-xl p-8 space-y-4">
          <div className="h-6 w-2/3 bg-slate-100 rounded animate-pulse" />
          <div className="h-4 w-full bg-slate-100 rounded animate-pulse" />
          <div className="h-24 w-full bg-slate-100 rounded animate-pulse" />
        </div>
      </div>
    );
  }

  if (error || !survey) {
    return (
      <div className={`${isEmbedMode ? 'py-6 px-3' : 'min-h-screen bg-slate-50 flex items-center justify-center p-6'}`}>
        <div className="max-w-md mx-auto w-full bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
          <h1 className="font-display text-lg font-bold text-slate-900">
            Survey Unavailable
          </h1>
          <p className="text-sm text-slate-600">{error}</p>
          {!isEmbedMode && (
            <a
              href={window.location.origin}
              className="inline-block mt-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
            >
              Return to Studio
            </a>
          )}
        </div>
      </div>
    );
  }

  const safeExternalRedirect = sanitizeHttpUrl(resolvedRedirectUrl);
  const safeLogoUrl = sanitizeHttpUrl(survey.logoUrl || '');
  const trackedKeys = Object.entries(routerParams);
  const fontClass =
    survey.themeFont === 'display'
      ? 'font-display'
      : survey.themeFont === 'mono'
      ? 'font-mono'
      : 'font-sans';
  const isHexColor = (c: string) => typeof c === 'string' && c.startsWith('#');
  const accentStyle = isHexColor(survey.themeAccentColor || '') ? { backgroundColor: survey.themeAccentColor } : undefined;
  const accentBtnClass = isHexColor(survey.themeAccentColor || '')
    ? 'hover:opacity-90'
    : survey.themeAccentColor === 'indigo'
    ? 'bg-indigo-600 hover:bg-indigo-700'
    : survey.themeAccentColor === 'emerald'
    ? 'bg-emerald-600 hover:bg-emerald-700'
    : survey.themeAccentColor === 'rose'
    ? 'bg-rose-600 hover:bg-rose-700'
    : survey.themeAccentColor === 'amber'
    ? 'bg-amber-600 hover:bg-amber-700'
    : 'bg-slate-900 hover:bg-slate-800';

  return (
    <div
      className={`${
        isEmbedMode
          ? 'bg-transparent py-3 px-2 sm:px-4'
          : 'min-h-screen bg-slate-50 py-10 px-4 sm:px-6'
      } ${fontClass}`}
    >
      <div className="max-w-2xl mx-auto space-y-4">
        {!isEmbedMode && trackedKeys.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span className="font-medium text-slate-700">Tracked Router Session</span>
            <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
              {trackedKeys.map(([k, v]) => (
                <span key={k}>
                  {k}={v}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
          {submitted ? (
            <div className="py-10 text-center space-y-4">
              <CheckCircle2 className="w-11 h-11 text-emerald-600 mx-auto" />
              <h1 className="font-display text-2xl font-bold text-slate-900">
                Response Recorded
              </h1>
              <p className="text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
                {survey.completionMessage}
              </p>

              {safeExternalRedirect && (
                <div className="pt-2">
                  <a
                    href={safeExternalRedirect}
                    rel="noopener noreferrer"
                    style={accentStyle}
                    className={`inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white rounded-lg ${accentBtnClass}`}
                  >
                    <span>Continue to Partner Redirect</span>
                    <ExternalLink className="w-4 h-4" />
                  </a>
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="border-b border-slate-200 pb-5">
                {customBrandName && (
                  <p className="text-[11px] font-mono uppercase tracking-wider text-slate-500 mb-1.5">
                    {customBrandName}
                  </p>
                )}
                {safeLogoUrl && (
                  <img
                    src={safeLogoUrl}
                    alt="Survey organization logo"
                    className="h-9 object-contain mb-3"
                  />
                )}
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  {survey.title}
                </h1>
                {survey.description && (
                  <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                    {survey.description}
                  </p>
                )}
              </div>

              {validationError && (
                <div
                  role="alert"
                  className="bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg px-4 py-3"
                >
                  {validationError}
                </div>
              )}

              {forwardedExternalSurveyUrl && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700">
                        External Survey Study Link
                      </p>
                      <p className="font-mono text-xs text-slate-600 truncate mt-1">
                        {forwardedExternalSurveyUrl}
                      </p>
                    </div>
                    <a
                      href={forwardedExternalSurveyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={accentStyle}
                      className={`inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white rounded-lg shrink-0 transition-colors ${accentBtnClass}`}
                    >
                      <span>Open External Survey</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                  {survey.questions.length === 0 && (
                    <p className="text-xs text-slate-500">
                      Complete the external questionnaire in the linked tab, then click Submit Survey below to log your session completion.
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-6">
                {survey.questions.map((q, idx) => {
                  const val = answers[q.id];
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
                              ? Array.isArray(val) && val.includes(opt)
                              : val === opt;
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
                                  name={`runner_${q.id}`}
                                  checked={checked}
                                  onChange={() => {
                                    if (q.allowMultiple) {
                                      const arr = Array.isArray(val) ? val : [];
                                      const next = arr.includes(opt)
                                        ? arr.filter((i) => i !== opt)
                                        : [...arr, opt];
                                      setAnswers((p) => ({ ...p, [q.id]: next }));
                                    } else {
                                      setAnswers((p) => ({ ...p, [q.id]: opt }));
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
                            value={typeof val === 'string' ? val : ''}
                            onChange={(e) =>
                              setAnswers((p) => ({ ...p, [q.id]: e.target.value }))
                            }
                            placeholder={q.placeholder || 'Type your response...'}
                            className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-400"
                          />
                        ) : (
                          <input
                            type="text"
                            value={typeof val === 'string' ? val : ''}
                            onChange={(e) =>
                              setAnswers((p) => ({ ...p, [q.id]: e.target.value }))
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
                                const selected = val === num;
                                return (
                                  <button
                                    key={num}
                                    type="button"
                                    onClick={() =>
                                      setAnswers((p) => ({ ...p, [q.id]: num }))
                                    }
                                    className={`py-2.5 text-sm font-mono font-semibold border rounded-lg transition-colors tabular-nums cursor-pointer ${
                                      selected
                                        ? 'bg-slate-900 text-white border-slate-900'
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
                  disabled={submitting}
                  style={accentStyle}
                  className={`px-6 py-2.5 text-sm font-semibold text-white rounded-lg disabled:opacity-50 transition-colors cursor-pointer ${accentBtnClass}`}
                >
                  {submitting ? 'Submitting...' : 'Submit Survey'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
