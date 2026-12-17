import type { DataSourceDoc, ProviderType, SurveyDoc, SurveyResponseDoc } from '../types/survey';
import type { BaulModuleEndpoint } from '../types/jumper';

export interface ParsedParam {
  key: string;
  value: string;
  role: string;
  isPlaceholder: boolean;
  placeholderSyntax?: string;
}

export interface DetectedExitCode {
  param: string;
  value: string;
  inferredOutcome: 'Complete' | 'Terminate / Screenout' | 'Quotafull' | 'Security / Quality' | 'Unknown';
  scheme: string;
}

export interface ExtractedRouterProfile {
  suggestedName: string;
  suggestedProvider: ProviderType;
  baseUrl: string;
  trackedParams: string[];
  defaultParams: Record<string, string>;
  detectedTokens: string[];
  exitCodes: DetectedExitCode[];
  inferredRedirects: {
    complete?: string;
    terminate?: string;
    quotafull?: string;
  };
}

export interface ParsedUrlResult {
  valid: boolean;
  error?: string;
  origin: string;
  pathname: string;
  baseUrl: string;
  params: ParsedParam[];
  recognizedRouterKeys: string[];
  extracted?: ExtractedRouterProfile;
}

const KNOWN_PARAM_ROLES: Record<string, string> = {
  pid: 'Project / Partner ID',
  project: 'Project / Survey ID',
  survey_id: 'Survey ID',
  study: 'Study ID',
  prj: 'Project ID',
  psid: 'Panelist Session ID',
  rid: 'Respondent ID',
  uid: 'User / Member ID',
  id: 'Respondent / Session ID',
  transaction_id: 'PureSpectrum Transaction ID',
  trans_id: 'Transaction ID',
  resp_id: 'Respondent ID',
  ext_user_id: 'External User ID',
  risn: 'Spectrum2 Respondent ID (RISN)',
  rvsid: 'Spectrum2 Respondent Session (RVSID)',
  mid: 'Market / Supplier ID',
  sid: 'Survey / Session Sub-ID',
  subid: 'Sub-Affiliate / Supplier ID',
  sub_id: 'Sub-Affiliate ID',
  sup_id: 'Supplier ID',
  supplier: 'Supplier ID',
  hash: 'Security Checksum / HMAC',
  k2: 'Spectrum2 K2 Security Key',
  sig: 'Signature Token',
  signature: 'HMAC-SHA256 Signature',
  secure_hash: 'CPX Secure Hash',
  val: 'Dynata / Qualtrics Validation Token',
  q_dl: 'Qualtrics Distribution Link ID',
  api_key: 'API Integration Key',
  app_id: 'Application / Publisher ID',
  request_uuid: 'Offerwall / Router Request UUID',
  source: 'Traffic Source Identifier',
  status: 'Completion Outcome Flag',
  st: 'PureSpectrum / Router Status Code',
  ris: 'Lucid / Samplicio RIS Exit Code',
  rst: 'Legacy Router Return Status',
  res: 'Outcome Result Flag',
  c: 'WiseSample Exit Code',
  stat: 'Router Outcome Code',
  code: 'Status Code',
  callback: 'Server Callback Endpoint',
  redirect: 'Exit Redirect Target',
  lang: 'Locale / Language Code',
  country: 'Market Country Code',
};

