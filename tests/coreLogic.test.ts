import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SYNCED_ADMIN_EMAILS,
  filterRoutersByAccess,
  isAdminEmail,
  isInviteExpired,
  makeAccessRequestId,
  makeInviteId,
  resolveEffectiveRouterAccess,
  sanitizeThemeAccentColor,
} from '../src/lib/accessPolicy';
import {
  buildLedgerSnapshot,
  createS2SLedgerStore,
  extractBatchUrls,
  formatS2SLedgerCsv,
  ingestInboundCallback,
  registerOutboundSession,
} from '../src/lib/s2sLedger';
import {
  evaluateRouterCompliance,
  extractRawQueryKeys,
  getDisplayProviderName,
  getDisplayRouterName,
  sanitizeWhiteLabelText,
} from '../src/lib/routerCompliance';
import { classifyAndParseQuery, runBaulTipsLookup } from '../src/lib/baulLookupEngine';
import {
  ALL_FAUL_MACRO_CHIPS,
  buildFullMethodsCatalog,
  buildFullParamsCatalog,
  synthesizeParamsAndMethods,
} from '../src/lib/paramsMethodsGenerator';
import {
  applyRespondentMacroToUrl,
  buildFinalCompletionUrl,
  extractCallbackContext,
  generateCsvFromResponses,
  parseSurveyUrl,
  sanitizeHttpUrl,
} from '../src/lib/urlRouter';
import { BAUL_ROUTER_MODULES } from '../src/data/baulRoutersData';
import { getModulesForRouter } from '../src/data/faulModulesData';

test('accessPolicy enforces exact Synced Primary Admin allowlist', () => {
  assert.deepEqual(Array.from(SYNCED_ADMIN_EMAILS), [
    'imon247bd@gmail.com',
    'muhaminuli@gmail.com',
  ]);
  assert.equal(isAdminEmail('imon247bd@gmail.com'), true);
  assert.equal(isAdminEmail('  MUHAMINULI@GMAIL.COM '), true);
  assert.equal(isAdminEmail('outsider@example.com'), false);
  assert.equal(isAdminEmail(''), false);
  assert.equal(isAdminEmail(null), false);
});

test('accessPolicy generates deterministic IDs and sanitizes survey theme accents', () => {
  const reqA = makeAccessRequestId('Researcher@Company.COM');
  const reqB = makeAccessRequestId('  researcher@company.com ');
  assert.equal(reqA, reqB);
  assert.ok(reqA.startsWith('req_'));
  assert.ok(reqA.length <= 128);

  const invA = makeInviteId('Researcher@Company.COM');
  assert.ok(invA.startsWith('inv_'));
  assert.notEqual(reqA, invA);

  assert.equal(sanitizeThemeAccentColor('INDIGO'), 'indigo');
  assert.equal(sanitizeThemeAccentColor('#4F46E5'), '#4f46e5');
  assert.equal(sanitizeThemeAccentColor('#123'), 'slate');
  assert.equal(sanitizeThemeAccentColor('javascript:alert(1)'), 'slate');
});

test('routerCompliance gates LOI speeders, required tokens, signatures, and strict casing', () => {
  const cintRouter = BAUL_ROUTER_MODULES.find((r) => r.id === 'baul_cint');
  assert.ok(cintRouter, 'Expected Cint router in BAUL_ROUTER_MODULES');

  const speederResult = evaluateRouterCompliance({
    router: cintRouter,
    extractedParams: { pid: 'CNT-8421', id: 'cint_usr_8829', hash: 'abcdef123456' },
    rawInput: 'https://s.cint.com/Survey/Start?pid=CNT-8421&id=cint_usr_8829&hash=abcdef123456',
    elapsedSeconds: 12,
  });
  assert.equal(speederResult.canDispatchComplete, false);
  assert.equal(speederResult.passed, false);
  assert.ok(speederResult.remainingSeconds > 0);
  assert.equal(speederResult.recommendedSecurityCode, 'BadQuality');

  const casingMismatchResult = evaluateRouterCompliance({
    router: cintRouter,
    extractedParams: { PID: 'CNT-8421', id: 'cint_usr_8829', hash: 'abcdef123456' },
    rawInput: 'https://s.cint.com/Survey/Start?PID=CNT-8421&id=cint_usr_8829&hash=abcdef123456',
    elapsedSeconds: cintRouter.minLoiSeconds ?? 45,
  });
  assert.ok(casingMismatchResult.casingWarnings.length > 0);
  assert.equal(casingMismatchResult.passed, false);

  const passingResult = evaluateRouterCompliance({
    router: cintRouter,
    extractedParams: { pid: 'CNT-8421', id: 'cint_usr_8829', hash: 'abcdef123456' },
    rawInput: 'https://s.cint.com/Survey/Start?pid=CNT-8421&id=cint_usr_8829&hash=abcdef123456',
    elapsedSeconds: (cintRouter.minLoiSeconds ?? 45) + 5,
  });
  assert.equal(passingResult.canDispatchComplete, true);
  assert.equal(passingResult.passed, true);
  assert.equal(passingResult.missingRequiredTokens.length, 0);

  assert.deepEqual(extractRawQueryKeys('https://example.com/path?RIS=10&psid=abc'), ['RIS', 'psid']);
});

