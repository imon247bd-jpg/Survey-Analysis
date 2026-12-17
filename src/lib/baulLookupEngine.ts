import type { BaulRouterItem, RouterCapabilityMode } from '../types/jumper';
import type { DataSourceDoc } from '../types/survey';
import type { FaulSubModuleSpec } from '../data/faulModulesData';
import { getModulesForRouter } from '../data/faulModulesData';
import { buildCustomModuleSpec, extractCustomFaulModules } from './faulCustomModules';

export type SearchInputKind = 'empty' | 'url' | 'token' | 'keyword';

export interface BaulLookupFilters {
  query: string;
  provider: string; // 'ALL' | provider string
  mode: 'ALL' | RouterCapabilityMode;
  status: 'ALL' | 'operational' | 'maintenance' | 'custom';
  scope: 'all' | 'current_router' | 'pinned';
  useBaulTips: boolean;
}

export interface BaulTipsSignals {
  paramHints: string[];
  hostHints: string[];
  statusCodeHints: string[];
  patternHints: string[];
  summaryTips: string[];
  sampleTokens: string[];
  sampleTokenPrefixes: string[];
  supportsUuid: boolean;
  warnings: string[];
}

export interface UnifiedModuleIndexRecord {
  id: string;
  router: BaulRouterItem;
  module: FaulSubModuleSpec;
  routerLabel: string;
  provider: string;
  primaryParam: string;
  statusCodes: string[];
  sampleTokens: string[];
  sampleTokenPrefixes: string[];
  exampleUrlDomains: string[];
  extractParamKeys: string[];
  supportsUuid: boolean;
  tipsText: string;
  tipsTextLower: string;
  warnings: string[];
  tipSignals: BaulTipsSignals;
}

export interface ClassifiedQueryInput {
  kind: SearchInputKind;
  raw: string;
  detectedUrl: string | null;
  detectedHost: string | null;
  detectedUuid: string | null;
  queryParams: Record<string, string>;
  queryParamKeysLower: string[];
  extracted: Record<string, string>;
  detectedPatterns: string[];
  terms: string[];
}

export interface BaulLookupFinding {
  id: string;
  router: BaulRouterItem;
  module: FaulSubModuleSpec;
  routerLabel: string;
  provider: string;
  baulModuleUrl: string;
  relativeModulePath: string;
  status: 'operational' | 'maintenance';
  isCustom: boolean;
  score: number;
  inputKind: SearchInputKind;
  matchReasons: string[];
  appliedTips: string[];
  warnings: string[];
  extractedHints: Record<string, string>;
  tokenPreview: string | null;
  tipSignals: BaulTipsSignals;
}

const UUID_REGEX = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const WISESAMPLE_4_10_3_8_REGEX = /\b[A-Z0-9]{4}-[A-Z0-9]{10}-[A-Z0-9]{3}-[A-Z0-9]{8}\b/i;
const ISA_TOKEN_REGEX = /(?:^|[?&\s])(?:isa|ISA)[-_]?([A-Za-z0-9]{6,16})/i;
const QUALTRICS_SV_REGEX = /\bSV_[a-zA-Z0-9]{8,20}\b/;
const DKR2_DBL_STAR_REGEX = /[=]([a-zA-Z0-9_-]{8,36})\*\*/;
const HEX64_REGEX = /\b[0-9a-f]{64}\b/i;
const K_CODE_REGEX = /\bK\d{3,6}[A-Z0-9]*\b/i;

function extractHostnamesFromText(text: string): string[] {
  const matches = text.match(/\b(?:[a-z0-9-]+\.)+(?:com|us|net|org|app|aspx|co|io|supply)\b/gi) || [];
  return Array.from(new Set(matches.map((h) => h.toLowerCase())));
}

function extractTokenPrefixes(tokens: string[]): string[] {
  const prefixes = new Set<string>();
  for (const tok of tokens) {
    const clean = tok.trim();
    if (!clean || UUID_REGEX.test(clean)) continue;
    // Match prefixes ending at _ or - like tx_purespec_992 -> tx_purespec_, panelist_9941e -> panelist_, CNT-8421 -> CNT-
    const m = clean.match(/^([A-Za-z][A-Za-z0-9]*(?:[_-][A-Za-z0-9]+)*[_-])/);
    if (m && m[1].length >= 4 && m[1].length < clean.length) {
      prefixes.add(m[1].toLowerCase());
    }
  }
  return Array.from(prefixes);
}

