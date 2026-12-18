export type QuestionType = 'multiple_choice' | 'text' | 'rating';

export type SurveyStatus = 'draft' | 'published' | 'archived';

export type ProviderType =
  | 'Cint'
  | 'Samplicio'
  | 'Spectrum'
  | 'Qualtrics'
  | 'Dynata'
  | 'Custom';

export type DataSourceStatus = 'active' | 'paused' | 'maintenance';

export type CompletionOutcome = 'complete' | 'terminate' | 'quotafull';

export type ResponsePriority = 'low' | 'medium' | 'high' | 'urgent';

export type WorkspaceTab =
  | 'faul_app'
  | 'surveys'
  | 'builder'
  | 'sources'
  | 'analytics'
  | 'ratelimits'
  | 'security_audit'
  | 'jumpers'
  | 'jumper_studio'
  | 'ai_chat';

export const SCHEMA_LIMITS = {
  TITLE_MAX: 160,
  DESCRIPTION_MAX: 1000,
  COMPLETION_MSG_MAX: 400,
  URL_MAX: 500,
  SOURCE_NAME_MAX: 100,
  NOTES_MAX: 500,
  MAX_QUESTIONS: 50,
  MAX_OPTIONS: 20,
  MAX_TRACKED_PARAMS: 15,
  PARAM_KEY_MAX: 40,
  ID_MAX: 128,
  MAX_RESPONSE_TAGS: 12,
  TAG_MAX_LEN: 40,
  DEPARTMENT_MAX: 60,
  WEBHOOK_RATE_MIN: 1,
  WEBHOOK_RATE_MAX: 600,
  WEBHOOK_BURST_MIN: 1,
  WEBHOOK_BURST_MAX: 120,
  WEBHOOK_DAILY_QUOTA_MIN: 1,
  WEBHOOK_DAILY_QUOTA_MAX: 50000,
} as const;

export interface SurveyQuestion {
  id: string;
  type: QuestionType;
  label: string;
  required: boolean;
  // Multiple-choice properties
  options?: string[];
  allowMultiple?: boolean;
  // Text properties
  multiline?: boolean;
  placeholder?: string;
  // Rating properties
  minRating?: number;
  maxRating?: number;
  lowLabel?: string;
  highLabel?: string;
}

export interface SurveyDoc {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  status: SurveyStatus;
  defaultSourceId: string;
  completionMessage: string;
  redirectUrl: string;
  externalUrl?: string;
  questions: SurveyQuestion[];
  // Branding & Theme Customization
  themeAccentColor?: string;
  themeFont?: string;
  logoUrl?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  // Client-hydrated convenience field from getCountFromServer
  responseCount?: number;
}

