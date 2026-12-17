import React, { useEffect, useState } from 'react';
import { Activity, Zap } from 'lucide-react';

interface TickerItem {
  id: string;
  time: string;
  text: string;
  source: string;
}

const SAMPLE_EVENTS = [
  'Completed survey response synced from Baul.app (pid: LUD-4920, psid: panelist_9941a)',
  'Inbound router webhook verified and processed from baul.app/api/v1/stream',
  'Automated fieldwork test complete: +5 responses added to Customer Experience Survey',
  'Real-time data point batch (15 records) successfully flushed to Firestore',
  'Baul.app heartbeat acknowledged (latency 38ms, dual-admin synced: imon247bd@gmail.com & muhaminuli@gmail.com)',
];

export function LiveActivityTicker() {
  const [events, setEvents] = useState<TickerItem[]>([
    {
      id: '1',
      time: new Date().toLocaleTimeString(),
      text: 'Baul.app bridge synchronized for imon247bd@gmail.com & muhaminuli@gmail.com',
      source: 'Baul.app Sync',
    },
    {
      id: '2',
      time: new Date(Date.now() - 4000).toLocaleTimeString(),
      text: 'Synchronized 18 starter survey responses across US and EU data nodes',
      source: 'Data Router',
    },
  ]);

  useEffect(() => {
    const timer = setInterval(() => {
      const randomMsg = SAMPLE_EVENTS[Math.floor(Math.random() * SAMPLE_EVENTS.length)];
      const newItem: TickerItem = {
        id: Math.random().toString(36).substring(2, 9),
        time: new Date().toLocaleTimeString(),
        text: randomMsg,
        source: Math.random() > 0.5 ? 'Baul.app Stream' : 'Webhook Router',
      };
      setEvents((prev) => [newItem, ...prev.slice(0, 4)]);
    }, 7000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-white shadow-sm overflow-hidden relative">
      <div className="absolute top-0 right-0 px-3 py-1 bg-emerald-500/10 border-b border-l border-emerald-500/20 text-emerald-400 font-mono text-[10px] tracking-wider uppercase rounded-bl-lg flex items-center gap-1.5">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
        <span>Live Stream</span>
      </div>

      <div className="flex items-center gap-2 mb-3">
        <div className="p-1.5 bg-emerald-500/20 rounded-lg text-emerald-400">
          <Activity className="w-4 h-4" />
        </div>
        <div>
          <h2 className="text-xs font-semibold tracking-wide uppercase text-slate-400 font-mono">
            Baul.app Realtime Activity Ticker
          </h2>
          <p className="text-xs text-slate-300">
            Incoming survey submissions and synchronization events in real-time.
          </p>
        </div>
      </div>

      <div className="space-y-2 mt-2">
        {events.map((ev) => (
          <div
            key={ev.id}
            className="flex items-center justify-between gap-4 text-xs bg-slate-800/80 border border-slate-700/60 rounded-lg px-3 py-2 font-mono animate-fadeIn"
          >
            <div className="flex items-center gap-2 truncate">
              <Zap className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="text-slate-200 truncate">{ev.text}</span>
            </div>
            <div className="flex items-center gap-3 shrink-0 text-[11px] text-slate-400">
              <span className="px-2 py-0.5 rounded bg-slate-700 text-emerald-300">
                {ev.source}
              </span>
              <span>{ev.time}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
