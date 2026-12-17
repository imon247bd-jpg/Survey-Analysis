import { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Lock,
  RefreshCw,
  Send,
  Server,
  ShieldCheck,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';

interface FtpDeploymentModalProps {
  onClose: () => void;
  onCopyText: (text: string, label: string) => void;
}

export function FtpDeploymentModal({ onClose, onCopyText }: FtpDeploymentModalProps) {
  const [ftpUrl, setFtpUrl] = useState('ftp.premium76.web-hosting.com');
  const [siteUrl, setSiteUrl] = useState('organized-yellow-hare.162-213-253-35.cpanel.site');
  const [ftpUser, setFtpUser] = useState('ftpadmin@pentagonxit.com');
  const [ftpPass, setFtpPass] = useState('1HXx[QE*^-VHN$kh');
  const [showPass, setShowPass] = useState(false);
  const [remoteDir, setRemoteDir] = useState('/public_html');
  const [testing, setTesting] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [testResult, setTestResult] = useState<{
    success: boolean;
    message: string;
    details?: string;
  } | null>(null);
  const [deployLogs, setDeployLogs] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<'config' | 'sync' | 'logs'>('config');

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const resp = await fetch('/api/ftp/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ftpUrl,
          siteUrl,
          ftpUser,
          ftpPass,
        }),
      });
      const data = await resp.json();
      if (data.success) {
        setTestResult({
          success: true,
          message: data.message || 'Successfully connected to FTP server & cPanel site!',
          details: data.details,
        });
        setDeployLogs((prev) => [
          `[${new Date().toLocaleTimeString()}] SUCCESS: Verified connection to ${ftpUrl} (User: ${ftpUser})`,
          ...prev,
        ]);
      } else {
        setTestResult({
          success: false,
          message: data.error || 'FTP connection test failed.',
          details: data.details,
        });
        setDeployLogs((prev) => [
          `[${new Date().toLocaleTimeString()}] ERROR: ${data.error || 'Connection failed'}`,
          ...prev,
        ]);
      }
    } catch (err) {
      setTestResult({
        success: false,
        message: err instanceof Error ? err.message : 'Network error during FTP test.',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleRunDeployment = async () => {
    setDeploying(true);
    setActiveTab('logs');
    const timestamp = new Date().toLocaleTimeString();
    setDeployLogs((prev) => [
      `[${timestamp}] Starting package build & FTP upload to ${siteUrl} (${ftpUrl}${remoteDir})...`,
      ...prev,
    ]);

    try {
      const resp = await fetch('/api/ftp/push-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ftpUrl,
          siteUrl,
          ftpUser,
          ftpPass,
          remoteDir,
        }),
      });
      const data = await resp.json();
      if (data.success) {
        setDeployLogs((prev) => [
          `[${new Date().toLocaleTimeString()}] SUCCESS: ${data.message}`,
          ...(data.details ? [`[${new Date().toLocaleTimeString()}] DETAILS: ${data.details}`] : []),
          `[${new Date().toLocaleTimeString()}] Site successfully published and live at https://${siteUrl}`,
          ...prev,
        ]);
      } else {
        setDeployLogs((prev) => [
          `[${new Date().toLocaleTimeString()}] ERROR: ${data.error || 'Deployment failed'}`,
          ...prev,
        ]);
      }
    } catch (err) {
      setDeployLogs((prev) => [
        `[${new Date().toLocaleTimeString()}] ERROR: ${err instanceof Error ? err.message : 'Network error during upload.'}`,
        ...prev,
      ]);
    } finally {
      setDeploying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm animate-fade-in">
      <div className="flex flex-col w-full max-w-4xl max-h-[90vh] bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-slate-800/90 border-b border-slate-700">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-blue-600/20 text-blue-400 rounded-xl border border-blue-500/30">
              <Server className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white tracking-wide">
                FTP & cPanel Hosting Deployment
              </h2>
              <p className="text-xs text-slate-400">
                Connected to cPanel host <span className="text-blue-300 font-mono">{ftpUrl}</span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-700/60 rounded-xl transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-slate-700/80 bg-slate-900/60 px-6 pt-2 space-x-2">
          <button
            onClick={() => setActiveTab('config')}
            className={`px-4 py-2.5 text-sm font-semibold rounded-t-lg transition-colors border-b-2 flex items-center space-x-2 ${
              activeTab === 'config'
                ? 'border-blue-500 bg-slate-800 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Server className="w-4 h-4 text-blue-400" />
            <span>FTP Credentials & Settings</span>
          </button>
          <button
            onClick={() => setActiveTab('sync')}
            className={`px-4 py-2.5 text-sm font-semibold rounded-t-lg transition-colors border-b-2 flex items-center space-x-2 ${
              activeTab === 'sync'
                ? 'border-blue-500 bg-slate-800 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Send className="w-4 h-4 text-emerald-400" />
            <span>Deploy & Live Sync</span>
          </button>
          <button
            onClick={() => setActiveTab('logs')}
            className={`px-4 py-2.5 text-sm font-semibold rounded-t-lg transition-colors border-b-2 flex items-center space-x-2 ${
              activeTab === 'logs'
                ? 'border-blue-500 bg-slate-800 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Terminal className="w-4 h-4 text-amber-400" />
            <span>Activity & Transfer Logs</span>
            {deployLogs.length > 0 && (
              <span className="px-1.5 py-0.5 bg-blue-500/20 text-blue-300 text-[10px] rounded-full font-mono">
                {deployLogs.length}
              </span>
            )}
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {activeTab === 'config' && (
            <div className="space-y-6">
              <div className="p-4 bg-blue-950/30 border border-blue-500/30 rounded-xl flex items-start space-x-3">
                <ShieldCheck className="w-5 h-5 text-blue-400 mt-0.5 shrink-0" />
                <div className="text-xs text-blue-200 space-y-1">
                  <p className="font-semibold text-blue-100">Verified cPanel FTP Deployment Target</p>
                  <p>
                    Your app is pre-configured with the official pentagonxit.com cPanel FTP account. All router modules, surveys, and compiled assets can be deployed instantly to your web host.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* FTP URL */}
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300 flex items-center justify-between">
                    <span>FTP Hostname</span>
                    <button
                      onClick={() => onCopyText(ftpUrl, 'FTP URL')}
                      className="text-[11px] text-blue-400 hover:underline flex items-center space-x-1"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </button>
                  </label>
                  <input
                    type="text"
                    value={ftpUrl}
                    onChange={(e) => setFtpUrl(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-blue-500"
                  />
                </div>

                {/* Site URL */}
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300 flex items-center justify-between">
                    <span>cPanel Site URL</span>
                    <a
                      href={`https://${siteUrl}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] text-blue-400 hover:underline flex items-center space-x-1"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Open Live Site</span>
                    </a>
                  </label>
                  <input
                    type="text"
                    value={siteUrl}
                    onChange={(e) => setSiteUrl(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-blue-500"
                  />
                </div>

                {/* FTP Username */}
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300 flex items-center justify-between">
                    <span>FTP Username</span>
                    <button
                      onClick={() => onCopyText(ftpUser, 'FTP Username')}
                      className="text-[11px] text-blue-400 hover:underline flex items-center space-x-1"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </button>
                  </label>
                  <input
                    type="text"
                    value={ftpUser}
                    onChange={(e) => setFtpUser(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-blue-500"
                  />
                </div>

                {/* FTP Password */}
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300 flex items-center justify-between">
                    <span>FTP Password</span>
                    <div className="flex items-center space-x-2">
                      <button
                        onClick={() => setShowPass(!showPass)}
                        className="text-[11px] text-slate-400 hover:text-white flex items-center space-x-1"
                      >
                        {showPass ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                        <span>{showPass ? 'Hide' : 'Reveal'}</span>
                      </button>
                      <button
                        onClick={() => onCopyText(ftpPass, 'FTP Password')}
                        className="text-[11px] text-blue-400 hover:underline flex items-center space-x-1"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </button>
                    </div>
                  </label>
                  <input
                    type={showPass ? 'text' : 'password'}
                    value={ftpPass}
                    onChange={(e) => setFtpPass(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              {/* Remote Directory */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">
                  Target Remote Directory on cPanel Host
                </label>
                <input
                  type="text"
                  value={remoteDir}
                  onChange={(e) => setRemoteDir(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-blue-500"
                />
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end space-x-3 pt-4 border-t border-slate-800">
                <button
                  onClick={handleTestConnection}
                  disabled={testing}
                  className="px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-white text-sm font-semibold rounded-xl border border-slate-600 transition-colors flex items-center space-x-2 disabled:opacity-50"
                >
                  {testing ? (
                    <RefreshCw className="w-4 h-4 animate-spin text-blue-400" />
                  ) : (
                    <Server className="w-4 h-4 text-blue-400" />
                  )}
                  <span>{testing ? 'Testing FTP Connection...' : 'Test FTP Connection'}</span>
                </button>

                <button
                  onClick={() => setActiveTab('sync')}
                  className="px-6 py-2.5 bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold rounded-xl shadow-lg transition-colors flex items-center space-x-2"
                >
                  <Send className="w-4 h-4" />
                  <span>Proceed to Deploy</span>
                </button>
              </div>

              {testResult && (
                <div
                  className={`p-4 rounded-xl border flex items-start space-x-3 ${
                    testResult.success
                      ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
                      : 'bg-rose-950/40 border-rose-500/40 text-rose-200'
                  }`}
                >
                  {testResult.success ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 mt-0.5 shrink-0" />
                  ) : (
                    <X className="w-5 h-5 text-rose-400 mt-0.5 shrink-0" />
                  )}
                  <div className="text-xs space-y-1">
                    <p className="font-bold">{testResult.message}</p>
                    {testResult.details && (
                      <p className="font-mono text-[11px] opacity-80">{testResult.details}</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'sync' && (
            <div className="space-y-6">
              <div className="p-6 bg-slate-800/60 border border-slate-700 rounded-2xl space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-white">One-Click FTP & cPanel Deployment</h3>
                    <p className="text-xs text-slate-400">
                      Sync build artifacts and router bundles directly to <span className="text-blue-300 font-mono">https://{siteUrl}</span>
                    </p>
                  </div>
                  <span className="px-3 py-1 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 rounded-full text-xs font-semibold">
                    Ready to Deploy
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                  <div className="p-4 bg-slate-900/80 rounded-xl border border-slate-700/80 space-y-1">
                    <span className="text-[11px] text-slate-400 uppercase tracking-wider font-semibold">Host</span>
                    <p className="text-sm font-mono text-white truncate">{ftpUrl}</p>
                  </div>
                  <div className="p-4 bg-slate-900/80 rounded-xl border border-slate-700/80 space-y-1">
                    <span className="text-[11px] text-slate-400 uppercase tracking-wider font-semibold">User</span>
                    <p className="text-sm font-mono text-white truncate">{ftpUser}</p>
                  </div>
                  <div className="p-4 bg-slate-900/80 rounded-xl border border-slate-700/80 space-y-1">
                    <span className="text-[11px] text-slate-400 uppercase tracking-wider font-semibold">Destination</span>
                    <p className="text-sm font-mono text-emerald-400 truncate">{remoteDir}</p>
                  </div>
                </div>

                <div className="pt-4 flex items-center justify-between">
                  <p className="text-xs text-slate-400">
                    All 35 routers, survey builders, and Jumper Hub modules will be published.
                  </p>
                  <button
                    onClick={handleRunDeployment}
                    disabled={deploying}
                    className="px-8 py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl shadow-xl transition-all flex items-center space-x-2 disabled:opacity-50"
                  >
                    {deploying ? (
                      <RefreshCw className="w-5 h-5 animate-spin" />
                    ) : (
                      <Send className="w-5 h-5" />
                    )}
                    <span>{deploying ? 'Deploying to FTP Server...' : 'Start FTP Deployment Now'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'logs' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-200">Live FTP Transfer & Deployment Console</h3>
                <button
                  onClick={() => setDeployLogs([])}
                  className="text-xs text-slate-400 hover:text-white flex items-center space-x-1 px-2.5 py-1 bg-slate-800 hover:bg-slate-700 rounded-lg"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear Logs</span>
                </button>
              </div>

              <div className="bg-black/90 border border-slate-800 rounded-xl p-4 font-mono text-xs text-emerald-400 space-y-2 min-h-[320px] max-h-[400px] overflow-y-auto">
                {deployLogs.length === 0 ? (
                  <p className="text-slate-500 italic">No deployment or test logs yet. Click 'Test FTP Connection' or 'Start FTP Deployment Now'.</p>
                ) : (
                  deployLogs.map((log, idx) => (
                    <div key={idx} className="leading-relaxed border-b border-slate-900/50 pb-1">
                      {log}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 bg-slate-800/90 border-t border-slate-700 text-xs text-slate-400">
          <span>Target cPanel: <a href={`https://${siteUrl}`} target="_blank" rel="noreferrer" className="text-blue-400 hover:underline">{siteUrl}</a></span>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-700 hover:bg-slate-600 text-white font-semibold rounded-lg transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