function extractStatusCodes(router: BaulRouterItem, mod: FaulSubModuleSpec, combinedText: string): string[] {
  const codes = new Set<string>();
  router.outputs.forEach((o) => {
    if (o.codeName) codes.add(o.codeName.trim());
    const pairs = o.urlTemplate.match(/\b(?:st|ris|status|rst|result|c)=[A-Za-z0-9_-]+/gi) || [];
    pairs.forEach((p) => codes.add(p));
  });
  const textCodes = combinedText.match(/\b(?:st|ris|status|rst|c)[=:\s]+[A-Za-z0-9/]+\b/gi) || [];
  textCodes.forEach((c) => codes.add(c.replace(/\s+/g, '=').trim()));
  if (/status\s*19|st=19|loi/i.test(combinedText)) {
    codes.add('status=19');
    codes.add('st=19');
  }
  if (/st=21|st21|st=18/i.test(`${mod.name} ${combinedText}`)) {
    codes.add('st=21');
    codes.add('st=18');
  }
  if (/ris=10|ris=20|ris=40/i.test(`${mod.name} ${combinedText}`)) {
    codes.add('RIS=10');
    codes.add('RIS=20');
    codes.add('RIS=40');
  }
  return Array.from(codes);
}

function extractParamKeysFromSpec(router: BaulRouterItem, mod: FaulSubModuleSpec, tipTexts: string[]): string[] {
  const keys = new Set<string>([
    mod.primaryFieldKey,
    ...mod.fields.map((f) => f.key),
    ...router.inputs.map((i) => i.param),
  ]);

  // Scan exampleUrl query string keys
  if (mod.exampleUrl) {
    try {
      const u = new URL(mod.exampleUrl);
      u.searchParams.forEach((_, k) => {
        if (k) keys.add(k);
      });
    } catch {
      // ignore invalid URL
    }
  }

  // Scan ?key= or &key= or key= patterns mentioned inside tips/howToExtract/whatToCheck
  const joined = tipTexts.join(' ');
  const paramMatches = joined.match(/[?&]([a-zA-Z][a-zA-Z0-9_]{1,24})=/g) || [];
  paramMatches.forEach((m) => {
    const clean = m.slice(1, -1).trim();
    if (clean) keys.add(clean);
  });

  mod.whatToCheck.forEach((w) => {
    if (w.code) {
      const parts = w.code.split(/[\s,&/]+/).map((p) => p.replace(/[?=:]/g, '').trim());
      parts.forEach((p) => {
        if (/^[a-zA-Z_][a-zA-Z0-9_]{1,20}$/.test(p) && !/^(https?|com|us|app)$/i.test(p)) {
          keys.add(p);
        }
      });
    }
  });

  return Array.from(keys).filter(Boolean);
}

function extractWarnings(router: BaulRouterItem, mod: FaulSubModuleSpec, combinedText: string): string[] {
  const warnings: string[] = [];
  const candidates = [
    ...router.tips,
    ...mod.howToExtract,
    ...mod.whatToCheck.map((w) => `${w.label}${w.code ? ` (${w.code})` : ''}: ${w.detail}`),
  ];

  for (const line of candidates) {
    if (/case|casing|capital|lowercase|uppercase|loi|status\s*19|st=19|audit|do not strip|never strip|hmac|k2|warning|caution/i.test(line)) {
      if (!warnings.includes(line)) warnings.push(line);
    }
  }

  // Surface canonical provider rules when applicable
  if (/lucid|samplicio/i.test(`${router.name} ${router.provider}`) && !warnings.some((w) => /RIS|RID|casing/i.test(w))) {
    warnings.push('Lucid / Samplicio requires exact parameter casing (uppercase RIS=10 / RID= vs lowercase psid).');
  }
  if (/spectrum|purespectrum/i.test(`${router.name} ${router.provider} ${combinedText}`) && !warnings.some((w) => /19|LOI|transaction_id/i.test(w))) {
    warnings.push('PureSpectrum requires lowercase transaction_id & st=21/18; short interviews can trigger status 19 LOI audit.');
  }
  return warnings.slice(0, 3);
}

