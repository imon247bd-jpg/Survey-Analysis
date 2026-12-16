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
