export type S2SOutcomeStatus =
  | 'complete'
  | 'terminate'
  | 'quotafull'
  | 'security'
  | 'unknown';

export type S2SLedgerMatchStatus =
  | 'pending'
  | 'matched'
  | 'duplicate_blocked'
  | 'speeder_flagged'
  | 'unmatched';

export interface S2SSessionRecord {
  id: string;
  targetId: string;
  targetName: string;
  provider: string;
  surveyId?: string;
  outboundUrl?: string;
  transactionId: string;
  risn: string;
  psid: string;
  rid: string;
  minLoiSeconds: number;
  createdAt: string;
  lastCallbackAt?: string;
  callbackCount: number;
  outcome: S2SOutcomeStatus | 'pending';
  matchStatus: S2SLedgerMatchStatus;
  loiSeconds?: number;
  flags: string[];
}

export interface S2SCallbackReceipt {
  id: string;
  receivedAt: string;
  method: 'GET' | 'POST';
  targetId: string;
  matchedSessionId: string | null;
  matchStatus: S2SLedgerMatchStatus;
  outcome: S2SOutcomeStatus;
  rawStatus: string;
  matchedBy?: 'transactionId' | 'risn' | 'psid' | 'rid' | 'sessionId';
  identifiers: {
    sessionId?: string;
    transactionId?: string;
    risn?: string;
    psid?: string;
    rid?: string;
  };
  loiSeconds?: number;
  flags: string[];
  queryParams: Record<string, string>;
}

export interface S2SLedgerSnapshot {
  sessions: S2SSessionRecord[];
  callbacks: S2SCallbackReceipt[];
  stats: {
    totalSessions: number;
    matchedCount: number;
    pendingCount: number;
    duplicateBlockedCount: number;
    speederCount: number;
    unmatchedCount: number;
    totalCallbacks: number;
  };
}

export interface S2SLedgerStore {
  sessions: S2SSessionRecord[];
  callbacks: S2SCallbackReceipt[];
}

const MAX_SESSIONS = 250;
const MAX_CALLBACKS = 400;

function cleanStr(val: unknown, max = 160): string {
  if (val === null || val === undefined) return '';
  return String(val).trim().slice(0, max);
}

function makeLedgerId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function normalizeCallbackOutcome(rawStatus: unknown): S2SOutcomeStatus {
  const s = cleanStr(rawStatus, 80).toLowerCase();
  if (!s) return 'unknown';

  if (
    s === '1' ||
    s === '10' ||
    s === 'c' ||
    s.includes('complete') ||
    s.includes('comp') ||
    s === 'success' ||
    s === 'qualified'
  ) {
    return 'complete';
  }
  if (
    s === '2' ||
    s === '20' ||
    s === 't' ||
    s.includes('term') ||
    s.includes('screenout') ||
    s.includes('screen_out') ||
    s === 'disqualified'
  ) {
    return 'terminate';
  }
  if (
    s === '3' ||
    s === '30' ||
    s === '40' ||
    s === 'q' ||
    s.includes('quota') ||
    s.includes('overquota') ||
    s === 'full'
  ) {
    return 'quotafull';
  }
  if (
    s === '4' ||
    s === '50' ||
    s === '70' ||
    s === 's' ||
    s.includes('sec') ||
    s.includes('fraud') ||
    s.includes('quality') ||
    s.includes('speed')
  ) {
    return 'security';
  }
  return 'unknown';
}

export function extractIdentifierCandidates(params: Record<string, unknown>): {
  sessionId: string;
  transactionId: string;
  risn: string;
  psid: string;
  rid: string;
  rawStatus: string;
} {
  const flat: Record<string, string> = {};
  for (const [k, v] of Object.entries(params || {})) {
    const val = Array.isArray(v) ? cleanStr(v[0], 200) : cleanStr(v, 200);
    if (val) flat[k.toLowerCase()] = val;
  }

  const sessionId =
    flat.session_id || flat.sessionid || flat.sid || '';
  const transactionId =
    flat.transaction_id ||
    flat.tx ||
    flat.txid ||
    flat.transid ||
    flat.cint_id ||
    '';
  const risn = flat.risn || '';
  const psid = flat.psid || flat.pid || flat.panelist_id || flat.uid || '';
  const rid = flat.rid || flat.resp_id || flat.respondent_id || '';
  const rawStatus =
    flat.status ||
    flat.outcome ||
    flat.result ||
    flat.rs ||
    flat.sc ||
    flat.termination_code ||
    '';

  return { sessionId, transactionId, risn, psid, rid, rawStatus };
}