test('routerCompliance scrubs Baul branding for non-admins but retains for admins', () => {
  const inicio = BAUL_ROUTER_MODULES.find((r) => r.id === 'baul_inicio');
  assert.ok(inicio);

  assert.equal(sanitizeWhiteLabelText('Visit https://www.baul.app/sis2/cint/modulo.php', false), 'Visit SurveyDB-01 Directory');
  assert.equal(sanitizeWhiteLabelText('Visit https://www.baul.app/sis2/cint/modulo.php', true), 'Visit https://www.baul.app/sis2/cint/modulo.php');
  assert.ok(!getDisplayProviderName(inicio.provider, false).toLowerCase().includes('baul'));
  assert.ok(!getDisplayRouterName(inicio, false).toLowerCase().includes('baul'));
});

test('baulLookupEngine classifies URLs/UUIDs and ranks matching routers', () => {
  const uuidUrl = 'https://s.cint.com/Survey/Start?pid=CNT-8421&id=550e8400-e29b-41d4-a716-446655440000';
  const classified = classifyAndParseQuery(uuidUrl);
  assert.equal(classified.kind, 'url');
  assert.equal(classified.detectedHost, 's.cint.com');
  assert.equal(classified.detectedUuid, '550e8400-e29b-41d4-a716-446655440000');

  const lookup = runBaulTipsLookup({
    routers: BAUL_ROUTER_MODULES,
    userDataSources: [],
    filters: {
      query: uuidUrl,
      provider: 'ALL',
      mode: 'ALL',
      status: 'ALL',
      scope: 'all',
      useBaulTips: true,
    },
    isAdmin: false,
  });
  assert.ok(lookup.findings.length > 0);
  assert.equal(lookup.findings[0].router.id, 'baul_cint');
});

test('paramsMethodsGenerator repairs missing params and binds PureScore & Postback modifiers', () => {
  const spectrumRouter = BAUL_ROUTER_MODULES.find((r) => r.id === 'baul_spectrum');
  assert.ok(spectrumRouter);
  const specModules = getModulesForRouter(spectrumRouter);
  assert.ok(specModules.length > 0);

  const paramsCatalog = buildFullParamsCatalog(BAUL_ROUTER_MODULES);
  const methodsCatalog = buildFullMethodsCatalog(BAUL_ROUTER_MODULES);

  const result = synthesizeParamsAndMethods({
    router: spectrumRouter,
    module: specModules[0],
    routers: BAUL_ROUTER_MODULES,
    userDataSources: [],
    paramsCatalog,
    methodsCatalog,
    selectedParamKeys: ['survey_id', 'RISN', 'transaction_id'],
    selectedMethodNames: ['PureScore Status Codes', 'POSTBACK'],
    manualValues: { survey_id: 'SPEC-7788' },
    inboundRawText: 'https://spectrumsurveys.com/start?survey_id=SPEC-7788',
    activeMacro: '',
    isAdmin: true,
  });

  assert.ok(result.presentKeys.includes('survey_id'));
  assert.ok(result.repairedMissingKeys.includes('transaction_id'));
  assert.ok(result.exitUrls.complete.includes('st=21'));
  assert.ok(result.exitUrls.terminate.includes('st=18'));
  assert.ok(result.exitUrls.quotafull.includes('st=17'));
  assert.ok(result.exitUrls.security.includes('st=19'));
  assert.ok(result.exitUrls.postbackUrl.includes('postback=1'));

  const parsedPayload = JSON.parse(result.postbackPayloadJson);
  assert.equal(parsedPayload.httpMethod, 'POST');
  assert.equal(parsedPayload.postbackEnabled, true);
});

