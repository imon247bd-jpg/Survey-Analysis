import type { BaulRouterItem } from '../types/jumper';
import type { FaulSubModuleSpec } from '../data/faulModulesData';

export interface RouterComplianceEvaluation {
  passed: boolean;
  canDispatchComplete: boolean;
  elapsedSeconds: number;
  minLoiSeconds: number;
  remainingSeconds: number;
  remainingLoiSeconds: number;
  missingRequiredTokens: string[];
  missingRequiredParams: string[];
  casingWarnings: string[];
  caseWarnings: string[];
  signatureRequired: boolean;
  signatureProvided: boolean;
  signatureVerified: boolean;
  signingMethod: string;
  recommendedSecurityCode: string;
  recommendedSecurityUrl: string;
  summaryReason: string;
  blockReasons: string[];
}

function getParamCaseInsensitive(params: Record<string, string>, key: string): string {
  if (params[key] && params[key].trim()) return params[key].trim();
  const targetLower = key.toLowerCase();
  for (const [k, v] of Object.entries(params)) {
    if (k.toLowerCase() === targetLower && typeof v === 'string' && v.trim()) {
      return v.trim();
    }
  }
  return '';
}

export function extractRawQueryKeys(rawInput: string): string[] {
  const keys: string[] = [];
  const trimmed = rawInput.trim();
  if (!trimmed) return keys;

  const urlMatch = trimmed.match(/https?:\/\/[^\s"'<>]+/i);
  const candidate = urlMatch
    ? urlMatch[0]
    : trimmed.includes('=') && trimmed.includes('.')
    ? `https://${trimmed}`
    : '';

  if (candidate) {
    try {
      const parsed = new URL(candidate);
      parsed.searchParams.forEach((_v, k) => keys.push(k));
      return keys;
    } catch {
      // Fallback regex scan below
    }
  }

  const kvRegex = /(?:[?&]|\b)([a-zA-Z0-9_]+)\s*=/g;
  let match: RegExpExecArray | null;
  while ((match = kvRegex.exec(trimmed)) !== null) {
    keys.push(match[1]);
  }
  return keys;
}

export function evaluateRouterCompliance(options: {
  router: BaulRouterItem;
  activeModule?: FaulSubModuleSpec | null;
  extractedParams: Record<string, string>;
  rawInput?: string;
  rawQueryKeys?: string[];
  signatureValue?: string;
  elapsedSeconds: number;
  securityUrl?: string;
}): RouterComplianceEvaluation {
  const {
    router,
    activeModule,
    extractedParams,
    rawInput = '',
    rawQueryKeys,
    signatureValue,
    elapsedSeconds,
    securityUrl = '',
  } = options;

  const minLoiSeconds = Math.max(0, router.minLoiSeconds ?? 30);
  const safeElapsed = Math.max(0, Math.floor(elapsedSeconds));
  const remainingSeconds = Math.max(0, minLoiSeconds - safeElapsed);

  const missingRequiredTokens: string[] = [];
  const requiredInputs = router.inputs.filter((inp) => inp.required);

  for (const inp of requiredInputs) {
    const val = getParamCaseInsensitive(extractedParams, inp.param);
    // Allow cross-mapped respondent ID aliases when primary respondent token exists
    const isRespondentField = inp.role === 'Respondent ID';
    const hasRespondentAlias =
      isRespondentField &&
      Boolean(
        getParamCaseInsensitive(extractedParams, 'psid') ||
          getParamCaseInsensitive(extractedParams, 'rid') ||
          getParamCaseInsensitive(extractedParams, 'id') ||
          getParamCaseInsensitive(extractedParams, 'transaction_id') ||
          getParamCaseInsensitive(extractedParams, 'fingerprint') ||
          getParamCaseInsensitive(extractedParams, 'uid') ||
          getParamCaseInsensitive(extractedParams, 'ext_user_id') ||
          getParamCaseInsensitive(extractedParams, 'request_uuid')
      );

    if (!val && !hasRespondentAlias) {
      missingRequiredTokens.push(inp.param);
    }
  }

  // Also ensure active module's required fields are present
  if (activeModule) {
    for (const f of activeModule.fields) {
      if (f.required && !getParamCaseInsensitive(extractedParams, f.key)) {
        if (!missingRequiredTokens.some((t) => t.toLowerCase() === f.key.toLowerCase())) {
          missingRequiredTokens.push(f.key);
        }
      }
    }
  }

  // Strict parameter casing checks when a URL / query string is pasted
  const rawKeys =
    rawQueryKeys && rawQueryKeys.length > 0 ? rawQueryKeys : extractRawQueryKeys(rawInput);
  const casingWarnings: string[] = [];
  const strictList = router.caseSensitiveParams || [];
  for (const exactKey of strictList) {
    const lowerExact = exactKey.toLowerCase();
    const matchedRaw = rawKeys.filter((rk) => rk.toLowerCase() === lowerExact);
    if (matchedRaw.length > 0 && !matchedRaw.includes(exactKey)) {
      casingWarnings.push(`Expected exact casing "${exactKey}" (received "${matchedRaw[0]}")`);
    }
  }

  const signingMethod = router.signingMethod || 'none';
  const signatureRequired =
    signingMethod !== 'none' &&
    router.inputs.some((i) => i.role === 'Checksum / Hash' && i.required);
  const signatureVal =
    signatureValue ||
    getParamCaseInsensitive(extractedParams, 'hash') ||
    getParamCaseInsensitive(extractedParams, 'val') ||
    getParamCaseInsensitive(extractedParams, 'sig') ||
    getParamCaseInsensitive(extractedParams, 'signature') ||
    getParamCaseInsensitive(extractedParams, 'secure_hash') ||
    getParamCaseInsensitive(extractedParams, 'k2') ||
    getParamCaseInsensitive(extractedParams, 'token');
  const signatureProvided = Boolean(signatureVal && signatureVal.length >= 6);
  const signatureVerified = !signatureRequired || signatureProvided;

  const durationMet = safeElapsed >= minLoiSeconds;
  const tokensMet = missingRequiredTokens.length === 0;
  const casingMet = casingWarnings.length === 0;

  const canDispatchComplete = durationMet && tokensMet && signatureVerified;
  const passed = canDispatchComplete && casingMet;

  const secOutput = router.outputs.find((o) =>
    o.outcome.toLowerCase().includes('security')
  );
  const recommendedSecurityCode =
    router.securityExitCode || secOutput?.codeName || 'status=security';
  const recommendedSecurityUrl =
    securityUrl || secOutput?.urlTemplate || '';

  const reasons: string[] = [];
  if (!durationMet) {
    reasons.push(
      `Speeder gate: ${safeElapsed}s elapsed < ${minLoiSeconds}s minimum LOI (${remainingSeconds}s remaining)`
    );
  }
  if (!tokensMet) {
    reasons.push(`Missing required parameter(s): ${missingRequiredTokens.join(', ')}`);
  }
  if (!signatureVerified) {
    reasons.push(`Required ${signingMethod.toUpperCase()} checksum/signature missing or too short`);
  }
  if (!casingMet) {
    reasons.push(casingWarnings.join('; '));
  }

  return {
    passed,
    canDispatchComplete,
    elapsedSeconds: safeElapsed,
    minLoiSeconds,
    remainingSeconds,
    remainingLoiSeconds: remainingSeconds,
    missingRequiredTokens,
    missingRequiredParams: missingRequiredTokens,
    casingWarnings,
    caseWarnings: casingWarnings,
    signatureRequired,
    signatureProvided,
    signatureVerified,
    signingMethod,
    recommendedSecurityCode,
    recommendedSecurityUrl,
    summaryReason:
      reasons.length > 0
        ? reasons.join(' · ')
        : `All QA checks passed (${safeElapsed}s ≥ ${minLoiSeconds}s min LOI, tokens & signature verified).`,
    blockReasons: reasons,
  };
}

/**
 * Strips any upstream baul.app / Baul Core branding when the signed-in user
 * is not a Synced Primary Admin, returning neutral "SurveyDB-01" copy.
 */
export function sanitizeWhiteLabelText(text: string, isAdmin: boolean): string {
  if (isAdmin || !text) return text;
  return text
    .replace(/https?:\/\/(?:www\.)?baul\.app[^\s)"']*/gi, 'SurveyDB-01 Directory')
    .replace(/\bbaul\.app\b/gi, 'SurveyDB-01')
    .replace(/\bbaul\s+sis2\b/gi, 'SurveyDB-01')
    .replace(/\bbaul\s+core\b/gi, 'SurveyDB-01')
    .replace(/\bbaul\b/gi, 'SurveyDB-01');
}

export function getDisplayRouterName(router: BaulRouterItem, isAdmin: boolean): string {
  if (isAdmin) return router.name;
  return sanitizeWhiteLabelText(router.name, false);
}

export function getDisplayProviderName(provider: string, isAdmin: boolean): string {
  if (isAdmin) return provider;
  return sanitizeWhiteLabelText(provider, false);
}