export function createS2SLedgerStore(): S2SLedgerStore {
  return { sessions: [], callbacks: [] };
}

export function registerOutboundSession(
  store: S2SLedgerStore,
  input: {
    targetId?: string;
    targetName?: string;
    provider?: string;
    surveyId?: string;
    outboundUrl?: string;
    transactionId?: string;
    risn?: string;
    psid?: string;
    rid?: string;
    minLoiSeconds?: number;
    createdAt?: string;
  }
): S2SSessionRecord {
  const tx = cleanStr(input.transactionId, 120) || makeLedgerId('tx');
  const risn = cleanStr(input.risn, 120);
  const psid = cleanStr(input.psid, 120);
  const rid = cleanStr(input.rid, 120);

  // Deduplicate if an active session already uses the exact transactionId
  const existing = store.sessions.find((s) => tx && s.transactionId === tx);
  if (existing) {
    return existing;
  }

  const minLoi = Number.isFinite(input.minLoiSeconds)
    ? Math.max(0, Math.min(3600, Math.round(Number(input.minLoiSeconds))))
    : 45;

  const record: S2SSessionRecord = {
    id: makeLedgerId('sess'),
    targetId: cleanStr(input.targetId || 'custom', 80) || 'custom',
    targetName: cleanStr(input.targetName || 'Router Target', 120) || 'Router Target',
    provider: cleanStr(input.provider || 'Router', 80) || 'Router',
    surveyId: cleanStr(input.surveyId, 120) || undefined,
    outboundUrl: cleanStr(input.outboundUrl, 600) || undefined,
    transactionId: tx,
    risn,
    psid,
    rid,
    minLoiSeconds: minLoi,
    createdAt: input.createdAt || new Date().toISOString(),
    callbackCount: 0,
    outcome: 'pending',
    matchStatus: 'pending',
    flags: [],
  };

  store.sessions.unshift(record);
  if (store.sessions.length > MAX_SESSIONS) {
    store.sessions.length = MAX_SESSIONS;
  }
  return record;
}

export function ingestInboundCallback(
  store: S2SLedgerStore,
  input: {
    method: 'GET' | 'POST';
    targetId?: string;
    params: Record<string, unknown>;
    nowIso?: string;
  }
): S2SCallbackReceipt {
  const nowIso = input.nowIso || new Date().toISOString();
  const targetId = cleanStr(input.targetId || 'global', 80) || 'global';
  const ids = extractIdentifierCandidates(input.params);
  const outcome = normalizeCallbackOutcome(ids.rawStatus);

  const normalizedParams: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.params || {})) {
    const val = Array.isArray(v) ? cleanStr(v[0], 300) : cleanStr(v, 300);
    if (k && val) {
      normalizedParams[cleanStr(k, 80)] = val;
    }
  }

  let matchedSession: S2SSessionRecord | undefined;
  let matchedBy: S2SCallbackReceipt['matchedBy'];

  if (ids.sessionId) {
    matchedSession = store.sessions.find((s) => s.id === ids.sessionId);
    if (matchedSession) matchedBy = 'sessionId';
  }
  if (!matchedSession && ids.transactionId) {
    matchedSession = store.sessions.find((s) => s.transactionId === ids.transactionId);
    if (matchedSession) matchedBy = 'transactionId';
  }
  if (!matchedSession && ids.risn) {
    matchedSession = store.sessions.find((s) => s.risn && s.risn === ids.risn);
    if (matchedSession) matchedBy = 'risn';
  }
  if (!matchedSession && ids.psid) {
    matchedSession = store.sessions.find((s) => s.psid && s.psid === ids.psid);
    if (matchedSession) matchedBy = 'psid';
  }
  if (!matchedSession && ids.rid) {
    matchedSession = store.sessions.find((s) => s.rid && s.rid === ids.rid);
    if (matchedSession) matchedBy = 'rid';
  }

  const flags: string[] = [];
  let matchStatus: S2SLedgerMatchStatus = 'unmatched';
  let loiSeconds: number | undefined;

  if (matchedSession) {
    const explicitLoi = Number(normalizedParams.loi || normalizedParams.duration_seconds || normalizedParams.duration);
    if (Number.isFinite(explicitLoi) && explicitLoi >= 0) {
      loiSeconds = Math.round(explicitLoi);
    } else {
      const startMs = Date.parse(matchedSession.createdAt);
      const endMs = Date.parse(nowIso);
      if (!Number.isNaN(startMs) && !Number.isNaN(endMs)) {
        loiSeconds = Math.max(0, Math.round((endMs - startMs) / 1000));
      }
    }

    const isAlreadySettled = matchedSession.callbackCount > 0;
    const isSpeeder =
      outcome === 'complete' &&
      matchedSession.minLoiSeconds > 0 &&
      typeof loiSeconds === 'number' &&
      loiSeconds < matchedSession.minLoiSeconds;

    if (isAlreadySettled) {
      matchStatus = 'duplicate_blocked';
      flags.push('duplicate_callback');
    } else if (isSpeeder) {
      matchStatus = 'speeder_flagged';
      flags.push(`speeder_loi_${loiSeconds}s_lt_${matchedSession.minLoiSeconds}s`);
    } else {
      matchStatus = 'matched';
    }

    matchedSession.callbackCount += 1;
    matchedSession.lastCallbackAt = nowIso;
    if (typeof loiSeconds === 'number' && matchedSession.loiSeconds === undefined) {
      matchedSession.loiSeconds = loiSeconds;
    }
    if (!isAlreadySettled) {
      matchedSession.outcome = outcome;
      matchedSession.matchStatus = matchStatus;
    } else if (!matchedSession.flags.includes('duplicate_callback')) {
      matchedSession.flags.push('duplicate_callback');
    }
    for (const f of flags) {
      if (!matchedSession.flags.includes(f)) {
        matchedSession.flags.push(f);
      }
    }
  } else {
    flags.push('orphan_callback_no_matching_session');
  }

  const receipt: S2SCallbackReceipt = {
    id: makeLedgerId('cb'),
    receivedAt: nowIso,
    method: input.method,
    targetId,
    matchedSessionId: matchedSession?.id || null,
    matchStatus,
    outcome,
    rawStatus: ids.rawStatus || 'unspecified',
    matchedBy,
    identifiers: {
      ...(ids.sessionId ? { sessionId: ids.sessionId } : {}),
      ...(ids.transactionId ? { transactionId: ids.transactionId } : {}),
      ...(ids.risn ? { risn: ids.risn } : {}),
      ...(ids.psid ? { psid: ids.psid } : {}),
      ...(ids.rid ? { rid: ids.rid } : {}),
    },
    loiSeconds,
    flags,
    queryParams: normalizedParams,
  };

  store.callbacks.unshift(receipt);
  if (store.callbacks.length > MAX_CALLBACKS) {
    store.callbacks.length = MAX_CALLBACKS;
  }

  return receipt;
}

