import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FolderGit2,
  Globe,
  HardDrive,
  Layers,
  RefreshCw,
  Rocket,
  Save,
  Send,
  Server,
  ShieldCheck,
  Terminal,
  Trash2,
  Triangle,
  X,
  Zap,
} from 'lucide-react';
import type {
  HostingConnectionDoc,
  HostingConnectionStatus,
  HostingProviderId,
} from '../types/survey';

export interface SaveHostingConnectionPayload {
  id?: string;
  provider: HostingProviderId;
  label: string;
  projectOrAppId?: string;
  accountOrRegion?: string;
  siteUrl?: string;
  status: HostingConnectionStatus;
  hasDeployHook?: boolean;
  lastCheckedAt?: string;
  lastDeployAt?: string;
  lastDeployMessage?: string;
}

interface CloudHostingModalProps {
  connections: HostingConnectionDoc[];
  userEmail: string;
  onSaveConnection: (payload: SaveHostingConnectionPayload) => Promise<void>;
  onDeleteConnection: (connectionId: string) => Promise<void>;
  onAuthorizeOrigin?: (url: string, label: string) => Promise<void>;
  onCopyText: (text: string, label?: string) => void;
  onClose: () => void;
}

interface ProviderSpec {
  id: HostingProviderId;
  name: string;
  shortDesc: string;
  badgeColor: string;
  icon: React.ComponentType<{ className?: string }>;
  defaultLabel: string;
  projectLabel: string;
  projectPlaceholder: string;
  accountLabel: string;
  accountPlaceholder: string;
  tokenLabel: string;
  tokenPlaceholder: string;
  hookPlaceholder?: string;
  sitePlaceholder: string;
  envHint: string;
}

const PROVIDER_SPECS: ProviderSpec[] = [
  {
    id: 'cloudflare',
    name: 'Cloudflare',
    shortDesc: 'Pages, Workers & Zone Cache',
    badgeColor: 'text-amber-400 bg-amber-500/15 border-amber-500/30',
    icon: Cloud,
    defaultLabel: 'Cloudflare Pages Production',
    projectLabel: 'Pages Project Name',
    projectPlaceholder: 'e.g. surveysource-studio',
    accountLabel: 'Cloudflare Account ID',
    accountPlaceholder: '32-char Cloudflare Account ID (optional for token check)',
    tokenLabel: 'Cloudflare API Token',
    tokenPlaceholder: 'Bearer API token (Pages Edit / Zone Cache Purge)',
    hookPlaceholder: 'https://api.cloudflare.com/client/v4/pages/webhooks/deploy_hooks/...',
    sitePlaceholder: 'https://your-project.pages.dev',
    envHint: 'CLOUDFLARE_API_TOKEN',
  },
  {
    id: 'netlify',
    name: 'Netlify',
    shortDesc: 'Sites & Build Hooks',
    badgeColor: 'text-teal-400 bg-teal-500/15 border-teal-500/30',
    icon: Globe,
    defaultLabel: 'Netlify Production Site',
    projectLabel: 'Netlify Site ID or Domain',
    projectPlaceholder: 'e.g. my-app.netlify.app or site UUID',
    accountLabel: 'Team / Account Slug',
    accountPlaceholder: 'e.g. pentagonx-team (optional)',
    tokenLabel: 'Netlify Personal Access Token',
    tokenPlaceholder: 'Netlify PAT from User Settings → Applications',
    hookPlaceholder: 'https://api.netlify.com/build_hooks/...',
    sitePlaceholder: 'https://your-site.netlify.app',
    envHint: 'NETLIFY_ACCESS_TOKEN',
  },
  {
    id: 'heroku',
    name: 'Heroku',
    shortDesc: 'Apps, Dynos & Platform API v3',
    badgeColor: 'text-violet-400 bg-violet-500/15 border-violet-500/30',
    icon: Layers,
    defaultLabel: 'Heroku Production App',
    projectLabel: 'Heroku App Name',
    projectPlaceholder: 'e.g. surveysource-api',
    accountLabel: 'Heroku Region',
    accountPlaceholder: 'e.g. us or eu',
    tokenLabel: 'Heroku API Key',
    tokenPlaceholder: 'Account API Key from dashboard.heroku.com/account',
    sitePlaceholder: 'https://your-app.herokuapp.com',
    envHint: 'HEROKU_API_KEY',
  },
  {
    id: 'vercel',
    name: 'Vercel',
    shortDesc: 'Projects & Deploy Hooks',
    badgeColor: 'text-slate-200 bg-slate-500/20 border-slate-500/40',
    icon: Triangle,
    defaultLabel: 'Vercel Production Project',
    projectLabel: 'Vercel Project Name or ID',
    projectPlaceholder: 'e.g. surveysource-web',
    accountLabel: 'Vercel Team ID (optional)',
    accountPlaceholder: 'team_... (leave blank for personal scope)',
    tokenLabel: 'Vercel Access Token',
    tokenPlaceholder: 'Token from vercel.com/account/tokens',
    hookPlaceholder: 'https://api.vercel.com/v1/integrations/deploy/...',
    sitePlaceholder: 'https://your-project.vercel.app',
    envHint: 'VERCEL_TOKEN',
  },
  {
    id: 'cloudways',
    name: 'Cloudways',
    shortDesc: 'Managed Servers, Git Pull & Cache',
    badgeColor: 'text-sky-400 bg-sky-500/15 border-sky-500/30',
    icon: HardDrive,
    defaultLabel: 'Cloudways Managed App',
    projectLabel: 'App ID (or serverId:appId)',
    projectPlaceholder: 'e.g. 123456:789012',
    accountLabel: 'Region / Datacenter',
    accountPlaceholder: 'e.g. nyc3, lon1, fra1',
    tokenLabel: 'Cloudways API Key',
    tokenPlaceholder: 'Master API Key from Cloudways → API',
    sitePlaceholder: 'https://your-cloudways-app.cloudwaysapps.com',
    envHint: 'CLOUDWAYS_EMAIL + CLOUDWAYS_API_KEY',
  },
  {
    id: 'cpanel_ftp',
    name: 'cPanel FTP',
    shortDesc: 'Shared Hosting Bundle Upload',
    badgeColor: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30',
    icon: Server,
    defaultLabel: 'cPanel Shared Hosting',
    projectLabel: 'FTP Hostname',
    projectPlaceholder: 'e.g. ftp.yourdomain.com',
    accountLabel: 'FTP Username',
    accountPlaceholder: 'e.g. deploy@yourdomain.com',
    tokenLabel: 'FTP Password (session-only)',
    tokenPlaceholder: 'Enter FTP password or configure CPANEL_FTP_PASS',
    sitePlaceholder: 'https://yourdomain.com',
    envHint: 'CPANEL_FTP_PASS',
  },
];

