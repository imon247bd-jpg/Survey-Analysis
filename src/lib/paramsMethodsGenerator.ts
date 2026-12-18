import type { BaulRouterItem } from '../types/jumper';
import type { DataSourceDoc } from '../types/survey';
import {
  getModulesForRouter,
  smartExtractTokensFromInput,
  type FaulCheckItem,
  type FaulExtractionResult,
  type FaulSubModuleSpec,
} from '../data/faulModulesData';
import { RESPONDENT_MACRO_PRESETS } from './urlRouter';
import { runBaulTipsLookup, type BaulLookupFinding } from './baulLookupEngine';

export interface ParamCatalogItem {
  key: string;
  role: string;
  description: string;
  example: string;
  usedByRoutersCount: number;
  routerIds: string[];
  formatHint: string;
}

export interface MethodCatalogItem {
  id: string;
  name: string;
  category: 'Hashing' | 'Callback' | 'Cookie Deduplication' | 'Status Code Mapping' | 'Gateway & Summation';
  description: string;
  appliesParams: string[];
  exitCodeHint?: string;
  sourceRouters: string[];
  isCoreMethod: boolean;
}

export interface GeneratedParamEntry {
  key: string;
  value: string;
  state: 'present' | 'missing_repaired' | 'generated' | 'macro';
  role: string;
  formatHint: string;
}

export const CORE_PRIORITY_PARAM_KEYS = [
  'survey_id',
  'RISN',
  'transaction_id',
  'token',
  'K2',
  'supplier_code',
] as const;

export interface CoreMethodToggleSpec {
  id: string;
  name: string;
  shortLabel: string;
  badge: string;
  description: string;
  injectedParams: string[];
}

export const CORE_METHOD_TOGGLES: CoreMethodToggleSpec[] = [
  {
    id: 'method_gateway',
    name: 'Gateway',
    shortLabel: 'Gateway',
    badge: 'survey_id · RISN · K2',
    description: 'Binds Gateway v2 / Qualtrics V1 routing parameters (survey_id, RISN, transaction_id, token, K2, supplier_code).',
    injectedParams: ['survey_id', 'RISN', 'transaction_id', 'token', 'K2', 'supplier_code'],
  },
  {
    id: 'method_hash',
    name: 'HASH',
    shortLabel: 'HASH',
    badge: 'HASH / K2 / sig',
    description: 'Generates cryptographic HASH, K2, and HMAC signature tokens across active parameters.',
    injectedParams: ['hash', 'K2', 'sig'],
  },
  {
    id: 'method_postback',
    name: 'POSTBACK',
    shortLabel: 'POSTBACK',
    badge: 'S2S HTTP POST',
    description: 'Enables S2S HTTP POSTBACK callback URL & JSON payload with transaction_id, RISN, and status.',
    injectedParams: ['transaction_id', 'RISN', 'survey_id', 'supplier_code', 'token', 'hash'],
  },
  {
    id: 'method_purescore_status',
    name: 'PureScore Status Codes',
    shortLabel: 'PureScore Status Codes',
    badge: 'st=21/18/17/19',
    description: 'Injects PureScore status codes st=21 (Complete), 18 (Terminate), 17 (Quotafull), 19 (LOI/Security).',
    injectedParams: ['st', 'transaction_id', 'survey_id', 'RISN'],
  },
  {
    id: 'method_md5_verification',
    name: 'MD5 Hash Verification',
    shortLabel: 'MD5 Hash Verification',
    badge: 'MD5 32-hex',
    description: 'Computes 32-hex MD5(Secret + ProjectID + PanelistID) for hash and secure_hash verification.',
    injectedParams: ['hash', 'secure_hash', 'pid', 'psid'],
  },
];

export interface DirectoryParamCheckItem {
  key: string;
  value: string;
  state: GeneratedParamEntry['state'];
  verifiedInJumper: boolean;
  matchedInRouterInputs: boolean;
  matchedInBaulDirectory: boolean;
  matchedRoutersCount: number;
}

export interface MissingParamCrossCheck {
  param: string;
  role: string;
  state: GeneratedParamEntry['state'];
  currentValue: string;
  isRequiredByRouter: boolean;
  isRequiredByModule: boolean;
  matchedTips: string[];
  matchedQuickFlowSteps: string[];
  matchedWhatToCheck: FaulCheckItem[];
  matchedExampleToken: string;
  exampleUrlSample: string;
  recommendedMacro?: {
    label: string;
    macro: string;
  };
  directoryMatchesCount: number;
  matchedRoutersSummary: string;
}

export interface ParamsMethodsGenerationResult {
  targetRouter: BaulRouterItem;
  targetModule: FaulSubModuleSpec;
  entries: GeneratedParamEntry[];
  presentKeys: string[];
  repairedMissingKeys: string[];
  appliedMethodNames: string[];
  reconstructedInputUrl: string;
  exitUrls: {
    complete: string;
    terminate: string;
    quotafull: string;
    security: string;
    postbackUrl: string;
  };
  postbackPayloadJson: string;
  finalSummationString: string;
  jumperCheck: FaulExtractionResult;
  baulDirectoryMatches: BaulLookupFinding[];
  directoryCoverage: DirectoryParamCheckItem[];
  missingParamsCrossCheck: MissingParamCrossCheck[];
}