export function buildLedgerSnapshot(store: S2SLedgerStore): S2SLedgerSnapshot {
  let matchedCount = 0;
  let pendingCount = 0;
  let duplicateBlockedCount = 0;
  let speederCount = 0;

  for (const s of store.sessions) {
    if (s.matchStatus === 'pending') pendingCount += 1;
    else if (s.matchStatus === 'matched') matchedCount += 1;
    else if (s.matchStatus === 'speeder_flagged') speederCount += 1;
    if (s.callbackCount > 1 || s.matchStatus === 'duplicate_blocked') {
      duplicateBlockedCount += 1;
    }
  }

  const unmatchedCount = store.callbacks.filter((c) => c.matchStatus === 'unmatched').length;

  return {
    sessions: store.sessions,
    callbacks: store.callbacks,
    stats: {
      totalSessions: store.sessions.length,
      matchedCount,
      pendingCount,
      duplicateBlockedCount,
      speederCount,
      unmatchedCount,
      totalCallbacks: store.callbacks.length,
    },
  };
}

function escapeCsvCell(raw: unknown): string {
  const s = raw === null || raw === undefined ? '' : String(raw);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function formatS2SLedgerCsv(store: S2SLedgerStore): string {
  const headers = [
    'RecordType',
    'ID',
    'Timestamp',
    'Target',
    'MatchStatus',
    'Outcome',
    'TransactionID',
    'RISN',
    'PSID',
    'RID',
    'LOI_Seconds',
    'Flags',
  ];
  const rows: string[] = [headers.map(escapeCsvCell).join(',')];

  for (const s of store.sessions) {
    rows.push(
      [
        'SESSION',
        s.id,
        s.lastCallbackAt || s.createdAt,
        s.targetName,
        s.matchStatus,
        s.outcome,
        s.transactionId,
        s.risn,
        s.psid,
        s.rid,
        s.loiSeconds ?? '',
        s.flags.join('; '),
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  for (const c of store.callbacks) {
    rows.push(
      [
        'CALLBACK',
        c.id,
        c.receivedAt,
        c.targetId,
        c.matchStatus,
        c.outcome,
        c.identifiers.transactionId || '',
        c.identifiers.risn || '',
        c.identifiers.psid || '',
        c.identifiers.rid || '',
        c.loiSeconds ?? '',
        c.flags.join('; '),
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return rows.join('\n');
}

export interface BatchExtractedRow {
  lineNumber: number;
  rawUrl: string;
  valid: boolean;
  host: string;
  detectedProvider: string;
  pid: string;
  psid: string;
  rid: string;
  transactionId: string;
  risn: string;
  hash: string;
  completeRedirectUrl: string;
  terminateRedirectUrl: string;
  quotafullRedirectUrl: string;
}

function inferProviderFromHost(host: string): string {
  const h = host.toLowerCase();
  if (h.includes('cint') || h.includes('samplicio')) return 'Cint / Lucid';
  if (h.includes('spectrum') || h.includes('pure')) return 'Spectrum';
  if (h.includes('dynata') || h.includes('surveysampling') || h.includes('dkr')) return 'Dynata / SSI';
  if (h.includes('qualtrics')) return 'Qualtrics';
  if (h.includes('toluna')) return 'Toluna';
  if (h.includes('prodege')) return 'Prodege';
  if (h.includes('bitlabs')) return 'BitLabs';
  if (h.includes('theoremreach')) return 'TheoremReach';
  return host || 'Custom Study';
}

export function extractBatchUrls(
  rawText: string,
  callbackOrigin = 'https://redirect.local'
): BatchExtractedRow[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 100);

  const cleanOrigin = callbackOrigin.replace(/\/+$/, '');

  return lines.map((line, idx) => {
    try {
      const parsed = new URL(line);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Invalid protocol');
      }
      const sp = parsed.searchParams;
      const getParam = (...keys: string[]) => {
        for (const k of keys) {
          const direct = sp.get(k);
          if (direct) return direct;
          for (const [actualKey, val] of sp.entries()) {
            if (actualKey.toLowerCase() === k.toLowerCase() && val) return val;
          }
        }
        return '';
      };

      const pid = getParam('pid', 'panel_id', 'supplier_id', 'partner_id');
      const psid = getParam('psid', 'uid', 'panelist_id');
      const rid = getParam('rid', 'resp_id', 'respondent_id', 'MID');
      const transactionId = getParam('transaction_id', 'tx', 'txid', 'cint_id', 'sid');
      const risn = getParam('RISN', 'risn');
      const hash = getParam('hash', 'sig', 'hmac', 'k');

      const buildCallback = (status: 'complete' | 'terminate' | 'quotafull') => {
        const u = new URL(`${cleanOrigin}/api/s2s/callback`);
        u.searchParams.set('status', status);
        if (transactionId) u.searchParams.set('transaction_id', transactionId);
        if (risn) u.searchParams.set('RISN', risn);
        if (psid) u.searchParams.set('psid', psid);
        if (rid) u.searchParams.set('rid', rid);
        if (pid) u.searchParams.set('pid', pid);
        return u.toString();
      };

      return {
        lineNumber: idx + 1,
        rawUrl: line,
        valid: true,
        host: parsed.host,
        detectedProvider: inferProviderFromHost(parsed.host),
        pid,
        psid,
        rid,
        transactionId,
        risn,
        hash,
        completeRedirectUrl: buildCallback('complete'),
        terminateRedirectUrl: buildCallback('terminate'),
        quotafullRedirectUrl: buildCallback('quotafull'),
      };
    } catch {
      return {
        lineNumber: idx + 1,
        rawUrl: line,
        valid: false,
        host: 'Invalid URL',
        detectedProvider: 'Invalid',
        pid: '',
        psid: '',
        rid: '',
        transactionId: '',
        risn: '',
        hash: '',
        completeRedirectUrl: '',
        terminateRedirectUrl: '',
        quotafullRedirectUrl: '',
      };
    }
  });
}

export function formatBatchExtractionCsv(rows: BatchExtractedRow[]): string {
  const headers = [
    'Line',
    'Provider',
    'Host',
    'Valid',
    'PID',
    'PSID',
    'RID',
    'TransactionID',
    'RISN',
    'Hash',
    'CompleteCallbackURL',
    'TerminateCallbackURL',
    'QuotafullCallbackURL',
  ];
  const lines: string[] = [headers.map(escapeCsvCell).join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.lineNumber,
        r.detectedProvider,
        r.host,
        r.valid ? 'yes' : 'no',
        r.pid,
        r.psid,
        r.rid,
        r.transactionId,
        r.risn,
        r.hash,
        r.completeRedirectUrl,
        r.terminateRedirectUrl,
        r.quotafullRedirectUrl,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return lines.join('\n');
}