const PLACEHOLDER_REGEX = /(\{[a-zA-Z0-9_]+\}|\[#[a-zA-Z0-9_]+#\]|%%[a-zA-Z0-9_]+%%|\[[a-zA-Z0-9_]+\])/g;

function inferProviderFromHost(hostname: string, rawUrl: string): ProviderType {
  const hay = `${hostname} ${rawUrl}`.toLowerCase();
  if (hay.includes('cint.com')) return 'Cint';
  if (hay.includes('samplicio.us') || hay.includes('lucid')) return 'Samplicio';
  if (hay.includes('spectrum')) return 'Spectrum';
  if (hay.includes('qualtrics') || hay.includes('q_dl')) return 'Qualtrics';
  if (hay.includes('dynata') || hay.includes('ssisurveys') || hay.includes('dkr') || hay.includes('opinionoutpost')) return 'Dynata';
  return 'Custom';
}

function inferExitCodeOutcome(param: string, value: string): DetectedExitCode | null {
  const key = param.toLowerCase();
  const val = value.trim();
  const valUpper = val.toUpperCase();

  if (key === 'ris') {
    if (val === '10') return { param, value: val, inferredOutcome: 'Complete', scheme: 'Lucid / Samplicio RIS' };
    if (val === '20') return { param, value: val, inferredOutcome: 'Terminate / Screenout', scheme: 'Lucid / Samplicio RIS' };
    if (val === '30') return { param, value: val, inferredOutcome: 'Security / Quality', scheme: 'Lucid / Samplicio RIS' };
    if (val === '40') return { param, value: val, inferredOutcome: 'Quotafull', scheme: 'Lucid / Samplicio RIS' };
    return { param, value: val, inferredOutcome: 'Unknown', scheme: 'Lucid / Samplicio RIS' };
  }

  if (key === 'st') {
    if (['1', '21', '10', '100', '1000'].includes(val)) {
      return { param, value: val, inferredOutcome: 'Complete', scheme: 'PureSpectrum / Numeric st' };
    }
    if (['2', '18', '20', '200', '2000'].includes(val)) {
      return { param, value: val, inferredOutcome: 'Terminate / Screenout', scheme: 'PureSpectrum / Numeric st' };
    }
    if (['3', '17', '40', '300', '3000'].includes(val)) {
      return { param, value: val, inferredOutcome: 'Quotafull', scheme: 'PureSpectrum / Numeric st' };
    }
    if (['19', '30', '4'].includes(val)) {
      return { param, value: val, inferredOutcome: 'Security / Quality', scheme: 'PureSpectrum / Security' };
    }
  }

  if (['status', 'rst', 'res', 'stat', 'code', 'c', 'outcome'].includes(key)) {
    if (['complete', 'completed', '1', 'c', '10', '100', 'success'].includes(val.toLowerCase())) {
      return { param, value: val, inferredOutcome: 'Complete', scheme: `${param} status flag` };
    }
    if (['term', 'terminate', 'screenout', '2', 't', '20', '200', '0'].includes(val.toLowerCase())) {
      return { param, value: val, inferredOutcome: 'Terminate / Screenout', scheme: `${param} status flag` };
    }
    if (['qf', 'quotafull', 'quota', 'overquota', '3', 'q', '30', '40', '300'].includes(val.toLowerCase())) {
      return { param, value: val, inferredOutcome: 'Quotafull', scheme: `${param} status flag` };
    }
    if (['sec', 'security', 'fraud', 'badquality', 's', '19'].includes(val.toLowerCase())) {
      return { param, value: val, inferredOutcome: 'Security / Quality', scheme: `${param} status flag` };
    }
    if (valUpper) {
      return { param, value: val, inferredOutcome: 'Unknown', scheme: `${param} exit code` };
    }
  }

  return null;
}

function buildInferredRedirects(
  baseUrl: string,
  provider: ProviderType,
  params: ParsedParam[]
): ExtractedRouterProfile['inferredRedirects'] {
  const tokenParam =
    params.find((p) => ['psid', 'rid', 'transaction_id', 'uid', 'id', 'resp_id', 'ext_user_id'].includes(p.key.toLowerCase()))?.key || 'psid';

  if (provider === 'Samplicio') {
    return {
      complete: `https://www.samplicio.us/s/ClientCallBack.aspx?RIS=10&RID={${tokenParam}}`,
      terminate: `https://www.samplicio.us/s/ClientCallBack.aspx?RIS=20&RID={${tokenParam}}`,
      quotafull: `https://www.samplicio.us/s/ClientCallBack.aspx?RIS=40&RID={${tokenParam}}`,
    };
  }
  if (provider === 'Spectrum') {
    return {
      complete: `https://spectrumsurveys.com/surveydone?st=21&transaction_id={${tokenParam}}`,
      terminate: `https://spectrumsurveys.com/surveydone?st=18&transaction_id={${tokenParam}}`,
      quotafull: `https://spectrumsurveys.com/surveydone?st=17&transaction_id={${tokenParam}}`,
    };
  }
  if (provider === 'Cint') {
    return {
      complete: `https://s.cint.com/Survey/Complete?id={${tokenParam}}&status=complete`,
      terminate: `https://s.cint.com/Survey/EarlyScreenOut?id={${tokenParam}}&status=terminate`,
      quotafull: `https://s.cint.com/Survey/QuotaFull?id={${tokenParam}}&status=quotafull`,
    };
  }

  return {
    complete: `${baseUrl}?status=complete&${tokenParam}={${tokenParam}}`,
    terminate: `${baseUrl}?status=terminate&${tokenParam}={${tokenParam}}`,
    quotafull: `${baseUrl}?status=quotafull&${tokenParam}={${tokenParam}}`,
  };
}

export function sanitizeHttpUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function parseSurveyUrl(rawUrl: string): ParsedUrlResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return {
      valid: false,
      error: 'Enter a URL to inspect its routing parameters.',
      origin: '',
      pathname: '',
      baseUrl: '',
      params: [],
      recognizedRouterKeys: [],
    };
  }

  let normalized = trimmed;
  if (!/^https?:\/\//i.test(normalized)) {
    normalized = `https://${normalized}`;
  }

  try {
    const url = new URL(normalized);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return {
        valid: false,
        error: 'Only http:// and https:// URLs are supported.',
        origin: '',
        pathname: '',
        baseUrl: '',
        params: [],
        recognizedRouterKeys: [],
      };
    }

    const params: ParsedParam[] = [];
    const recognizedRouterKeys: string[] = [];
    const detectedTokens = new Set<string>();
    const exitCodes: DetectedExitCode[] = [];
    const defaultParams: Record<string, string> = {};

    const rawMatches = trimmed.match(PLACEHOLDER_REGEX);
    if (rawMatches) {
      rawMatches.forEach((m) => detectedTokens.add(m));
    }

    url.searchParams.forEach((value, key) => {
      const lower = key.toLowerCase();
      const role = KNOWN_PARAM_ROLES[lower] || 'Custom Query Parameter';
      if (KNOWN_PARAM_ROLES[lower] && !recognizedRouterKeys.includes(key)) {
        recognizedRouterKeys.push(key);
      }

      const tokenMatches = value.match(PLACEHOLDER_REGEX);
      const isPlaceholder = Boolean(tokenMatches && tokenMatches.length > 0);
      if (tokenMatches) {
        tokenMatches.forEach((m) => detectedTokens.add(m));
      } else if (value) {
        defaultParams[key] = value;
      }

      const exitHit = inferExitCodeOutcome(key, value);
      if (exitHit) {
        exitCodes.push(exitHit);
      }

      params.push({
        key,
        value,
        role,
        isPlaceholder,
        placeholderSyntax: tokenMatches?.[0],
      });
    });

    const baseUrl = `${url.origin}${url.pathname}`;
    const suggestedProvider = inferProviderFromHost(url.hostname, trimmed);
    const cleanHost = url.hostname.replace(/^www\./i, '');

    return {
      valid: true,
      origin: url.origin,
      pathname: url.pathname,
      baseUrl,
      params,
      recognizedRouterKeys,
      extracted: {
        suggestedName: `${suggestedProvider === 'Custom' ? cleanHost : suggestedProvider} Router (${cleanHost})`,
        suggestedProvider,
        baseUrl,
        trackedParams: params.map((p) => p.key).slice(0, 15),
        defaultParams,
        detectedTokens: Array.from(detectedTokens),
        exitCodes,
        inferredRedirects: buildInferredRedirects(baseUrl, suggestedProvider, params),
      },
    };
  } catch {
    return {
      valid: false,
      error: 'Unable to parse URL. Check the format (e.g., https://router.example.com/start?pid=102&psid=abc).',
      origin: '',
      pathname: '',
      baseUrl: '',
      params: [],
      recognizedRouterKeys: [],
    };
  }
}