export function buildTipSignalsForEntry(
  router: BaulRouterItem,
  mod: FaulSubModuleSpec
): BaulTipsSignals {
  const tipTexts = [
    ...router.tips,
    mod.tipSummary,
    ...mod.whatToCheck.map((w) => `${w.label} ${w.code || ''} ${w.detail}`),
    ...mod.howToExtract,
    ...mod.quickFlow,
  ].filter(Boolean);

  const combined = tipTexts.join(' | ');
  const paramHints = extractParamKeysFromSpec(router, mod, tipTexts);
  const hostHints = extractHostnamesFromText(
    `${router.baseUrl} ${mod.exampleUrl} ${router.outputs.map((o) => o.urlTemplate).join(' ')} ${combined}`
  );
  const statusCodeHints = extractStatusCodes(router, mod, combined);

  const sampleTokens = Array.from(
    new Set([
      mod.exampleTokenValue,
      ...router.inputs.map((i) => i.example),
      ...router.tokens.map((t) => t.example),
    ])
  ).filter(Boolean);
  const sampleTokenPrefixes = extractTokenPrefixes(sampleTokens);

  const supportsUuid =
    /8-4-4-4-12|UUID/i.test(combined) ||
    sampleTokens.some((t) => UUID_REGEX.test(t)) ||
    UUID_REGEX.test(mod.exampleUrl);

  const patternHints: string[] = [];
  if (supportsUuid) patternHints.push('UUID (8-4-4-4-12)');
  if (/4-10-3-8|XXXX-XXXXXXXXXX-XXX-XXXXXXXX/i.test(combined)) {
    patternHints.push('WiseSample (4-10-3-8)');
  }
  if (/ISA[-=]/i.test(combined)) patternHints.push('ISA- Token');
  if (/SV_/i.test(combined)) patternHints.push('Qualtrics SV_ Study ID');
  if (/\*\*/.test(combined)) patternHints.push('DKR2 ** Delimiter');
  if (/_s=|64/i.test(combined)) patternHints.push('DKR 64-hex _s & _k');
  if (/GID|nrgid|PanelProj|sname/i.test(combined)) patternHints.push('Toluna GID / SNAME');
  if (/RISN|RVSID|transaction_id/i.test(combined)) patternHints.push('RISN / RVSID / transaction_id');

  const summaryTips = Array.from(
    new Set([
      mod.tipSummary,
      ...mod.howToExtract.slice(0, 2),
      ...router.tips.slice(0, 2),
    ])
  ).filter(Boolean);

  const warnings = extractWarnings(router, mod, combined);

  return {
    paramHints,
    hostHints,
    statusCodeHints,
    patternHints,
    summaryTips,
    sampleTokens,
    sampleTokenPrefixes,
    supportsUuid,
    warnings,
  };
}

export function buildUnifiedModuleIndex(options: {
  routers: BaulRouterItem[];
  userDataSources: DataSourceDoc[];
  isAdmin: boolean;
}): UnifiedModuleIndexRecord[] {
  const { routers, userDataSources, isAdmin } = options;
  const customByRouter = extractCustomFaulModules(userDataSources);
  const records: UnifiedModuleIndexRecord[] = [];

  for (const router of routers) {
    if (router.id === 'baul_inicio') continue;
    const builtIn = getModulesForRouter(router);
    const customList = customByRouter.get(router.id) || [];
    const customSpecs = customList.map((meta) => buildCustomModuleSpec(meta, router));
    const modules = [...builtIn, ...customSpecs];

    const rawLabel = router.shortLabel || router.name.split(' - ')[0] || router.name;
    const routerLabel = isAdmin
      ? rawLabel
      : rawLabel.replace(/baul\.app/gi, 'SurveyDB-01').replace(/\bBaul\b/gi, 'SurveyDB-01');

    for (const mod of modules) {
      const tipSignals = buildTipSignalsForEntry(router, mod);
      const tipsText = [
        mod.tipSummary,
        ...router.tips,
        ...mod.whatToCheck.map((w) => `${w.label} ${w.code || ''} ${w.detail}`),
        ...mod.quickFlow,
        ...mod.howToExtract,
        ...router.outputs.map((o) => `${o.outcome} ${o.codeName || ''} ${o.urlTemplate}`),
        ...router.tokens.map((t) => `${t.token} ${t.mapsTo} ${t.example}`),
      ]
        .filter(Boolean)
        .join(' · ');

      records.push({
        id: `${router.id}::${mod.id}`,
        router,
        module: mod,
        routerLabel,
        provider: router.provider,
        primaryParam: mod.primaryFieldKey,
        statusCodes: tipSignals.statusCodeHints,
        sampleTokens: tipSignals.sampleTokens,
        sampleTokenPrefixes: tipSignals.sampleTokenPrefixes,
        exampleUrlDomains: tipSignals.hostHints,
        extractParamKeys: tipSignals.paramHints,
        supportsUuid: tipSignals.supportsUuid,
        tipsText,
        tipsTextLower: tipsText.toLowerCase(),
        warnings: tipSignals.warnings,
        tipSignals,
      });
    }
  }

  return records;
}

