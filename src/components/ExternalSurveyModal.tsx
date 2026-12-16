import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Globe,
  Link2,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import {
  SCHEMA_LIMITS,
  type DataSourceDoc,
  type SurveyDoc,
  type SurveyQuestion,
  type SurveyStatus,
} from '../types/survey';
import { extractCallbackContext, sanitizeHttpUrl } from '../lib/urlRouter';

interface ExternalSurveyModalProps {
  dataSources: DataSourceDoc[];
  onSaveExternalSurvey: (payload: {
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
  onClose: () => void;
}

interface InspectResult {
  normalizedUrl: string;
  hostname: string;
  detectedProvider: string;
  suggestedTitle: string;
  suggestedDescription: string;
  detectedParams: Record<string, string>;
  httpReachable: boolean;
  httpStatus: number | null;
}

function inferClientSideMetadata(rawUrl: string): InspectResult | null {
  const safe = sanitizeHttpUrl(rawUrl.trim());
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.toLowerCase();
    const detectedParams: Record<string, string> = {};
    parsed.searchParams.forEach((v, k) => {
      if (Object.keys(detectedParams).length < 20) {
        detectedParams[k] = v;
      }
    });

    let detectedProvider = 'External Provider';
    if (host.includes('cmix')) detectedProvider = 'CMIX';
    else if (host.includes('qualtrics')) detectedProvider = 'Qualtrics';
    else if (host.includes('docs.google') || host.includes('forms.gle')) detectedProvider = 'Google Forms';
    else if (host.includes('typeform')) detectedProvider = 'Typeform';
    else if (host.includes('surveymonkey')) detectedProvider = 'SurveyMonkey';
    else if (host.includes('cint.com')) detectedProvider = 'Cint';
    else if (host.includes('samplicio') || host.includes('luc.id')) detectedProvider = 'Samplicio';
    else if (host.includes('spectrum')) detectedProvider = 'PureSpectrum';
    else if (host.includes('dynata') || host.includes('dkr') || host.includes('ssi')) detectedProvider = 'Dynata';

    const ctx = extractCallbackContext(safe);
    const codeHint =
      ctx?.allParams?.sid ||
      ctx?.allParams?.pid ||
      ctx?.primaryRid ||
      parsed.pathname.split('/').filter(Boolean)[0] ||
      '';
    const paramList = Object.keys(detectedParams);

    return {
      normalizedUrl: safe,
      hostname: host,
      detectedProvider,
      suggestedTitle: codeHint
        ? `${detectedProvider} Study (${codeHint.slice(0, 24)})`
        : `${detectedProvider} · ${host}`,
      suggestedDescription: `External survey linked from ${host}${
        paramList.length > 0 ? ` with tracked params: ${paramList.join(', ')}` : ''
      }.`,
      detectedParams,
      httpReachable: false,
      httpStatus: null,
    };
  } catch {
    return null;
  }
}

export function ExternalSurveyModal({
  dataSources,
  onSaveExternalSurvey,
  onClose,
}: ExternalSurveyModalProps) {
  const [externalUrl, setExternalUrl] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [defaultSourceId, setDefaultSourceId] = useState('');
  const [status, setStatus] = useState<SurveyStatus>('published');
  const [redirectUrl, setRedirectUrl] = useState('');
  const [completionMessage, setCompletionMessage] = useState(
    'External survey session recorded. Redirecting to completion callback.'
  );

  const [inspecting, setInspecting] = useState(false);
  const [inspectResult, setInspectResult] = useState<InspectResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const matchingSourceHint = useMemo(() => {
    if (!inspectResult) return null;
    const prov = inspectResult.detectedProvider.toLowerCase();
    return (
      dataSources.find(
        (s) =>
          prov.includes(s.providerType.toLowerCase()) ||
          s.name.toLowerCase().includes(prov) ||
          (s.baseUrl && s.baseUrl.toLowerCase().includes(inspectResult.hostname))
      ) || null
    );
  }, [dataSources, inspectResult]);

  const handleInspectUrl = async () => {
    setError(null);
    const trimmed = externalUrl.trim();
    if (!trimmed) {
      setError('Please enter an external survey URL first.');
      return;
    }

    const clientParsed = inferClientSideMetadata(trimmed);
    if (!clientParsed) {
      setError('Please enter a valid http:// or https:// survey link.');
      return;
    }

    setInspecting(true);
    try {
      const res = await fetch('/api/surveys/inspect-external-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });

      let result: InspectResult = clientParsed;
      if (res.ok) {
        const data = await res.json();
        result = {
          normalizedUrl: data.normalizedUrl || clientParsed.normalizedUrl,
          hostname: data.hostname || clientParsed.hostname,
          detectedProvider: data.detectedProvider || clientParsed.detectedProvider,
          suggestedTitle: data.suggestedTitle || clientParsed.suggestedTitle,
          suggestedDescription: data.suggestedDescription || clientParsed.suggestedDescription,
          detectedParams: data.detectedParams || clientParsed.detectedParams,
          httpReachable: Boolean(data.httpReachable),
          httpStatus: typeof data.httpStatus === 'number' ? data.httpStatus : null,
        };
      }

      setInspectResult(result);
      setExternalUrl(result.normalizedUrl);
      if (!title.trim()) {
        setTitle(result.suggestedTitle);
      }
      if (!description.trim()) {
        setDescription(result.suggestedDescription);
      }

      if (!defaultSourceId) {
        const matched = dataSources.find(
          (s) =>
            result.detectedProvider.toLowerCase().includes(s.providerType.toLowerCase()) ||
            s.name.toLowerCase().includes(result.detectedProvider.toLowerCase())
        );
        if (matched) {
          setDefaultSourceId(matched.id);
          if (!redirectUrl && matched.redirectCompleteUrl) {
            setRedirectUrl(matched.redirectCompleteUrl);
          }
        }
      }
    } catch {
      setInspectResult(clientParsed);
      if (!title.trim()) setTitle(clientParsed.suggestedTitle);
      if (!description.trim()) setDescription(clientParsed.suggestedDescription);
    } finally {
      setInspecting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const safeExtUrl = sanitizeHttpUrl(externalUrl.trim());
    if (!safeExtUrl) {
      setError('Please enter a valid http:// or https:// external survey URL.');
      return;
    }

    const clientMeta = inferClientSideMetadata(safeExtUrl);
    const finalTitle =
      title.trim().slice(0, SCHEMA_LIMITS.TITLE_MAX) ||
      clientMeta?.suggestedTitle ||
      'External Survey';
    const finalDescription =
      description.trim().slice(0, SCHEMA_LIMITS.DESCRIPTION_MAX) ||
      clientMeta?.suggestedDescription ||
      '';

    setSaving(true);
    try {
      await onSaveExternalSurvey({
        title: finalTitle,
        description: finalDescription,
        status,
        defaultSourceId,
        completionMessage:
          completionMessage.trim().slice(0, SCHEMA_LIMITS.COMPLETION_MSG_MAX) ||
          'Thank you for completing this survey.',
        redirectUrl: redirectUrl.trim().slice(0, SCHEMA_LIMITS.URL_MAX),
        externalUrl: safeExtUrl.slice(0, SCHEMA_LIMITS.URL_MAX),
        questions: [],
        themeAccentColor: 'slate',
        themeFont: 'sans',
        logoUrl: '',
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save external survey.');
    } finally {
      setSaving(false);
    }
  };

  const detectedEntries = inspectResult ? Object.entries(inspectResult.detectedParams) : [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
      <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Link2 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Add External Survey from URL / Link
              </h2>
              <p className="text-xs text-slate-500">
                Register an external survey link (CMIX, Qualtrics, Cint, Google Forms, etc.) with tracked router parameters.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="bg-red-50 border border-red-200 text-red-800 text-xs font-medium rounded-lg px-4 py-3"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* External URL Input + Inspect Action */}
          <div>
            <label className="block text-xs font-semibold text-slate-800 mb-1.5">
              External Survey URL / Link <span className="text-red-600">*</span>
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Globe className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="url"
                  required
                  maxLength={SCHEMA_LIMITS.URL_MAX}
                  value={externalUrl}
                  onChange={(e) => setExternalUrl(e.target.value)}
                  placeholder="https://survey.cmix.com/... or https://forms.gle/..."
                  className="w-full pl-9 pr-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-slate-400"
                />
              </div>
              <button
                type="button"
                onClick={handleInspectUrl}
                disabled={inspecting || !externalUrl.trim()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-900 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {inspecting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Inspecting...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                    <span>Auto-Detect Link</span>
                  </>
                )}
              </button>
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              Supports inbound query parameter forwarding such as <code className="font-mono">pid</code>, <code className="font-mono">psid</code>, <code className="font-mono">sid</code>, and <code className="font-mono">RID</code>.
            </p>
          </div>

          {/* Detected Link Diagnostics */}
          {inspectResult && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="font-semibold text-slate-900">
                    {inspectResult.detectedProvider}
                  </span>
                  <span className="font-mono text-slate-500">({inspectResult.hostname})</span>
                </div>
                {inspectResult.httpStatus !== null && (
                  <span
                    className={`font-mono text-[11px] font-medium ${
                      inspectResult.httpReachable ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    HTTP {inspectResult.httpStatus}
                  </span>
                )}
              </div>

              {detectedEntries.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[11px] font-medium text-slate-500">
                    Detected URL Parameters ({detectedEntries.length}):
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {detectedEntries.map(([k, v]) => (
                      <span
                        key={k}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono bg-white border border-slate-200 rounded text-slate-700"
                      >
                        <strong className="text-slate-900">{k}</strong>={v.slice(0, 28)}
                        {v.length > 28 ? '…' : ''}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {matchingSourceHint && !defaultSourceId && (
                <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                  <span className="text-slate-600">
                    Suggested Data Source match: <strong>{matchingSourceHint.name}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setDefaultSourceId(matchingSourceHint.id)}
                    className="text-xs font-semibold text-slate-900 underline cursor-pointer"
                  >
                    Link Source
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Title & Status */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                Survey Title
              </label>
              <input
                type="text"
                maxLength={SCHEMA_LIMITS.TITLE_MAX}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., CMIX Consumer Brand Study"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-400"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                Initial Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as SurveyStatus)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-400"
              >
                <option value="published">Published (Live)</option>
                <option value="draft">Draft (Private)</option>
              </select>
            </div>
          </div>

          {/* Description */}
          <div>
            <label className="block text-xs font-semibold text-slate-800 mb-1.5">
              Description / Notes (Optional)
            </label>
            <textarea
              rows={2}
              maxLength={SCHEMA_LIMITS.DESCRIPTION_MAX}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Target audience, LOI, or supplier notes..."
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-400"
            />
          </div>

          {/* Data Source Link & Exit Callback */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                Linked Data Source Module
              </label>
              <select
                value={defaultSourceId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setDefaultSourceId(nextId);
                  const found = dataSources.find((s) => s.id === nextId);
                  if (found && !redirectUrl && found.redirectCompleteUrl) {
                    setRedirectUrl(found.redirectCompleteUrl);
                  }
                }}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-400"
              >
                <option value="">Direct Link (No Router Preset)</option>
                {dataSources.map((src) => (
                  <option key={src.id} value={src.id}>
                    {src.name} ({src.providerType})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                Completion Callback / Redirect URL (Optional)
              </label>
              <input
                type="url"
                maxLength={SCHEMA_LIMITS.URL_MAX}
                value={redirectUrl}
                onChange={(e) => setRedirectUrl(e.target.value)}
                placeholder="https://router.example.com/complete?RID={psid}"
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-400"
              />
            </div>
          </div>

          {/* Completion Message */}
          <div>
            <label className="block text-xs font-semibold text-slate-800 mb-1.5">
              Studio Runner Confirmation Message
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.COMPLETION_MSG_MAX}
              value={completionMessage}
              onChange={(e) => setCompletionMessage(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-400"
            />
          </div>

          <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-3">
            {sanitizeHttpUrl(externalUrl.trim()) ? (
              <a
                href={sanitizeHttpUrl(externalUrl.trim()) || '#'}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Test Open URL</span>
              </a>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !externalUrl.trim()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <span>Add External Survey</span>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
