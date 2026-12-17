import type { FaulCryptoAlgorithm, FaulSubModuleSpec } from '../data/faulModulesData';
import type { BaulRouterItem } from '../types/jumper';
import type { DataSourceDoc, DataSourceStatus, ProviderType } from '../types/survey';

export interface CustomFaulModuleMeta {
  kind: 'custom_jumper' | 'module_override';
  routerId: string;
  moduleName: string;
  group: 'core' | 'generators';
  status: 'operational' | 'maintenance';
  primaryFieldKey: string;
  regexPattern?: string;
  cryptoAlgorithm?: FaulCryptoAlgorithm;
  signatureFieldKey?: string;
  sourceDoc: DataSourceDoc;
}

export function isCustomFaulDataSource(ds: DataSourceDoc): boolean {
  const kind = ds.defaultParams?.__faul_kind;
  return kind === 'custom_jumper' || kind === 'module_override';
}

export function fromDataSourceToCustomModuleMeta(
  ds: DataSourceDoc
): CustomFaulModuleMeta | null {
  const dp = ds.defaultParams || {};
  const kind = dp.__faul_kind;
  if (kind !== 'custom_jumper' && kind !== 'module_override') return null;

  const routerId = (dp.__faul_router || '').trim() || 'baul_cint';
  const moduleName = (dp.__faul_mod || ds.name || 'Custom Jumper').trim();
  const group: 'core' | 'generators' = dp.__faul_group === 'core' ? 'core' : 'generators';
  const status: 'operational' | 'maintenance' =
    dp.__faul_status === 'maintenance' || ds.status === 'paused' || ds.status === 'maintenance'
      ? 'maintenance'
      : 'operational';
  const primaryFieldKey = (dp.__faul_pk || ds.trackedParams?.[0] || 'psid').trim();
  const regexPattern = dp.__faul_regex?.trim() || undefined;
  const cryptoRaw = dp.__faul_crypto?.trim();
  const cryptoAlgorithm: FaulCryptoAlgorithm | undefined =
    cryptoRaw === 'md5' ||
    cryptoRaw === 'sha1' ||
    cryptoRaw === 'sha256' ||
    cryptoRaw === 'hmac-sha256'
      ? cryptoRaw
      : undefined;
  const signatureFieldKey = dp.__faul_sigkey?.trim() || undefined;

  return {
    kind,
    routerId,
    moduleName,
    group,
    status,
    primaryFieldKey,
    regexPattern,
    cryptoAlgorithm,
    signatureFieldKey,
    sourceDoc: ds,
  };
}

function substituteCustomTemplate(
  template: string,
  values: Record<string, string>,
  primaryKey: string,
  extraParams?: Record<string, string>
): string {
  const fallbackTok =
    values[primaryKey] ||
    values.fingerprint ||
    values.psid ||
    values.rid ||
    values.id ||
    values.transaction_id ||
    values.risn ||
    `{${primaryKey}}`;

  let out = template
    .replace(/\{primary\}/gi, encodeURIComponent(fallbackTok))
    .replace(/\{psid\}/gi, encodeURIComponent(values.psid || fallbackTok))
    .replace(/\{id\}/gi, encodeURIComponent(values.id || fallbackTok))
    .replace(/\{rid\}/gi, encodeURIComponent(values.rid || fallbackTok))
    .replace(/\{fingerprint\}/gi, encodeURIComponent(values.fingerprint || fallbackTok))
    .replace(/\{pid\}/gi, encodeURIComponent(values.pid || 'STUDY-001'))
    .replace(/\{hash\}/gi, encodeURIComponent(values.hash || 'sig_token'))
    .replace(/\{k2\}/gi, encodeURIComponent(values.k2 || 'k2_sig'))
    .replace(/\{sig\}/gi, encodeURIComponent(values.sig || 'sig_v2'));

  if (extraParams) {
    Object.entries(extraParams).forEach(([k, v]) => {
      if (!k.trim() || !v.trim()) return;
      const sep = out.includes('?') ? '&' : '?';
      out += `${sep}${encodeURIComponent(k.trim())}=${encodeURIComponent(v.trim())}`;
    });
  }
  return out;
}