const RAW_FAUL_MACRO_CHIPS: { label: string; macro: string; targetParam: string }[] = [
  ...RESPONDENT_MACRO_PRESETS.map((p) => ({
    label: p.label,
    macro: p.macro,
    targetParam:
      p.id === 'curly_txn'
        ? 'transaction_id'
        : p.id === 'curly_id'
        ? 'id'
        : p.id === 'curly_rid'
        ? 'rid'
        : 'psid',
  })),
  { label: 'survey_id Macro {survey_id}', macro: '{survey_id}', targetParam: 'survey_id' },
  { label: 'RISN Macro {RISN}', macro: '{RISN}', targetParam: 'RISN' },
  { label: 'token Macro {token}', macro: '{token}', targetParam: 'token' },
  { label: 'K2 Hash Macro {K2}', macro: '{K2}', targetParam: 'K2' },
  { label: 'supplier_code {supplier_code}', macro: '{supplier_code}', targetParam: 'supplier_code' },
  { label: 'RID Macro {rid}', macro: '{rid}', targetParam: 'rid' },
  { label: 'PID Macro {pid}', macro: '{pid}', targetParam: 'pid' },
  { label: 'Fingerprint {fingerprint}', macro: '{fingerprint}', targetParam: 'fingerprint' },
];

export const ALL_FAUL_MACRO_CHIPS: { label: string; macro: string; targetParam: string }[] = Array.from(
  new Map(RAW_FAUL_MACRO_CHIPS.map((chip) => [chip.macro, chip])).values()
);

const CANONICAL_CORE_PARAMS: Omit<ParamCatalogItem, 'usedByRoutersCount' | 'routerIds'>[] = [
  { key: 'survey_id', role: 'Project / Survey ID', description: 'Router/Marketplace Study or Campaign Identifier', example: 'SPEC2-9904', formatHint: 'Alphanumeric study ID (e.g. SPEC2-9904, SV_...)' },
  { key: 'RISN', role: 'Respondent ID', description: 'PureSpectrum / Spectrum 2 Respondent ID (7-9 digits)', example: '26900001', formatHint: '7-9 digit numeric (e.g. 26900001)' },
  { key: 'RVSID', role: 'Respondent ID', description: 'Spectrum 2 / Cint Verification Session ID', example: '27481920', formatHint: '7-9 digit numeric' },
  { key: 'transaction_id', role: 'Respondent ID', description: '12-digit or tx_purespec_ Transaction Mapping ID', example: '323633826708', formatHint: '12 digits or tx_purespec_xxx' },
  { key: 'token', role: 'Respondent ID', description: 'Gateway / Session / Notch Verification Token', example: 'tok_spec2_881a', formatHint: 'Gateway / session alphanumeric token' },
  { key: 'K2', role: 'Checksum / Hash', description: 'Qualtrics EU V1 / Gateway v2 HMAC / Manual HASH K2 key', example: 'k2_sig_910', formatHint: 'HMAC hex or k2_ key' },
  { key: 'supplier_code', role: 'Supplier ID', description: 'Allocated Supplier Partner Code', example: 'PS_SUP_09', formatHint: 'Supplier code (e.g. PS_SUP_09)' },
  { key: 'psid', role: 'Respondent ID', description: 'Universal Panelist / Session Identifier', example: 'panelist_9941e', formatHint: 'Panelist string or UUID' },
  { key: 'rid', role: 'Respondent ID', description: 'Lucid / Samplicio / WiseSample Respondent ID', example: 'panelist_9941e', formatHint: 'Alphanumeric / UUID / 4-10-3-8' },
  { key: 'pid', role: 'Project / Survey ID', description: 'Project / Study Code', example: 'SPEC-510', formatHint: 'Project identifier' },
  { key: 'fingerprint', role: 'Cookie Deduplication', description: '8-4-4-4-12 UUID Browser Fingerprint', example: 'dbX7aX7a-8946-4237-b2a7-147941b6309b', formatHint: 'UUID 8-4-4-4-12' },
  { key: 'hash', role: 'Checksum / Hash', description: 'MD5 / SHA-1 / HMAC Signature Digest', example: '8f2a9c41d3e07b1a', formatHint: 'Hex digest (32/40/64 chars)' },
  { key: 'sig', role: 'Checksum / Hash', description: 'HMAC-SHA256 Session Signature', example: 'c2_sig_88a1', formatHint: 'Hex / v2 signature' },
  { key: 'secure_hash', role: 'Checksum / Hash', description: 'CPX / Offerwall MD5 Secure Hash', example: 'cpx_9a7b2c1d', formatHint: '32-char MD5 hex' },
  { key: 'gid', role: 'Project / Survey ID', description: 'Toluna Group / Project Identifier', example: 'TLN-9912', formatHint: 'Toluna Group ID' },
  { key: 'sname', role: 'Custom Variable', description: 'Toluna Sname Routing Tag', example: 'SNAME_01', formatHint: 'Sname label' },
  { key: 'ssid', role: 'Respondent ID', description: 'Cint / Secondary Session ID (63-char dashed block)', example: '631094-44102-88120-901', formatHint: 'Dashed session block' },
  { key: 'Q_DL', role: 'Project / Survey ID', description: 'Qualtrics XM Distribution / Survey SV_ ID', example: 'SV_8xK2m9', formatHint: 'SV_xxxxxxx' },
  { key: 'subid', role: 'Supplier ID', description: 'Affiliate / Sub-panel Tracking Tag', example: 'partner_sub_8', formatHint: 'Partner sub ID' },
  { key: 'mid', role: 'Market / Language', description: 'Market / Country Locale Forwarding Tag', example: 'US', formatHint: 'ISO country/locale (e.g. US, US_EN)' },
  { key: 'rst', role: 'Status Code Mapping', description: 'Dynata / DKR Routing Status Handshake (1/2/3)', example: '1', formatHint: '1=Complete, 2=Term, 3=QF' },
  { key: 'st', role: 'Status Code Mapping', description: 'PureScore Return Status (21/18/17/19)', example: '21', formatHint: '21=Complete, 18=Term, 17=QF, 19=LOI' },
  { key: 'RIS', role: 'Status Code Mapping', description: 'Lucid / Samplicio Return Integer Status (10/20/30/40)', example: '10', formatHint: '10=Complete, 20=Term, 40=QF' },
  { key: 'ext_user_id', role: 'Respondent ID', description: 'CPX / Offerwall External User ID', example: 'ext_usr_5521', formatHint: 'Alphanumeric external user ID' },
];

