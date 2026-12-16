import { useState } from 'react';
import { BarChart3, CheckSquare, GitBranch, ArrowRight } from 'lucide-react';

interface AuthLandingProps {
  onSignIn: () => Promise<void>;
  errorMessage?: string | null;
}

export function AuthLanding({ onSignIn, errorMessage }: AuthLandingProps) {
  const [signingIn, setSigningIn] = useState(false);

  const handleSignIn = async () => {
    setSigningIn(true);
    try {
      await onSignIn();
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="bg-white border-b border-slate-200 px-6 lg:px-10 h-16 flex items-center justify-between gap-8">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          SurveySource Studio
        </span>
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <a href="#capabilities" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
            Capabilities
          </a>
          <a href="#workflow" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
            Router Workflow
          </a>
          <a href="#analytics" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
            Analytics
          </a>
        </nav>
        <div className="shrink-0">
          <button
            type="button"
            onClick={handleSignIn}
            disabled={signingIn}
            className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {signingIn ? 'Signing in...' : 'Sign in with Google'}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12 lg:py-20">
        <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-center">
            <p className="text-sm font-medium text-slate-500 mb-3">
              Survey Creation · Data Source Routing · Live Analytics
            </p>
            <h1 className="font-display text-3xl sm:text-4xl lg:text-[2.75rem] font-bold text-slate-900 tracking-tight leading-[1.15] [text-wrap:balance] mb-5">
              Build surveys, route sample sources, and export clean data in one workspace.
            </h1>
            <p className="text-base text-slate-600 leading-relaxed max-w-xl mb-8">
              Design questionnaires with drag-and-drop multiple-choice, text, and rating blocks.
              Configure router modules with tracked URL parameters, publish live survey links,
              watch responses update in real time, and export CSV datasets.
            </p>

            {errorMessage && (
              <div
                role="alert"
                className="mb-6 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg px-4 py-3"
              >
                {errorMessage}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={handleSignIn}
                disabled={signingIn}
                className="inline-flex items-center gap-2.5 px-5 py-3 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>{signingIn ? 'Connecting workspace...' : 'Sign in with Google'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <span className="text-xs text-slate-500">
                Cloud-synced surveys, data sources, and live respondent links
              </span>
            </div>
          </div>

          <div
            id="capabilities"
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 sm:p-7 flex flex-col justify-between divide-y divide-slate-200"
          >
            <div className="pb-5">
              <div className="flex items-center gap-2.5 text-slate-900 font-display font-semibold text-base mb-1.5">
                <CheckSquare className="w-4 h-4 text-slate-700 shrink-0" />
                <span>Drag-and-Drop Survey Builder</span>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed">
                Compose multiple-choice, open-text, and rating scale questions with instant desktop/mobile preview and one-click publishing.
              </p>
            </div>

            <div id="workflow" className="py-5">
              <div className="flex items-center gap-2.5 text-slate-900 font-display font-semibold text-base mb-1.5">
                <GitBranch className="w-4 h-4 text-slate-700 shrink-0" />
                <span>Data Source & Parameter Router</span>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed">
                Manage provider modules, inspect inbound URL parameters (pid, psid, mid, sid, hash), and test completion redirect links.
              </p>
            </div>

            <div id="analytics" className="pt-5">
              <div className="flex items-center gap-2.5 text-slate-900 font-display font-semibold text-base mb-1.5">
                <BarChart3 className="w-4 h-4 text-slate-700 shrink-0" />
                <span>Real-Time Charts & CSV Export</span>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed">
                Monitor live response metrics, source attribution charts, rating histograms, and download RFC-4180 CSV reports anytime.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
