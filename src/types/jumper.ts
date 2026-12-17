export type RouterCapabilityMode = 'Hostname' | 'Generator' | 'Basic' | 'High' | 'Sname';

export interface BaulRouterItem {
  id: string;
  name: string;
  routerCode?: string;
  shortLabel?: string;
  provider: string;
  category: 'Marketplace' | 'Exchange' | 'API Router' | 'Panel Network' | 'Survey Platform' | 'Core Hub';
  baseUrl: string;
  baulModuleUrl?: string;
  relativeModulePath?: string;
  moduleModes?: RouterCapabilityMode[];
  description: string;
  status: 'operational' | 'updated';
  minLoiSeconds: number;
  caseSensitiveParams?: string[];
  signingMethod?: 'none' | 'md5' | 'hmac-sha1' | 'sha256' | 'hmac-sha256';
  securityExitCode?: string;
  s2sSupported?: boolean;
  complianceRiskNote?: string;
  parityVersion?: string;
  // Input parameters & formats
  inputs: {
    param: string;
    description: string;
    required: boolean;
    role: 'Respondent ID' | 'Project / Survey ID' | 'Market / Language' | 'Supplier ID' | 'Checksum / Hash' | 'Custom Variable';
    example: string;
  }[];
  // Output / Exit redirects & formats
  outputs: {
    outcome: 'Complete' | 'Terminate / Screenout' | 'Quotafull' | 'Security / Bad Quality' | 'S2S Postback';
    urlTemplate: string;
    codeName?: string;
    description: string;
  }[];
  // Methods & security
  methods: {
    name: string;
    type: 'Hashing' | 'Callback' | 'Cookie Deduplication' | 'Status Code Mapping';
    details: string;
  }[];
  // Tokens used
  tokens: {
    token: string;
    mapsTo: string;
    syntax: string;
    example: string;
  }[];
  // Jumper tips & troubleshooting
  tips: string[];
  // Reference links & documentation
  references: {
    title: string;
    url: string;
  }[];
}

export interface BaulModuleEndpoint {
  id: string;
  name: string;
  provider: string;
  modulePath: string;
  fullUrl: string;
  category: string;
  description: string;
  status: 'connected' | 'redirect' | 'degraded' | 'unreachable' | 'blocked' | 'checking' | 'active' | 'synced';
  latencyMs: number;
  lastChecked: string;
  packetsCount: number;
  httpStatus: number;
  trackedParams: string[];
  parityVersion?: string;
  finalUrl?: string;
  error?: string;
}

export interface BaulSearchTopResult {
  sourceType: 'user_database' | 'baul_app';
  categoryType: 'survey' | 'dataSource' | 'router_module' | 'jumper_format' | 'token_ref' | 'baul_endpoint';
  title: string;
  subtitle: string;
  badge: string;
  url?: string;
  data: any;
}
