import React, { useState, useRef, useEffect } from 'react';
import {
  Sparkles,
  Send,
  Bot,
  User,
  Cpu,
  Zap,
  Brain,
  Check,
  Copy,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';

interface ExtractedChatCallback {
  sourceUrl: string;
  hostname: string;
  providerHint: string;
  detectedRid: string;
  detectedRidParam: string;
  detectedToken?: string;
  sid?: string;
  pid?: string;
  resid?: string;
  participant?: string;
  supplierId?: string;
  primaryCallbackUrl: string;
  alternativeCallbackUrl: string;
  moduleName?: string;
  moduleUrl?: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  baulMatches?: Array<{
    id: string;
    name: string;
    provider: string;
    url: string;
    activeStudies: number;
  }>;
  extractedCallbacks?: ExtractedChatCallback[];
}

const MODEL_OPTIONS = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (General)', icon: Zap, desc: 'Balanced for general Q&A & summaries' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon (Deep Reasoning)', icon: Brain, desc: 'Advanced root-cause debugging & architecture' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon (Complex Interactive)', icon: Cpu, desc: 'Advanced coding & multi-step problem solving' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite (Fast)', icon: Sparkles, desc: 'Lightning-fast instantaneous responses' },
];

const ROLE_PRESETS = [
  { label: 'SurveyDB-01 Router Specialist', prompt: 'You are an expert SurveyDB-01 router and survey module specialist. Help configure parameters, troubleshoot upstream endpoints, and trace survey token propagation.' },
  { label: 'Survey Design Expert', prompt: 'You are a professional survey research psychologist and survey builder expert. Help draft engaging questions, rating scales, and logic.' },
  { label: 'Webhook & Quota Architect', prompt: 'You are a backend webhook architecture engineer. Help configure sliding window rate limits, burst caps, and payload delivery inspection.' },
  { label: 'Data Analyst & Insights', prompt: 'You are a quantitative research data analyst. Help analyze survey responses, sentiment distribution, and completion rates.' },
];

