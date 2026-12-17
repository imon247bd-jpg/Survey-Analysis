import { BAUL_ROUTER_MODULES } from '../data/baulRoutersData';
import { getModulesForRouter } from '../data/faulModulesData';
import type { BaulRouterItem } from '../types/jumper';
import type {
  DataSourceDoc,
  DataSourceStatus,
  ProviderType,
  SurveyDoc,
  SurveyQuestion,
  SurveyStatus,
  WebhookConfig,
} from '../types/survey';
import { triggerCsvDownload } from './urlRouter';

export interface ExportedRouterCatalogEntry {
  id: string;
  routerCode: string;
  shortLabel: string;
  provider: string;
  category: string;
  status: string;
  baseUrl: string;
  modules: {
    id: string;
    name: string;
    group: 'core' | 'generators';
    status: 'operational' | 'maintenance';
    primaryFieldKey: string;
    regexPattern?: string;
  }[];
}

export interface WorkspaceConfigBundle {
  schemaVersion: '1.0';
  exportedAt: string;
  workspaceName: string;
  exportedBy: string;
  routerCatalog: ExportedRouterCatalogEntry[];
  dataSources: DataSourceDoc[];
  surveys: SurveyDoc[];
  webhooks: {
    id: string;
    name: string;
    url: string;
    event: 'survey.completed' | 'response.received';
    active: boolean;
    rateLimitMaxPerMinute?: number;
    burstLimit?: number;
    dailyQuotaLimit?: number;
  }[];
}

export type CsvExportTableType = 'router_catalog' | 'data_sources' | 'surveys' | 'webhooks';