test('urlRouter parses survey URLs, builds completion callbacks, and escapes CSV formula cells', () => {
  assert.equal(sanitizeHttpUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeHttpUrl('https://samplicio.us/cb?RIS=10'), 'https://samplicio.us/cb?RIS=10');

  const parsed = parseSurveyUrl('https://www.samplicio.us/router/start?PID=991&RID={RID}&RIS=10');
  assert.equal(parsed.valid, true);
  assert.equal(parsed.extracted?.suggestedProvider, 'Samplicio');

  const ctx = extractCallbackContext('https://notch.insights.supply/cb/?token=tok_abc&RID=resp_551&PID=991');
  assert.ok(ctx);
  assert.equal(ctx?.primaryRid, 'resp_551');
  assert.equal(
    buildFinalCompletionUrl({ context: ctx }),
    'https://notch.insights.supply/cb/?token=tok_abc&RID=resp_551'
  );
  assert.equal(
    applyRespondentMacroToUrl('https://example.com/end?RID={RID}', 'panelist_12'),
    'https://example.com/end?RID=panelist_12'
  );

  const csv = generateCsvFromResponses(
    {
      id: 'srv_1',
      ownerId: 'u_1',
      title: 'Test',
      description: '',
      status: 'active',
      themeAccentColor: 'slate',
      questions: [{ id: 'q1', type: 'text', label: 'Notes', required: false }],
      dataSourceIds: [],
      webhooks: [],
      totalResponses: 1,
    },
    [
      {
        id: 'resp_1',
        surveyId: 'srv_1',
        sourceName: '=HYPERLINK("http://evil")',
        answers: { q1: '@SUM(A1:A2)' },
        routerParams: { pid: '1', psid: '2', mid: 'US', sid: '3', hash: 'abc' },
        completionOutcome: 'complete',
        durationSeconds: 30,
        submittedAt: '2026-01-01T00:00:00.000Z',
        isSample: false,
      },
    ]
  );
  assert.ok(csv.includes("'=HYPERLINK"));
  assert.ok(csv.includes("'@SUM(A1:A2)"));
});

test('BAUL_ROUTER_MODULES parity metadata is internally consistent across all routers', () => {
  assert.ok(BAUL_ROUTER_MODULES.length >= 20, 'Expected full multi-router parity directory');
  const seenIds = new Set<string>();
  for (const router of BAUL_ROUTER_MODULES) {
    assert.ok(router.id && !seenIds.has(router.id), `Duplicate or missing router id: ${router.id}`);
    seenIds.add(router.id);
    assert.ok(router.name.trim().length > 0);
    assert.ok(Array.isArray(router.outputs) && router.outputs.length >= 3, `Router ${router.id} missing exit templates`);
    assert.ok(typeof router.minLoiSeconds === 'number' && router.minLoiSeconds >= 0);
  }
});

test('ALL_FAUL_MACRO_CHIPS contains no duplicate macro keys such as {transaction_id}', () => {
  const macros = ALL_FAUL_MACRO_CHIPS.map((c) => c.macro);
  assert.equal(new Set(macros).size, macros.length);
  const txnChip = ALL_FAUL_MACRO_CHIPS.find((c) => c.macro === '{transaction_id}');
  assert.equal(txnChip?.targetParam, 'transaction_id');
});

test('accessPolicy resolves router limits and expiration for non-admin vs admin members', () => {
  const futureIso = '2099-01-01T23:59:59.000Z';
  const pastIso = '2020-01-01T00:00:00.000Z';

  assert.equal(isInviteExpired({ accessExpiresAt: pastIso }, Date.parse('2026-01-01T00:00:00Z')), true);
  assert.equal(isInviteExpired({ accessExpiresAt: futureIso }, Date.parse('2026-01-01T00:00:00Z')), false);

  const restrictedAccess = resolveEffectiveRouterAccess({
    isAdmin: false,
    invite: {
      routerAccessMode: 'restricted',
      allowedRouterIds: ['baul_cint', 'baul_spectrum', 'baul_cint'],
      accessExpiresAt: futureIso,
    },
    nowMs: Date.parse('2026-01-01T00:00:00Z'),
  });
  assert.equal(restrictedAccess.authorized, true);
  assert.equal(restrictedAccess.expired, false);
  assert.deepEqual(restrictedAccess.allowedRouterIds, ['baul_cint', 'baul_spectrum']);

  const filtered = filterRoutersByAccess(BAUL_ROUTER_MODULES, restrictedAccess, false);
  assert.deepEqual(
    filtered.map((r) => r.id),
    ['baul_cint', 'baul_spectrum']
  );

  // Admins always get all routers even if an invite exists
  const adminFiltered = filterRoutersByAccess(BAUL_ROUTER_MODULES, restrictedAccess, true);
  assert.equal(adminFiltered.length, BAUL_ROUTER_MODULES.length);

  // Expired invite blocks entry cleanly
  const expiredAccess = resolveEffectiveRouterAccess({
    isAdmin: false,
    invite: {
      routerAccessMode: 'all',
      allowedRouterIds: [],
      accessExpiresAt: pastIso,
    },
    nowMs: Date.parse('2026-01-01T00:00:00Z'),
  });
  assert.equal(expiredAccess.authorized, false);
  assert.equal(expiredAccess.expired, true);
});