export function GeminiChatWidget({
  onClose,
  initialPrompt,
  contextBanner,
  isAdmin = false,
}: {
  onClose?: () => void;
  initialPrompt?: string;
  contextBanner?: string;
  isAdmin?: boolean;
}) {
  const brandLabel = isAdmin ? 'Baul.app' : 'SurveyDB-01';
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'msg_welcome',
      role: 'assistant',
      text: contextBanner
        ? `Ready to assist with ${contextBanner}. Ask me to inspect tokens, debug callback URLs, explain maintenance flags, or generate custom router templates.`
        : `Hello! I am your AI assistant. I can help you design surveys, configure ${brandLabel} router modules across our 34+ connected providers, analyze telemetry, and troubleshoot webhook quotas. What would you like to explore today?`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);
  const [input, setInput] = useState(initialPrompt || '');
  const [selectedModel, setSelectedModel] = useState('gemini-4-hydrogen');
  const [selectedRole, setSelectedRole] = useState(ROLE_PRESETS[0].prompt);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedUrlKey, setCopiedUrlKey] = useState<string | null>(null);
  const [chatDispatchStatus, setChatDispatchStatus] = useState<
    Record<string, { loading?: boolean; text?: string; ok?: boolean }>
  >({});

  const messagesEndRef = useRef<HTMLDivElement>(null);

  const handleCopyUrl = (key: string, urlText: string) => {
    void navigator.clipboard.writeText(urlText);
    setCopiedUrlKey(key);
    setTimeout(() => setCopiedUrlKey((prev) => (prev === key ? null : prev)), 2000);
  };

  const handleTestCallbackUrl = async (key: string, urlText: string, providerHint: string) => {
    setChatDispatchStatus((prev) => ({ ...prev, [key]: { loading: true } }));
    try {
      const res = await fetch('/api/routers/test-callback-dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          callbackUrl: urlText,
          mode: 'both',
          routerName: providerHint,
          outcome: 'complete',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const probeStr = data.probe ? `Probe ${data.probe.httpStatus || 'ERR'}` : '';
      const postStr = data.dispatch ? `POST ${data.dispatch.httpStatus || 'ERR'}` : '';
      setChatDispatchStatus((prev) => ({
        ...prev,
        [key]: {
          loading: false,
          ok: Boolean(data.verified),
          text: `${probeStr}${probeStr && postStr ? ' · ' : ''}${postStr} (${
            data.dispatch?.latencyMs ?? data.probe?.latencyMs ?? 0
          }ms)`,
        },
      }));
    } catch (err) {
      setChatDispatchStatus((prev) => ({
        ...prev,
        [key]: {
          loading: false,
          ok: false,
          text: err instanceof Error ? err.message : 'Test failed',
        },
      }));
    }
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, loading]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || loading) return;

    const userText = input.trim();
    setInput('');
    setError(null);

    const userMsg: ChatMessage = {
      id: `usr_${Date.now()}`,
      role: 'user',
      text: userText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setLoading(true);

    try {
      const historyPayload = messages.map((m) => ({
        role: m.role,
        text: m.text,
      }));

      const res = await fetch('/api/gemini/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: userText,
          history: historyPayload,
          model: selectedModel,
          systemInstruction: selectedRole,
        }),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || `Server responded with HTTP ${res.status}`);
      }

      const data = await res.json();
      const assistantMsg: ChatMessage = {
        id: `ast_${Date.now()}`,
        role: 'assistant',
        text: data.reply || 'No response returned.',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        baulMatches: Array.isArray(data.baulMatches) ? data.baulMatches : undefined,
        extractedCallbacks: Array.isArray(data.extractedCallbacks)
          ? data.extractedCallbacks
          : undefined,
      };

      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chat request failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-xl flex flex-col h-[650px] max-w-4xl mx-auto overflow-hidden">
      {/* Top Header */}
      <div className="bg-slate-900 text-white px-5 py-3.5 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center text-white">
            <Bot className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-sm font-bold">Gemini AI Assistant &amp; {brandLabel} Search</h2>
            <p className="text-[11px] text-slate-300">Multi-turn chat with live {brandLabel} router catalog grounding</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              title="Close Chat"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Toolbar / Config Bar */}
      <div className="bg-slate-50 border-b border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-slate-600">Model:</span>
          <select
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
            className="text-xs font-medium bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800 focus:outline-none focus:border-slate-400"
          >
            {MODEL_OPTIONS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-slate-600">Role:</span>
          <select
            value={selectedRole}
            onChange={(e) => setSelectedRole(e.target.value)}
            className="text-xs font-medium bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800 focus:outline-none focus:border-slate-400 max-w-[240px] truncate"
          >
            {ROLE_PRESETS.map((rp, idx) => (
              <option key={idx} value={rp.prompt}>
                {rp.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {contextBanner && (
        <div className="bg-indigo-50 border-b border-indigo-200 px-4 py-2 text-[11px] font-mono text-indigo-900 flex items-center justify-between gap-2 shrink-0">
          <span className="truncate">Active Context: {contextBanner}</span>
        </div>
      )}

      {/* Messages Scrollable Thread */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 bg-slate-50/50">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex items-start gap-3 ${m.role === 'user' ? 'flex-row-reverse' : 'flex-row'}`}
          >
            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                m.role === 'user' ? 'bg-slate-900 text-white' : 'bg-indigo-600 text-white'
              }`}
            >
              {m.role === 'user' ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
            </div>

            <div
              className={`max-w-[80%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                m.role === 'user'
                  ? 'bg-slate-900 text-white rounded-tr-none'
                  : 'bg-white border border-slate-200 text-slate-800 rounded-tl-none shadow-xs'
              }`}
            >
              <div className="flex items-center justify-between gap-4 mb-1">
                <span className={`text-[10px] font-semibold ${m.role === 'user' ? 'text-slate-300' : 'text-indigo-600'}`}>
                  {m.role === 'user' ? 'You' : 'Gemini AI'}
                </span>
                <span className={`text-[10px] tabular-nums ${m.role === 'user' ? 'text-slate-400' : 'text-slate-400'}`}>
                  {m.timestamp}
                </span>
              </div>

              <div className="whitespace-pre-wrap">{m.text}</div>

              {/* Auto-Extracted RID & Formatted Callback URL Cards */}
              {m.extractedCallbacks && m.extractedCallbacks.length > 0 && (
                <div className="mt-3 pt-3 border-t border-slate-100 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-700">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Auto-Formatted Callback Links ({m.extractedCallbacks.length})</span>
                  </div>
                  <div className="space-y-2">
                    {m.extractedCallbacks.map((cb, idx) => {
                      const primaryKey = `${m.id}_p_${idx}`;
                      const altKey = `${m.id}_a_${idx}`;
                      const dispPrimary = chatDispatchStatus[primaryKey];
                      return (
                        <div
                          key={primaryKey}
                          className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-xs space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">
                              {cb.providerHint} ({cb.hostname})
                            </span>
                            <span className="font-mono text-[10px] bg-emerald-50 text-emerald-800 border border-emerald-200 px-1.5 py-0.5 rounded">
                              RID ← {cb.detectedRidParam}: {cb.detectedRid}
                            </span>
                          </div>

                          <div className="flex flex-wrap gap-1.5 text-[10px] font-mono text-slate-600">
                            {cb.pid && <span className="bg-white border border-slate-200 px-1.5 py-0.5 rounded">PID: {cb.pid}</span>}
                            {cb.sid && <span className="bg-white border border-slate-200 px-1.5 py-0.5 rounded">sid: {cb.sid}</span>}
                            {cb.resid && <span className="bg-white border border-slate-200 px-1.5 py-0.5 rounded">resid: {cb.resid}</span>}
                            {cb.participant && <span className="bg-white border border-slate-200 px-1.5 py-0.5 rounded">participant: {cb.participant}</span>}
                            {cb.detectedToken && <span className="bg-indigo-50 text-indigo-800 border border-indigo-200 px-1.5 py-0.5 rounded">token: {cb.detectedToken}</span>}
                          </div>

                          {/* Primary Callback URL */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                Primary Callback URL
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={dispPrimary?.loading}
                                  onClick={() =>
                                    void handleTestCallbackUrl(
                                      primaryKey,
                                      cb.primaryCallbackUrl,
                                      cb.providerHint
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded hover:bg-indigo-100 cursor-pointer disabled:opacity-50"
                                >
                                  <Send className="w-2.5 h-2.5" />
                                  <span>{dispPrimary?.loading ? 'Testing...' : 'Test Dispatch'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCopyUrl(primaryKey, cb.primaryCallbackUrl)}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100 cursor-pointer"
                                >
                                  {copiedUrlKey === primaryKey ? (
                                    <>
                                      <Check className="w-2.5 h-2.5 text-emerald-600" />
                                      <span className="text-emerald-700">Copied</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-2.5 h-2.5" />
                                      <span>Copy</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>
                            <p className="font-mono text-[10px] bg-white border border-slate-200 rounded px-2 py-1 text-slate-800 break-all select-all">
                              {cb.primaryCallbackUrl}
                            </p>
                            {dispPrimary?.text && (
                              <p
                                className={`font-mono text-[10px] ${
                                  dispPrimary.ok ? 'text-emerald-700' : 'text-amber-700'
                                }`}
                              >
                                {dispPrimary.text}
                              </p>
                            )}
                          </div>

                          {/* Alternative / Notch Callback URL */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                Alternative Callback Template
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopyUrl(altKey, cb.alternativeCallbackUrl)}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100 cursor-pointer"
                              >
                                {copiedUrlKey === altKey ? (
                                  <>
                                    <Check className="w-2.5 h-2.5 text-emerald-600" />
                                    <span className="text-emerald-700">Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-2.5 h-2.5" />
                                    <span>Copy</span>
                                  </>
                                )}
                              </button>
                            </div>
                            <p className="font-mono text-[10px] bg-white border border-slate-200 rounded px-2 py-1 text-slate-600 break-all select-all">
                              {cb.alternativeCallbackUrl}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Router Catalog Search Grounding Matches if any */}
              {m.baulMatches && m.baulMatches.length > 0 && (
                <div className="mt-3 pt-3 border-t border-slate-100 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                    <Search className="w-3.5 h-3.5" />
                    <span>{brandLabel} Router Catalog Matches ({m.baulMatches.length})</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {m.baulMatches.map((bm) => (
                      <div
                        key={bm.id}
                        className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-900 truncate">{bm.name}</span>
                          <span className="text-[10px] font-mono text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded">
                            {bm.activeStudies} active
                          </span>
                        </div>
                        <p className="font-mono text-[10px] text-slate-500 truncate">
                          {isAdmin ? bm.url : bm.url.replace(/https?:\/\/(?:www\.)?baul\.app[^\s]*/gi, 'SurveyDB-01 Directory')}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        ))}

        {loading && (
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4" />
            </div>
            <div className="bg-white border border-slate-200 rounded-xl rounded-tl-none px-4 py-3 text-sm text-slate-500 shadow-xs flex items-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-indigo-600" />
              <span>Thinking and searching {brandLabel} catalog...</span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {error && (
        <div className="bg-red-50 border-t border-red-200 px-4 py-2 text-xs text-red-700 flex items-center justify-between">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="font-bold underline cursor-pointer">Dismiss</button>
        </div>
      )}

      {/* Input Form */}
      <form onSubmit={handleSend} className="bg-white border-t border-slate-200 p-3 sm:p-4 flex items-center gap-3 shrink-0">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={`Ask anything about surveys, ${brandLabel} routers, modules, or rate limits...`}
          className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-slate-400"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer shrink-0"
        >
          <span>Send</span>
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}