function csvEscape(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildWorkspaceConfigBundle(params: {
  exportedBy: string;
  dataSources: DataSourceDoc[];
  surveys: SurveyDoc[];
  webhooks: WebhookConfig[];
  selectedRouterIds?: string[];
  selectedDataSourceIds?: string[];
  selectedSurveyIds?: string[];
  routers?: BaulRouterItem[];
}): WorkspaceConfigBundle {
  const routerList = (params.routers || BAUL_ROUTER_MODULES).filter(
    (r) => !params.selectedRouterIds || params.selectedRouterIds.includes(r.id)
  );
  const dsList = params.selectedDataSourceIds
    ? params.dataSources.filter((d) => params.selectedDataSourceIds!.includes(d.id))
    : params.dataSources;
  const svList = params.selectedSurveyIds
    ? params.surveys.filter((s) => params.selectedSurveyIds!.includes(s.id))
    : params.surveys;

  const routerCatalog: ExportedRouterCatalogEntry[] = routerList.map((r) => {
    const subs = getModulesForRouter(r);
    return {
      id: r.id,
      routerCode: r.routerCode || r.id,
      shortLabel: r.shortLabel || r.name,
      provider: r.provider,
      category: r.category,
      status: r.status,
      baseUrl: r.baseUrl,
      modules: subs.map((m) => ({
        id: m.id,
        name: m.name,
        group: m.group,
        status: m.status || 'operational',
        primaryFieldKey: m.primaryFieldKey,
        ...(m.regexPattern ? { regexPattern: m.regexPattern } : {}),
      })),
    };
  });

  return {
    schemaVersion: '1.0',
    exportedAt: new Date().toISOString(),
    workspaceName: 'FAUL.APP — SurveySource Studio',
    exportedBy: params.exportedBy,
    routerCatalog,
    dataSources: dsList,
    surveys: svList,
    webhooks: params.webhooks.map((w) => ({
      id: w.id,
      name: w.name,
      url: w.url,
      event: w.event,
      active: w.active,
      rateLimitMaxPerMinute: w.rateLimitMaxPerMinute,
      burstLimit: w.burstLimit,
      dailyQuotaLimit: w.dailyQuotaLimit,
    })),
  };
}

export function downloadJsonBundle(bundle: WorkspaceConfigBundle, filename?: string): void {
  const name =
    filename || `faul_studio_config_${new Date().toISOString().slice(0, 10)}.json`;
  const json = JSON.stringify(bundle, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportCatalogToCsvTables(params: {
  table: CsvExportTableType;
  dataSources: DataSourceDoc[];
  surveys: SurveyDoc[];
  webhooks: WebhookConfig[];
  selectedRouterIds?: string[];
  selectedDataSourceIds?: string[];
  selectedSurveyIds?: string[];
}): void {
  const dateTag = new Date().toISOString().slice(0, 10);

  if (params.table === 'router_catalog') {
    const headers = [
      'Router ID',
      'Router Code',
      'Label',
      'Provider',
      'Category',
      'Sub-Module ID',
      'Sub-Module Name',
      'Group',
      'Status',
      'Primary Field Key',
      'Regex Pattern',
      'Base URL',
    ];
    const routers = BAUL_ROUTER_MODULES.filter(
      (r) => !params.selectedRouterIds || params.selectedRouterIds.includes(r.id)
    );
    const rows: string[] = [];
    routers.forEach((r) => {
      getModulesForRouter(r).forEach((m) => {
        rows.push(
          [
            r.id,
            r.routerCode || '',
            r.shortLabel || r.name,
            r.provider,
            r.category,
            m.id,
            m.name,
            m.group,
            m.status || 'operational',
            m.primaryFieldKey,
            m.regexPattern || '',
            r.baseUrl,
          ]
            .map(csvEscape)
            .join(',')
        );
      });
    });
    triggerCsvDownload(
      `faul_router_catalog_${dateTag}.csv`,
      `\uFEFF${[headers.map(csvEscape).join(','), ...rows].join('\r\n')}`
    );
    return;
  }

  if (params.table === 'data_sources') {
    const headers = [
      'ID',
      'Name',
      'Provider Type',
      'Status',
      'FAUL Kind',
      'Router ID',
      'Module Name',
      'Base URL',
      'Tracked Params',
      'Complete Redirect',
      'Terminate Redirect',
      'Quotafull Redirect',
      'Notes',
    ];
    const sources = params.selectedDataSourceIds
      ? params.dataSources.filter((d) => params.selectedDataSourceIds!.includes(d.id))
      : params.dataSources;
    const rows = sources.map((d) =>
      [
        d.id,
        d.name,
        d.providerType,
        d.status,
        d.defaultParams?.__faul_kind || 'standard',
        d.defaultParams?.__faul_router || '',
        d.defaultParams?.__faul_mod || '',
        d.baseUrl,
        (d.trackedParams || []).join('; '),
        d.redirectCompleteUrl,
        d.redirectTerminateUrl,
        d.redirectQuotafullUrl,
        d.notes,
      ]
        .map(csvEscape)
        .join(',')
    );
    triggerCsvDownload(
      `faul_data_sources_${dateTag}.csv`,
      `\uFEFF${[headers.map(csvEscape).join(','), ...rows].join('\r\n')}`
    );
    return;
  }

  if (params.table === 'surveys') {
    const headers = [
      'ID',
      'Title',
      'Status',
      'Default Source ID',
      'Questions Count',
      'Responses Count',
      'External URL',
      'Redirect URL',
      'Description',
    ];
    const surveys = params.selectedSurveyIds
      ? params.surveys.filter((s) => params.selectedSurveyIds!.includes(s.id))
      : params.surveys;
    const rows = surveys.map((s) =>
      [
        s.id,
        s.title,
        s.status,
        s.defaultSourceId,
        (s.questions || []).length,
        s.responseCount ?? 0,
        s.externalUrl || '',
        s.redirectUrl,
        s.description,
      ]
        .map(csvEscape)
        .join(',')
    );
    triggerCsvDownload(
      `faul_surveys_${dateTag}.csv`,
      `\uFEFF${[headers.map(csvEscape).join(','), ...rows].join('\r\n')}`
    );
    return;
  }

  const headers = [
    'ID',
    'Name',
    'Event',
    'Active',
    'URL',
    'Rate Limit / Min',
    'Burst Limit',
    'Daily Quota',
  ];
  const rows = params.webhooks.map((w) =>
    [
      w.id,
      w.name,
      w.event,
      w.active ? 'active' : 'paused',
      w.url,
      w.rateLimitMaxPerMinute ?? 30,
      w.burstLimit ?? 10,
      w.dailyQuotaLimit ?? 500,
    ]
      .map(csvEscape)
      .join(',')
  );
  triggerCsvDownload(
    `faul_webhooks_${dateTag}.csv`,
    `\uFEFF${[headers.map(csvEscape).join(','), ...rows].join('\r\n')}`
  );
}

const VALID_PROVIDERS = new Set<ProviderType>([
  'Cint',
  'Samplicio',
  'Spectrum',
  'Qualtrics',
  'Dynata',
  'Custom',
]);
const VALID_DS_STATUS = new Set<DataSourceStatus>(['active', 'paused', 'maintenance']);
const VALID_SURVEY_STATUS = new Set<SurveyStatus>(['draft', 'published', 'archived']);

export interface ParsedConfigImport {
  dataSources: Array<{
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
  }>;
  surveys: Array<{
    title: string;
    description: string;
    status: SurveyStatus;
    defaultSourceId: string;
    completionMessage: string;
    redirectUrl: string;
    externalUrl?: string;
    questions: SurveyQuestion[];
  }>;
  warnings: string[];
}

export function parseAndValidateConfigBundle(rawJson: string): ParsedConfigImport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Invalid JSON file. Please upload a valid SurveySource Studio JSON bundle.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('JSON root must be a configuration bundle object.');
  }

  const obj = parsed as Record<string, unknown>;
  const rawSources = Array.isArray(obj.dataSources) ? obj.dataSources : [];
  const rawSurveys = Array.isArray(obj.surveys) ? obj.surveys : [];

  if (rawSources.length === 0 && rawSurveys.length === 0) {
    throw new Error('Bundle contains neither dataSources nor surveys to restore.');
  }

  const warnings: string[] = [];
  const dataSources: ParsedConfigImport['dataSources'] = [];

  rawSources.slice(0, 150).forEach((item, idx) => {
    if (!item || typeof item !== 'object') {
      warnings.push(`Skipped invalid data source at index ${idx}.`);
      return;
    }
    const r = item as Record<string, unknown>;
    const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 100) : '';
    if (!name) {
      warnings.push(`Skipped unnamed data source at index ${idx}.`);
      return;
    }
    const provRaw = typeof r.providerType === 'string' ? (r.providerType as ProviderType) : 'Custom';
    const providerType: ProviderType = VALID_PROVIDERS.has(provRaw) ? provRaw : 'Custom';
    const stRaw = typeof r.status === 'string' ? (r.status as DataSourceStatus) : 'active';
    const status: DataSourceStatus = VALID_DS_STATUS.has(stRaw) ? stRaw : 'active';
    const trackedParams = Array.isArray(r.trackedParams)
      ? r.trackedParams.filter((p): p is string => typeof p === 'string').slice(0, 15)
      : ['psid'];
    const defaultParams: Record<string, string> = {};
    if (r.defaultParams && typeof r.defaultParams === 'object' && !Array.isArray(r.defaultParams)) {
      Object.entries(r.defaultParams as Record<string, unknown>)
        .slice(0, 15)
        .forEach(([k, v]) => {
          if (typeof v === 'string') {
            defaultParams[k.slice(0, 40)] = v.slice(0, 120);
          }
        });
    }

    dataSources.push({
      name,
      providerType,
      baseUrl: typeof r.baseUrl === 'string' ? r.baseUrl.slice(0, 500) : '',
      trackedParams,
      defaultParams,
      redirectCompleteUrl:
        typeof r.redirectCompleteUrl === 'string' ? r.redirectCompleteUrl.slice(0, 500) : '',
      redirectTerminateUrl:
        typeof r.redirectTerminateUrl === 'string' ? r.redirectTerminateUrl.slice(0, 500) : '',
      redirectQuotafullUrl:
        typeof r.redirectQuotafullUrl === 'string' ? r.redirectQuotafullUrl.slice(0, 500) : '',
      callbackUrl: typeof r.callbackUrl === 'string' ? r.callbackUrl.slice(0, 500) : '',
      status,
      notes: typeof r.notes === 'string' ? r.notes.slice(0, 500) : 'Restored from JSON config bundle',
    });
  });

  const surveys: ParsedConfigImport['surveys'] = [];
  rawSurveys.slice(0, 100).forEach((item, idx) => {
    if (!item || typeof item !== 'object') {
      warnings.push(`Skipped invalid survey at index ${idx}.`);
      return;
    }
    const r = item as Record<string, unknown>;
    const title = typeof r.title === 'string' && r.title.trim() ? r.title.trim().slice(0, 160) : '';
    if (!title) {
      warnings.push(`Skipped untitled survey at index ${idx}.`);
      return;
    }
    const stRaw = typeof r.status === 'string' ? (r.status as SurveyStatus) : 'draft';
    const status: SurveyStatus = VALID_SURVEY_STATUS.has(stRaw) ? stRaw : 'draft';
    const questions = Array.isArray(r.questions)
      ? (r.questions as SurveyQuestion[]).slice(0, 50)
      : [];

    surveys.push({
      title,
      description: typeof r.description === 'string' ? r.description.slice(0, 1000) : '',
      status,
      defaultSourceId: typeof r.defaultSourceId === 'string' ? r.defaultSourceId.slice(0, 128) : '',
      completionMessage:
        typeof r.completionMessage === 'string' && r.completionMessage.trim()
          ? r.completionMessage.slice(0, 400)
          : 'Thank you for completing this survey.',
      redirectUrl: typeof r.redirectUrl === 'string' ? r.redirectUrl.slice(0, 500) : '',
      externalUrl: typeof r.externalUrl === 'string' ? r.externalUrl.slice(0, 500) : '',
      questions,
    });
  });

  return { dataSources, surveys, warnings };
}