export function buildTrackedSurveyUrl(
  surveyId: string,
  source?: DataSourceDoc | null,
  overrides?: Record<string, string>
): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const url = new URL(origin || 'https://example.com');
  url.searchParams.set('survey', surveyId);

  if (source) {
    url.searchParams.set('source', source.id);
    const keys = source.trackedParams.length > 0 ? source.trackedParams : ['pid', 'psid', 'sid'];
    for (const key of keys) {
      const cleanKey = key.trim();
      if (!cleanKey || cleanKey === 'survey') continue;
      const val = overrides?.[cleanKey] ?? source.defaultParams?.[cleanKey] ?? '';
      if (val) {
        url.searchParams.set(cleanKey, val);
      }
    }
  }

  if (overrides) {
    for (const [k, v] of Object.entries(overrides)) {
      const cleanKey = k.trim();
      if (cleanKey && cleanKey !== 'survey' && v.trim()) {
        url.searchParams.set(cleanKey, v.trim());
      }
    }
  }

  return url.toString();
}

export function resolveOutcomeRedirectUrl(
  templateUrl: string,
  params: Record<string, string>,
  outcome: string
): string {
  const safeBase = sanitizeHttpUrl(
    templateUrl
      .replace(/\{[^}]+\}/g, 'placeholder')
      .replace(/\[#[^#]+#\]/g, 'placeholder')
      .replace(/%%[^%]+%%/g, 'placeholder')
  );
  if (!safeBase) return '';

  let resolved = templateUrl.trim();
  const replacements: Record<string, string> = {
    ...params,
    status: outcome,
    outcome,
  };

  for (const [key, value] of Object.entries(replacements)) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const curly = new RegExp(`\\{${escaped}\\}`, 'gi');
    const bracketHash = new RegExp(`\\[#${escaped}#\\]`, 'gi');
    const percent = new RegExp(`%%${escaped}%%`, 'gi');
    const encoded = encodeURIComponent(value);
    resolved = resolved.replace(curly, encoded).replace(bracketHash, encoded).replace(percent, encoded);
  }
  resolved = resolved
    .replace(/\{[^}]+\}/g, '')
    .replace(/\[#[^#]+#\]/g, '')
    .replace(/%%[^%]+%%/g, '');

  return sanitizeHttpUrl(resolved);
}

export function formatTimestampIso(value: unknown): string {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString();
  }
  return '';
}