export function classifyAndParseQuery(
  rawQuery: string,
  allKnownPrefixes: string[] = []
): ClassifiedQueryInput {
  const q = rawQuery.trim();
  const extracted: Record<string, string> = {};
  const queryParams: Record<string, string> = {};
  const detectedPatterns: string[] = [];
  let detectedUrl: string | null = null;
  let detectedHost: string | null = null;

  if (!q) {
    return {
      kind: 'empty',
      raw: '',
      detectedUrl: null,
      detectedHost: null,
      detectedUuid: null,
      queryParams,
      queryParamKeysLower: [],
      extracted,
      detectedPatterns,
      terms: [],
    };
  }

  // Detect explicit URL or domain/path?query syntax (e.g. wasserman.az1.qualtrics.com/jfe/form/...?rid=...)
  const fullUrlMatch = q.match(/https?:\/\/[^\s"'<>]+/i);
  const bareUrlMatch = !fullUrlMatch
    ? q.match(/\b(?:[a-z0-9-]+\.)+[a-z]{2,10}(?:\/[^\s"'<>]*)?(?:\?[^\s"'<>]*)?/i)
    : null;

  const urlCandidate = fullUrlMatch
    ? fullUrlMatch[0]
    : bareUrlMatch && (bareUrlMatch[0].includes('/') || bareUrlMatch[0].includes('?'))
    ? `https://${bareUrlMatch[0]}`
    : null;

  if (urlCandidate) {
    try {
      const parsed = new URL(urlCandidate);
      detectedUrl = parsed.toString();
      detectedHost = parsed.hostname.toLowerCase();
      parsed.searchParams.forEach((v, k) => {
        if (k) {
          queryParams[k] = v;
          if (v) extracted[k] = v;
        }
      });
    } catch {
      // ignore invalid partial URL
    }
  }

  const wsMatch = q.match(WISESAMPLE_4_10_3_8_REGEX);
  if (wsMatch) {
    detectedPatterns.push('WiseSample (4-10-3-8)');
    if (!extracted.rid) extracted.rid = wsMatch[0];
  }

  const uuidMatch = q.match(UUID_REGEX);
  const detectedUuid = uuidMatch ? uuidMatch[0] : null;
  if (detectedUuid) {
    detectedPatterns.push('UUID (8-4-4-4-12)');
    if (!extracted.uuid && !extracted.fingerprint && !extracted.rid && !extracted.psid) {
      extracted.uuid = detectedUuid;
    }
  }

  const isaMatch = q.match(ISA_TOKEN_REGEX);
  if (isaMatch) {
    detectedPatterns.push('ISA- Token');
    if (!extracted.isa) extracted.isa = isaMatch[1];
  }

  const svMatch = q.match(QUALTRICS_SV_REGEX);
  if (svMatch) {
    detectedPatterns.push('Qualtrics SV_ Study ID');
    if (!extracted.sv_id) extracted.sv_id = svMatch[0];
  }

  const dkr2Match = q.match(DKR2_DBL_STAR_REGEX);
  if (dkr2Match) {
    detectedPatterns.push('DKR2 ** Delimiter');
    if (!extracted.psid) extracted.psid = dkr2Match[1];
  }

  const hex64Match = q.match(HEX64_REGEX);
  if (hex64Match) {
    detectedPatterns.push('DKR 64-hex _s & _k');
    if (!extracted._s) extracted._s = hex64Match[0];
  }

  const kMatch = q.match(K_CODE_REGEX);
  if (kMatch) {
    detectedPatterns.push(`K-Module (${kMatch[0].toUpperCase()})`);
    if (!extracted._k) extracted._k = kMatch[0].toUpperCase();
  }

  // Tip-driven key=value / key:value scanning (skip URL scheme http:/https:)
  const kvRegex = /([a-zA-Z0-9_]+)\s*[:=]\s*([^\s&;*]+)/g;
  let m: RegExpExecArray | null;
  while ((m = kvRegex.exec(q)) !== null) {
    const k = m[1];
    const v = m[2];
    if (/^https?$/i.test(k) && v.startsWith('//')) continue;
    if (!extracted[k]) extracted[k] = v;
  }

  const queryLower = q.toLowerCase();
  const hasKnownPrefix = allKnownPrefixes.some((p) => queryLower.includes(p));
  const isStatusCodeQuery = /^(?:st|ris|status|rst|c)\s*=\s*[A-Za-z0-9/]+$/i.test(q);

  let kind: SearchInputKind = 'keyword';
  if (detectedUrl || detectedHost) {
    kind = 'url';
  } else if (
    !isStatusCodeQuery &&
    (Boolean(detectedUuid) ||
      Boolean(wsMatch) ||
      Boolean(isaMatch) ||
      Boolean(svMatch) ||
      Boolean(hex64Match) ||
      hasKnownPrefix ||
      (!/\s/.test(q) && /[_-]/.test(q) && /\d/.test(q) && q.length >= 8))
  ) {
    kind = 'token';
    if (!extracted.token) extracted.token = q;
  }

  const terms = queryLower.split(/\s+/).filter((t) => t.length >= 2);
  const queryParamKeysLower = Array.from(
    new Set([
      ...Object.keys(queryParams).map((k) => k.toLowerCase()),
      ...Object.keys(extracted).map((k) => k.toLowerCase()),
    ])
  );

  return {
    kind,
    raw: q,
    detectedUrl,
    detectedHost,
    detectedUuid,
    queryParams,
    queryParamKeysLower,
    extracted,
    detectedPatterns,
    terms,
  };
}

export function extractQuerySignalsWithTips(
  rawQuery: string,
  signals: BaulTipsSignals
): {
  extracted: Record<string, string>;
  detectedPatterns: string[];
  detectedHost: string | null;
} {
  const parsed = classifyAndParseQuery(rawQuery, signals.sampleTokenPrefixes);
  signals.paramHints.forEach((p) => {
    const foundKey = Object.keys(parsed.extracted).find(
      (ek) => ek.toLowerCase() === p.toLowerCase()
    );
    if (foundKey && !parsed.detectedPatterns.includes(`Param ${p}=`)) {
      parsed.detectedPatterns.push(`Param ${p}=`);
    }
  });
  return {
    extracted: parsed.extracted,
    detectedPatterns: parsed.detectedPatterns,
    detectedHost: parsed.detectedHost,
  };
}

export function runBaulTipsLookup(options: {
  routers: BaulRouterItem[];
  userDataSources: DataSourceDoc[];
  moduleStatusOverrides?: Record<string, 'operational' | 'maintenance'>;
  filters: BaulLookupFilters;
  currentRouterId?: string;
  pinnedRouterIds?: string[];
  isAdmin: boolean;
}): {
  findings: BaulLookupFinding[];
  aggregateSignals: BaulTipsSignals;
  classifiedInput: ClassifiedQueryInput;
} {
  const {
    routers,
    userDataSources,
    moduleStatusOverrides = {},
    filters,
    currentRouterId,
    pinnedRouterIds = [],
    isAdmin,
  } = options;

  const indexRecords = buildUnifiedModuleIndex({ routers, userDataSources, isAdmin });
  const allPrefixes = Array.from(
    new Set(indexRecords.flatMap((rec) => rec.sampleTokenPrefixes))
  );
  const classifiedInput = classifyAndParseQuery(filters.query, allPrefixes);
  const pinnedSet = new Set(pinnedRouterIds);

  const findings: BaulLookupFinding[] = [];
  const allParams = new Set<string>();
  const allHosts = new Set<string>();
  const allStatusCodes = new Set<string>();
  const allPatterns = new Set<string>();
  const allTips = new Set<string>();
  const allSampleTokens = new Set<string>();
  const allPrefixesSet = new Set<string>();
  const allWarnings = new Set<string>();
  let anySupportsUuid = false;

  const queryLower = classifiedInput.raw.toLowerCase();

  for (const rec of indexRecords) {
    const { router, module: mod } = rec;

    if (filters.scope === 'current_router' && currentRouterId && router.id !== currentRouterId) {
      continue;
    }
    if (filters.scope === 'pinned' && !pinnedSet.has(router.id)) {
      continue;
    }
    if (filters.provider !== 'ALL' && router.provider !== filters.provider) {
      continue;
    }

    const effectiveStatus: 'operational' | 'maintenance' =
      moduleStatusOverrides[mod.id] || mod.status || 'operational';

    if (filters.status === 'operational' && effectiveStatus !== 'operational') continue;
    if (filters.status === 'maintenance' && effectiveStatus !== 'maintenance') continue;
    if (filters.status === 'custom' && !mod.isCustom) continue;

    if (filters.mode !== 'ALL') {
      const modNameLower = mod.name.toLowerCase();
      const modeMatches =
        (filters.mode === 'Generator' && mod.group === 'generators') ||
        (filters.mode === 'Hostname' && modNameLower.includes('hostname')) ||
        (filters.mode === 'Basic' && modNameLower.includes('basic')) ||
        (filters.mode === 'High' && modNameLower.includes('high')) ||
        (filters.mode === 'Sname' && modNameLower.includes('sname'));
      if (!modeMatches) continue;
    }

    const baulModuleUrl =
      router.baulModuleUrl ||
      `https://www.baul.app/sis2/${(router.routerCode || 'cint').toLowerCase()}/modulo.php`;

    let score = 10;
    const matchReasons: string[] = [];
    const appliedTips: string[] = [];
    const extractedForRecord: Record<string, string> = { ...classifiedInput.extracted };

    if (router.id === currentRouterId) {
      score += 12;
      matchReasons.push('Active Router Context');
    }
    if (pinnedSet.has(router.id)) score += 5;
    if (mod.isCustom) score += 4;

    if (classifiedInput.kind !== 'empty') {
      let matched = false;
      const basicHaystack = `${rec.routerLabel} ${router.routerCode || ''} ${router.name} ${router.provider} ${router.category} ${mod.name} ${rec.primaryParam} ${router.baseUrl} ${baulModuleUrl}`.toLowerCase();

      // Always check direct router/module name/provider terms
      for (const term of classifiedInput.terms) {
        if (basicHaystack.includes(term)) {
          score += 24;
          matched = true;
          if (!matchReasons.includes(`Matched "${term}"`)) {
            matchReasons.push(`Matched "${term}"`);
          }
        }
      }

      if (filters.useBaulTips) {
        // MODE A: Full / Partial URL Classification & Weighted Matching
        if (classifiedInput.kind === 'url') {
          // 1. Domain match (+50)
          if (
            classifiedInput.detectedHost &&
            rec.exampleUrlDomains.some(
              (d) =>
                classifiedInput.detectedHost === d ||
                classifiedInput.detectedHost!.endsWith(`.${d}`) ||
                d.endsWith(`.${classifiedInput.detectedHost}`) ||
                classifiedInput.detectedHost!.includes(d)
            )
          ) {
            score += 50;
            matched = true;
            matchReasons.push(`Domain ${classifiedInput.detectedHost} (+50)`);
            appliedTips.push(`Example URL domain matched: ${classifiedInput.detectedHost}`);
          }

          // 2. Query param keys matching extractParamKeys (+35 per key)
          const extractKeysLower = rec.extractParamKeys.map((k) => k.toLowerCase());
          const matchedQueryKeys = Object.keys(classifiedInput.queryParams).filter((qk) =>
            extractKeysLower.includes(qk.toLowerCase())
          );
          if (matchedQueryKeys.length > 0) {
            // Extra bonus when primaryParam specifically appears in query params
            const hasPrimary = matchedQueryKeys.some(
              (k) => k.toLowerCase() === rec.primaryParam.toLowerCase()
            );
            score += 35 * matchedQueryKeys.length + (hasPrimary ? 15 : 0);
            matched = true;
            matchReasons.push(
              `Query key ${matchedQueryKeys.map((k) => `?${k}=`).slice(0, 3).join(', ')} (+${
                35 * matchedQueryKeys.length
              })`
            );
            appliedTips.push(
              `Parameter binding rule from How to extract: ${matchedQueryKeys.join(', ')}`
            );
          }

          // 3. Sample token prefix match inside URL or param values (+40)
          const urlValuesJoined = `${classifiedInput.raw} ${Object.values(
            classifiedInput.extracted
          ).join(' ')}`.toLowerCase();
          const matchedPrefix = rec.sampleTokenPrefixes.find((pref) =>
            urlValuesJoined.includes(pref)
          );
          if (matchedPrefix) {
            score += 40;
            matched = true;
            matchReasons.push(`Token prefix ${matchedPrefix}* (+40)`);
            appliedTips.push(`Matched sample token prefix "${matchedPrefix}" from router tips.`);
          }

          // 4. UUID extraction inside URL (+25)
          if (classifiedInput.detectedUuid && rec.supportsUuid) {
            score += 25;
            matched = true;
            if (!extractedForRecord[rec.primaryParam]) {
              extractedForRecord[rec.primaryParam] = classifiedInput.detectedUuid;
            }
            matchReasons.push('UUID 8-4-4-4-12 rule (+25)');
            appliedTips.push('Extracted 8-4-4-4-12 UUID per How to extract guide.');
          }

          // 5. Fallback host/term match inside full tips text
          for (const term of classifiedInput.terms) {
            if (term.length >= 3 && rec.tipsTextLower.includes(term)) {
              score += 12;
              matched = true;
            }
          }
        }

        // MODE B: Raw Token / UUID Classification & Weighted Matching
        else if (classifiedInput.kind === 'token') {
          // 1. Sample token prefix match first (+45)
          const matchedPrefix = rec.sampleTokenPrefixes.find((pref) =>
            queryLower.includes(pref)
          );
          if (matchedPrefix) {
            score += 45;
            matched = true;
            extractedForRecord[rec.primaryParam] = classifiedInput.raw;
            matchReasons.push(`Token prefix ${matchedPrefix}* (+45)`);
            appliedTips.push(`Matched module sample token prefix "${matchedPrefix}".`);
          }

          // 2. UUID support ranking (+30)
          if (classifiedInput.detectedUuid && rec.supportsUuid) {
            score += 30;
            matched = true;
            if (!extractedForRecord[rec.primaryParam]) {
              extractedForRecord[rec.primaryParam] = classifiedInput.detectedUuid;
            }
            matchReasons.push('UUID 8-4-4-4-12 supported (+30)');
            appliedTips.push('Auto-binds 8-4-4-4-12 UUID into primary token field.');
          }

          // 3. Regex / Structural patterns (4-10-3-8, ISA-, SV_, K-code, 64-hex) (+35)
          const overlappingPatterns = classifiedInput.detectedPatterns.filter((dp) =>
            rec.tipSignals.patternHints.some(
              (tp) => dp.toLowerCase().includes(tp.split(' ')[0].toLowerCase()) || tp === dp
            )
          );
          if (overlappingPatterns.length > 0) {
            score += 35 * overlappingPatterns.length;
            matched = true;
            overlappingPatterns.forEach((p) => {
              matchReasons.push(`Tip Pattern: ${p} (+35)`);
              appliedTips.push(`Applied baul.app regex rule: ${p}`);
            });
          }

          // 4. Key=value param match if token entered with key=
          const kvMatched = rec.extractParamKeys.filter((pk) =>
            classifiedInput.queryParamKeysLower.includes(pk.toLowerCase())
          );
          if (kvMatched.length > 0) {
            score += 25 * kvMatched.length;
            matched = true;
            matchReasons.push(`Param key ${kvMatched.join(', ')} (+25)`);
          }
        }

        // MODE C: Keyword / Status Code Query Classification
        else if (classifiedInput.kind === 'keyword') {
          // Exact match on router, module, primaryParam, or statusCodes (+45)
          const isExactCore =
            rec.routerLabel.toLowerCase() === queryLower ||
            mod.name.toLowerCase() === queryLower ||
            rec.primaryParam.toLowerCase() === queryLower ||
            rec.statusCodes.some((sc) => sc.toLowerCase() === queryLower);

          if (isExactCore) {
            score += 45;
            matched = true;
            matchReasons.push(`Exact core/code match "${classifiedInput.raw}" (+45)`);
          }

          // Partial match against statusCodes or primaryParam (+28)
          const hitStatus = rec.statusCodes.filter(
            (sc) =>
              sc.toLowerCase().includes(queryLower) ||
              classifiedInput.terms.some((t) => sc.toLowerCase().includes(t))
          );
          if (hitStatus.length > 0) {
            score += 28;
            matched = true;
            matchReasons.push(`Status Code ${hitStatus.slice(0, 2).join(', ')} (+28)`);
            appliedTips.push(`Return code mapping: ${hitStatus.join(', ')}`);
          }

          // Full-text search across tipsText (WHAT TO CHECK, QUICK FLOW, How to extract, LOI/casing warnings) (+18)
          for (const term of classifiedInput.terms) {
            if (rec.tipsTextLower.includes(term)) {
              score += 18;
              matched = true;
              const hitTip =
                rec.tipSignals.summaryTips.find((t) => t.toLowerCase().includes(term)) ||
                rec.warnings.find((w) => w.toLowerCase().includes(term)) ||
                mod.whatToCheck.find((w) =>
                  `${w.label} ${w.code || ''} ${w.detail}`.toLowerCase().includes(term)
                )?.detail;
              if (hitTip && !appliedTips.includes(hitTip)) {
                appliedTips.push(hitTip);
              }
              if (!matchReasons.includes(`Tips match "${term}" (+18)`)) {
                matchReasons.push(`Tips match "${term}" (+18)`);
              }
            }
          }
        }
      }

      if (!matched) continue;
    } else if (filters.useBaulTips) {
      rec.tipSignals.summaryTips.slice(0, 2).forEach((t) => appliedTips.push(t));
    }

    if (appliedTips.length === 0 && filters.useBaulTips) {
      rec.tipSignals.summaryTips.slice(0, 2).forEach((t) => appliedTips.push(t));
    }

    // Build clean token preview prioritizing extracted primaryParam or UUID/RID/PSID
    const previewVal =
      extractedForRecord[rec.primaryParam] ||
      extractedForRecord.psid ||
      extractedForRecord.rid ||
      extractedForRecord.transaction_id ||
      extractedForRecord.uuid ||
      extractedForRecord.token ||
      classifiedInput.detectedUuid ||
      null;
    const tokenPreview = previewVal ? `${rec.primaryParam}=${previewVal}` : null;

    rec.tipSignals.paramHints.forEach((p) => allParams.add(p));
    rec.tipSignals.hostHints.forEach((h) => allHosts.add(h));
    rec.tipSignals.statusCodeHints.forEach((c) => allStatusCodes.add(c));
    rec.tipSignals.patternHints.forEach((pat) => allPatterns.add(pat));
    rec.sampleTokens.forEach((st) => allSampleTokens.add(st));
    rec.sampleTokenPrefixes.forEach((sp) => allPrefixesSet.add(sp));
    if (rec.supportsUuid) anySupportsUuid = true;
    rec.warnings.forEach((w) => allWarnings.add(w));
    appliedTips.slice(0, 3).forEach((t) => allTips.add(t));

    findings.push({
      id: rec.id,
      router,
      module: mod,
      routerLabel: rec.routerLabel,
      provider: rec.provider,
      baulModuleUrl,
      relativeModulePath: router.relativeModulePath || '../cint/modulo.php',
      status: effectiveStatus,
      isCustom: Boolean(mod.isCustom),
      score,
      inputKind: classifiedInput.kind,
      matchReasons: matchReasons.slice(0, 5),
      appliedTips: appliedTips.slice(0, 3),
      warnings: filters.useBaulTips ? rec.warnings : [],
      extractedHints: extractedForRecord,
      tokenPreview,
      tipSignals: rec.tipSignals,
    });
  }

  findings.sort((a, b) => b.score - a.score);

  return {
    findings,
    classifiedInput,
    aggregateSignals: {
      paramHints: Array.from(allParams).slice(0, 24),
      hostHints: Array.from(allHosts).slice(0, 20),
      statusCodeHints: Array.from(allStatusCodes).slice(0, 16),
      patternHints: Array.from(allPatterns).slice(0, 12),
      summaryTips: Array.from(allTips).slice(0, 8),
      sampleTokens: Array.from(allSampleTokens).slice(0, 12),
      sampleTokenPrefixes: Array.from(allPrefixesSet).slice(0, 12),
      supportsUuid: anySupportsUuid,
      warnings: Array.from(allWarnings).slice(0, 6),
    },
  };
}
