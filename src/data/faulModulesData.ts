import type { BaulRouterItem } from '../types/jumper';

export interface FaulModuleFieldSpec {
  key: string;
  label: string;
  placeholder: string;
  required?: boolean;
  hint?: string;
}

export interface FaulCheckItem {
  label: string;
  code?: string;
  detail: string;
}

export type FaulCryptoAlgorithm = 'md5' | 'sha1' | 'sha256' | 'hmac-sha256';

export interface FaulSubModuleSpec {
  id: string;
  name: string;
  group: 'core' | 'generators';
  searchPlaceholder: string;
  primaryTokenLabel: string;
  primaryFieldKey: string;
  exampleTokenValue: string;
  exampleUrl: string;
  tipSummary: string;
  cryptoAlgorithm?: FaulCryptoAlgorithm;
  signatureFieldKey?: string;
  whatToCheck: FaulCheckItem[];
  quickFlow: string[];
  howToExtract: string[];
  fields: FaulModuleFieldSpec[];
  buildExitUrls: (
    values: Record<string, string>,
    router: BaulRouterItem,
    extraParams?: Record<string, string>
  ) => {
    complete: string;
    terminate: string;
    quotafull: string;
    security: string;
  };
}

export interface FaulExtractionResult {
  detectedUrl: string | null;
  detectedUuid: string | null;
  extractedParams: Record<string, string>;
  missingRequired: FaulModuleFieldSpec[];
  ready: boolean;
  bannerText: string;
}

const UUID_REGEX = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

function firstNonEmpty(...vals: (string | undefined)[]): string {
  for (const v of vals) {
    if (v && v.trim()) return v.trim();
  }
  return '';
}

function appendExtraQueryParams(url: string, extraParams?: Record<string, string>): string {
  if (!extraParams) return url;
  const entries = Object.entries(extraParams).filter(([k, v]) => k.trim() && v.trim());
  if (entries.length === 0) return url;

  let next = url;
  for (const [k, v] of entries) {
    const cleanK = k.trim();
    const cleanV = v.trim();
    const regex = new RegExp(`([?&])${cleanK.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}=[^&]*`, 'i');
    if (regex.test(next)) {
      next = next.replace(regex, `$1${encodeURIComponent(cleanK)}=${encodeURIComponent(cleanV)}`);
    } else {
      next += `${next.includes('?') ? '&' : '?'}${encodeURIComponent(cleanK)}=${encodeURIComponent(cleanV)}`;
    }
  }
  return next;
}

function buildGenericExits(
  values: Record<string, string>,
  router: BaulRouterItem,
  primaryKey: string,
  extraParams?: Record<string, string>,
  templateOverrides?: {
    complete?: string;
    terminate?: string;
    quotafull?: string;
    security?: string;
  }
): {
  complete: string;
  terminate: string;
  quotafull: string;
  security: string;
} {
  const tokenVal = firstNonEmpty(
    values[primaryKey],
    values.fingerprint,
    values.psid,
    values.rid,
    values.id,
    values.transaction_id,
    values.risn,
    values.resid,
    values.ext_user_id,
    values.uid,
    `{${primaryKey}}`
  );
  const pidVal = firstNonEmpty(values.pid, values.project_id, values.survey_id, values.gid);
  const rvsidVal = firstNonEmpty(values.rvsid);
  const ssidVal = firstNonEmpty(values.ssid);
  const snameVal = firstNonEmpty(values.sname);
  const subidVal = firstNonEmpty(values.subid, values.sid, values.mid);
  const tokenParam = firstNonEmpty(values.token);

  const replaceMacros = (template: string) => {
    let out = template
      .replace(/\{psid\}/gi, encodeURIComponent(tokenVal))
      .replace(/\{id\}/gi, encodeURIComponent(tokenVal))
      .replace(/\{rid\}/gi, encodeURIComponent(tokenVal))
      .replace(/\{transaction_id\}/gi, encodeURIComponent(tokenVal))
      .replace(/\{risn\}/gi, encodeURIComponent(values.risn || tokenVal))
      .replace(/\{resid\}/gi, encodeURIComponent(values.resid || tokenVal))
      .replace(/\{ext_user_id\}/gi, encodeURIComponent(tokenVal))
      .replace(/\{uid\}/gi, encodeURIComponent(tokenVal))
      .replace(/\{fingerprint\}/gi, encodeURIComponent(tokenVal))
      .replace(/\{pid\}/gi, encodeURIComponent(pidVal || 'STUDY-001'))
      .replace(/\{project_id\}/gi, encodeURIComponent(pidVal || 'DYN-77102'))
      .replace(/\{gid\}/gi, encodeURIComponent(values.gid || pidVal || 'TOL-881'))
      .replace(/\{tid\}/gi, encodeURIComponent(values.tid || 'TID-104'))
      .replace(/\{sname\}/gi, encodeURIComponent(snameVal || 'SNAME_01'))
      .replace(/\{token\}/gi, encodeURIComponent(tokenParam || '{NOTCH_TOKEN}'))
      .replace(/\{hash\}/gi, encodeURIComponent(values.hash || 'hmac_demo_sig'))
      .replace(/\{k2\}/gi, encodeURIComponent(values.k2 || 'k2_sig'))
      .replace(/\{sig\}/gi, encodeURIComponent(values.sig || 'sig_v2_hex'))
      .replace(/\{signature\}/gi, encodeURIComponent(values.signature || 'sig_hmac'))
      .replace(/\{val\}/gi, encodeURIComponent(values.val || 'val_token'))
      .replace(/\{secure_hash\}/gi, encodeURIComponent(values.secure_hash || 'cpx_hash'));

    if (rvsidVal && !out.includes('rvsid=')) {
      out += `${out.includes('?') ? '&' : '?'}rvsid=${encodeURIComponent(rvsidVal)}`;
    }
    if (ssidVal && !out.includes('ssid=')) {
      out += `${out.includes('?') ? '&' : '?'}ssid=${encodeURIComponent(ssidVal)}`;
    }
    if (snameVal && !out.includes('sname=')) {
      out += `${out.includes('?') ? '&' : '?'}sname=${encodeURIComponent(snameVal)}`;
    }
    if (subidVal && !out.includes('subid=') && !out.includes('sid=')) {
      out += `${out.includes('?') ? '&' : '?'}subid=${encodeURIComponent(subidVal)}`;
    }
    return appendExtraQueryParams(out, extraParams);
  };

  const findOut = (match: string, fallback: string) => {
    const found = router.outputs.find((o) =>
      o.outcome.toLowerCase().includes(match.toLowerCase())
    );
    return replaceMacros(found?.urlTemplate || fallback);
  };

  const baseFallback = router.baseUrl.includes('baul.app')
    ? `https://router.faul.app/${(router.routerCode || 'custom').toLowerCase()}/callback`
    : router.baseUrl;

  return {
    complete: templateOverrides?.complete
      ? replaceMacros(templateOverrides.complete)
      : findOut('complete', `${baseFallback}?status=complete&id={id}`),
    terminate: templateOverrides?.terminate
      ? replaceMacros(templateOverrides.terminate)
      : findOut('terminate', `${baseFallback}?status=terminate&id={id}`),
    quotafull: templateOverrides?.quotafull
      ? replaceMacros(templateOverrides.quotafull)
      : findOut('quotafull', `${baseFallback}?status=quotafull&id={id}`),
    security: templateOverrides?.security
      ? replaceMacros(templateOverrides.security)
      : findOut('security', `${baseFallback}?status=security&id={id}`),
  };
}