export function formatDateShort(value: unknown): string {
  const iso = formatTimestampIso(value);
  if (!iso) return 'Just now';
  const d = new Date(iso);
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function escapeCsvCell(raw: unknown): string {
  let str = '';
  if (Array.isArray(raw)) {
    str = raw.join('; ');
  } else if (raw !== null && raw !== undefined) {
    str = String(raw);
  }
  // Prevent spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generateCsvFromResponses(
  survey: SurveyDoc,
  responses: SurveyResponseDoc[]
): string {
  const staticHeaders = [
    'Response ID',
    'Submitted At (UTC)',
    'Data Source',
    'Outcome',
    'Priority',
    'Department',
    'Custom Tags',
    'Duration (s)',
    'pid',
    'psid',
    'mid',
    'sid',
    'hash',
    'Dataset Type',
  ];

  const questionHeaders = survey.questions.map(
    (q, idx) => `Q${idx + 1}: ${q.label || 'Untitled Question'}`
  );

  const headerRow = [...staticHeaders, ...questionHeaders].map(escapeCsvCell).join(',');

  const dataRows = responses.map((resp) => {
    const rp = resp.routerParams || {};
    const staticValues = [
      resp.id,
      formatTimestampIso(resp.submittedAt),
      resp.sourceName || 'Direct Link',
      resp.completionOutcome,
      resp.priority || '',
      resp.department || '',
      (resp.tags || []).join('; '),
      resp.durationSeconds,
      rp.pid || '',
      rp.psid || '',
      rp.mid || '',
      rp.sid || '',
      rp.hash || '',
      resp.isSample ? 'Sample' : 'Live',
    ];

    const answerValues = survey.questions.map((q) => resp.answers?.[q.id] ?? '');
    return [...staticValues, ...answerValues].map(escapeCsvCell).join(',');
  });

  // Prepend UTF-8 BOM for clean Excel compatibility
  return `\uFEFF${[headerRow, ...dataRows].join('\r\n')}`;
}

function scrubTelemetryWhiteLabel(value: string, isAdmin: boolean): string {
  if (isAdmin || !value) return value;
  return value
    .replace(/https?:\/\/(www\.)?baul\.app[^\s)]*/gi, 'https://router.local/endpoint')
    .replace(/baul\.app\/sis2[^\s)]*/gi, 'router/module')
    .replace(/baul\.app/gi, 'Router Hub')
    .replace(/Baul\s+SIS2/gi, 'Router Hub')
    .replace(/Baul\s+Core/gi, 'Core Hub')
    .replace(/Baul/gi, 'Router');
}

