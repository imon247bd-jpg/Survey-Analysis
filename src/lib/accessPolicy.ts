import { SCHEMA_LIMITS, type RouterAccessMode, type TeamInviteDoc } from '../types/survey';

export const SYNCED_ADMIN_EMAILS = ['imon247bd@gmail.com', 'muhaminuli@gmail.com'] as const;
export const PRIMARY_ADMIN_EMAIL = SYNCED_ADMIN_EMAILS[0];
export const MAX_ALLOWED_ROUTERS = 45;

export function isAdminEmail(email?: string | null): boolean {
  const normalized = (email || '').trim().toLowerCase();
  if (!normalized) return false;
  return SYNCED_ADMIN_EMAILS.some((adminEmail) => adminEmail === normalized);
}

export function clampStr(val: string | undefined, max: number): string {
  return (val || '').trim().slice(0, max);
}

function stableEmailHashId(prefix: string, email: string): string {
  const normalized = email.trim().toLowerCase();
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
  }
  const slug = normalized.replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 48);
  return `${prefix}_${slug}_${h1.toString(36)}${h2.toString(36)}`.slice(0, SCHEMA_LIMITS.ID_MAX);
}

export function makeInviteId(email: string): string {
  return stableEmailHashId('inv', email);
}

export function makeAccessRequestId(email: string): string {
  return stableEmailHashId('req', email);
}

const PRESET_THEME_COLORS = new Set(['slate', 'indigo', 'emerald', 'rose', 'amber']);

export function sanitizeThemeAccentColor(raw?: string): string {
  const cleaned = clampStr(raw || 'slate', 30);
  if (PRESET_THEME_COLORS.has(cleaned.toLowerCase())) {
    return cleaned.toLowerCase();
  }
  if (/^#[0-9a-fA-F]{6}$/.test(cleaned)) {
    return cleaned.toLowerCase();
  }
  return 'slate';
}

export function sanitizeAllowedRouterIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      if (seen.size >= MAX_ALLOWED_ROUTERS) break;
    }
  }
  return Array.from(seen);
}

export function sanitizeAccessExpiresAt(raw?: string | null): string {
  const cleaned = clampStr(raw || '', 64);
  if (!cleaned) return '';
  const parsed = Date.parse(cleaned);
  if (Number.isNaN(parsed)) return '';
  return new Date(parsed).toISOString();
}

export function isInviteExpired(
  invite?: Pick<TeamInviteDoc, 'accessExpiresAt'> | null,
  nowMs = Date.now()
): boolean {
  if (!invite?.accessExpiresAt) return false;
  const expMs = Date.parse(invite.accessExpiresAt);
  if (Number.isNaN(expMs)) return false;
  return expMs <= nowMs;
}

export interface EffectiveRouterAccess {
  authorized: boolean;
  expired: boolean;
  routerAccessMode: RouterAccessMode;
  allowedRouterIds: string[];
  accessExpiresAt: string;
}

export function resolveEffectiveRouterAccess(options: {
  isAdmin: boolean;
  invite?: Pick<TeamInviteDoc, 'routerAccessMode' | 'allowedRouterIds' | 'accessExpiresAt'> | null;
  nowMs?: number;
}): EffectiveRouterAccess {
  const { isAdmin, invite, nowMs = Date.now() } = options;
  if (isAdmin) {
    return {
      authorized: true,
      expired: false,
      routerAccessMode: 'all',
      allowedRouterIds: [],
      accessExpiresAt: '',
    };
  }
  if (!invite) {
    return {
      authorized: false,
      expired: false,
      routerAccessMode: 'restricted',
      allowedRouterIds: [],
      accessExpiresAt: '',
    };
  }
  const expired = isInviteExpired(invite, nowMs);
  const cleanIds = sanitizeAllowedRouterIds(invite.allowedRouterIds);
  const mode: RouterAccessMode =
    invite.routerAccessMode === 'restricted' ? 'restricted' : 'all';

  return {
    authorized: !expired,
    expired,
    routerAccessMode: mode,
    allowedRouterIds: mode === 'restricted' ? cleanIds : [],
    accessExpiresAt: sanitizeAccessExpiresAt(invite.accessExpiresAt),
  };
}

export function filterRoutersByAccess<T extends { id: string }>(
  routers: T[],
  access: Pick<EffectiveRouterAccess, 'routerAccessMode' | 'allowedRouterIds'>,
  isAdmin: boolean
): T[] {
  if (isAdmin || access.routerAccessMode === 'all') {
    return routers;
  }
  const allowedSet = new Set(access.allowedRouterIds);
  return routers.filter((r) => r.id !== 'baul_inicio' && allowedSet.has(r.id));
}