const CINT_SUBMODULES: FaulSubModuleSpec[] = [
  {
    id: 'cint_hostname',
    name: 'Hostname',
    group: 'core',
    searchPlaceholder: 'https://s.cint.com/Survey/Start?pid=CNT-8421&id=dbX7aX7a-8946-4237-b2a7-147941b6309b',
    primaryTokenLabel: 'PSID / ID',
    primaryFieldKey: 'psid',
    exampleTokenValue: 'dbX7aX7a-8946-4237-b2a7-147941b6309b',
    exampleUrl: 'https://s.cint.com/Survey/Start?pid=CNT-8421&id=dbX7aX7a-8946-4237-b2a7-147941b6309b&mid=US',
    tipSummary: 'Inspect study host routing and preserve the exact id / psid parameter returned to Cint.',
    cryptoAlgorithm: 'md5',
    signatureFieldKey: 'hash',
    whatToCheck: [
      { label: 'Host Domain', code: 's.cint.com', detail: 'Verify hostname matches the assigned Cint exchange cluster.' },
      { label: 'Project & Panelist ID', code: 'pid & id', detail: 'Preserve both pid and id query tokens before jumping.' },
      { label: 'Full Query String', code: '&', detail: 'Never strip trailing hash or locale parameters from the browser URL.' },
    ],
    quickFlow: [
      'Select Hostname in the module menu.',
      'Paste the full browser study URL to extract host, pid, and id.',
      'Copy or test dispatch the generated Complete / Terminate / Quotafull URL.',
    ],
    howToExtract: [
      'Paste the full entry or survey URL directly from the browser bar.',
      'psid / id is extracted automatically from ?id=... or ?psid=... or any UUID.',
    ],
    fields: [
      { key: 'psid', label: 'Panelist ID (id / psid)', placeholder: 'dbX7aX7a-8946-4237-b2a7-147941b6309b', required: true },
      { key: 'pid', label: 'Project ID (pid)', placeholder: 'CNT-8421', required: false },
      { key: 'hash', label: 'MD5 Hash (optional)', placeholder: '3a4f89d12', required: false },
    ],
    buildExitUrls: (vals, router, extra) => buildGenericExits(vals, router, 'psid', extra),
  },
  {
    id: 'cint_survey_id',
    name: 'SurveyID',
    group: 'core',
    searchPlaceholder: 'CNT-8421 or https://s.cint.com/Survey/Start?pid=CNT-8421&id=...',
    primaryTokenLabel: 'SURVEY ID',
    primaryFieldKey: 'pid',
    exampleTokenValue: 'CNT-8421',
    exampleUrl: 'https://s.cint.com/Survey/Start?pid=CNT-8421&id=dbX7aX7a-8946-4237-b2a7-147941b6309b',
    tipSummary: 'Resolve exits by Cint SurveyID / Project ID and active respondent session.',
    cryptoAlgorithm: 'md5',
    signatureFieldKey: 'hash',
    whatToCheck: [
      { label: 'SurveyID / PID', code: 'pid=CNT-XXXX', detail: 'Confirm the study code matches the active Cint assignment.' },
      { label: 'Session ID', code: 'id / psid', detail: 'Ensure respondent UUID is populated alongside pid.' },
    ],
    quickFlow: [
      'Choose SurveyID mode above.',
      'Paste a study URL or type the pid and respondent id.',
      'Test live callback payload or copy your exit URL.',
    ],
    howToExtract: ['SurveyID extracts from ?pid=, ?survey_id=, or ?project= automatically.'],
    fields: [
      { key: 'pid', label: 'Survey ID (pid)', placeholder: 'CNT-8421', required: true },
      { key: 'psid', label: 'Respondent ID (id / psid)', placeholder: 'dbX7aX7a-8946-4237-b2a7-147941b6309b', required: true },
    ],
    buildExitUrls: (vals, router, extra) => buildGenericExits(vals, router, 'psid', extra),
  },
  {
    id: 'cint_all_survey',
    name: 'CINT ALL SURVEY',
    group: 'generators',
    searchPlaceholder: 'Paste full study URL or UUID fingerprint (8-4-4-4-12)...',
    primaryTokenLabel: 'FINGERPRINT',
    primaryFieldKey: 'fingerprint',
    exampleTokenValue: 'dbX7aX7a-8946-4237-b2a7-147941b6309b',
    exampleUrl: 'https://s.cint.com/Survey/Start?id=dbX7aX7a-8946-4237-b2a7-147941b6309b&rvsid=2719402&ssid=630192-48102-88120-912&pid=CNT-8421',
    tipSummary: 'Universal Cint All-Survey generator supporting UUID fingerprints, RVSID, SSID, and project signatures.',
    cryptoAlgorithm: 'md5',
    signatureFieldKey: 'hash',
    whatToCheck: [
      { label: 'Fingerprint', code: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx', detail: 'Detects UUID (36 chars) inside pasted link and stops at &.' },
      { label: 'RVSID / SSID', code: 'rvsid & ssid', detail: 'Fill manual fields below if the study link omits them.' },
      { label: 'Full Link', code: 'query string', detail: 'Do not trim trailing parameters before pasting.' },
    ],
    quickFlow: [
      'Select CINT ALL SURVEY in the module menu.',
      'Paste the full link -> inspect extracted tokens -> generate completion link.',
      'Switching modules? Re-paste your study link to avoid stale parameters.',
    ],
    howToExtract: [
      'Fingerprint -> auto-detects UUID 8-4-4-4-12 in pasted URL or raw text (e.g. dbX7aX7a-8946-4237-b2a7-147941b6309b).',
      'RVSID= (7 digits, e.g. 27XXXXX) and SSID= (63XXXXX-XXXXX-XXXXX-XXX) -> use manual inputs if missing.',
    ],
    fields: [
      { key: 'fingerprint', label: 'Fingerprint (UUID)', placeholder: 'dbX7aX7a-8946-4237-b2a7-147941b6309b', required: true },
      { key: 'rvsid', label: 'RVSID (7 digits)', placeholder: '2719402', required: false },
      { key: 'ssid', label: 'SSID', placeholder: '630192-48102-88120-912', required: false },
      { key: 'pid', label: 'Project ID (pid)', placeholder: 'CNT-8421', required: false },
    ],
    buildExitUrls: (vals, router, extra) => buildGenericExits(vals, router, 'fingerprint', extra),
  },
  {
    id: 'cint_intellsurvey',
    name: 'IntellSurvey',
    group: 'generators',
    searchPlaceholder: 'https://survey.intellisurvey.com/...?id=dbX7aX7a-8946-4237-b2a7-147941b6309b',
    primaryTokenLabel: 'FINGERPRINT',
    primaryFieldKey: 'fingerprint',
    exampleTokenValue: 'dbX7aX7a-8946-4237-b2a7-147941b6309b',
    exampleUrl: 'https://survey.intellisurvey.com/run/demo?id=dbX7aX7a-8946-4237-b2a7-147941b6309b&rvsid=2748102&ssid=639912-10421-55210-108',
    tipSummary: 'IntellSurvey generator bridge for Cint panel exits, preserving respondent UUID and panid tokens.',
    whatToCheck: [
      { label: 'UUID / panid', code: '8-4-4-4-12', detail: 'Extracts Cint respondent UUID from id or panid query parameters.' },
      { label: 'RVSID / SSID', code: 'rvsid & ssid', detail: 'Verify numeric RVSID and hyphenated SSID tokens.' },
    ],
    quickFlow: [
      'Choose IntellSurvey under --GENERATORS--.',
      'Paste the IntellSurvey study URL into Search Jumper.',
      'Verify extracted UUID & test dispatch before saving.',
    ],
    howToExtract: ['Automatically reads id=, panid=, psid=, or any UUID string.'],
    fields: [
      { key: 'fingerprint', label: 'Fingerprint (UUID)', placeholder: 'dbX7aX7a-8946-4237-b2a7-147941b6309b', required: true },
      { key: 'rvsid', label: 'RVSID', placeholder: '2748102', required: false },
      { key: 'ssid', label: 'SSID', placeholder: '639912-10421-55210-108', required: false },
    ],
    buildExitUrls: (vals, router, extra) => buildGenericExits(vals, router, 'fingerprint', extra),
  },
  {
    id: 'cint_selfcerve_20af',
    name: 'SELFCERVE 20AF',
    group: 'generators',
    searchPlaceholder: 'Paste SELFCERVE 20AF study link or UUID token...',
    primaryTokenLabel: 'FINGERPRINT',
    primaryFieldKey: 'fingerprint',
    exampleTokenValue: 'dbX7aX7a-8946-4237-b2a7-147941b6309b',
    exampleUrl: 'https://selfserve.cint.com/20af?id=dbX7aX7a-8946-4237-b2a7-147941b6309b&rvsid=2711042&ssid=631102-88412-11920-401',
    tipSummary: 'SELFCERVE 20AF generator module for automated Cint self-serve token extraction.',
    whatToCheck: [
      { label: 'UUID Fingerprint', code: '8-4-4-4-12', detail: 'Matched automatically from pasted link.' },
      { label: 'RVSID / SSID', code: '27XXXXX', detail: 'Enter manually if omitted in the landing URL.' },
    ],
    quickFlow: [
      'Select SELFCERVE 20AF in module dropdown.',
      'Paste study link or token -> verify extracted parameters.',
      'Generate & copy completion URL or dispatch live test.',
    ],
    howToExtract: ['Extracts 36-char UUID plus rvsid and ssid parameters automatically.'],
    fields: [
      { key: 'fingerprint', label: 'Fingerprint (UUID)', placeholder: 'dbX7aX7a-8946-4237-b2a7-147941b6309b', required: true },
      { key: 'rvsid', label: 'RVSID', placeholder: '2711042', required: false },
      { key: 'ssid', label: 'SSID', placeholder: '631102-88412-11920-401', required: false },
    ],
    buildExitUrls: (vals, router, extra) => buildGenericExits(vals, router, 'fingerprint', extra),
  },
  {
    id: 'cint_harrisinsights',
    name: 'SURVEYSHARRISINSIGHTS SELFSERVE',
    group: 'generators',
    searchPlaceholder: 'Paste Harris Insights Selfserve URL or UUID...',
    primaryTokenLabel: 'FINGERPRINT',
    primaryFieldKey: 'fingerprint',
    exampleTokenValue: 'dbX7aX7a-8946-4237-b2a7-147941b6309b',
    exampleUrl: 'https://surveys.harrisinsights.com/selfserve?id=dbX7aX7a-8946-4237-b2a7-147941b6309b&rvsid=2791204&ssid=639201-41022-88120-210',
    tipSummary: 'Harris Insights Selfserve generator compatible with Cint UUID and RVSID callbacks.',
    whatToCheck: [
      { label: 'Fingerprint', code: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx', detail: '36-character UUID from query string.' },
      { label: 'Session Markers', code: 'rvsid & ssid', detail: 'Preserve exact values returned on survey entry.' },
    ],
    quickFlow: [
      'Pick SURVEYSHARRISINSIGHTS SELFSERVE.',
      'Paste browser URL into Search Jumper.',
      'Copy final completion redirect or test callback.',
    ],
    howToExtract: ['Detects UUID 8-4-4-4-12 and maps ?rvsid= / ?ssid= query values.'],
    fields: [
      { key: 'fingerprint', label: 'Fingerprint (UUID)', placeholder: 'dbX7aX7a-8946-4237-b2a7-147941b6309b', required: true },
      { key: 'rvsid', label: 'RVSID', placeholder: '2791204', required: false },
      { key: 'ssid', label: 'SSID', placeholder: '639201-41022-88120-210', required: false },
    ],
    buildExitUrls: (vals, router, extra) => buildGenericExits(vals, router, 'fingerprint', extra),
  },
  {
    id: 'cint_fastuna',
    name: 'Survey3 Fastuna',
    group: 'generators',
    searchPlaceholder: 'Paste Survey3 Fastuna URL or UUID...',
    primaryTokenLabel: 'FINGERPRINT',
    primaryFieldKey: 'fingerprint',
    exampleTokenValue: 'dbX7aX7a-8946-4237-b2a7-147941b6309b',
    exampleUrl: 'https://survey3.fastuna.com/start?id=dbX7aX7a-8946-4237-b2a7-147941b6309b&rvsid=2733101&ssid=630192-44102-11920-550',
    tipSummary: 'Survey3 Fastuna generator mapping Cint session UUIDs and fast-exit return parameters.',
    whatToCheck: [
      { label: 'UUID Token', code: '8-4-4-4-12', detail: 'Verify UUID extracted from id or respondent query token.' },
      { label: 'RVSID / SSID', code: 'rvsid & ssid', detail: 'Required if study uses dual-token validation.' },
    ],
    quickFlow: [
      'Select Survey3 Fastuna in module menu.',
      'Paste Fastuna study link into Search Jumper.',
      'Copy exit redirect or run live callback check.',
    ],
    howToExtract: ['Matches UUID 8-4-4-4-12 anywhere in the pasted link or token snippet.'],
    fields: [
      { key: 'fingerprint', label: 'Fingerprint (UUID)', placeholder: 'dbX7aX7a-8946-4237-b2a7-147941b6309b', required: true },
      { key: 'rvsid', label: 'RVSID', placeholder: '2733101', required: false },
      { key: 'ssid', label: 'SSID', placeholder: '630192-44102-11920-550', required: false },
    ],
    buildExitUrls: (vals, router, extra) => buildGenericExits(vals, router, 'fingerprint', extra),
  },
  {
    id: 'cint_researchresults',
    name: 'SurveyResearchresults Selfserve',
    group: 'generators',
    searchPlaceholder: 'Paste SurveyResearchresults Selfserve URL or UUID...',
    primaryTokenLabel: 'FINGERPRINT',
    primaryFieldKey: 'fingerprint',
    exampleTokenValue: 'dbX7aX7a-8946-4237-b2a7-147941b6309b',
    exampleUrl: 'https://survey.researchresults.com/selfserve?id=dbX7aX7a-8946-4237-b2a7-147941b6309b&rvsid=2788102&ssid=639102-77412-55920-103',
    tipSummary: 'SurveyResearchresults Selfserve generator for Decipher/FocusVision self-serve exits.',
    whatToCheck: [
      { label: 'UUID Fingerprint', code: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx', detail: 'Verify UUID matches respondent session.' },
      { label: 'RVSID / SSID', code: 'rvsid & ssid', detail: 'Populate manual fields if hidden behind POST redirect.' },
    ],
    quickFlow: [
      'Select SurveyResearchresults Selfserve.',
      'Paste complete study URL into Search Jumper.',
      'Copy final jumper or run simulated test dispatch.',
    ],
    howToExtract: ['Automatically captures id, psid, rvsid, and ssid from query parameters.'],
    fields: [
      { key: 'fingerprint', label: 'Fingerprint (UUID)', placeholder: 'dbX7aX7a-8946-4237-b2a7-147941b6309b', required: true },
      { key: 'rvsid', label: 'RVSID', placeholder: '2788102', required: false },
      { key: 'ssid', label: 'SSID', placeholder: '639102-77412-55920-103', required: false },
    ],
    buildExitUrls: (vals, router, extra) => buildGenericExits(vals, router, 'fingerprint', extra),
  },
  {
    id: 'cint_web_apinn',
    name: 'Web Apinn',
    group: 'generators',
    searchPlaceholder: 'T1234567-XXXX-XXXX-XXXX-XXXXXXXXXXX2',
    primaryTokenLabel: 'FINGERPRINT',
    primaryFieldKey: 'fingerprint',
    exampleTokenValue: 'dbX7aX7a-8946-4237-b2a7-147941b6309b',
    exampleUrl: 'https://ejemplo.com/start?id=dbX7aX7a-8946-4237-b2a7-147941b6309b&otros=...',
    tipSummary: 'Paste the full study URL in the jumper. Verify fingerprint (UUID), RVSID and SSID match what appears in your browser.',
    cryptoAlgorithm: 'md5',
    signatureFieldKey: 'hash',
    whatToCheck: [
      { label: 'Fingerprint', code: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx', detail: 'Module finds the UUID inside pasted text and stops at &.' },
      { label: 'RVSID / SSID', code: 'rvsid & ssid', detail: 'If omitted by the link, fill them manually in the fields below.' },
      { label: 'Full link', code: 'query string', detail: 'Do not trim the query string; paste the URL exactly as shown in your browser.' },
    ],
    quickFlow: [
      'Select the right generator in the top menu.',
      'Paste the link -> inspect response -> save or add team notes.',
      'If you switch modules, re-paste the link to avoid cross-module token mismatch.',
    ],
    howToExtract: [
      'Fingerprint -> auto-detects an 8-4-4-4-12 UUID inside the pasted link/text (typical length: 36 chars with hyphens, e.g. dbX7aX7a-8946-4237-b2a7-147941b6309b).',
      'RVSID= (number, e.g. 27XXXXX, 7 digits) and SSID= (63XXXXX-XXXXX-XXXXX-XXX) -> manual fields below if omitted.',
    ],
    fields: [
      { key: 'fingerprint', label: 'Fingerprint (UUID)', placeholder: 'dbX7aX7a-8946-4237-b2a7-147941b6309b', required: true },
      { key: 'rvsid', label: 'RVSID (7 digits)', placeholder: '2719402', required: false },
      { key: 'ssid', label: 'SSID', placeholder: '630192-48102-88120-912', required: false },
    ],
    buildExitUrls: (vals, router, extra) => buildGenericExits(vals, router, 'fingerprint', extra),
  },
];

// Tailored generator presets per router so every router has authentic sub-modules in "SELECT A MODULE"
const ROUTER_EXTRA_GENERATORS: Record<
  string,
  {
    name: string;
    primaryKey?: string;
    cryptoAlgorithm?: FaulCryptoAlgorithm;
    signatureFieldKey?: string;
    tip?: string;
    templates?: { complete: string; terminate: string; quotafull: string; security: string };
  }[]
> = {
  baul_cint_v2: [
    { name: 'CINT V2 Engage', cryptoAlgorithm: 'hmac-sha256', signatureFieldKey: 'sig' },
    { name: 'Lucid V2 Exchange', cryptoAlgorithm: 'hmac-sha256', signatureFieldKey: 'sig' },
  ],
  baul_enrutadores_adicionales: [
    { name: 'Auxiliary Bridge', primaryKey: 'psid' },
    { name: 'Multi-Token Passthrough', primaryKey: 'psid' },
  ],
  baul_ssi_dkr: [
    { name: 'Decipher / FocusVision DKR', primaryKey: 'psid' },
    { name: 'Qualtrics DKR Bridge', primaryKey: 'psid' },
    { name: 'DKR Direct RST', primaryKey: 'psid' },
  ],
  baul_ssi_dkr2: [
    { name: 'DKR2 EMEA / APAC', primaryKey: 'psid' },
    { name: 'Decipher / FocusVision DKR2', primaryKey: 'psid' },
  ],
  baul_toluna: [
    { name: 'Toluna QuickSurveys', primaryKey: 'psid' },
    { name: 'Toluna Sname Callback', primaryKey: 'psid' },
  ],
  baul_samplicio: [
    {
      name: 'Notch / Insights Callback',
      primaryKey: 'rid',
      templates: {
        complete: 'https://notch.insights.supply/cb/?token={token}&RID={rid}',
        terminate: 'https://notch.insights.supply/cb/?token={token}&RID={rid}&RIS=20',
        quotafull: 'https://notch.insights.supply/cb/?token={token}&RID={rid}&RIS=40',
        security: 'https://notch.insights.supply/cb/?token={token}&RID={rid}&RIS=30',
      },
    },
    { name: 'CMIX / Lucid S2S', primaryKey: 'rid' },
    { name: 'Lumen Callback', primaryKey: 'rid' },
  ],
  baul_spectrum: [
    { name: 'PureSpectrum ST=21', primaryKey: 'transaction_id', cryptoAlgorithm: 'hmac-sha256', signatureFieldKey: 'k2' },
    { name: 'Spectrum HMAC Signed', primaryKey: 'transaction_id', cryptoAlgorithm: 'hmac-sha256', signatureFieldKey: 'k2' },
  ],
  baul_spectrum_2: [
    { name: 'Spectrum2 RISN + RVSID + K2', primaryKey: 'risn', cryptoAlgorithm: 'hmac-sha256', signatureFieldKey: 'k2' },
    { name: 'Spectrum2 Fingerprint', primaryKey: 'fingerprint', cryptoAlgorithm: 'hmac-sha256', signatureFieldKey: 'k2' },
  ],
  baul_research_today: [{ name: 'ResearchToday Direct Callback', primaryKey: 'psid' }],
  baul_prodege: [
    { name: 'ProdegeMD SHA Hash', primaryKey: 'psid', cryptoAlgorithm: 'sha1', signatureFieldKey: 'hash' },
    { name: 'Swagbucks / InboxDollars', primaryKey: 'psid', cryptoAlgorithm: 'sha256', signatureFieldKey: 'hash' },
  ],
  baul_samplecube: [
    { name: 'SampleCube S2S Callback', primaryKey: 'rid' },
    { name: 'SampleCube Redirect', primaryKey: 'rid' },
  ],
  baul_opinion_network: [{ name: 'Opinion Network Complete', primaryKey: 'psid' }],
  baul_jumpers_internos: [
    { name: 'Internal QA Bypass', primaryKey: 'psid' },
    { name: 'Multi-Router Fallback', primaryKey: 'psid' },
  ],
  baul_edgeapi: [{ name: 'EdgeAPI JSON / Redirect', primaryKey: 'psid' }],
  baul_paradigsample: [{ name: 'Paradigm Sample Callback', primaryKey: 'psid' }],
  baul_samplicity: [
    { name: 'Samplicity Exchange', primaryKey: 'psid' },
    { name: 'WiseSample c=1/2/3', primaryKey: 'psid' },
  ],
  baul_wisesample: [{ name: 'WiseSample Direct Exit', primaryKey: 'psid' }],
  baul_emi_rs: [{ name: 'EMI-RS Selfserve', primaryKey: 'psid' }],
  baul_eliteopinio: [{ name: 'EliteOpinio Direct', primaryKey: 'psid' }],
  baul_dashmr: [{ name: 'DashMR Direct Callback', primaryKey: 'psid' }],
  baul_mindsharesurveys: [{ name: 'MindShare Direct', primaryKey: 'psid' }],
  baul_gowebsurveys: [{ name: 'GoWebSurveys Callback', primaryKey: 'psid' }],
  baul_roirocket: [{ name: 'ROIRocket Selfserve', primaryKey: 'psid' }],
  baul_sayso: [{ name: 'SaySo Direct Exit', primaryKey: 'psid' }],
  baul_cpx: [
    { name: 'CPX Secure Hash Signer', primaryKey: 'ext_user_id', cryptoAlgorithm: 'md5', signatureFieldKey: 'secure_hash' },
    { name: 'CPX Offerwall Postback', primaryKey: 'ext_user_id', cryptoAlgorithm: 'md5', signatureFieldKey: 'secure_hash' },
  ],
  baul_qualtrics: [{ name: 'Qualtrics XM Distribution', primaryKey: 'psid' }],
  baul_dynata_v2: [{ name: 'Dynata V2 Token Bridge', primaryKey: 'psid' }],
  baul_bitlabs: [{ name: 'BitLabs HMAC Callback', primaryKey: 'uid', cryptoAlgorithm: 'sha1', signatureFieldKey: 'hash' }],
  baul_theoremreach: [{ name: 'TheoremReach S2S', primaryKey: 'uid', cryptoAlgorithm: 'hmac-sha256', signatureFieldKey: 'hash' }],
};

export function getModulesForRouter(router: BaulRouterItem): FaulSubModuleSpec[] {
  if (router.id === 'baul_cint') {
    return CINT_SUBMODULES;
  }

  const modes = router.moduleModes && router.moduleModes.length > 0 ? router.moduleModes : ['Hostname', 'Generator'];
  const primaryInput =
    router.inputs.find((i) => i.role === 'Respondent ID') ||
    router.inputs[0] || {
      param: 'psid',
      description: 'Respondent ID token',
      required: true,
      role: 'Respondent ID' as const,
      example: 'resp_90124',
    };
  const projectInput = router.inputs.find((i) => i.role === 'Project / Survey ID');
  const hashInput = router.inputs.find((i) => i.role === 'Checksum / Hash');

  const baseFields: FaulModuleFieldSpec[] = [
    {
      key: primaryInput.param,
      label: `${primaryInput.param.toUpperCase()} (${primaryInput.description})`,
      placeholder: primaryInput.example,
      required: true,
    },
    ...(projectInput
      ? [
          {
            key: projectInput.param,
            label: `${projectInput.param.toUpperCase()} (Project / Study ID)`,
            placeholder: projectInput.example,
            required: false,
          },
        ]
      : []),
    ...(hashInput
      ? [
          {
            key: hashInput.param,
            label: `${hashInput.param.toUpperCase()} (Security Token)`,
            placeholder: hashInput.example,
            required: false,
          },
        ]
      : []),
  ];

  const short = router.shortLabel || router.routerCode || router.provider;
  const safeBase = router.baseUrl.includes('baul.app')
    ? `https://router.faul.app/${(router.routerCode || 'core').toLowerCase()}`
    : router.baseUrl;
  const exampleUrl = `${safeBase}?${primaryInput.param}=${encodeURIComponent(primaryInput.example)}${
    projectInput ? `&${projectInput.param}=${encodeURIComponent(projectInput.example)}` : ''
  }`;

  const defaultCrypto: FaulCryptoAlgorithm | undefined = hashInput
    ? router.id.includes('cint') || router.id.includes('cpx')
      ? 'md5'
      : router.id.includes('prodege') || router.id.includes('bitlabs')
      ? 'sha1'
      : 'hmac-sha256'
    : undefined;

  const specs: FaulSubModuleSpec[] = modes.map((mode) => {
    const isGen = mode === 'Generator';
    return {
      id: `${router.id}_${mode.toLowerCase()}`,
      name: mode,
      group: isGen ? 'generators' : 'core',
      searchPlaceholder: `Paste ${short} link or ${primaryInput.param.toUpperCase()} (${primaryInput.example})...`,
      primaryTokenLabel: primaryInput.param.toUpperCase(),
      primaryFieldKey: primaryInput.param,
      exampleTokenValue: primaryInput.example,
      exampleUrl,
      tipSummary: `${short} ${mode} mode — verify ${primaryInput.param}${
        projectInput ? `, ${projectInput.param}` : ''
      }${hashInput ? `, and ${hashInput.param}` : ''} match your active browser session.`,
      cryptoAlgorithm: defaultCrypto,
      signatureFieldKey: hashInput?.param,
      whatToCheck: [
        {
          label: primaryInput.param.toUpperCase(),
          code: primaryInput.example,
          detail: primaryInput.description,
        },
        ...router.outputs.slice(0, 2).map((o) => ({
          label: o.outcome,
          code: o.codeName || o.outcome.toUpperCase(),
          detail: o.description,
        })),
      ],
      quickFlow: [
        `Select ${mode} inside ${short} module menu.`,
        `Paste the full study URL or ${primaryInput.param} token into Search Jumper.`,
        `Copy the generated exit callback or trigger a live test dispatch.`,
      ],
      howToExtract: [
        `Automatically extracts ?${primaryInput.param}= or UUID patterns from your pasted link.`,
        ...router.tips.slice(0, 2),
      ],
      fields:
        mode === 'Sname'
          ? [
              ...baseFields,
              {
                key: 'sname',
                label: 'SNAME (Toluna Study Name)',
                placeholder: 'TOL_STUDY_882',
                required: false,
              },
            ]
          : baseFields,
      buildExitUrls: (vals, r, extra) => buildGenericExits(vals, r, primaryInput.param, extra),
    };
  });

  // Append router-specific named generators under --GENERATORS--
  const customGenerators = ROUTER_EXTRA_GENERATORS[router.id] || [];
  customGenerators.forEach((gen) => {
    const pk = gen.primaryKey || primaryInput.param;
    const fields =
      pk === 'token' || gen.templates?.complete.includes('{token}')
        ? [
            ...baseFields,
            {
              key: 'token',
              label: 'Callback Token (Notch / S2S)',
              placeholder: 'notch_tok_84f19a',
              required: false,
            },
          ]
        : pk === 'fingerprint'
        ? [
            {
              key: 'fingerprint',
              label: 'Fingerprint (UUID)',
              placeholder: 'dbX7aX7a-8946-4237-b2a7-147941b6309b',
              required: true,
            },
            ...baseFields.filter((f) => f.key !== 'fingerprint'),
          ]
        : baseFields;

    specs.push({
      id: `${router.id}_${gen.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
      name: gen.name,
      group: 'generators',
      searchPlaceholder: `Paste ${gen.name} URL or ${pk.toUpperCase()}...`,
      primaryTokenLabel: pk.toUpperCase(),
      primaryFieldKey: pk,
      exampleTokenValue: pk === 'fingerprint' ? 'dbX7aX7a-8946-4237-b2a7-147941b6309b' : primaryInput.example,
      exampleUrl,
      tipSummary: `${gen.name} (${short}) — automated token extraction and exit link generator.`,
      cryptoAlgorithm: gen.cryptoAlgorithm || defaultCrypto,
      signatureFieldKey: gen.signatureFieldKey || hashInput?.param,
      whatToCheck: [
        { label: pk.toUpperCase(), code: primaryInput.example, detail: primaryInput.description },
        ...router.outputs.slice(0, 2).map((o) => ({
          label: o.outcome,
          code: o.codeName || o.outcome.toUpperCase(),
          detail: o.description,
        })),
      ],
      quickFlow: [
        `Choose ${gen.name} in the module dropdown.`,
        `Paste the full study URL or ${pk} value into Search Jumper.`,
        `Copy the generated exit link or verify payload with Test Dispatch.`,
      ],
      howToExtract: [
        `Reads ?${pk}= or 8-4-4-4-12 UUID strings directly from pasted URLs.`,
        ...router.tips.slice(0, 2),
      ],
      fields,
      buildExitUrls: (vals, r, extra) => buildGenericExits(vals, r, pk, extra, gen.templates),
    });
  });

  if (!specs.some((s) => s.group === 'generators')) {
    specs.push({
      id: `${router.id}_generator`,
      name: `${short} Generator`,
      group: 'generators',
      searchPlaceholder: `Paste ${short} URL or ${primaryInput.param.toUpperCase()}...`,
      primaryTokenLabel: primaryInput.param.toUpperCase(),
      primaryFieldKey: primaryInput.param,
      exampleTokenValue: primaryInput.example,
      exampleUrl,
      tipSummary: `${short} programmatic exit generator for Complete, Terminate, and Quotafull callbacks.`,
      cryptoAlgorithm: defaultCrypto,
      signatureFieldKey: hashInput?.param,
      whatToCheck: [
        { label: primaryInput.param.toUpperCase(), code: primaryInput.example, detail: primaryInput.description },
      ],
      quickFlow: [
        `Select ${short} Generator in module menu.`,
        'Paste study URL or enter token manually.',
        'Copy exit link or verify payload with Test Dispatch.',
      ],
      howToExtract: [`Reads ?${primaryInput.param}= or UUID tokens directly from pasted URLs.`],
      fields: baseFields,
      buildExitUrls: (vals, r, extra) => buildGenericExits(vals, r, primaryInput.param, extra),
    });
  }

  return specs;
}

export function smartExtractTokensFromInput(
  rawInput: string,
  manualValues: Record<string, string>,
  moduleSpec: FaulSubModuleSpec
): FaulExtractionResult {
  const trimmed = rawInput.trim();
  const extractedParams: Record<string, string> = {};
  let detectedUrl: string | null = null;
  let detectedUuid: string | null = null;

  if (trimmed) {
    const uuidMatch = trimmed.match(UUID_REGEX);
    if (uuidMatch) {
      detectedUuid = uuidMatch[0];
      extractedParams.fingerprint = uuidMatch[0];
    }

    const urlMatch = trimmed.match(/https?:\/\/[^\s"'<>]+/i);
    const candidateUrl = urlMatch
      ? urlMatch[0]
      : trimmed.includes('=') && trimmed.includes('.')
      ? `https://${trimmed}`
      : null;

    if (candidateUrl) {
      try {
        const parsed = new URL(candidateUrl);
        detectedUrl = parsed.toString();
        parsed.searchParams.forEach((v, k) => {
          if (v) {
            extractedParams[k.toLowerCase()] = v;
            if (!detectedUuid && UUID_REGEX.test(v)) {
              const m = v.match(UUID_REGEX);
              if (m) {
                detectedUuid = m[0];
                extractedParams.fingerprint = m[0];
              }
            }
          }
        });
      } catch {
        // fallback key=val scanning
      }
    }

    const kvRegex = /([a-zA-Z0-9_]+)\s*[:=]\s*([^\s&;,]+)/g;
    let m: RegExpExecArray | null;
    while ((m = kvRegex.exec(trimmed)) !== null) {
      const k = m[1].toLowerCase();
      const v = m[2];
      if (!extractedParams[k]) {
        extractedParams[k] = v;
      }
    }

    if (!detectedUrl && !trimmed.includes('=') && !trimmed.includes(' ')) {
      extractedParams[moduleSpec.primaryFieldKey] = trimmed;
      if (moduleSpec.primaryFieldKey === 'fingerprint' && !detectedUuid) {
        detectedUuid = trimmed;
      }
    }
  }

  const merged: Record<string, string> = { ...extractedParams };
  Object.entries(manualValues).forEach(([k, v]) => {
    if (v && v.trim()) {
      merged[k] = v.trim();
    }
  });

  if (!merged.fingerprint && (merged.id || merged.psid || merged.rid || merged.risn)) {
    merged.fingerprint = merged.id || merged.psid || merged.rid || merged.risn;
  }
  if (!merged.psid && (merged.id || merged.fingerprint || merged.rid)) {
    merged.psid = merged.id || merged.fingerprint || merged.rid;
  }
  if (!merged.rid && (merged.psid || merged.id || merged.fingerprint)) {
    merged.rid = merged.psid || merged.id || merged.fingerprint;
  }

  const missingRequired = moduleSpec.fields.filter((f) => f.required && !merged[f.key]?.trim());
  const primaryVal = merged[moduleSpec.primaryFieldKey]?.trim();
  const ready = missingRequired.length === 0 && Boolean(primaryVal);

  const bannerText = ready
    ? `${moduleSpec.primaryTokenLabel}=${primaryVal}`
    : `PLACE ${moduleSpec.primaryTokenLabel}=${moduleSpec.exampleTokenValue}`;

  return {
    detectedUrl,
    detectedUuid,
    extractedParams: merged,
    missingRequired,
    ready,
    bannerText,
  };
}