export function generateCsvFromProbeTelemetry(
  endpoints: BaulModuleEndpoint[],
  options: { isAdmin: boolean }
): string {
  const headers = [
    'Endpoint ID',
    'Module Name',
    'Provider',
    'Category',
    'Endpoint URL',
    'Module Path',
    'Probe Status',
    'HTTP Status',
    'Latency (ms)',
    'Checks Count',
    'Final Resolved URL',
    'Last Checked (UTC)',
    'Tracked Params',
    'Error',
  ];

  const headerRow = headers.map(escapeCsvCell).join(',');

  const rows = endpoints.map((ep) => {
    const rowValues = [
      ep.id,
      scrubTelemetryWhiteLabel(ep.name, options.isAdmin),
      scrubTelemetryWhiteLabel(ep.provider, options.isAdmin),
      ep.category,
      scrubTelemetryWhiteLabel(ep.fullUrl, options.isAdmin),
      scrubTelemetryWhiteLabel(ep.modulePath, options.isAdmin),
      ep.status,
      ep.httpStatus,
      ep.latencyMs,
      ep.packetsCount,
      scrubTelemetryWhiteLabel(ep.finalUrl || '', options.isAdmin),
      formatTimestampIso(ep.lastChecked),
      (ep.trackedParams || []).join('; '),
      scrubTelemetryWhiteLabel(ep.error || '', options.isAdmin),
    ];
    return rowValues.map(escapeCsvCell).join(',');
  });

  return `\uFEFF${[headerRow, ...rows].join('\r\n')}`;
}