export interface DataSourceDoc {
  id: string;
  ownerId: string;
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
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AnswerValue = string | string[] | number;

export interface SurveyResponseDoc {
  id: string;
  surveyId: string;
  surveyOwnerId: string;
  answers: Record<string, AnswerValue>;
  sourceId: string;
  sourceName: string;
  routerParams: Record<string, string>;
  completionOutcome: CompletionOutcome;
  durationSeconds: number;
  isSample: boolean;
  priority?: ResponsePriority;
  department?: string;
  tags?: string[];
  submittedAt?: unknown;
  updatedAt?: unknown;
}

export type UserRole = 'admin' | 'team_admin' | 'moderator' | 'worker' | 'regular_user';

export interface RoleCapabilitySpec {
  role: UserRole;
  label: string;
  summary: string;
  canManageRoles: boolean;
  canViewUpstreamTelemetry: boolean;
  canManageSurveys: boolean;
  canManageDataSources: boolean;
  canManageWebhooks: boolean;
  canRunE2ETests: boolean;
  canExportAnalytics: boolean;
}

export const ROLE_DEFINITIONS: Record<UserRole, RoleCapabilitySpec> = {
  admin: {
    role: 'admin',
    label: 'Primary Admin',
    summary: 'Full workspace control, upstream router telemetry, webhooks, and team permissions',
    canManageRoles: true,
    canViewUpstreamTelemetry: true,
    canManageSurveys: true,
    canManageDataSources: true,
    canManageWebhooks: true,
    canRunE2ETests: true,
    canExportAnalytics: true,
  },
  team_admin: {
    role: 'team_admin',
    label: 'Team Admin',
    summary: 'White-labeled hub: build surveys, configure routers, webhooks, and run E2E tests',
    canManageRoles: false,
    canViewUpstreamTelemetry: false,
    canManageSurveys: true,
    canManageDataSources: true,
    canManageWebhooks: true,
    canRunE2ETests: true,
    canExportAnalytics: true,
  },
  moderator: {
    role: 'moderator',
    label: 'Moderator',
    summary: 'White-labeled hub: review responses, AI sentiment, cross-tabs, CSV export, and E2E checks',
    canManageRoles: false,
    canViewUpstreamTelemetry: false,
    canManageSurveys: false,
    canManageDataSources: false,
    canManageWebhooks: false,
    canRunE2ETests: true,
    canExportAnalytics: true,
  },
  worker: {
    role: 'worker',
    label: 'Worker',
    summary: 'White-labeled hub: probe routers, extract URL tokens, and run E2E fieldwork tests',
    canManageRoles: false,
    canViewUpstreamTelemetry: false,
    canManageSurveys: false,
    canManageDataSources: true,
    canManageWebhooks: false,
    canRunE2ETests: true,
    canExportAnalytics: false,
  },
  regular_user: {
    role: 'regular_user',
    label: 'Regular User',
    summary: 'White-labeled workspace: build personal studies, inspect URLs, and view own analytics',
    canManageRoles: false,
    canViewUpstreamTelemetry: false,
    canManageSurveys: true,
    canManageDataSources: true,
    canManageWebhooks: true,
    canRunE2ETests: true,
    canExportAnalytics: true,
  },
};

export interface UserProfileDoc {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  role: UserRole;
  hasLoadedStarterPack: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type RouterAccessMode = 'all' | 'restricted';

export interface TeamInviteDoc {
  id: string;
  email: string;
  role: UserRole;
  assignedBy: string;
  notes?: string;
  routerAccessMode?: RouterAccessMode;
  allowedRouterIds?: string[];
  accessExpiresAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WebhookConfig {
  id: string;
  ownerId: string;
  name: string;
  url: string;
  event: 'survey.completed' | 'response.received';
  active: boolean;
  rateLimitMaxPerMinute?: number;
  burstLimit?: number;
  dailyQuotaLimit?: number;
  createdAt?: unknown;
}

export interface RouterKeyHistoryEntry {
  action: 'provisioned' | 'rotated' | 'verified';
  fingerprint: string;
  mask: string;
  at: string;
  actor: string;
}

export interface RouterKeyDoc {
  id: string;
  ownerId: string;
  targetId: string;
  targetName: string;
  provider: string;
  endpointUrl: string;
  activeMask: string;
  activeFingerprint: string;
  activeHash: string;
  activeCreatedAt: string;
  graceActive: boolean;
  graceMask?: string;
  graceFingerprint?: string;
  graceHash?: string;
  graceExpiresAt?: string;
  rotatedAt: string;
  rotatedBy: string;
  rotationCount: number;
  history?: RouterKeyHistoryEntry[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AuthorizedDomainCategory = 'app_runtime' | 'router_partner' | 'oauth_origin' | 'custom';
export type AuthorizedDomainStatus = 'authorized' | 'revoked';

export interface AuthorizedDomainDoc {
  id: string;
  ownerId: string;
  domain: string;
  origin: string;
  label: string;
  category: AuthorizedDomainCategory;
  status: AuthorizedDomainStatus;
  addedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type HostingProviderId =
  | 'cloudflare'
  | 'netlify'
  | 'heroku'
  | 'vercel'
  | 'cloudways'
  | 'cpanel_ftp';

export type HostingConnectionStatus = 'connected' | 'pending' | 'error' | 'paused';

export interface HostingConnectionDoc {
  id: string;
  ownerId: string;
  provider: HostingProviderId;
  label: string;
  projectOrAppId: string;
  accountOrRegion: string;
  siteUrl: string;
  status: HostingConnectionStatus;
  hasDeployHook: boolean;
  lastCheckedAt: string;
  lastDeployAt: string;
  lastDeployMessage: string;
  addedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ComplianceEventType =
  | 'compliance_block'
  | 'compliance_pass'
  | 'parity_sync'
  | 'token_repair'
  | 'callback_dispatch';

export interface ComplianceEventDoc {
  id: string;
  eventType: ComplianceEventType;
  routerId: string;
  routerName: string;
  outcome: 'complete' | 'terminate' | 'quotafull' | 'security' | 'parity';
  actorUid: string;
  actorEmail: string;
  elapsedSeconds: number;
  minLoiSeconds: number;
  missingTokens: string[];
  casingWarnings: string[];
  compliancePassed: boolean;
  reason: string;
  createdAt?: unknown;
}

export type AccessRequestStatus = 'pending' | 'approved' | 'rejected';

export type AssignableTeamRole = 'team_admin' | 'moderator' | 'worker' | 'regular_user';

export interface AccessRequestDoc {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  requestedRole: AssignableTeamRole;
  assignedRole?: AssignableTeamRole;
  routerAccessMode?: RouterAccessMode;
  allowedRouterIds?: string[];
  reason: string;
  status: AccessRequestStatus;
  reviewerEmail?: string;
  reviewerNote?: string;
  reviewedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type SecurityAuditAction =
  | 'auth.login_success'
  | 'auth.login_blocked'
  | 'auth.sign_out'
  | 'access_request.created'
  | 'access_request.approved'
  | 'access_request.rejected'
  | 'role.assigned'
  | 'role.updated'
  | 'role.revoked';

export type SecurityAuditCategory = 'auth' | 'access_request' | 'permission';

export type SecurityAuditSeverity = 'info' | 'warning' | 'critical';

export interface SecurityAuditLogDoc {
  id: string;
  action: SecurityAuditAction;
  category: SecurityAuditCategory;
  severity: SecurityAuditSeverity;
  actorUid: string;
  actorEmail: string;
  targetEmail?: string;
  assignedRole?: UserRole;
  summary: string;
  details?: string;
  userAgent?: string;
  origin?: string;
  timestamp?: unknown;
}