export function buildCustomModuleSpec(
  meta: CustomFaulModuleMeta,
  router: BaulRouterItem
): FaulSubModuleSpec {
  const { sourceDoc, primaryFieldKey, regexPattern, status, moduleName, group } = meta;
  const baseComplete =
    sourceDoc.redirectCompleteUrl ||
    router.outputs[0]?.urlTemplate ||
    `${sourceDoc.baseUrl || router.baseUrl}?status=complete&${primaryFieldKey}={${primaryFieldKey}}`;
  const baseTerminate =
    sourceDoc.redirectTerminateUrl ||
    router.outputs[1]?.urlTemplate ||
    `${sourceDoc.baseUrl || router.baseUrl}?status=terminate&${primaryFieldKey}={${primaryFieldKey}}`;
  const baseQuotafull =
    sourceDoc.redirectQuotafullUrl ||
    router.outputs[2]?.urlTemplate ||
    `${sourceDoc.baseUrl || router.baseUrl}?status=quotafull&${primaryFieldKey}={${primaryFieldKey}}`;
  const baseSecurity =
    sourceDoc.callbackUrl ||
    `${sourceDoc.baseUrl || router.baseUrl}?status=security&${primaryFieldKey}={${primaryFieldKey}}`;

  const exampleToken =
    primaryFieldKey === 'fingerprint'
      ? 'dbX7aX7a-8946-4237-b2a7-147941b6309b'
      : 'cust_tok_9421';

  const tracked = (sourceDoc.trackedParams || []).filter(Boolean);
  const fields = [
    {
      key: primaryFieldKey,
      label: `${primaryFieldKey.toUpperCase()} (Primary Token)`,
      placeholder: exampleToken,
      required: true,
    },
    ...tracked
      .filter((p) => p !== primaryFieldKey)
      .slice(0, 4)
      .map((p) => ({
        key: p,
        label: p.toUpperCase(),
        placeholder: sourceDoc.defaultParams?.[p] || `{${p}}`,
        required: false,
      })),
  ];

  return {
    id: `custom_${sourceDoc.id}`,
    name: moduleName,
    group,
    status,
    isCustom: true,
    sourceDocId: sourceDoc.id,
    regexPattern,
    regexHint: regexPattern ? `Custom regex: ${regexPattern}` : undefined,
    searchPlaceholder: `Paste ${moduleName} URL or ${primaryFieldKey.toUpperCase()}...`,
    primaryTokenLabel: primaryFieldKey.toUpperCase(),
    primaryFieldKey,
    exampleTokenValue: exampleToken,
    exampleUrl: `${sourceDoc.baseUrl || router.baseUrl}?${primaryFieldKey}=${exampleToken}`,
    tipSummary:
      sourceDoc.notes ||
      `Custom jumper module for ${router.shortLabel || router.routerCode || router.provider}.`,
    cryptoAlgorithm: meta.cryptoAlgorithm,
    signatureFieldKey: meta.signatureFieldKey,
    whatToCheck: [
      {
        label: primaryFieldKey.toUpperCase(),
        code: exampleToken,
        detail: regexPattern ? `Matches custom regex: ${regexPattern}` : 'Extracted automatically from pasted URL',
      },
      {
        label: 'Status',
        code: status.toUpperCase(),
        detail:
          status === 'maintenance'
            ? 'Flagged for maintenance verification — still editable and testable.'
            : 'Operational custom module synced across admin accounts.',
      },
    ],
    quickFlow: [
      `Paste your study URL or ${primaryFieldKey} token into Search Jumper.`,
      'Verify extracted parameters or tweak exit URL templates.',
      'Copy exit callback or trigger Test Dispatch.',
    ],
    howToExtract: [
      `Reads ?${primaryFieldKey}=, UUID patterns${regexPattern ? `, and /${regexPattern}/i` : ''}.`,
    ],
    fields,
    buildExitUrls: (vals, _router, extra) => ({
      complete: substituteCustomTemplate(baseComplete, vals, primaryFieldKey, extra),
      terminate: substituteCustomTemplate(baseTerminate, vals, primaryFieldKey, extra),
      quotafull: substituteCustomTemplate(baseQuotafull, vals, primaryFieldKey, extra),
      security: substituteCustomTemplate(baseSecurity, vals, primaryFieldKey, extra),
    }),
  };
}

