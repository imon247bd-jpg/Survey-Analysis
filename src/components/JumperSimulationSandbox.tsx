import { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Copy,
  Play,
  RotateCcw,
} from 'lucide-react';
import type { BaulRouterItem } from '../types/jumper';
import type { CompletionOutcome, DataSourceDoc, SurveyDoc } from '../types/survey';
import {
  buildTrackedSurveyUrl,
  parseSurveyUrl,
  resolveOutcomeRedirectUrl,
} from '../lib/urlRouter';

interface JumperSimulationSandboxProps {
  isAdmin: boolean;
  routers: BaulRouterItem[];
  userDataSources: DataSourceDoc[];
  userSurveys: SurveyDoc[];
  onCopyLink: (url: string) => void;
}

function scrubWhiteLabel(text: string, isAdmin: boolean): string {
  if (isAdmin) return text;
  return text
    .replace(/https?:\/\/(www\.)?baul\.app[^\s)]*/gi, 'https://router.local/endpoint')
    .replace(/baul\.app\/sis2[^\s)]*/gi, 'router/module')
    .replace(/baul\.app/gi, 'Router Hub')
    .replace(/Baul\s+SIS2/gi, 'Router Hub')
    .replace(/Baul\s+Core/gi, 'Core Hub')
    .replace(/Baul/gi, 'Router');
}

const PIPELINE_STAGES = [
  { id: 1, title: '1. Inbound URL Parse', short: 'Inbound Parse' },
  { id: 2, title: '2. Query Override & Diff', short: 'Param Overrides' },
  { id: 3, title: '3. Session Carry-Forward', short: 'Token Propagation' },
  { id: 4, title: '4. Exit Redirect Resolution', short: 'Exit Resolution' },
] as const;