interface DiscoveredTarget {
  id: string;
  name: string;
  url: string;
  extra?: string;
}

export function CloudHostingModal({
  connections,
  userEmail,
  onSaveConnection,
  onDeleteConnection,
  onAuthorizeOrigin,
  onCopyText,
  onClose,
}: CloudHostingModalProps) {
  const [selectedProvider, setSelectedProvider] = useState<HostingProviderId>('cloudflare');
  const [activeSubView, setActiveSubView] = useState<'connect' | 'deploy' | 'registry'>('connect');

  // Non-secret persisted form fields (populated from saved Firestore connection if present)
  const [label, setLabel] = useState('');
  const [projectOrAppId, setProjectOrAppId] = useState('');
  const [accountOrRegion, setAccountOrRegion] = useState('');
  const [zoneOrServerId, setZoneOrServerId] = useState('');
  const [cloudwaysEmail, setCloudwaysEmail] = useState('');
  const [siteUrl, setSiteUrl] = useState('');
  const [remoteDir, setRemoteDir] = useState('/public_html');
  const [gitBranch, setGitBranch] = useState('main');

  // Session-only secret inputs (NEVER stored in Firestore or localStorage)
  const [sessionToken, setSessionToken] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [deployHookUrl, setDeployHookUrl] = useState('');

  // Server env presence booleans
  const [envConfigured, setEnvConfigured] = useState<Record<HostingProviderId, boolean>>({
    cloudflare: false,
    netlify: false,
    heroku: false,
    vercel: false,
    cloudways: false,
    cpanel_ftp: false,
  });

  // Operation state & discovered resources
  const [verifying, setVerifying] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [savingMeta, setSavingMeta] = useState(false);
  const [discoveredTargets, setDiscoveredTargets] = useState<DiscoveredTarget[]>([]);
  const [statusBanner, setStatusBanner] = useState<{
    success: boolean;
    message: string;
    details?: string;
  } | null>(null);
  const [logs, setLogs] = useState<string[]>([]);

  const spec = useMemo(
    () => PROVIDER_SPECS.find((p) => p.id === selectedProvider) || PROVIDER_SPECS[0],
    [selectedProvider]
  );

  const savedByProvider = useMemo(() => {
    const map = new Map<HostingProviderId, HostingConnectionDoc>();
    for (const c of connections) {
      if (!map.has(c.provider)) map.set(c.provider, c);
    }
    return map;
  }, [connections]);

  useEffect(() => {
    fetch('/api/hosting/env-status')
      .then((r) => r.json())
      .then((data) => {
        if (data?.configured) {
          setEnvConfigured((prev) => ({ ...prev, ...data.configured }));
        }
      })
      .catch(() => undefined);
  }, []);

  // Load saved non-secret metadata whenever user switches provider
  useEffect(() => {
    const existing = savedByProvider.get(selectedProvider);
    setLabel(existing?.label || spec.defaultLabel);
    setProjectOrAppId(existing?.projectOrAppId || '');
    setAccountOrRegion(existing?.accountOrRegion || '');
    setSiteUrl(existing?.siteUrl || '');
    setZoneOrServerId('');
    setCloudwaysEmail(userEmail || '');
    setSessionToken('');
    setDeployHookUrl('');
    setDiscoveredTargets([]);
    setStatusBanner(null);
  }, [selectedProvider, savedByProvider, spec.defaultLabel, userEmail]);

  const appendLog = (line: string) => {
    setLogs((prev) => [`[${new Date().toLocaleTimeString()}] ${line}`, ...prev].slice(0, 80));
  };

  const handleSaveNonSecretMetadata = async (
    nextStatus: HostingConnectionStatus = 'pending',
    overrides?: Partial<SaveHostingConnectionPayload>
  ) => {
    setSavingMeta(true);
    try {
      const existing = savedByProvider.get(selectedProvider);
      const effectiveSiteUrl = (overrides?.siteUrl ?? siteUrl).trim();
      await onSaveConnection({
        id: existing?.id,
        provider: selectedProvider,
        label: (overrides?.label ?? label).trim() || spec.defaultLabel,
        projectOrAppId: (overrides?.projectOrAppId ?? projectOrAppId).trim(),
        accountOrRegion: (overrides?.accountOrRegion ?? accountOrRegion).trim(),
        siteUrl: effectiveSiteUrl,
        status: nextStatus,
        hasDeployHook: Boolean(deployHookUrl.trim()) || Boolean(existing?.hasDeployHook),
        lastCheckedAt: overrides?.lastCheckedAt ?? existing?.lastCheckedAt ?? '',
        lastDeployAt: overrides?.lastDeployAt ?? existing?.lastDeployAt ?? '',
        lastDeployMessage: overrides?.lastDeployMessage ?? existing?.lastDeployMessage ?? '',
      });
      if (effectiveSiteUrl && onAuthorizeOrigin) {
        await onAuthorizeOrigin(effectiveSiteUrl, `${spec.name} Hosting`).catch(() => undefined);
      }
      appendLog(`Saved non-secret ${spec.name} metadata to synced Firestore.`);
    } finally {
      setSavingMeta(false);
    }
  };

  const handleVerifyConnection = async () => {
    setVerifying(true);
    setStatusBanner(null);
    try {
      if (selectedProvider === 'cpanel_ftp') {
        const resp = await fetch('/api/ftp/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ftpUrl: projectOrAppId.trim(),
            ftpUser: accountOrRegion.trim(),
            ftpPass: sessionToken,
            siteUrl: siteUrl.trim(),
          }),
        });
        const data = await resp.json();
        if (!resp.ok || !data.success) {
          const msg = data.error || 'FTP verification failed.';
          setStatusBanner({ success: false, message: msg, details: data.details });
          appendLog(`ERROR [cPanel FTP]: ${msg}`);
          return;
        }
        setStatusBanner({ success: true, message: data.message, details: data.details });
        appendLog(`SUCCESS [cPanel FTP]: ${data.message}`);
        await handleSaveNonSecretMetadata('connected', {
          lastCheckedAt: new Date().toISOString(),
          lastDeployMessage: data.message,
        });
        return;
      }

      const resp = await fetch('/api/hosting/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: selectedProvider,
          token: sessionToken,
          email: cloudwaysEmail,
          projectOrAppId: projectOrAppId.trim(),
          accountOrRegion: accountOrRegion.trim(),
          zoneOrServerId: zoneOrServerId.trim(),
          deployHookUrl: deployHookUrl.trim(),
          siteUrl: siteUrl.trim(),
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.success) {
        const errMsg = data.error || `${spec.name} verification failed.`;
        setStatusBanner({ success: false, message: errMsg });
        appendLog(`ERROR [${spec.name}]: ${errMsg}`);
        return;
      }

      const resolvedProject = data.resolvedProjectOrAppId || projectOrAppId;
      const resolvedReg = data.resolvedRegion || accountOrRegion;
      const resolvedSite = data.detectedSiteUrl || siteUrl;
      if (resolvedProject && !projectOrAppId) setProjectOrAppId(resolvedProject);
      if (resolvedReg && !accountOrRegion) setAccountOrRegion(resolvedReg);
      if (resolvedSite && !siteUrl) setSiteUrl(resolvedSite);
      if (Array.isArray(data.detectedTargets)) {
        setDiscoveredTargets(data.detectedTargets);
      }

      const probeNote = data.siteProbe
        ? data.siteProbe.verified
          ? `Live site HTTP ${data.siteProbe.httpStatus} (${data.siteProbe.latencyMs}ms)`
          : `Live probe: ${data.siteProbe.error || `HTTP ${data.siteProbe.httpStatus}`}`
        : '';

      const details = [
        data.accountSummary ? `Account: ${data.accountSummary}` : '',
        resolvedProject ? `Target: ${resolvedProject}` : '',
        resolvedSite ? `URL: ${resolvedSite}` : '',
        probeNote,
      ]
        .filter(Boolean)
        .join(' | ');

      setStatusBanner({ success: true, message: data.message, details });
      appendLog(`VERIFIED [${spec.name}]: ${data.message}${probeNote ? ` · ${probeNote}` : ''}`);

      await handleSaveNonSecretMetadata('connected', {
        projectOrAppId: resolvedProject,
        accountOrRegion: resolvedReg,
        siteUrl: resolvedSite,
        lastCheckedAt: data.checkedAt || new Date().toISOString(),
        lastDeployMessage: data.message,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error during verification.';
      setStatusBanner({ success: false, message: msg });
      appendLog(`ERROR [${spec.name}]: ${msg}`);
    } finally {
      setVerifying(false);
    }
  };

  const handleDeployAction = async (action: string) => {
    setDeploying(true);
    setStatusBanner(null);
    appendLog(`Starting "${action}" on ${spec.name}...`);
    try {
      if (selectedProvider === 'cpanel_ftp') {
        const resp = await fetch('/api/ftp/push-all', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ftpUrl: projectOrAppId.trim(),
            ftpUser: accountOrRegion.trim(),
            ftpPass: sessionToken,
            remoteDir: remoteDir.trim() || '/public_html',
          }),
        });
        const data = await resp.json();
        if (!resp.ok || !data.success) {
          const errMsg = data.error || 'FTP deployment failed.';
          setStatusBanner({ success: false, message: errMsg });
          appendLog(`DEPLOY ERROR [cPanel FTP]: ${errMsg}`);
          return;
        }
        setStatusBanner({ success: true, message: data.message });
        appendLog(`DEPLOY SUCCESS [cPanel FTP]: ${data.message}`);
        await handleSaveNonSecretMetadata('connected', {
          lastDeployAt: new Date().toISOString(),
          lastDeployMessage: data.message,
        });
        return;
      }

      const resp = await fetch('/api/hosting/deploy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: selectedProvider,
          action,
          token: sessionToken,
          email: cloudwaysEmail,
          projectOrAppId: projectOrAppId.trim(),
          accountOrRegion: accountOrRegion.trim(),
          zoneOrServerId: zoneOrServerId.trim(),
          deployHookUrl: deployHookUrl.trim(),
          branch: gitBranch.trim() || 'main',
          siteUrl: siteUrl.trim(),
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.success) {
        const errMsg = data.error || `${spec.name} deploy action failed.`;
        setStatusBanner({ success: false, message: errMsg });
        appendLog(`DEPLOY ERROR [${spec.name}]: ${errMsg}`);
        return;
      }
      const probeNote = data.siteProbe?.verified
        ? `Live HTTP ${data.siteProbe.httpStatus} (${data.siteProbe.latencyMs}ms)`
        : '';
      setStatusBanner({
        success: true,
        message: data.message,
        details: probeNote || undefined,
      });
      appendLog(`DEPLOY SUCCESS [${spec.name}]: ${data.message}`);
      await handleSaveNonSecretMetadata('connected', {
        lastDeployAt: data.deployedAt || new Date().toISOString(),
        lastDeployMessage: data.message,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error during deploy action.';
      setStatusBanner({ success: false, message: msg });
      appendLog(`DEPLOY ERROR [${spec.name}]: ${msg}`);
    } finally {
      setDeploying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex flex-col w-full max-w-5xl max-h-[92vh] bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-slate-800/90 border-b border-slate-700">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 bg-sky-500/15 text-sky-400 rounded-xl border border-sky-500/30 shrink-0">
              <Rocket className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-white tracking-tight truncate">
                Cloud Hosting &amp; Deployment Hub
              </h2>
              <p className="text-xs text-slate-400 truncate">
                Connect Cloudflare, Netlify, Heroku, Vercel, Cloudways &amp; cPanel FTP · Synced metadata across workspace admins
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-700/60 rounded-xl transition-colors cursor-pointer"
            aria-label="Close Cloud Hosting Hub"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Provider Selector Strip */}
        <div className="px-6 py-3 bg-slate-950/60 border-b border-slate-800 flex flex-wrap gap-2">
          {PROVIDER_SPECS.map((p) => {
            const Icon = p.icon;
            const saved = savedByProvider.get(p.id);
            const hasEnv = envConfigured[p.id];
            const isSelected = selectedProvider === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedProvider(p.id)}
                className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-slate-800 border-sky-500/70 text-white shadow-sm'
                    : 'bg-slate-900/80 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{p.name}</span>
                {saved?.status === 'connected' ? (
                  <span className="w-2 h-2 rounded-full bg-emerald-400" title="Connected" />
                ) : hasEnv ? (
                  <span className="w-2 h-2 rounded-full bg-sky-400" title="Configured in server env" />
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Sub-view Tabs */}
        <div className="flex border-b border-slate-800 bg-slate-900/70 px-6 pt-2 gap-2">
          <button
            type="button"
            onClick={() => setActiveSubView('connect')}
            className={`px-4 py-2 text-xs font-semibold rounded-t-lg border-b-2 flex items-center gap-2 cursor-pointer transition-colors ${
              activeSubView === 'connect'
                ? 'border-sky-500 bg-slate-800/80 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Zap className="w-3.5 h-3.5 text-sky-400" />
            <span>{spec.name} Credentials &amp; Verify</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubView('deploy')}
            className={`px-4 py-2 text-xs font-semibold rounded-t-lg border-b-2 flex items-center gap-2 cursor-pointer transition-colors ${
              activeSubView === 'deploy'
                ? 'border-emerald-500 bg-slate-800/80 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Send className="w-3.5 h-3.5 text-emerald-400" />
            <span>Deploy &amp; Live Console</span>
            {logs.length > 0 && (
              <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-sky-500/20 text-sky-300 font-mono">
                {logs.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveSubView('registry')}
            className={`px-4 py-2 text-xs font-semibold rounded-t-lg border-b-2 flex items-center gap-2 cursor-pointer transition-colors ${
              activeSubView === 'registry'
                ? 'border-violet-500 bg-slate-800/80 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Server className="w-3.5 h-3.5 text-violet-400" />
            <span>Saved Connections ({connections.length})</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {activeSubView === 'connect' && (
            <>
              <div className="p-4 bg-slate-800/60 border border-slate-700/80 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                  <div className="text-xs text-slate-300 space-y-1">
                    <p className="font-semibold text-white">
                      {spec.name} · {spec.shortDesc}
                    </p>
                    <p className="text-slate-400">
                      Tokens and passwords are held in session memory only to call the server-side{' '}
                      <span className="font-mono text-slate-300">{spec.name}</span> API and are never persisted to Firestore or browser storage.
                    </p>
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-mono shrink-0 ${
                    envConfigured[selectedProvider]
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                      : 'bg-slate-900 border-slate-700 text-slate-400'
                  }`}
                >
                  {envConfigured[selectedProvider]
                    ? `Env Ready: ${spec.envHint}`
                    : `Optional Env: ${spec.envHint}`}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">Connection Label</label>
                  <input
                    type="text"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder={spec.defaultLabel}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300 flex items-center justify-between">
                    <span>Live Site / App URL</span>
                    {siteUrl && (
                      <a
                        href={/^https?:\/\//i.test(siteUrl) ? siteUrl : `https://${siteUrl}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[11px] text-sky-400 hover:underline inline-flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Open</span>
                      </a>
                    )}
                  </label>
                  <input
                    type="text"
                    value={siteUrl}
                    onChange={(e) => setSiteUrl(e.target.value)}
                    placeholder={spec.sitePlaceholder}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-sky-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300 flex items-center justify-between">
                    <span>{spec.projectLabel}</span>
                    {projectOrAppId && (
                      <button
                        type="button"
                        onClick={() => onCopyText(projectOrAppId, spec.projectLabel)}
                        className="text-[11px] text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </button>
                    )}
                  </label>
                  <input
                    type="text"
                    value={projectOrAppId}
                    onChange={(e) => setProjectOrAppId(e.target.value)}
                    placeholder={spec.projectPlaceholder}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-sky-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">{spec.accountLabel}</label>
                  <input
                    type="text"
                    value={accountOrRegion}
                    onChange={(e) => setAccountOrRegion(e.target.value)}
                    placeholder={spec.accountPlaceholder}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-sky-500"
                  />
                </div>

                {selectedProvider === 'cloudways' && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-300">Cloudways Account Email</label>
                    <input
                      type="email"
                      value={cloudwaysEmail}
                      onChange={(e) => setCloudwaysEmail(e.target.value)}
                      placeholder="owner@domain.com"
                      className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-sky-500"
                    />
                  </div>
                )}

                {(selectedProvider === 'cloudflare' || selectedProvider === 'cloudways') && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-300">
                      {selectedProvider === 'cloudflare'
                        ? 'Cloudflare Zone ID (optional for cache purge)'
                        : 'Cloudways Server ID (optional)'}
                    </label>
                    <input
                      type="text"
                      value={zoneOrServerId}
                      onChange={(e) => setZoneOrServerId(e.target.value)}
                      placeholder={
                        selectedProvider === 'cloudflare'
                          ? '32-char Zone ID for edge cache purge'
                          : 'Server numeric ID'
                      }
                      className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-sky-500"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300 flex items-center justify-between">
                    <span>{spec.tokenLabel}</span>
                    <button
                      type="button"
                      onClick={() => setShowSecret((p) => !p)}
                      className="text-[11px] text-slate-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      {showSecret ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                      <span>{showSecret ? 'Hide' : 'Reveal'}</span>
                    </button>
                  </label>
                  <input
                    type={showSecret ? 'text' : 'password'}
                    value={sessionToken}
                    onChange={(e) => setSessionToken(e.target.value)}
                    placeholder={
                      envConfigured[selectedProvider]
                        ? 'Leave blank to use server env, or paste override...'
                        : spec.tokenPlaceholder
                    }
                    autoComplete="new-password"
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-sky-500"
                  />
                </div>

                {spec.hookPlaceholder && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-300">
                      Deploy / Build Hook URL (session-only, optional)
                    </label>
                    <input
                      type="password"
                      value={deployHookUrl}
                      onChange={(e) => setDeployHookUrl(e.target.value)}
                      placeholder={spec.hookPlaceholder}
                      autoComplete="new-password"
                      className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-sky-500"
                    />
                  </div>
                )}

                {selectedProvider === 'cpanel_ftp' && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-300">Remote Upload Directory</label>
                    <input
                      type="text"
                      value={remoteDir}
                      onChange={(e) => setRemoteDir(e.target.value)}
                      placeholder="/public_html"
                      className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-sky-500"
                    />
                  </div>
                )}
              </div>

              {/* Discovered Projects / Apps Picker */}
              {discoveredTargets.length > 0 && (
                <div className="p-4 bg-slate-800/70 border border-slate-700 rounded-xl space-y-2.5">
                  <p className="text-xs font-semibold text-sky-300">
                    Discovered {spec.name} Projects / Apps ({discoveredTargets.length}) — click to select target:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {discoveredTargets.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          setProjectOrAppId(t.id);
                          if (t.url) setSiteUrl(t.url);
                          if (t.extra && !accountOrRegion) setAccountOrRegion(t.extra);
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-mono border transition-colors cursor-pointer ${
                          projectOrAppId === t.id
                            ? 'bg-sky-500/20 border-sky-500 text-sky-200'
                            : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        {t.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Verification Actions */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => handleSaveNonSecretMetadata('pending')}
                  disabled={savingMeta}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-xl border border-slate-700 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <Save className="w-4 h-4 text-slate-400" />
                  <span>{savingMeta ? 'Saving...' : 'Save Metadata Only'}</span>
                </button>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleVerifyConnection}
                    disabled={verifying}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold rounded-xl shadow-md transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`w-4 h-4 ${verifying ? 'animate-spin' : ''}`} />
                    <span>{verifying ? `Verifying ${spec.name}...` : `Verify & Connect ${spec.name}`}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveSubView('deploy')}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-xl shadow-md transition-colors cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    <span>Deploy Controls</span>
                  </button>
                </div>
              </div>

              {statusBanner && (
                <div
                  className={`p-4 rounded-xl border flex items-start gap-3 ${
                    statusBanner.success
                      ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
                      : 'bg-rose-950/40 border-rose-500/40 text-rose-200'
                  }`}
                >
                  {statusBanner.success ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <X className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                  )}
                  <div className="text-xs space-y-1">
                    <p className="font-semibold">{statusBanner.message}</p>
                    {statusBanner.details && (
                      <p className="font-mono text-[11px] opacity-85 break-all">{statusBanner.details}</p>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {activeSubView === 'deploy' && (
            <div className="space-y-5">
              <div className="p-5 bg-slate-800/60 border border-slate-700 rounded-xl space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      {spec.name} Remote Deployment &amp; Operations
                    </h3>
                    <p className="text-xs text-slate-400">
                      Target:{' '}
                      <span className="font-mono text-sky-300">
                        {projectOrAppId || 'Unselected target'}
                      </span>
                      {siteUrl ? (
                        <>
                          {' '}
                          ·{' '}
                          <a
                            href={/^https?:\/\//i.test(siteUrl) ? siteUrl : `https://${siteUrl}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-emerald-300 hover:underline font-mono"
                          >
                            {siteUrl}
                          </a>
                        </>
                      ) : null}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {selectedProvider === 'cloudflare' && (
                      <>
                        <button
                          type="button"
                          disabled={deploying}
                          onClick={() => handleDeployAction(deployHookUrl ? 'deploy_hook' : 'trigger_deployment')}
                          className="inline-flex items-center gap-2 px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold rounded-lg disabled:opacity-50 cursor-pointer"
                        >
                          <Rocket className="w-3.5 h-3.5" />
                          <span>{deploying ? 'Running...' : 'Trigger Pages Deploy'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={deploying || !zoneOrServerId}
                          onClick={() => handleDeployAction('purge_cache')}
                          className="inline-flex items-center gap-2 px-4 py-2 bg-slate-700 hover:bg-slate-600 text-white text-xs font-semibold rounded-lg disabled:opacity-50 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Purge Zone Cache</span>
                        </button>
                      </>
                    )}

                    {selectedProvider === 'netlify' && (
                      <button
                        type="button"
                        disabled={deploying}
                        onClick={() => handleDeployAction(deployHookUrl ? 'deploy_hook' : 'trigger_build')}
                        className="inline-flex items-center gap-2 px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold rounded-lg disabled:opacity-50 cursor-pointer"
                      >
                        <Rocket className="w-3.5 h-3.5" />
                        <span>{deploying ? 'Starting Build...' : 'Trigger Netlify Build'}</span>
                      </button>
                    )}

                    {selectedProvider === 'heroku' && (
                      <button
                        type="button"
                        disabled={deploying}
                        onClick={() => handleDeployAction('restart_dynos')}
                        className="inline-flex items-center gap-2 px-4 py-2 bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold rounded-lg disabled:opacity-50 cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${deploying ? 'animate-spin' : ''}`} />
                        <span>{deploying ? 'Restarting Dynos...' : 'Restart Heroku Dynos'}</span>
                      </button>
                    )}

                    {selectedProvider === 'vercel' && (
                      <button
                        type="button"
                        disabled={deploying}
                        onClick={() => handleDeployAction(deployHookUrl ? 'deploy_hook' : 'redeploy_latest')}
                        className="inline-flex items-center gap-2 px-4 py-2 bg-white text-slate-900 hover:bg-slate-200 text-xs font-semibold rounded-lg disabled:opacity-50 cursor-pointer"
                      >
                        <Triangle className="w-3.5 h-3.5" />
                        <span>{deploying ? 'Deploying...' : 'Deploy / Redeploy Production'}</span>
                      </button>
                    )}

                    {selectedProvider === 'cloudways' && (
                      <>
                        <input
                          type="text"
                          value={gitBranch}
                          onChange={(e) => setGitBranch(e.target.value)}
                          placeholder="main"
                          className="w-24 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white"
                          title="Git branch for Cloudways pull"
                        />
                        <button
                          type="button"
                          disabled={deploying}
                          onClick={() => handleDeployAction('git_pull')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold rounded-lg disabled:opacity-50 cursor-pointer"
                        >
                          <FolderGit2 className="w-3.5 h-3.5" />
                          <span>Git Pull Deploy</span>
                        </button>
                        <button
                          type="button"
                          disabled={deploying}
                          onClick={() => handleDeployAction('purge_cache')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-700 hover:bg-slate-600 text-white text-xs font-semibold rounded-lg disabled:opacity-50 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Purge App Cache</span>
                        </button>
                      </>
                    )}

                    {selectedProvider === 'cpanel_ftp' && (
                      <button
                        type="button"
                        disabled={deploying}
                        onClick={() => handleDeployAction('ftp_push')}
                        className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg disabled:opacity-50 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{deploying ? 'Uploading...' : 'Push dist/ via FTP'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {statusBanner && (
                  <div
                    className={`p-3 rounded-lg border text-xs flex items-start gap-2.5 ${
                      statusBanner.success
                        ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
                        : 'bg-rose-950/40 border-rose-500/40 text-rose-200'
                    }`}
                  >
                    {statusBanner.success ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <X className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <p className="font-semibold">{statusBanner.message}</p>
                      {statusBanner.details && (
                        <p className="font-mono text-[11px] opacity-85">{statusBanner.details}</p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-slate-300 flex items-center gap-2">
                    <Terminal className="w-3.5 h-3.5 text-amber-400" />
                    <span>Live Cloud Hosting API &amp; Deploy Logs</span>
                  </h4>
                  <button
                    type="button"
                    onClick={() => setLogs([])}
                    className="text-xs text-slate-400 hover:text-white inline-flex items-center gap-1 px-2.5 py-1 bg-slate-800 hover:bg-slate-700 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Clear</span>
                  </button>
                </div>
                <div className="bg-black/90 border border-slate-800 rounded-xl p-4 font-mono text-xs text-emerald-400 space-y-1.5 min-h-[240px] max-h-[320px] overflow-y-auto">
                  {logs.length === 0 ? (
                    <p className="text-slate-500 italic">
                      No verification or deployment logs recorded yet for this session.
                    </p>
                  ) : (
                    logs.map((line, i) => (
                      <div key={i} className="leading-relaxed border-b border-slate-900/60 pb-1">
                        {line}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {activeSubView === 'registry' && (
            <div className="space-y-3">
              {connections.length === 0 ? (
                <div className="p-8 text-center bg-slate-800/40 border border-slate-800 rounded-xl text-xs text-slate-400">
                  No cloud hosting targets saved yet. Select Cloudflare, Netlify, Heroku, Vercel, Cloudways, or cPanel FTP above and verify or save metadata.
                </div>
              ) : (
                connections.map((conn) => {
                  const pSpec = PROVIDER_SPECS.find((p) => p.id === conn.provider) || PROVIDER_SPECS[0];
                  const Icon = pSpec.icon;
                  return (
                    <div
                      key={conn.id}
                      className="p-4 bg-slate-800/60 border border-slate-700/80 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${pSpec.badgeColor}`}>
                            <Icon className="w-3 h-3" />
                            <span>{pSpec.name}</span>
                          </span>
                          <span className="text-sm font-semibold text-white truncate">{conn.label}</span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase ${
                              conn.status === 'connected'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : conn.status === 'error'
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-slate-700 text-slate-300'
                            }`}
                          >
                            {conn.status}
                          </span>
                        </div>
                        <p className="text-xs font-mono text-slate-400 truncate">
                          Target: {conn.projectOrAppId || '—'} · Scope: {conn.accountOrRegion || 'default'}
                          {conn.siteUrl ? ` · ${conn.siteUrl}` : ''}
                        </p>
                        {conn.lastDeployMessage && (
                          <p className="text-[11px] text-slate-400 truncate">
                            Last event: {conn.lastDeployMessage}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {conn.siteUrl && (
                          <a
                            href={conn.siteUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="px-3 py-1.5 bg-slate-900 hover:bg-slate-700 border border-slate-700 rounded-lg text-xs text-sky-300 inline-flex items-center gap-1"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Visit</span>
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedProvider(conn.provider);
                            setActiveSubView('connect');
                          }}
                          className="px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-white text-xs font-semibold rounded-lg cursor-pointer"
                        >
                          Manage
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteConnection(conn.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg cursor-pointer"
                          title="Remove connection"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-3.5 bg-slate-800/90 border-t border-slate-700 text-xs text-slate-400">
          <span className="truncate">
            Active Provider: <strong className="text-slate-200">{spec.name}</strong> · Synced non-secret registry across primary admins
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-700 hover:bg-slate-600 text-white font-semibold rounded-lg transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