export function extractCustomFaulModules(
  dataSources: DataSourceDoc[]
): Map<string, CustomFaulModuleMeta[]> {
  const map = new Map<string, CustomFaulModuleMeta[]>();
  dataSources.forEach((ds) => {
    const meta = fromDataSourceToCustomModuleMeta(ds);
    if (!meta) return;
    const list = map.get(meta.routerId) || [];
    list.push(meta);
    map.set(meta.routerId, list);
  });
  return map;
}

export interface CustomJumperFormInput {
  id?: string;
  ownerId?: string;
  routerId: string;
  routerLabel: string;
  providerType: ProviderType;
  moduleName: string;
  group: 'core' | 'generators';
  status: 'operational' | 'maintenance';
  primaryFieldKey: string;
  trackedParams: string[];
  regexPattern?: string;
  cryptoAlgorithm?: FaulCryptoAlgorithm;
  signatureFieldKey?: string;
  baseUrl: string;
  redirectCompleteUrl: string;
  redirectTerminateUrl: string;
  redirectQuotafullUrl: string;
  callbackUrl: string;
  notes?: string;
}

export function toDataSourceInputFromFaulModule(input: CustomJumperFormInput): {
  id?: string;
  ownerId?: string;
  name: string;
  providerType: ProviderType;
  baseUrl: string;
  trackedParams: string[];
  defaultParams: Record<string, string>;
  redirectCompleteUrl: string;
  redirectTerminateUrl: string;
  redirectQuotafullUrl: string;
  callbackUrl: string;
  status: DataSourceStatus;
  notes: string;
} {
  const pk = input.primaryFieldKey.trim() || 'psid';
  const tracked = Array.from(
    new Set([pk, ...input.trackedParams.map((p) => p.trim()).filter(Boolean)])
  ).slice(0, 15);

  const defaultParams: Record<string, string> = {
    __faul_kind: 'custom_jumper',
    __faul_router: input.routerId.slice(0, 100),
    __faul_mod: input.moduleName.trim().slice(0, 100),
    __faul_group: input.group,
    __faul_status: input.status,
    __faul_pk: pk.slice(0, 40),
  };
  if (input.regexPattern?.trim()) {
    defaultParams.__faul_regex = input.regexPattern.trim().slice(0, 120);
  }
  if (input.cryptoAlgorithm) {
    defaultParams.__faul_crypto = input.cryptoAlgorithm;
  }
  if (input.signatureFieldKey?.trim()) {
    defaultParams.__faul_sigkey = input.signatureFieldKey.trim().slice(0, 40);
  }

  return {
    id: input.id,
    ownerId: input.ownerId,
    name: `${input.routerLabel} · ${input.moduleName.trim()}`.slice(0, 100),
    providerType: input.providerType,
    baseUrl: input.baseUrl.trim().slice(0, 500),
    trackedParams: tracked,
    defaultParams,
    redirectCompleteUrl: input.redirectCompleteUrl.trim().slice(0, 500),
    redirectTerminateUrl: input.redirectTerminateUrl.trim().slice(0, 500),
    redirectQuotafullUrl: input.redirectQuotafullUrl.trim().slice(0, 500),
    callbackUrl: input.callbackUrl.trim().slice(0, 500),
    status: input.status === 'maintenance' ? 'maintenance' : 'active',
    notes: (input.notes || `Custom FAUL.APP Jumper (${input.moduleName.trim()})`).trim().slice(0, 500),
  };
}