const CANONICAL_CORE_METHODS: Omit<MethodCatalogItem, 'sourceRouters' | 'isCoreMethod'>[] = [
  {
    id: 'method_gateway',
    name: 'Gateway',
    category: 'Gateway & Summation',
    description: 'PureSpectrum Gateway v2 & Qualtrics EU V1 hostname routing mesh binding survey_id, RISN, transaction_id, token, K2, and supplier_code.',
    appliesParams: ['survey_id', 'RISN', 'transaction_id', 'token', 'K2', 'supplier_code'],
    exitCodeHint: 'st=21 / Gateway v2',
  },
  {
    id: 'method_hash',
    name: 'HASH',
    category: 'Hashing',
    description: 'Generates cryptographic HASH / sig / K2 verification keys across selected tokens and project IDs.',
    appliesParams: ['hash', 'K2', 'sig', 'psid', 'survey_id'],
    exitCodeHint: 'HMAC-SHA256 / HASH',
  },
  {
    id: 'method_postback',
    name: 'POSTBACK',
    category: 'Callback',
    description: 'Builds Server-to-Server (S2S) HTTP POSTBACK callback URL + JSON payload containing status, transaction_id, RISN, and supplier_code.',
    appliesParams: ['transaction_id', 'RISN', 'survey_id', 'supplier_code', 'token', 'hash'],
    exitCodeHint: 'S2S POSTBACK',
  },
  {
    id: 'method_final_summation',
    name: 'Final summation',
    category: 'Gateway & Summation',
    description: 'Aggregates all active parameters in canonical order into a composite summation payload and final signed redirect string.',
    appliesParams: ['survey_id', 'RISN', 'transaction_id', 'token', 'K2', 'supplier_code', 'hash'],
    exitCodeHint: 'Final Checksum Bundle',
  },
  {
    id: 'method_purescore_status',
    name: 'PureScore Status Codes',
    category: 'Status Code Mapping',
    description: 'Applies PureSpectrum return status codes: st=21 (Complete), st=18 (Terminate), st=17 (Quotafull), st=19 (Security / LOI audit).',
    appliesParams: ['st', 'transaction_id', 'survey_id', 'RISN'],
    exitCodeHint: 'st=21 / st=18 / st=17 / st=19',
  },
  {
    id: 'method_tx_mapping',
    name: 'Transaction ID Mapping',
    category: 'Callback',
    description: 'Maps lowercase transaction_id (12-digit or tx_purespec_xxx) & psid consistently across Search Jumper and exit redirects.',
    appliesParams: ['transaction_id', 'psid', 'rid'],
    exitCodeHint: 'transaction_id={val}',
  },
  {
    id: 'method_md5_verification',
    name: 'MD5 Hash Verification',
    category: 'Hashing',
    description: 'Computes MD5(SecretKey + ProjectID + PanelistID) for Cint, CPX (secure_hash), and Exchange validation.',
    appliesParams: ['hash', 'secure_hash', 'pid', 'psid', 'ext_user_id'],
    exitCodeHint: 'MD5 32-hex',
  },
  {
    id: 'method_event_callbacks',
    name: 'Event Callbacks',
    category: 'Callback',
    description: 'Produces synchronized Complete, Terminate, Quotafull, and Security webhook/redirect URLs with all bound parameters.',
    appliesParams: ['psid', 'rid', 'pid', 'survey_id', 'supplier_code'],
    exitCodeHint: '4 Exit Stages',
  },
  {
    id: 'method_custom_forwarding',
    name: 'Custom Parameter Forwarding',
    category: 'Callback',
    description: 'Preserves inbound affiliate & locale tags (mid, subid, supplier_code, sname, custom tags) onto downstream exit redirects.',
    appliesParams: ['mid', 'subid', 'supplier_code', 'sname'],
    exitCodeHint: 'Forward &subid=&mid=',
  },
  {
    id: 'method_rst_status',
    name: 'RST Return Status',
    category: 'Status Code Mapping',
    description: 'Appends Dynata / SSI routing status handshake codes: rst=1 (Complete), rst=2 (Terminate), rst=3 (Quotafull).',
    appliesParams: ['rst', 'psid', 'project_id', 'subid'],
    exitCodeHint: 'rst=1 / rst=2 / rst=3',
  },
  {
    id: 'method_browser_fingerprint',
    name: 'Browser Fingerprinting',
    category: 'Cookie Deduplication',
    description: 'Synthesizes an 8-4-4-4-12 UUID browser fingerprint token for Cint/Dynata deduplication checks.',
    appliesParams: ['fingerprint', 'psid', 'id'],
    exitCodeHint: 'UUID 8-4-4-4-12',
  },
];

