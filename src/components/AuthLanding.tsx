import { useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Check,
  CheckSquare,
  Copy,
  ExternalLink,
  GitBranch,
  Zap,
} from 'lucide-react';
import firebaseConfig from '../../firebase-applet-config.json';

interface AuthLandingProps {
  onSignIn: () => Promise<void>;
  errorMessage?: string | null;
}

const RUNTIME_DOMAINS = [
  'ais-dev-pvec7fl5dlk6xvwnbsjun5-560899872879.asia-southeast1.run.app',
  'ais-pre-pvec7fl5dlk6xvwnbsjun5-560899872879.asia-southeast1.run.app',
];

export function AuthLanding({ onSignIn, errorMessage }: AuthLandingProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [copiedDomain, setCopiedDomain] = useState<string | null>(null);

  const handleSignIn = async () => {
    setSigningIn(true);
    try {
      await onSignIn();
    } finally {
      setSigningIn(false);
    }
  };

  const currentHost =
    typeof window !== 'undefined' && window.location.hostname ? window.location.hostname : '';
  const domainsToAuthorize = Array.from(
    new Set([currentHost, ...RUNTIME_DOMAINS].filter(Boolean))
  );
  const isUnauthorizedDomain = Boolean(
    errorMessage && /unauthorized-domain/i.test(errorMessage)
  );
  const firebaseAuthSettingsUrl = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`;

  const handleCopyDomain = async (domain: string) => {
    try {
      await navigator.clipboard.writeText(domain);
      setCopiedDomain(domain);
      setTimeout(() => setCopiedDomain((prev) => (prev === domain ? null : prev)), 2500);
    } catch {
      // ignore clipboard error
    }
  };

  return (
    <div
      className="min-h-screen text-slate-200 flex flex-col"
      style={{
        backgroundColor: '#060913',
        backgroundImage:
          'radial-gradient(ellipse 65% 40% at 50% 100%, rgba(16, 185, 129, 0.12), transparent), linear-gradient(rgba(148, 163, 184, 0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(148, 163, 184, 0.035) 1px, transparent 1px)',
        backgroundSize: '100% 100%, 48px 48px, 48px 48px',
      }}
    >
      <header className="border-b border-slate-800/80 bg-[#080d1a]/90 backdrop-blur-md px-6 lg:px-10 h-16 flex items-center justify-between gap-8">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-slate-800 to-slate-950 border border-slate-700/80 flex items-center justify-center">
            <span className="font-display font-bold text-sm bg-gradient-to-br from-sky-400 to-emerald-400 bg-clip-text text-transparent">
              F
            </span>
          </div>
          <span className="font-display text-base font-bold tracking-wide text-white">
            FAUL.APP
          </span>
        </div>

        <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-400">
          <a href="#modules" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
            Router Modules
          </a>
          <a href="#workflow" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
            Jumper Extraction
          </a>
          <a href="#analytics" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
            Studio &amp; Analytics
          </a>
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={handleSignIn}
            disabled={signingIn}
            className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {signingIn ? 'Signing in...' : 'Sign in with Google'}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12 lg:py-20">
        <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-center">
            <p className="font-mono text-xs uppercase tracking-[0.16em] text-emerald-400 mb-3">
              FAUL.APP · Router Modules · SurveySource Studio
            </p>
            <h1 className="font-display text-3xl sm:text-4xl lg:text-[2.75rem] font-bold text-white tracking-tight leading-[1.15] [text-wrap:balance] mb-5">
              Extract survey tokens, generate jumpers, and verify live callbacks.
            </h1>
            <p className="text-sm sm:text-base text-slate-400 leading-relaxed max-w-xl mb-8">
              Switch seamlessly across 25+ sample routers including Cint, Cint V2, SSI-DKR, Toluna,
              Samplicio, Spectrum, Prodege, SampleCube, and CPX. Inspect study URLs, generate
              completion exits, test live callback payloads, and manage surveys in one workspace.
            </p>

            {errorMessage && (
              <div
                role="alert"
                className="mb-6 bg-red-950/60 border border-red-500/40 text-red-200 text-xs rounded-xl p-4 space-y-3"
              >
                <p className="font-semibold text-red-100">{errorMessage}</p>
                {isUnauthorizedDomain && (
                  <div className="space-y-2.5 pt-2 border-t border-red-500/30 text-slate-200">
                    <p className="leading-relaxed">
                      Add these hostnames under{' '}
                      <strong className="text-white">
                        Firebase Console → Authentication → Settings → Authorized domains
                      </strong>{' '}
                      for project <code className="font-mono text-amber-300">{firebaseConfig.projectId}</code>:
                    </p>
                    <div className="space-y-1.5">
                      {domainsToAuthorize.map((dom) => (
                        <div
                          key={dom}
                          className="flex items-center justify-between gap-2 bg-slate-950/80 border border-slate-800 rounded-lg px-2.5 py-1.5"
                        >
                          <code className="font-mono text-[11px] text-emerald-300 truncate select-all">
                            {dom}
                          </code>
                          <button
                            type="button"
                            onClick={() => void handleCopyDomain(dom)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded shrink-0 cursor-pointer"
                          >
                            {copiedDomain === dom ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-400" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                      ))}
                    </div>
                    <a
                      href={firebaseAuthSettingsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors"
                    >
                      <span>Open Firebase Authorized Domains Settings</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={handleSignIn}
                disabled={signingIn}
                className="inline-flex items-center gap-2.5 px-5 py-3 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-xl disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-lg shadow-indigo-950/50"
              >
                <span>{signingIn ? 'Connecting workspace...' : 'Sign in with Google'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <span className="text-xs text-slate-500">
                Cloud-synced router modules, studies, and callback diagnostics
              </span>
            </div>
          </div>

          <div
            id="modules"
            className="lg:col-span-5 bg-[#0b1122] border border-slate-800 rounded-2xl p-6 sm:p-7 flex flex-col justify-between divide-y divide-slate-800/80"
          >
            <div className="pb-5">
              <div className="flex items-center gap-2.5 text-white font-display font-semibold text-sm mb-1.5">
                <Zap className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>25+ Router Modules &amp; Generators</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Dedicated Hostname, Basic, High, Sname, and Generator consoles including Web Apinn, CINT ALL SURVEY, and IntellSurvey.
              </p>
            </div>

            <div id="workflow" className="py-5">
              <div className="flex items-center gap-2.5 text-white font-display font-semibold text-sm mb-1.5">
                <GitBranch className="w-4 h-4 text-sky-400 shrink-0" />
                <span>Smart UUID &amp; Token Extraction</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Auto-detects 8-4-4-4-12 UUID fingerprints, RVSID, SSID, PID, PSID, and RID macros with one-click HTTP inspection and dispatch testing.
              </p>
            </div>

            <div id="analytics" className="pt-5">
              <div className="flex items-center gap-2.5 text-white font-display font-semibold text-sm mb-1.5">
                <div className="flex items-center gap-1.5">
                  <CheckSquare className="w-4 h-4 text-indigo-400 shrink-0" />
                  <BarChart3 className="w-4 h-4 text-amber-400 shrink-0" />
                </div>
                <span>Surveys, Bulk Simulator &amp; CSV Analytics</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Launch surveys, simulate bulk RID callbacks simultaneously, tag feedback, and export RFC-4180 CSV reports.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