test('s2sLedger reconciles outbound sessions, blocks duplicates, flags speeders, and escapes CSV', () => {
  const store = createS2SLedgerStore();

  // Register normal session
  const s1 = registerOutboundSession(store, {
    targetId: 'baul_cint',
    targetName: '=CMD("calc")',
    provider: 'Cint',
    transactionId: 'TX-1001',
    psid: 'PS-1001',
    minLoiSeconds: 45,
    createdAt: '2026-06-01T10:00:00.000Z',
  });
  assert.equal(s1.matchStatus, 'pending');

  // Matching callback after 60s -> matched
  const cb1 = ingestInboundCallback(store, {
    method: 'GET',
    targetId: 'baul_cint',
    params: { status: 'complete', transaction_id: 'TX-1001', psid: 'PS-1001' },
    nowIso: '2026-06-01T10:01:00.000Z',
  });
  assert.equal(cb1.matchStatus, 'matched');
  assert.equal(cb1.outcome, 'complete');
  assert.equal(cb1.loiSeconds, 60);

  // Duplicate hit on same transaction -> duplicate_blocked
  const cb2 = ingestInboundCallback(store, {
    method: 'POST',
    targetId: 'baul_cint',
    params: { status: 'complete', transaction_id: 'TX-1001' },
    nowIso: '2026-06-01T10:01:10.000Z',
  });
  assert.equal(cb2.matchStatus, 'duplicate_blocked');

  // Second session answered too quickly (10s < 45s) -> speeder_flagged
  registerOutboundSession(store, {
    targetId: 'baul_spectrum',
    targetName: 'Spectrum',
    provider: 'Spectrum',
    transactionId: 'TX-FAST',
    minLoiSeconds: 45,
    createdAt: '2026-06-01T10:02:00.000Z',
  });
  const cbSpeeder = ingestInboundCallback(store, {
    method: 'GET',
    targetId: 'baul_spectrum',
    params: { outcome: '10', tx: 'TX-FAST' },
    nowIso: '2026-06-01T10:02:10.000Z',
  });
  assert.equal(cbSpeeder.matchStatus, 'speeder_flagged');
  assert.equal(cbSpeeder.outcome, 'complete');

  // Unmatched orphan callback
  const cbOrphan = ingestInboundCallback(store, {
    method: 'GET',
    params: { status: 'terminate', transaction_id: 'TX-UNKNOWN' },
  });
  assert.equal(cbOrphan.matchStatus, 'unmatched');

  const snapshot = buildLedgerSnapshot(store);
  assert.equal(snapshot.stats.totalSessions, 2);
  assert.equal(snapshot.stats.matchedCount, 1);
  assert.equal(snapshot.stats.duplicateBlockedCount, 1);
  assert.equal(snapshot.stats.speederCount, 1);
  assert.equal(snapshot.stats.unmatchedCount, 1);

  const csv = formatS2SLedgerCsv(store);
  assert.ok(csv.includes("'=CMD"));
});

test('extractBatchUrls parses multi-line study URLs and builds S2S exit links', () => {
  const rows = extractBatchUrls(
    'https://notch.insights.supply/cb?pid=99&psid=P1&transaction_id=TX9\nnot-a-url',
    'https://surveys.mybrand.com'
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].valid, true);
  assert.equal(rows[0].pid, '99');
  assert.equal(rows[0].psid, 'P1');
  assert.equal(rows[0].transactionId, 'TX9');
  assert.ok(rows[0].completeRedirectUrl.startsWith('https://surveys.mybrand.com/api/s2s/callback?'));
  assert.ok(rows[0].completeRedirectUrl.includes('status=complete'));
  assert.equal(rows[1].valid, false);
});