export function JumperSimulationSandbox({
  isAdmin,
  routers,
  userDataSources,
  userSurveys,
  onCopyLink,
}: JumperSimulationSandboxProps) {
  const defaultRouter =
    routers.find((r) => r.id === 'baul_cint') || routers[0];

  const [sourceKind, setSourceKind] = useState<'router' | 'custom'>('router');
  const [selectedRouterId, setSelectedRouterId] = useState<string>(defaultRouter?.id || '');
  const [customInboundUrl, setCustomInboundUrl] = useState<string>(
    'https://www.samplicio.us/s/ClientCallBack.aspx?RIS=10&pid=LUD-4920&psid={psid}&mid=US'
  );
  const [selectedSurveyId, setSelectedSurveyId] = useState<string>(userSurveys[0]?.id || '');
  const [selectedDataSourceId, setSelectedDataSourceId] = useState<string>(
    userDataSources[0]?.id || ''
  );
  const [targetOutcome, setTargetOutcome] = useState<CompletionOutcome>('complete');

  // Query parameter overrides
  const [ovrPid, setOvrPid] = useState('SIM-8421');
  const [ovrPsid, setOvrPsid] = useState('sim_psid_90210');
  const [ovrMid, setOvrMid] = useState('US');
  const [ovrSid, setOvrSid] = useState('SIM-S1');
  const [ovrRisn, setOvrRisn] = useState('26900001');
  const [ovrTxId, setOvrTxId] = useState('323633826708');
  const [ovrCustomKey, setOvrCustomKey] = useState('K2');
  const [ovrCustomVal, setOvrCustomVal] = useState('k2_sim_774');

  const [activeStage, setActiveStage] = useState<number>(1);
  const [probingExit, setProbingExit] = useState(false);
  const [exitProbeResult, setExitProbeResult] = useState<{
    httpStatus: number;
    latencyMs: number;
    verified: boolean;
    error?: string;
  } | null>(null);

  const selectedRouter =
    routers.find((r) => r.id === selectedRouterId) || routers[0] || defaultRouter;
  const selectedSurvey =
    userSurveys.find((s) => s.id === selectedSurveyId) || userSurveys[0] || null;
  const selectedDataSource =
    userDataSources.find((d) => d.id === selectedDataSourceId) || null;

  // Stage 1: Construct baseline inbound URL before overrides
  const inboundBaselineUrl = useMemo(() => {
    if (sourceKind === 'custom') {
      return customInboundUrl.trim();
    }
    if (!selectedRouter) return '';
    const qs = selectedRouter.inputs
      .map((inp) => `${encodeURIComponent(inp.param)}=${encodeURIComponent(`{${inp.param}}`)}`)
      .join('&');
    const cleanBase = scrubWhiteLabel(selectedRouter.baseUrl, isAdmin);
    return qs ? `${cleanBase}${cleanBase.includes('?') ? '&' : '?'}${qs}` : cleanBase;
  }, [sourceKind, customInboundUrl, selectedRouter, isAdmin]);

  const parsedInbound = useMemo(() => parseSurveyUrl(inboundBaselineUrl), [inboundBaselineUrl]);

  // Build effective override map
  const overrideMap = useMemo(() => {
    const map: Record<string, string> = {};
    if (ovrPid.trim()) map.pid = ovrPid.trim();
    if (ovrPsid.trim()) map.psid = ovrPsid.trim();
    if (ovrMid.trim()) map.mid = ovrMid.trim();
    if (ovrSid.trim()) map.sid = ovrSid.trim();
    if (ovrRisn.trim()) {
      map.RISN = ovrRisn.trim();
      map.risn = ovrRisn.trim();
    }
    if (ovrTxId.trim()) {
      map.transaction_id = ovrTxId.trim();
      map.rid = ovrPsid.trim() || ovrTxId.trim();
    }
    if (ovrCustomKey.trim() && ovrCustomVal.trim()) {
      map[ovrCustomKey.trim()] = ovrCustomVal.trim();
    }
    return map;
  }, [ovrPid, ovrPsid, ovrMid, ovrSid, ovrRisn, ovrTxId, ovrCustomKey, ovrCustomVal]);

  // Stage 2: Compute parameter propagation diff
  const paramDiffRows = useMemo(() => {
    const baselineParams = new Map<string, string>();
    if (parsedInbound.valid) {
      parsedInbound.params.forEach((p) => baselineParams.set(p.key, p.value));
    }
    if (sourceKind === 'router' && selectedRouter) {
      selectedRouter.inputs.forEach((inp) => {
        if (!baselineParams.has(inp.param)) {
          baselineParams.set(inp.param, inp.example);
        }
      });
    }

    const allKeys = Array.from(new Set([...baselineParams.keys(), ...Object.keys(overrideMap)]));
    return allKeys.map((key) => {
      const beforeVal = baselineParams.get(key) ?? '';
      const lowerKey = key.toLowerCase();
      const matchedOverride =
        overrideMap[key] ??
        Object.entries(overrideMap).find(([k]) => k.toLowerCase() === lowerKey)?.[1];

      let afterVal = beforeVal;
      let status: 'Overridden' | 'Injected' | 'Preserved' | 'Token Unfilled' = 'Preserved';

      if (matchedOverride) {
        afterVal = matchedOverride;
        status = beforeVal ? 'Overridden' : 'Injected';
      } else if (/^\{.+\}$|^\[#.+#\]$|^%%.+%%$/.test(beforeVal)) {
        status = 'Token Unfilled';
      }

      return {
        key,
        beforeVal: beforeVal || '—',
        afterVal: afterVal || '—',
        status,
      };
    });
  }, [parsedInbound, sourceKind, selectedRouter, overrideMap]);

  // Stage 3: Runner session URL with carried-forward tokens
  const simulatedRunnerUrl = useMemo(() => {
    return buildTrackedSurveyUrl(
      selectedSurvey?.id || 'srv_simulation_preview',
      selectedDataSource,
      overrideMap
    );
  }, [selectedSurvey, selectedDataSource, overrideMap]);

  // Stage 4: Outcome Exit Redirect resolution
  const exitTemplateUrl = useMemo(() => {
    if (selectedDataSource) {
      if (targetOutcome === 'complete' && selectedDataSource.redirectCompleteUrl) {
        return selectedDataSource.redirectCompleteUrl;
      }
      if (targetOutcome === 'terminate' && selectedDataSource.redirectTerminateUrl) {
        return selectedDataSource.redirectTerminateUrl;
      }
      if (targetOutcome === 'quotafull' && selectedDataSource.redirectQuotafullUrl) {
        return selectedDataSource.redirectQuotafullUrl;
      }
    }
    if (sourceKind === 'custom' && parsedInbound.extracted?.inferredRedirects) {
      const inf = parsedInbound.extracted.inferredRedirects;
      if (targetOutcome === 'complete' && inf.complete) return inf.complete;
      if (targetOutcome === 'terminate' && inf.terminate) return inf.terminate;
      if (targetOutcome === 'quotafull' && inf.quotafull) return inf.quotafull;
    }
    if (selectedRouter) {
      const foundOut = selectedRouter.outputs.find((o) => {
        const low = o.outcome.toLowerCase();
        if (targetOutcome === 'complete') return low.includes('complete');
        if (targetOutcome === 'terminate') return low.includes('terminate') || low.includes('screenout');
        return low.includes('quota');
      });
      if (foundOut) return scrubWhiteLabel(foundOut.urlTemplate, isAdmin);
    }
    return '';
  }, [selectedDataSource, targetOutcome, sourceKind, parsedInbound, selectedRouter, isAdmin]);

  const resolvedExitUrl = useMemo(() => {
    if (!exitTemplateUrl) return '';
    return resolveOutcomeRedirectUrl(
      exitTemplateUrl,
      {
        ...overrideMap,
        id: overrideMap.psid || 'sim_psid_90210',
        rid: overrideMap.psid || 'sim_psid_90210',
      },
      targetOutcome
    );
  }, [exitTemplateUrl, overrideMap, targetOutcome]);

  const handleProbeResolvedExit = async () => {
    if (!resolvedExitUrl) return;
    setProbingExit(true);
    setExitProbeResult(null);
    try {
      const resp = await fetch('/api/baul/check-endpoint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: resolvedExitUrl }),
      });
      const data = await resp.json();
      setExitProbeResult({
        httpStatus: Number(data.httpStatus ?? 0),
        latencyMs: Number(data.latencyMs ?? 0),
        verified: Boolean(data.verified),
        error: data.error,
      });
    } catch (err) {
      setExitProbeResult({
        httpStatus: 0,
        latencyMs: 0,
        verified: false,
        error: err instanceof Error ? err.message : 'Probe failed',
      });
    } finally {
      setProbingExit(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-xs font-mono text-emerald-700 mb-1">
            {isAdmin
              ? 'Baul.app Step-by-Step Pipeline Trace'
              : 'Router Token Propagation & Redirect Simulator'}
          </p>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Interactive Jumper Simulation Sandbox
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Trace query parameter overrides, macro substitution, session carry-forward, and final outcome redirect resolution step-by-step.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={activeStage <= 1}
            onClick={() => setActiveStage((s) => Math.max(1, s - 1))}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Step Back</span>
          </button>
          <button
            type="button"
            disabled={activeStage >= 4}
            onClick={() => setActiveStage((s) => Math.min(4, s + 1))}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap cursor-pointer"
          >
            <span>Step Forward</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setActiveStage(4)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 whitespace-nowrap cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Run Full Trace</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveStage(1);
              setExitProbeResult(null);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Pipeline Stepper Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {PIPELINE_STAGES.map((st) => {
          const isCurrent = activeStage === st.id;
          const isReached = activeStage >= st.id;
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => setActiveStage(st.id)}
              className={`text-left px-3.5 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                isCurrent
                  ? 'bg-slate-900 text-white border-slate-900'
                  : isReached
                  ? 'bg-emerald-50 text-emerald-950 border-emerald-200'
                  : 'bg-slate-50 text-slate-500 border-slate-200 hover:text-slate-800'
              }`}
            >
              <span className="font-mono text-[10px] opacity-75 block">STAGE {st.id}</span>
              <span className="text-xs font-semibold block truncate">{st.short}</span>
            </button>
          );
        })}
      </div>

      {/* Simulation Controls & Overrides */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              Inbound Source Mode
            </label>
            <select
              value={sourceKind}
              onChange={(e) => {
                setSourceKind(e.target.value as 'router' | 'custom');
                setExitProbeResult(null);
              }}
              className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg font-medium"
            >
              <option value="router">Catalog Router Template</option>
              <option value="custom">Custom Inbound URL</option>
            </select>
          </div>

          {sourceKind === 'router' ? (
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Router Module ({routers.length})
              </label>
              <select
                value={selectedRouter?.id || ''}
                onChange={(e) => {
                  setSelectedRouterId(e.target.value);
                  setExitProbeResult(null);
                }}
                className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg font-medium"
              >
                {routers.map((r) => (
                  <option key={r.id} value={r.id}>
                    {scrubWhiteLabel(r.name, isAdmin)}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="md:col-span-2">
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Custom Inbound Router URL
              </label>
              <input
                type="url"
                value={customInboundUrl}
                onChange={(e) => {
                  setCustomInboundUrl(e.target.value);
                  setExitProbeResult(null);
                }}
                className="w-full px-2.5 py-2 font-mono text-xs bg-white border border-slate-200 rounded-lg"
              />
            </div>
          )}

          {sourceKind === 'router' && (
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Target Survey / DB Profile
              </label>
              <select
                value={selectedDataSourceId}
                onChange={(e) => setSelectedDataSourceId(e.target.value)}
                className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg"
              >
                <option value="">Template Default Redirects</option>
                {userDataSources.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.providerType})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              Simulated Respondent Outcome
            </label>
            <select
              value={targetOutcome}
              onChange={(e) => {
                setTargetOutcome(e.target.value as CompletionOutcome);
                setExitProbeResult(null);
              }}
              className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg font-medium"
            >
              <option value="complete">Complete (Qualified)</option>
              <option value="terminate">Terminate / Screenout</option>
              <option value="quotafull">Quotafull</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5 pt-2 border-t border-slate-200">
          <div>
            <label className="block font-mono text-[10px] text-slate-500 mb-1">pid</label>
            <input
              type="text"
              value={ovrPid}
              onChange={(e) => setOvrPid(e.target.value)}
              className="w-full px-2 py-1.5 font-mono text-xs bg-white border border-slate-200 rounded"
            />
          </div>
          <div>
            <label className="block font-mono text-[10px] text-slate-500 mb-1">psid</label>
            <input
              type="text"
              value={ovrPsid}
              onChange={(e) => setOvrPsid(e.target.value)}
              className="w-full px-2 py-1.5 font-mono text-xs bg-white border border-slate-200 rounded"
            />
          </div>
          <div>
            <label className="block font-mono text-[10px] text-slate-500 mb-1">mid</label>
            <input
              type="text"
              value={ovrMid}
              onChange={(e) => setOvrMid(e.target.value)}
              className="w-full px-2 py-1.5 font-mono text-xs bg-white border border-slate-200 rounded"
            />
          </div>
          <div>
            <label className="block font-mono text-[10px] text-slate-500 mb-1">sid</label>
            <input
              type="text"
              value={ovrSid}
              onChange={(e) => setOvrSid(e.target.value)}
              className="w-full px-2 py-1.5 font-mono text-xs bg-white border border-slate-200 rounded"
            />
          </div>
          <div>
            <label className="block font-mono text-[10px] text-slate-500 mb-1">RISN</label>
            <input
              type="text"
              value={ovrRisn}
              onChange={(e) => setOvrRisn(e.target.value)}
              className="w-full px-2 py-1.5 font-mono text-xs bg-white border border-slate-200 rounded"
            />
          </div>
          <div>
            <label className="block font-mono text-[10px] text-slate-500 mb-1">transaction_id</label>
            <input
              type="text"
              value={ovrTxId}
              onChange={(e) => setOvrTxId(e.target.value)}
              className="w-full px-2 py-1.5 font-mono text-xs bg-white border border-slate-200 rounded"
            />
          </div>
          <div>
            <label className="block font-mono text-[10px] text-slate-500 mb-1">Custom Key</label>
            <input
              type="text"
              value={ovrCustomKey}
              onChange={(e) => setOvrCustomKey(e.target.value)}
              className="w-full px-2 py-1.5 font-mono text-xs bg-white border border-slate-200 rounded"
            />
          </div>
          <div>
            <label className="block font-mono text-[10px] text-slate-500 mb-1">Custom Value</label>
            <input
              type="text"
              value={ovrCustomVal}
              onChange={(e) => setOvrCustomVal(e.target.value)}
              className="w-full px-2 py-1.5 font-mono text-xs bg-white border border-slate-200 rounded"
            />
          </div>
        </div>
      </div>

      {/* Stage Outputs */}
      <div className="space-y-4">
        {/* Stage 1 */}
        {activeStage >= 1 && (
          <div className="border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900">
                Stage 1 · Inbound Entry Parse & Token Detection
              </span>
              <span className="font-mono text-slate-500">
                Provider: {parsedInbound.extracted?.suggestedProvider || selectedRouter?.provider || 'Custom'}
              </span>
            </div>
            <p className="font-mono text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3 break-all">
              {inboundBaselineUrl || 'No inbound URL defined.'}
            </p>
            {parsedInbound.extracted && parsedInbound.extracted.detectedTokens.length > 0 && (
              <p className="font-mono text-[11px] text-emerald-700">
                Macros detected: {parsedInbound.extracted.detectedTokens.join(' · ')}
              </p>
            )}
          </div>
        )}

        {/* Stage 2 */}
        {activeStage >= 2 && (
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="bg-slate-50 px-5 py-3 border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900">
                Stage 2 · Parameter Override & Token Substitution Diff
              </span>
              <span className="font-mono text-slate-500 tabular-nums">
                {paramDiffRows.filter((r) => r.status === 'Overridden' || r.status === 'Injected').length}{' '}
                param(s) updated
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 bg-white">
                    <th className="py-2 px-4">Key</th>
                    <th className="py-2 px-4">Inbound / Template</th>
                    <th className="py-2 px-4">Resolved / Overridden</th>
                    <th className="py-2 px-4">Propagation Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                  {paramDiffRows.map((row) => (
                    <tr key={row.key}>
                      <td className="py-2 px-4 font-semibold text-slate-900">{row.key}</td>
                      <td className="py-2 px-4 text-slate-500 break-all">{row.beforeVal}</td>
                      <td className="py-2 px-4 text-slate-900 break-all">{row.afterVal}</td>
                      <td className="py-2 px-4">
                        <span
                          className={`font-sans font-semibold ${
                            row.status === 'Overridden'
                              ? 'text-emerald-700'
                              : row.status === 'Injected'
                              ? 'text-blue-700'
                              : row.status === 'Token Unfilled'
                              ? 'text-amber-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {row.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Stage 3 */}
        {activeStage >= 3 && (
          <div className="border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-900">
                Stage 3 · Survey Session Carry-Forward URL
              </span>
              {userSurveys.length > 0 && (
                <select
                  value={selectedSurveyId}
                  onChange={(e) => setSelectedSurveyId(e.target.value)}
                  className="px-2 py-1 text-[11px] bg-white border border-slate-200 rounded"
                  aria-label="Simulation survey target"
                >
                  {userSurveys.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="flex items-center justify-between gap-3 bg-slate-900 text-slate-100 rounded-lg p-3">
              <p className="font-mono text-xs break-all">{simulatedRunnerUrl}</p>
              <button
                type="button"
                onClick={() => onCopyLink(simulatedRunnerUrl)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-900 bg-emerald-400 rounded hover:bg-emerald-300 shrink-0 cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                <span>Copy</span>
              </button>
            </div>
          </div>
        )}

        {/* Stage 4 */}
        {activeStage >= 4 && (
          <div className="border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                <ArrowRight className="w-4 h-4 text-emerald-700" />
                <span>Stage 4 · Final Outcome Exit Redirect ({targetOutcome.toUpperCase()})</span>
              </span>
              {resolvedExitUrl && (
                <button
                  type="button"
                  disabled={probingExit}
                  onClick={() => void handleProbeResolvedExit()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  <Activity className={`w-3.5 h-3.5 ${probingExit ? 'animate-spin' : ''}`} />
                  <span>{probingExit ? 'Probing...' : 'Probe Resolved Exit URL'}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Exit Template
                </span>
                <p className="font-mono text-[11px] text-slate-600 break-all">
                  {exitTemplateUrl || 'No exit template mapped for this outcome.'}
                </p>
              </div>
              <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-800">
                    Resolved Callback Redirect
                  </span>
                  {resolvedExitUrl && (
                    <button
                      type="button"
                      onClick={() => onCopyLink(resolvedExitUrl)}
                      className="text-[11px] font-semibold text-emerald-900 hover:underline cursor-pointer"
                    >
                      Copy URL
                    </button>
                  )}
                </div>
                <p className="font-mono text-[11px] text-emerald-950 break-all">
                  {resolvedExitUrl || 'Select a router or data source with an exit template.'}
                </p>
              </div>
            </div>

            {exitProbeResult && (
              <p
                className={`font-mono text-xs tabular-nums ${
                  exitProbeResult.verified ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                Live Probe Result: HTTP {exitProbeResult.httpStatus || 'ERR'} ·{' '}
                {exitProbeResult.latencyMs}ms
                {exitProbeResult.error ? ` (${exitProbeResult.error})` : ''}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