export function triggerCsvDownload(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export interface CallbackDispatchLogEntry {
  id: string;
  timestamp: string;
  respondentId: string;
  outcome: 'complete' | 'terminate' | 'quotafull';
  status: 'pending' | 'dispatching' | 'verified' | 'failed';
  callbackUrl: string;
  resolvedUrl: string;
  routerName: string;
  provider: string;
  mode: 'both' | 'live_probe' | 'simulated_payload';
  probeStatus?: number;
  probeLatencyMs?: number;
  dispatchStatus?: number;
  dispatchLatencyMs?: number;
  totalLatencyMs?: number;
  verified: boolean;
  error?: string;
  responseSnippet?: string;
  sentPayload?: Record<string, unknown> | null;
  parameterAudit?: {
    detectedRid: string;
    detectedToken: string | null;
    detectedOutcomeCode: string;
    paramCount?: number;
  };
}

export function generateCsvFromDispatchLogs(logs: CallbackDispatchLogEntry[]): string {
  const headers = [
    'Log ID',
    'Timestamp (ISO)',
    'Respondent ID (RID)',
    'Outcome',
    'Verification Status',
    'Mode',
    'Probe HTTP Status',
    'Probe Latency (ms)',
    'JSON POST HTTP Status',
    'JSON POST Latency (ms)',
    'Total Latency (ms)',
    'Router / Source',
    'Provider',
    'Target Callback URL',
    'Resolved Probe URL',
    'Error / Response Snippet',
    'Sent Payload',
  ];

  const headerRow = headers.map(escapeCsvCell).join(',');
  const rows = logs.map((log) => {
    const rowValues = [
      log.id,
      formatTimestampIso(log.timestamp),
      log.respondentId,
      log.outcome,
      log.status.toUpperCase(),
      log.mode,
      log.probeStatus !== undefined && log.probeStatus !== null ? log.probeStatus : '',
      log.probeLatencyMs !== undefined && log.probeLatencyMs !== null ? log.probeLatencyMs : '',
      log.dispatchStatus !== undefined && log.dispatchStatus !== null ? log.dispatchStatus : '',
      log.dispatchLatencyMs !== undefined && log.dispatchLatencyMs !== null ? log.dispatchLatencyMs : '',
      log.totalLatencyMs !== undefined && log.totalLatencyMs !== null ? log.totalLatencyMs : '',
      log.routerName || '',
      log.provider || '',
      log.callbackUrl,
      log.resolvedUrl || '',
      log.error || log.responseSnippet || '',
      log.sentPayload ? JSON.stringify(log.sentPayload) : '',
    ];
    return rowValues.map(escapeCsvCell).join(',');
  });

  return `\uFEFF${[headerRow, ...rows].join('\r\n')}`;
}

export type RidGenerationPattern =
  | 'uuid'
  | 'sequential'
  | 'timestamp'
  | 'hex'
  | 'custom_prefix';

export function generateBulkRids(options: {
  count: number;
  pattern: RidGenerationPattern;
  customPrefix?: string;
  startIndex?: number;
}): string[] {
  const count = Math.max(1, Math.min(250, options.count || 10));
  const rids: string[] = [];
  const start = options.startIndex || 1;
  const rawPrefix = (options.customPrefix || 'RESP').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const prefix = rawPrefix || 'RESP';

  for (let i = 0; i < count; i++) {
    const idx = start + i;
    if (options.pattern === 'uuid') {
      if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        rids.push(crypto.randomUUID());
      } else {
        const rnd = Array.from(
          typeof crypto !== 'undefined' && crypto.getRandomValues
            ? crypto.getRandomValues(new Uint8Array(16))
            : Array.from({ length: 16 }, () => Math.floor(Math.random() * 256))
        );
        rnd[6] = (rnd[6] & 0x0f) | 0x40;
        rnd[8] = (rnd[8] & 0x3f) | 0x80;
        const hex = rnd.map((b) => b.toString(16).padStart(2, '0')).join('');
        rids.push(
          `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
        );
      }
    } else if (options.pattern === 'sequential') {
      rids.push(`${prefix}_${String(idx).padStart(4, '0')}`);
    } else if (options.pattern === 'timestamp') {
      const ts = Date.now().toString(36);
      const randPart = Math.random().toString(36).slice(2, 6);
      rids.push(`${prefix}_${ts}_${randPart}_${idx}`);
    } else if (options.pattern === 'hex') {
      const arr =
        typeof crypto !== 'undefined' && crypto.getRandomValues
          ? crypto.getRandomValues(new Uint8Array(8))
          : Array.from({ length: 8 }, () => Math.floor(Math.random() * 256));
      rids.push(
        Array.from(arr)
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('')
      );
    } else {
      rids.push(`${prefix}_${idx}`);
    }
  }
  return rids;
}

export interface RespondentMacroPreset {
  id: string;
  label: string;
  macro: string;
  description: string;
}

export const RESPONDENT_MACRO_PRESETS: RespondentMacroPreset[] = [
  { id: 'curly_rid', label: 'Standard {RID}', macro: '{RID}', description: 'Samplicio / Lucid / Notch macro' },
  { id: 'curly_psid', label: 'Survey {psid}', macro: '{psid}', description: 'Dynata / Baul SIS2 panelist session' },
  { id: 'curly_id', label: 'Cint {id}', macro: '{id}', description: 'Cint Exchange panelist ID macro' },
  { id: 'bracket_hash', label: 'CMIX / SSI [#rid#]', macro: '[#rid#]', description: 'Bracket-hash respondent token' },
  { id: 'percent_rid', label: 'Decipher %%RID%%', macro: '%%RID%%', description: 'Double-percent macro format' },
  { id: 'square_respid', label: 'Panel [RESPID]', macro: '[RESPID]', description: 'Square-bracket respondent macro' },
  { id: 'curly_txn', label: 'Spectrum {transaction_id}', macro: '{transaction_id}', description: 'PureSpectrum transaction token' },
];

export interface RespondentIdCandidate {
  param: string;
  value: string;
  label: string;
}

export interface ExtractedCallbackContext {
  rawUrl: string;
  hostname: string;
  providerHint: string;
  candidates: RespondentIdCandidate[];
  primaryRid: string;
  detectedToken: string;
  isNotchTemplate: boolean;
  allParams: Record<string, string>;
}

const RID_CANDIDATE_PRIORITY: { key: string; label: string }[] = [
  { key: 'rid', label: 'RID (Respondent ID)' },
  { key: 'resid', label: 'resid (DKR / Decipher ID)' },
  { key: 'psid', label: 'psid (Panelist Session ID)' },
  { key: 'transaction_id', label: 'transaction_id (Spectrum)' },
  { key: 'trans_id', label: 'trans_id (Prodege)' },
  { key: 'user_id', label: 'user_id (User / Panelist ID)' },
  { key: 'request_uuid', label: 'request_uuid (Pollfish)' },
  { key: 'participant', label: 'participant (Lumen ID)' },
  { key: 'panelist', label: 'panelist (Mindshare ID)' },
  { key: 'resp_id', label: 'resp_id (EMI-RS ID)' },
  { key: 'sub_id', label: 'sub_id (Opinion Network ID)' },
  { key: 'risn', label: 'RISN (Spectrum2)' },
  { key: 'rvsid', label: 'RVSID (Spectrum2)' },
  { key: 'uid', label: 'uid (User ID)' },
  { key: 'id', label: 'id (Respondent ID)' },
  { key: 'pid', label: 'PID (Project / Participant ID)' },
  { key: 'sid', label: 'sid (Survey Session ID)' },
];

export function extractCallbackContext(rawUrl: string): ExtractedCallbackContext | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || (!trimmed.startsWith('http://') && !trimmed.startsWith('https://') && !trimmed.includes('?'))) {
    return null;
  }

  const allParams: Record<string, string> = {};
  let hostname = '';

  try {
    const u = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    hostname = u.hostname.toLowerCase();
    u.searchParams.forEach((v, k) => {
      allParams[k] = v;
    });
  } catch {
    const parts = trimmed.split('?');
    if (parts[1]) {
      const sp = new URLSearchParams(parts[1]);
      sp.forEach((v, k) => {
        allParams[k] = v;
      });
    }
  }

  const lowerLookup = new Map<string, { origKey: string; val: string }>();
  Object.entries(allParams).forEach(([k, v]) => {
    lowerLookup.set(k.toLowerCase(), { origKey: k, val: v.trim() });
  });

  const candidates: RespondentIdCandidate[] = [];
  for (const spec of RID_CANDIDATE_PRIORITY) {
    const hit = lowerLookup.get(spec.key);
    if (hit && hit.val && !/^x{3,}$/i.test(hit.val)) {
      candidates.push({
        param: hit.origKey,
        value: hit.val,
        label: spec.label,
      });
    }
  }

  const tokenHit = lowerLookup.get('token');
  const detectedToken = tokenHit?.val || '';
  const isNotchTemplate = hostname.includes('notch.insights.supply');

  const hay = `${hostname} ${trimmed}`.toLowerCase();
  let providerHint = 'Custom Router';
  if (isNotchTemplate) providerHint = 'Notch / Samplicio Callback';
  else if (hay.includes('cmix.com')) providerHint = 'CMIX Survey';
  else if (hay.includes('researchresults.com') || hay.includes('dkr') || hay.includes('ssisurveys')) providerHint = 'SSI-DKR / Dynata';
  else if (hay.includes('lumen-research.com')) providerHint = 'Lumen / Samplicio';
  else if (hay.includes('samplicio.us') || hay.includes('lucid')) providerHint = 'Samplicio / Lucid';
  else if (hay.includes('spectrum')) providerHint = 'PureSpectrum';
  else if (hay.includes('cint.com')) providerHint = 'Cint Exchange';
  else if (hay.includes('qualtrics')) providerHint = 'Qualtrics XM';

  return {
    rawUrl: trimmed,
    hostname,
    providerHint,
    candidates,
    primaryRid: candidates[0]?.value || '',
    detectedToken,
    isNotchTemplate,
    allParams,
  };
}

export function applyRespondentMacroToUrl(urlTemplate: string, replacement: string): string {
  const cleanRep = replacement.trim();
  if (!urlTemplate) return '';
  if (!cleanRep) return urlTemplate;

  const macroRegex =
    /(\{rid\}|\{psid\}|\{id\}|\{uid\}|\{transaction_id\}|\{trans_id\}|\{resid\}|\{participant\}|\{risn\}|\{rvsid\}|\{resp_id\}|\{user_id\}|\{ext_user_id\}|\{sub_id\}|\{ticket\}|\{panelist\}|\{request_uuid\}|\[#[^#]+#\]|%%[^%]+%%|\[RESPID\]|\[RID\]|xxxxx)/gi;

  if (macroRegex.test(urlTemplate)) {
    return urlTemplate.replace(macroRegex, cleanRep);
  }

  try {
    const u = new URL(urlTemplate.startsWith('http') ? urlTemplate : `https://${urlTemplate}`);
    const respondentKeys = [
      'RID',
      'rid',
      'psid',
      'transaction_id',
      'trans_id',
      'uid',
      'id',
      'resp_id',
      'user_id',
      'ext_user_id',
      'sub_id',
      'ticket',
      'panelist',
      'request_uuid',
      'resid',
      'participant',
      'risn',
      'rvsid',
    ];
    const matchedKey = respondentKeys.find((k) => u.searchParams.has(k));
    u.searchParams.set(matchedKey || 'RID', cleanRep);

    // Preserve readable macros like {RID} / [#rid#] / %%RID%% instead of percent-encoding delimiters
    const built = u.toString();
    if (/^[\{\[%]/.test(cleanRep) || /[\{\}%]$/.test(cleanRep)) {
      return built.split(encodeURIComponent(cleanRep)).join(cleanRep);
    }
    return built;
  } catch {
    const sep = urlTemplate.includes('?') ? '&' : '?';
    return `${urlTemplate}${sep}RID=${cleanRep}`;
  }
}

export type CompletionModuleTarget =
  | 'auto'
  | 'notch'
  | 'samplicio'
  | 'dkr'
  | 'spectrum'
  | 'cint';

export function buildFinalCompletionUrl(options: {
  context: ExtractedCallbackContext;
  ridOverride?: string;
  tokenOrCallbackInput?: string;
  moduleTarget?: CompletionModuleTarget;
}): string {
  const { context, ridOverride, tokenOrCallbackInput, moduleTarget = 'auto' } = options;
  const rid = (ridOverride !== undefined ? ridOverride : context.primaryRid) || '{RID}';

  const tokenRaw = (tokenOrCallbackInput || context.detectedToken || '').trim();
  let extractedToken = tokenRaw;
  let customCallbackBase = '';

  if (tokenRaw.startsWith('http://') || tokenRaw.startsWith('https://')) {
    try {
      const cbUrl = new URL(tokenRaw);
      const tParam = cbUrl.searchParams.get('token');
      if (tParam) extractedToken = tParam;
      customCallbackBase = `${cbUrl.origin}${cbUrl.pathname}`;
    } catch {
      // ignore malformed URL fallback
    }
  }

  let effectiveMode = moduleTarget;
  if (effectiveMode === 'auto') {
    if (context.isNotchTemplate || extractedToken || customCallbackBase.includes('notch.insights.supply')) {
      effectiveMode = 'notch';
    } else if (
      context.hostname.includes('samplicio.us') ||
      context.hostname.includes('lumen-research.com') ||
      Boolean(context.allParams.PID || context.allParams.SUPPLIER_ID)
    ) {
      effectiveMode = extractedToken ? 'notch' : 'samplicio';
    } else if (
      context.hostname.includes('researchresults.com') ||
      context.hostname.includes('dkr') ||
      context.hostname.includes('ssisurveys') ||
      Boolean(context.allParams.resid)
    ) {
      effectiveMode = 'dkr';
    } else if (context.hostname.includes('spectrum') || Boolean(context.allParams.transaction_id)) {
      effectiveMode = 'spectrum';
    } else if (context.hostname.includes('cint.com')) {
      effectiveMode = 'cint';
    } else {
      effectiveMode = 'samplicio';
    }
  }

  if (effectiveMode === 'notch') {
    const base = customCallbackBase || 'https://notch.insights.supply/cb/';
    const tok = extractedToken || '{NOTCH_STATUS_TOKEN}';
    return `${base}?token=${tok}&RID=${rid}`;
  }

  if (effectiveMode === 'dkr') {
    return `https://dkr1.ssisurveys.com/jrouter/complete?rst=1&psid=${rid}`;
  }

  if (effectiveMode === 'spectrum') {
    return `https://spectrumsurveys.com/surveydone?st=21&transaction_id=${rid}`;
  }

  if (effectiveMode === 'cint') {
    return `https://s.cint.com/Survey/Complete?id=${rid}&status=complete`;
  }

  // Default / Samplicio
  const pid =
    context.allParams.PID ||
    context.allParams.pid ||
    context.allParams.project_id ||
    'STUDY-9021';
  return `https://www.samplicio.us/s/ClientCallBack.aspx?RIS=10&RID=${rid}&pid=${pid}`;
}

