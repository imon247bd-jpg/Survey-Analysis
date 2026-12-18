import React, { useMemo } from 'react';
import { Activity, Zap } from 'lucide-react';
import type { DataSourceDoc, SurveyDoc } from '../types/survey';

interface TickerItem {
  id: string;
  time: string;
  text: string;
  source: string;
}

interface LiveActivityTickerProps {
  surveys?: SurveyDoc[];
  dataSources?: DataSourceDoc[];
}

function toDisplayTime(ts: unknown): string {
  if (!ts) return 'Synced';
  if (typeof ts === 'string') {
    const d = new Date(ts);
    return Number.isNaN(d.getTime()) ? 'Synced' : d.toLocaleTimeString();
  }
  if (ts instanceof Date) return ts.toLocaleTimeString();
  if (
    typeof ts === 'object' &&
    ts !== null &&
    'toDate' in ts &&
    typeof (ts as { toDate: () => Date }).toDate === 'function'
  ) {
    return (ts as { toDate: () => Date }).toDate().toLocaleTimeString();
  }
  return 'Synced';
}

export function LiveActivityTicker({ surveys = [], dataSources = [] }: LiveActivityTickerProps) {
  const events = useMemo<TickerItem[]>(() => {
    const items: TickerItem[] = [];

    for (const sv of surveys.slice(0, 3)) {
      items.push({
        id: `sv_${sv.id}`,
        time: toDisplayTime(sv.updatedAt),
        text: `Survey "${sv.title}" (${sv.status}) · ${sv.responseCount ?? 0} response(s) synced`,
        source: sv.status === 'published' ? 'Published Study' : 'Survey Draft',
      });
    }

    for (const ds of dataSources.slice(0, 2)) {
      items.push({
        id: `ds_${ds.id}`,
        time: toDisplayTime(ds.updatedAt),
        text: `Router "${ds.name}" (${ds.providerType}) · ${ds.trackedParams.length} tracked param(s)`,
        source: ds.status === 'active' ? 'Active Router' : `Router (${ds.status})`,
      });
    }

    if (items.length === 0) {
      items.push({
        id: 'empty_sync',
        time: 'Ready',
        text: 'Firestore workspace bridge active — create a survey or connect a router to stream records.',
        source: 'Firestore Sync',
      });
    }

    return items.slice(0, 5);
  }, [surveys, dataSources]);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-white shadow-sm overflow-hidden relative">
      <div className="absolute top-0 right-0 px-3 py-1 bg-emerald-500/10 border-b border-l border-emerald-500/20 text-emerald-400 font-mono text-[10px] tracking-wider uppercase rounded-bl-lg flex items-center gap-1.5">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
        <span>Live Sync</span>
      </div>

      <div className="flex items-center gap-2 mb-3">
        <div className="p-1.5 bg-emerald-500/20 rounded-lg text-emerald-400">
          <Activity className="w-4 h-4" />
        </div>
        <div>
          <h2 className="text-xs font-semibold tracking-wide uppercase text-slate-400 font-mono">
            SurveyDB-01 Realtime Workspace Activity
          </h2>
          <p className="text-xs text-slate-300">
            Latest persisted surveys and router module records from Firestore.
          </p>
        </div>
      </div>

      <div className="space-y-2 mt-2">
        {events.map((ev) => (
          <div
            key={ev.id}
            className="flex items-center justify-between gap-4 text-xs bg-slate-800/80 border border-slate-700/60 rounded-lg px-3 py-2 font-mono"
          >
            <div className="flex items-center gap-2 truncate">
              <Zap className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="text-slate-200 truncate">{ev.text}</span>
            </div>
            <div className="flex items-center gap-3 shrink-0 text-[11px] text-slate-400">
              <span className="px-2 py-0.5 rounded bg-slate-700 text-emerald-300">
                {ev.source}
              </span>
              <span className="tabular-nums">{ev.time}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