export function buildFullParamsCatalog(routers: BaulRouterItem[]): ParamCatalogItem[] {
  const map = new Map<string, ParamCatalogItem>();

  for (const item of CANONICAL_CORE_PARAMS) {
    map.set(item.key.toLowerCase(), {
      ...item,
      usedByRoutersCount: 0,
      routerIds: [],
    });
  }

  for (const router of routers) {
    if (router.id === 'baul_inicio') continue;
    for (const inp of router.inputs) {
      const kLower = inp.param.toLowerCase();
      const existing = map.get(kLower);
      if (existing) {
        existing.usedByRoutersCount += 1;
        if (!existing.routerIds.includes(router.id)) existing.routerIds.push(router.id);
      } else {
        map.set(kLower, {
          key: inp.param,
          role: inp.role,
          description: inp.description,
          example: inp.example,
          usedByRoutersCount: 1,
          routerIds: [router.id],
          formatHint: `Sample: ${inp.example}`,
        });
      }
    }

    const subMods = getModulesForRouter(router);
    for (const m of subMods) {
      for (const f of m.fields) {
        const kLower = f.key.toLowerCase();
        const existing = map.get(kLower);
        if (existing) {
          if (!existing.routerIds.includes(router.id)) {
            existing.usedByRoutersCount += 1;
            existing.routerIds.push(router.id);
          }
        } else {
          map.set(kLower, {
            key: f.key,
            role: 'Module Field',
            description: f.label,
            example: f.placeholder,
            usedByRoutersCount: 1,
            routerIds: [router.id],
            formatHint: f.hint || `Sample: ${f.placeholder}`,
          });
        }
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const aCore = CANONICAL_CORE_PARAMS.findIndex((c) => c.key.toLowerCase() === a.key.toLowerCase());
    const bCore = CANONICAL_CORE_PARAMS.findIndex((c) => c.key.toLowerCase() === b.key.toLowerCase());
    if (aCore !== -1 && bCore !== -1) return aCore - bCore;
    if (aCore !== -1) return -1;
    if (bCore !== -1) return 1;
    return b.usedByRoutersCount - a.usedByRoutersCount;
  });
}

export function buildFullMethodsCatalog(routers: BaulRouterItem[]): MethodCatalogItem[] {
  const map = new Map<string, MethodCatalogItem>();

  for (const m of CANONICAL_CORE_METHODS) {
    map.set(m.name.toLowerCase(), {
      ...m,
      sourceRouters: ['SurveyDB-01 Core'],
      isCoreMethod: true,
    });
  }

  for (const router of routers) {
    if (router.id === 'baul_inicio') continue;
    for (const rm of router.methods) {
      const key = rm.name.toLowerCase();
      const existing = map.get(key);
      const label = router.shortLabel || router.provider;
      if (existing) {
        if (!existing.sourceRouters.includes(label)) existing.sourceRouters.push(label);
      } else {
        map.set(key, {
          id: `method_${router.id}_${rm.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
          name: rm.name,
          category: rm.type,
          description: rm.details,
          appliesParams: router.inputs.map((i) => i.param),
          sourceRouters: [label],
          isCoreMethod: false,
        });
      }
    }
  }

  return Array.from(map.values());
}

function randomDigits(len: number, prefix = ''): string {
  let out = prefix;
  while (out.length < len) {
    out += Math.floor(Math.random() * 10).toString();
  }
  return out.slice(0, len);
}

function randomAlphaNum(len: number): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function generateValueForParam(
  paramKey: string,
  router: BaulRouterItem,
  mod: FaulSubModuleSpec,
  activeMacro?: string
): string {
  if (activeMacro && activeMacro.trim()) {
    const low = paramKey.toLowerCase();
    if (
      low === 'psid' ||
      low === 'rid' ||
      low === 'id' ||
      low === mod.primaryFieldKey.toLowerCase()
    ) {
      return activeMacro.trim();
    }
  }

  const lower = paramKey.toLowerCase();
  const rnd4 = Math.floor(1000 + Math.random() * 9000);
  const rnd3 = Math.floor(100 + Math.random() * 900);

  if (lower === 'fingerprint' || (lower === 'id' && router.id === 'baul_cint')) {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `dbX7aX7a-${rnd4}-4237-b2a7-${Date.now().toString().slice(-12)}`;
  }
  if (lower === 'risn' || lower === 'rvsid') {
    return randomDigits(8, '269');
  }
  if (lower === 'transaction_id') {
    if (router.id === 'baul_spectrum') {
      return `tx_purespec_${rnd4}`;
    }
    return randomDigits(12, '3236');
  }
  if (lower === 'survey_id') {
    const code = (router.routerCode || 'FAUL').replace(/[^A-Z0-9]/gi, '').slice(0, 6).toUpperCase();
    return `${code || 'FAUL'}-${rnd4}`;
  }
  if (lower === 'pid' || lower === 'project_id') {
    const code = (router.routerCode || 'STD').replace(/[^A-Z0-9]/gi, '').slice(0, 4).toUpperCase();
    return `${code}-${rnd4}`;
  }
  if (lower === 'gid') return `TLN-${rnd4}`;
  if (lower === 'q_dl') return `SV_${randomAlphaNum(9)}`;
  if (lower === 'token') return `tok_${(router.routerCode || 'gw').toLowerCase().slice(0, 6)}_${randomAlphaNum(6).toLowerCase()}`;
  if (lower === 'k2') return `k2_${randomAlphaNum(12).toLowerCase()}`;
  if (lower === 'hash' || lower === 'sig' || lower === 'signature' || lower === 'secure_hash') {
    return Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  }
  if (lower === 'supplier_code') return `PS_SUP_${rnd3}`;
  if (lower === 'sup_id' || lower === 'subid' || lower === 'sub_id' || lower === 'sid') {
    return `SUP_${rnd3}`;
  }
  if (lower === 'mid') return 'US';
  if (lower === 'lang') return 'en-US';
  if (lower === 'rst') return '1';
  if (lower === 'st') return '21';
  if (lower === 'ris') return '10';
  if (lower === 'sname') return `SNAME_${rnd3}`;
  if (lower === 'ssid') return `63${rnd4}-${rnd4}-${rnd4}-${rnd3}`;
  if (lower === 'rid' && router.id === 'baul_wisesample') {
    return `${rnd4}-${randomDigits(10)}-${rnd3}-${randomDigits(8)}`;
  }
  if (lower === 'psid' || lower === 'rid' || lower === 'uid' || lower === 'ext_user_id') {
    if (router.id.includes('spectrum')) return `tx_purespec_${rnd4}`;
    if (router.id.includes('samplicio')) return `panelist_${rnd4}e`;
    if (router.id.includes('cint')) return `cint_${rnd4}${randomAlphaNum(4).toLowerCase()}`;
    return `resp_${rnd4}${randomAlphaNum(3).toLowerCase()}`;
  }

  const fromRouter = router.inputs.find((i) => i.param.toLowerCase() === lower);
  if (fromRouter?.example) return fromRouter.example;
  const fromField = mod.fields.find((f) => f.key.toLowerCase() === lower);
  if (fromField?.placeholder) return fromField.placeholder;
  return `val_${rnd4}`;
}

export function synthesizeParamsAndMethods(options: {
  router: BaulRouterItem;
  module: FaulSubModuleSpec;
  routers: BaulRouterItem[];
  userDataSources: DataSourceDoc[];
  paramsCatalog: ParamCatalogItem[];
  methodsCatalog: MethodCatalogItem[];
  selectedParamKeys: string[];
  selectedMethodNames: string[];
  manualValues: Record<string, string>;
  inboundRawText: string;
  activeMacro: string;
  regenerateAll?: boolean;
  isAdmin: boolean;
  computedHashOverride?: string;
}): ParamsMethodsGenerationResult {
  const {
    router,
    module: mod,
    routers,
    userDataSources,
    paramsCatalog,
    methodsCatalog,
    selectedParamKeys,
    selectedMethodNames,
    manualValues,
    inboundRawText,
    activeMacro,
    regenerateAll = false,
    isAdmin,
    computedHashOverride,
  } = options;

  // 1. Parse inbound text / broken URL to identify present params vs missing/despaired params
  const inboundExtracted = inboundRawText.trim()
    ? smartExtractTokensFromInput(inboundRawText, {}, mod).extractedParams
    : {};

  // Gather all keys required by selected methods + selected param chips + module defaults
  const combinedKeys = new Set<string>([
    mod.primaryFieldKey,
    ...mod.fields.map((f) => f.key),
    ...selectedParamKeys,
  ]);

  for (const mName of selectedMethodNames) {
    const found = methodsCatalog.find((m) => m.name.toLowerCase() === mName.toLowerCase());
    if (found) {
      found.appliesParams.forEach((p) => combinedKeys.add(p));
    }
  }

  const orderedKeys = Array.from(combinedKeys).filter(Boolean);
  const resolvedMap: Record<string, string> = {};
  const entries: GeneratedParamEntry[] = [];
  const presentKeys: string[] = [];
  const repairedMissingKeys: string[] = [];

  for (const key of orderedKeys) {
    const catalogMeta = paramsCatalog.find((c) => c.key.toLowerCase() === key.toLowerCase());
    const manualVal =
      manualValues[key] ??
      manualValues[key.toLowerCase()] ??
      manualValues[key.toUpperCase()];
    const inboundVal =
      inboundExtracted[key] ??
      inboundExtracted[key.toLowerCase()] ??
      inboundExtracted[key.toUpperCase()];

    let finalValue = '';
    let state: GeneratedParamEntry['state'] = 'generated';

    const isHashTarget =
      key.toLowerCase() === 'hash' ||
      key.toLowerCase() === 'k2' ||
      key.toLowerCase() === 'sig' ||
      key.toLowerCase() === 'secure_hash';

    if (!regenerateAll && isHashTarget && computedHashOverride) {
      finalValue = computedHashOverride;
      state = 'missing_repaired';
    } else if (!regenerateAll && manualVal && manualVal.trim()) {
      finalValue = manualVal.trim();
      state = finalValue.includes('{') || finalValue.includes('%') || finalValue.includes('[#')
        ? 'macro'
        : 'present';
    } else if (!regenerateAll && inboundVal && inboundVal.trim()) {
      finalValue = inboundVal.trim();
      state = 'present';
    } else {
      finalValue = generateValueForParam(key, router, mod, activeMacro);
      state = activeMacro && finalValue === activeMacro
        ? 'macro'
        : inboundRawText.trim()
        ? 'missing_repaired'
        : 'generated';
    }

    resolvedMap[key] = finalValue;
    if (state === 'present') presentKeys.push(key);
    else if (state === 'missing_repaired') repairedMissingKeys.push(key);

    entries.push({
      key,
      value: finalValue,
      state,
      role: catalogMeta?.role || 'Parameter',
      formatHint: catalogMeta?.formatHint || 'Generated ID',
    });
  }

  // 2. Reconstruct base Entry / Search Jumper URL with all resolved params
  const baseHostUrl = (() => {
    const raw = mod.exampleUrl || router.baseUrl;
    if (raw.includes('baul.app')) {
      return `https://router.surveydb01.local/${(router.routerCode || 'custom').toLowerCase()}/start`;
    }
    return raw.split('?')[0];
  })();

  const entryQueryParts = orderedKeys.map(
    (k) => `${k}=${resolvedMap[k].startsWith('{') || resolvedMap[k].startsWith('%') || resolvedMap[k].startsWith('[#') ? resolvedMap[k] : encodeURIComponent(resolvedMap[k])}`
  );
  const reconstructedInputUrl = `${baseHostUrl}?${entryQueryParts.join('&')}`;

  // 3. Apply Method modifiers onto Complete / Terminate / Quotafull / Security Exits
  const baseExits = mod.buildExitUrls(resolvedMap, router, resolvedMap);

  const applyMethodModifiers = (
    url: string,
    outcome: 'complete' | 'terminate' | 'quotafull' | 'security'
  ): string => {
    let next = url;

    const addParam = (k: string, v: string, preserveRaw = false) => {
      const encoded =
        preserveRaw || v.startsWith('{') || v.startsWith('%') || v.startsWith('[#')
          ? v
          : encodeURIComponent(v);
      const rx = new RegExp(`([?&])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}=[^&]*`, 'i');
      if (rx.test(next)) {
        next = next.replace(rx, `$1${k}=${encoded}`);
      } else {
        next += `${next.includes('?') ? '&' : '?'}${k}=${encoded}`;
      }
    };

    const hasMethod = (kw: string) =>
      selectedMethodNames.some((m) => m.toLowerCase().includes(kw.toLowerCase()));

    if (hasMethod('PureScore')) {
      const code =
        outcome === 'complete' ? '21' : outcome === 'terminate' ? '18' : outcome === 'quotafull' ? '17' : '19';
      addParam('st', code);
    }
    if (hasMethod('RST Return')) {
      const code =
        outcome === 'complete' ? '1' : outcome === 'terminate' ? '2' : outcome === 'quotafull' ? '3' : '4';
      addParam('rst', code);
    }
    if (hasMethod('Gateway')) {
      if (resolvedMap.survey_id) addParam('survey_id', resolvedMap.survey_id);
      if (resolvedMap.RISN) addParam('RISN', resolvedMap.RISN);
      if (resolvedMap.transaction_id) addParam('transaction_id', resolvedMap.transaction_id);
      if (resolvedMap.K2) addParam('K2', resolvedMap.K2);
      if (resolvedMap.supplier_code) addParam('supplier_code', resolvedMap.supplier_code);
    }
    if (hasMethod('Transaction ID Mapping') && resolvedMap.transaction_id) {
      addParam('transaction_id', resolvedMap.transaction_id);
    }
    if (hasMethod('HASH') || hasMethod('MD5')) {
      const sig = computedHashOverride || resolvedMap.hash || resolvedMap.K2 || resolvedMap.sig || resolvedMap.secure_hash;
      if (sig) addParam(mod.signatureFieldKey || 'hash', sig);
    }
    if (hasMethod('Browser Fingerprinting') && resolvedMap.fingerprint) {
      addParam('fingerprint', resolvedMap.fingerprint);
    }
    if (hasMethod('Custom Parameter Forwarding')) {
      for (const k of orderedKeys) {
        if (!/^(st|rst|status)$/i.test(k) && resolvedMap[k]) {
          addParam(k, resolvedMap[k], true);
        }
      }
    }

    return next;
  };

  const completeUrl = applyMethodModifiers(baseExits.complete, 'complete');
  const terminateUrl = applyMethodModifiers(baseExits.terminate, 'terminate');
  const quotafullUrl = applyMethodModifiers(baseExits.quotafull, 'quotafull');
  const securityUrl = applyMethodModifiers(baseExits.security, 'security');

  const postbackBase =
    router.outputs.find((o) => o.outcome === 'S2S Postback')?.urlTemplate ||
    `${baseHostUrl.replace(/\/start$/i, '')}/postback`;
  const postbackEnabled = selectedMethodNames.some(
    (m) => m.toLowerCase() === 'postback' || m.toLowerCase().includes('postback')
  );
  const rawPostbackUrl = applyMethodModifiers(postbackBase, 'complete');
  const postbackUrl = postbackEnabled
    ? `${rawPostbackUrl}${rawPostbackUrl.includes('?') ? '&' : '?'}postback=1`
    : rawPostbackUrl;

  const finalSummationString = orderedKeys
    .map((k) => `${k}=${resolvedMap[k]}`)
    .concat([`methods=${selectedMethodNames.join('+') || 'Default'}`])
    .join('|');

  const postbackPayloadJson = JSON.stringify(
    {
      router: router.shortLabel || router.name,
      module: mod.name,
      postbackEnabled,
      httpMethod: postbackEnabled ? 'POST' : 'GET',
      methods: selectedMethodNames,
      outcome: 'complete',
      params: resolvedMap,
      finalSummation: finalSummationString,
      callbackUrl: completeUrl,
      postbackUrl,
    },
    null,
    2
  );

  // 4. Cross-check against Search Jumper & baul.app Directory (with tips, WHAT TO CHECK, etc.)
  const jumperCheck = smartExtractTokensFromInput(reconstructedInputUrl, resolvedMap, mod);
  const { findings: baulDirectoryMatches } = runBaulTipsLookup({
    routers,
    userDataSources,
    filters: {
      query: reconstructedInputUrl,
      provider: 'ALL',
      mode: 'ALL',
      status: 'ALL',
      scope: 'all',
      useBaulTips: true,
    },
    currentRouterId: router.id,
    isAdmin,
  });

  const routerInputKeysLower = new Set(router.inputs.map((i) => i.param.toLowerCase()));
  const directoryCoverage: DirectoryParamCheckItem[] = entries.map((entry) => {
    const low = entry.key.toLowerCase();
    const matchedRoutersCount = baulDirectoryMatches.filter(
      (f) =>
        f.router.inputs.some((i) => i.param.toLowerCase() === low) ||
        f.module.fields.some((fld) => fld.key.toLowerCase() === low) ||
        f.module.howToExtract.some((h) => h.toLowerCase().includes(low)) ||
        f.router.tips.some((t) => t.toLowerCase().includes(low))
    ).length;

    return {
      key: entry.key,
      value: entry.value,
      state: entry.state,
      verifiedInJumper: Boolean(
        jumperCheck.extractedParams[entry.key] ||
          jumperCheck.extractedParams[low] ||
          jumperCheck.extractedParams[entry.key.toUpperCase()]
      ),
      matchedInRouterInputs:
        routerInputKeysLower.has(low) ||
        mod.fields.some((f) => f.key.toLowerCase() === low) ||
        mod.howToExtract.some((h) => h.toLowerCase().includes(low)),
      matchedInBaulDirectory: matchedRoutersCount > 0 || baulDirectoryMatches.length > 0,
      matchedRoutersCount,
    };
  });

  const missingParamsCrossCheck = buildMissingParamsCrossCheck({
    entries,
    router,
    module: mod,
    routers,
    baulDirectoryMatches,
    paramsCatalog,
  });

  return {
    targetRouter: router,
    targetModule: mod,
    entries,
    presentKeys,
    repairedMissingKeys,
    appliedMethodNames: selectedMethodNames,
    reconstructedInputUrl,
    exitUrls: {
      complete: completeUrl,
      terminate: terminateUrl,
      quotafull: quotafullUrl,
      security: securityUrl,
      postbackUrl,
    },
    postbackPayloadJson,
    finalSummationString,
    jumperCheck,
    baulDirectoryMatches: baulDirectoryMatches.slice(0, 8),
    directoryCoverage,
    missingParamsCrossCheck,
  };
}

export interface BaulDirectoryChecklistView {
  tips: string[];
  whatToCheck: FaulCheckItem[];
  quickFlow: string[];
  exampleUrl: string;
  howToExtract: string[];
}

export function extractChecklistView(
  router: BaulRouterItem,
  mod: FaulSubModuleSpec
): BaulDirectoryChecklistView {
  return {
    tips: Array.from(new Set([mod.tipSummary, ...router.tips])).filter(Boolean),
    whatToCheck: mod.whatToCheck,
    quickFlow: mod.quickFlow,
    exampleUrl: mod.exampleUrl,
    howToExtract: mod.howToExtract,
  };
}

export function buildMissingParamsCrossCheck(options: {
  entries: GeneratedParamEntry[];
  router: BaulRouterItem;
  module: FaulSubModuleSpec;
  routers: BaulRouterItem[];
  baulDirectoryMatches: BaulLookupFinding[];
  paramsCatalog: ParamCatalogItem[];
}): MissingParamCrossCheck[] {
  const { entries, router, module: mod, routers, baulDirectoryMatches, paramsCatalog } = options;

  const catalogMap = new Map(paramsCatalog.map((p) => [p.key.toLowerCase(), p]));
  const checklist = extractChecklistView(router, mod);

  // Parse example URL search params
  const exampleParamsMap = new Map<string, string>();
  if (mod.exampleUrl) {
    try {
      const u = new URL(mod.exampleUrl);
      u.searchParams.forEach((v, k) => {
        if (k && v) exampleParamsMap.set(k.toLowerCase(), v);
      });
    } catch {
      const m = mod.exampleUrl.match(/[?&]([a-zA-Z0-9_]+)=([^&#\s]+)/g) || [];
      m.forEach((part) => {
        const [k, v] = part.slice(1).split('=');
        if (k && v) exampleParamsMap.set(k.toLowerCase(), decodeURIComponent(v));
      });
    }
  }

  // Cross-router map
  const routerInputsMap = new Map<string, { router: BaulRouterItem; example: string }[]>();
  for (const r of routers) {
    if (r.id === 'baul_inicio') continue;
    for (const inp of r.inputs) {
      const kLow = inp.param.toLowerCase();
      const list = routerInputsMap.get(kLow) || [];
      list.push({ router: r, example: inp.example });
      routerInputsMap.set(kLow, list);
    }
  }

  return entries.map((entry) => {
    const keyLower = entry.key.toLowerCase();
    const cat = catalogMap.get(keyLower);

    const isRequiredByRouter = router.inputs.some(
      (i) => i.param.toLowerCase() === keyLower && i.required
    );
    const isRequiredByModule = mod.fields.some(
      (f) => f.key.toLowerCase() === keyLower && f.required
    );

    // Tips matching this parameter
    const matchedTips: string[] = [];
    checklist.tips.forEach((t) => {
      const tLow = t.toLowerCase();
      if (
        tLow.includes(keyLower) ||
        (keyLower === 'survey_id' && /study|survey|id del proyecto|project/i.test(t)) ||
        (keyLower === 'risn' && /risn|7-9|purespectrum/i.test(t)) ||
        (keyLower === 'transaction_id' && /transaction|transacción|tx_/i.test(t)) ||
        (keyLower === 'token' && /token|session|gateway/i.test(t)) ||
        (keyLower === 'k2' && /k2|qualtrics|hmac/i.test(t)) ||
        (keyLower === 'psid' && /panelist|psid|respondent/i.test(t)) ||
        (keyLower === 'hash' && /hash|md5|signature|checksum/i.test(t))
      ) {
        if (!matchedTips.includes(t)) matchedTips.push(t);
      }
    });

    // Quick Flow steps matching this parameter
    const matchedQuickFlowSteps: string[] = [];
    checklist.quickFlow.forEach((q, idx) => {
      const qLow = q.toLowerCase();
      if (
        qLow.includes(keyLower) ||
        (keyLower === 'survey_id' && /step 1|study|start|initial/i.test(q)) ||
        (keyLower === 'risn' && /step 2|risn|purespec/i.test(q)) ||
        (keyLower === 'transaction_id' && /transaction|step 2|step 3/i.test(q)) ||
        (keyLower === 'token' && /token|session/i.test(q)) ||
        (keyLower === 'k2' && /hash|k2|signature/i.test(q))
      ) {
        const stepLabel = `Flow Step ${idx + 1}: ${q}`;
        if (!matchedQuickFlowSteps.includes(stepLabel)) matchedQuickFlowSteps.push(stepLabel);
      }
    });
    if (matchedQuickFlowSteps.length === 0 && checklist.quickFlow.length > 0) {
      matchedQuickFlowSteps.push(`Flow Step 1: ${checklist.quickFlow[0]}`);
    }

    // What to check rules
    const matchedWhatToCheck = checklist.whatToCheck.filter((w) => {
      const codeMatches = w.code ? w.code.toLowerCase().includes(keyLower) : false;
      const labelMatches = w.label.toLowerCase().includes(keyLower);
      const detailMatches = w.detail.toLowerCase().includes(keyLower);
      return codeMatches || labelMatches || detailMatches;
    });

    // URL example token
    const exampleVal =
      exampleParamsMap.get(keyLower) ||
      router.inputs.find((i) => i.param.toLowerCase() === keyLower)?.example ||
      cat?.example ||
      '';

    // Macro chip recommended
    const macroChip = ALL_FAUL_MACRO_CHIPS.find(
      (m) =>
        m.targetParam.toLowerCase() === keyLower ||
        m.macro.toLowerCase() === `{${keyLower}}`
    );

    // Matching routers from directory
    const matchingRouters = routerInputsMap.get(keyLower) || [];
    const matchedRoutersSummary =
      matchingRouters.length > 0
        ? `${matchingRouters.length} routers (${matchingRouters.slice(0, 3).map((mr) => mr.router.shortLabel || mr.router.name).join(', ')})`
        : 'Module Specific';

    return {
      param: entry.key,
      role: cat?.role || entry.role || 'Parameter',
      state: entry.state,
      currentValue: entry.value,
      isRequiredByRouter,
      isRequiredByModule,
      matchedTips: matchedTips.slice(0, 3),
      matchedQuickFlowSteps: matchedQuickFlowSteps.slice(0, 2),
      matchedWhatToCheck,
      matchedExampleToken: exampleVal,
      exampleUrlSample: checklist.exampleUrl,
      recommendedMacro: macroChip
        ? { label: macroChip.label, macro: macroChip.macro }
        : { label: `${entry.key} Macro`, macro: `{${entry.key}}` },
      directoryMatchesCount: matchingRouters.length,
      matchedRoutersSummary,
    };
  });
}
