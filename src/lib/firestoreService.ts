import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  SCHEMA_LIMITS,
  type AccessRequestDoc,
  type AssignableTeamRole,
  type AuthorizedDomainCategory,
  type AuthorizedDomainDoc,
  type AuthorizedDomainStatus,
  type ComplianceEventDoc,
  type ComplianceEventType,
  type DataSourceDoc,
  type DataSourceStatus,
  type HostingConnectionDoc,
  type HostingConnectionStatus,
  type HostingProviderId,
  type ProviderType,
  type ResponsePriority,
  type RouterAccessMode,
  type RouterKeyDoc,
  type SecurityAuditAction,
  type SecurityAuditCategory,
  type SecurityAuditLogDoc,
  type SecurityAuditSeverity,
  type SurveyDoc,
  type SurveyQuestion,
  type SurveyResponseDoc,
  type SurveyStatus,
  type TeamInviteDoc,
  type UserProfileDoc,
  type UserRole,
  type WebhookConfig,
} from '../types/survey';
import { BAUL_ROUTER_MODULES } from '../data/baulRoutersData';
import type { ProviderSurveyTemplate } from '../data/providerSurveysData';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  SYNCED_ADMIN_EMAILS,
  PRIMARY_ADMIN_EMAIL,
  isAdminEmail,
  clampStr,
  makeInviteId,
  makeAccessRequestId,
  resolveEffectiveRouterAccess,
  sanitizeAccessExpiresAt,
  sanitizeAllowedRouterIds,
  sanitizeThemeAccentColor,
} from './accessPolicy';

export { SYNCED_ADMIN_EMAILS, PRIMARY_ADMIN_EMAIL, isAdminEmail, makeAccessRequestId };

function makeSafeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, SCHEMA_LIMITS.ID_MAX);
}

function sanitizeQuestions(questions: SurveyQuestion[]): SurveyQuestion[] {
  return questions.slice(0, SCHEMA_LIMITS.MAX_QUESTIONS).map((q, idx) => {
    const cleanId = (q.id || `q_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || `q_${idx + 1}`;
    const base: SurveyQuestion = {
      id: cleanId,
      type: q.type,
      label: clampStr(q.label, 240) || `Question ${idx + 1}`,
      required: Boolean(q.required),
    };

    if (q.type === 'multiple_choice') {
      const opts = (q.options || [])
        .map((o) => clampStr(o, 120))
        .filter(Boolean)
        .slice(0, SCHEMA_LIMITS.MAX_OPTIONS);
      base.options = opts.length > 0 ? opts : ['Option 1', 'Option 2'];
      base.allowMultiple = Boolean(q.allowMultiple);
    } else if (q.type === 'text') {
      base.multiline = Boolean(q.multiline);
      base.placeholder = clampStr(q.placeholder, 120);
    } else if (q.type === 'rating') {
      const min = typeof q.minRating === 'number' ? Math.max(1, Math.min(5, q.minRating)) : 1;
      const max = typeof q.maxRating === 'number' ? Math.max(min + 1, Math.min(10, q.maxRating)) : 5;
      base.minRating = min;
      base.maxRating = max;
      base.lowLabel = clampStr(q.lowLabel, 60);
      base.highLabel = clampStr(q.highLabel, 60);
    }

    return base;
  });
}

async function resolveAssignedRoleForEmail(email: string | null | undefined): Promise<UserRole | null> {
  const normalized = (email || '').trim().toLowerCase();
  if (!normalized) return null;
  if (isAdminEmail(normalized)) return 'admin';
  try {
    const q = query(
      collection(db, 'teamInvites'),
      where('email', '==', normalized),
      limit(1)
    );
    const snap = await getDocs(q);
    if (!snap.empty) {
      const inv = snap.docs[0].data() as TeamInviteDoc;
      return inv.role;
    }
  } catch {
    // Non-blocking fallback when no team invite matches or read is unverified
  }
  return null;
}

export async function ensureUserProfile(user: User): Promise<UserProfileDoc> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    const isAdmin = isAdminEmail(user.email);
    const invitedRole = await resolveAssignedRoleForEmail(user.email);
    const effectiveRole: UserRole = isAdmin ? 'admin' : invitedRole || 'regular_user';

    if (snap.exists()) {
      const data = snap.data() as UserProfileDoc;
      if (!data.email) {
        await updateDoc(ref, {
          email: user.email || '',
          updatedAt: serverTimestamp(),
        });
      }
      if (isAdmin && data.role !== 'admin') {
        await updateDoc(ref, {
          role: 'admin',
          updatedAt: serverTimestamp(),
        });
      }
      return {
        ...data,
        email: user.email || data.email || '',
        role: isAdmin ? 'admin' : invitedRole || data.role || 'regular_user',
      };
    }

    const storedInitialRole: UserRole = isAdmin ? 'admin' : 'regular_user';
    const profile: UserProfileDoc = {
      uid: user.uid,
      email: user.email || '',
      displayName: clampStr(user.displayName || user.email?.split('@')[0] || 'Researcher', 120),
      photoURL: clampStr(user.photoURL || '', 500),
      role: storedInitialRole,
      hasLoadedStarterPack: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, profile);
    return { ...profile, role: effectiveRole };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export async function getSurveyResponseCount(surveyId: string): Promise<number> {
  const cleanId = surveyId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanId) return 0;
  try {
    const countSnap = await getCountFromServer(
      collection(db, 'surveys', cleanId, 'responses')
    );
    return countSnap.data().count;
  } catch {
    return 0;
  }
}

export async function listUserSurveys(
  uid: string,
  limitCount: number = 50,
  isSharedAdmin: boolean = false
): Promise<SurveyDoc[]> {
  const path = 'surveys';
  try {
    const bounded = Math.min(limitCount, 100);
    const q = isSharedAdmin
      ? query(collection(db, 'surveys'), limit(bounded))
      : query(collection(db, 'surveys'), where('ownerId', '==', uid), limit(bounded));
    const snap = await getDocs(q);
    const surveys = snap.docs
      .map((d) => d.data() as SurveyDoc)
      .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));

    // Bounded count aggregation: fetch for top 25 surveys to avoid N+1 query storms
    const topBatch = surveys.slice(0, 25);
    const counts = await Promise.all(
      topBatch.map(async (s) => {
        try {
          const countSnap = await getCountFromServer(
            collection(db, 'surveys', s.id, 'responses')
          );
          return countSnap.data().count;
        } catch {
          return s.responseCount ?? 0;
        }
      })
    );

    return surveys.map((s, idx) => ({
      ...s,
      responseCount: idx < counts.length ? counts[idx] : s.responseCount ?? 0,
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeUserSurveys(
  uid: string,
  isSharedAdmin: boolean,
  onData: (surveys: SurveyDoc[]) => void
): () => void {
  const path = 'surveys';
  const q = isSharedAdmin
    ? query(collection(db, 'surveys'), limit(100))
    : query(collection(db, 'surveys'), where('ownerId', '==', uid), limit(100));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as SurveyDoc)
        .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function getSurveyById(
  surveyId: string,
  options?: { publicAccess?: boolean }
): Promise<SurveyDoc | null> {
  const cleanId = surveyId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanId) return null;
  const path = `surveys/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'surveys', cleanId));
    if (!snap.exists()) return null;
    return snap.data() as SurveyDoc;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (options?.publicAccess && /permission|insufficient/i.test(msg)) {
      return null;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveSurvey(
  uid: string,
  input: Omit<SurveyDoc, 'id' | 'ownerId' | 'createdAt' | 'updatedAt' | 'responseCount'> & {
    id?: string;
    ownerId?: string;
    createdAt?: unknown;
  }
): Promise<SurveyDoc> {
  const isNew = !input.id;
  const surveyId = input.id
    ? input.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, SCHEMA_LIMITS.ID_MAX)
    : makeSafeId('srv');
  const path = `surveys/${surveyId}`;

  const payload: SurveyDoc = {
    id: surveyId,
    ownerId: isNew ? uid : input.ownerId || uid,
    title: clampStr(input.title, SCHEMA_LIMITS.TITLE_MAX) || 'Untitled Survey',
    description: clampStr(input.description, SCHEMA_LIMITS.DESCRIPTION_MAX),
    status: input.status,
    defaultSourceId: clampStr(input.defaultSourceId, SCHEMA_LIMITS.ID_MAX),
    completionMessage:
      clampStr(input.completionMessage, SCHEMA_LIMITS.COMPLETION_MSG_MAX) ||
      'Thank you for completing this survey.',
    redirectUrl: clampStr(input.redirectUrl, SCHEMA_LIMITS.URL_MAX),
    externalUrl: clampStr(input.externalUrl || '', SCHEMA_LIMITS.URL_MAX),
    questions: sanitizeQuestions(input.questions),
    themeAccentColor: sanitizeThemeAccentColor(input.themeAccentColor),
    themeFont: ['sans', 'display', 'mono'].includes(clampStr(input.themeFont || 'sans', 30))
      ? clampStr(input.themeFont || 'sans', 30)
      : 'sans',
    logoUrl: clampStr(input.logoUrl || '', 500),
    createdAt: isNew ? serverTimestamp() : input.createdAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const ref = doc(db, 'surveys', surveyId);
    if (isNew) {
      await setDoc(ref, payload);
    } else {
      await updateDoc(ref, {
        title: payload.title,
        description: payload.description,
        status: payload.status,
        defaultSourceId: payload.defaultSourceId,
        completionMessage: payload.completionMessage,
        redirectUrl: payload.redirectUrl,
        externalUrl: payload.externalUrl || '',
        questions: payload.questions,
        themeAccentColor: payload.themeAccentColor,
        themeFont: payload.themeFont,
        logoUrl: payload.logoUrl,
        updatedAt: serverTimestamp(),
      });
    }
    return payload;
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteSurvey(surveyId: string): Promise<void> {
  const path = `surveys/${surveyId}`;
  try {
    await deleteDoc(doc(db, 'surveys', surveyId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listUserDataSources(
  uid: string,
  isSharedAdmin: boolean = false
): Promise<DataSourceDoc[]> {
  const path = 'dataSources';
  try {
    const q = isSharedAdmin
      ? query(collection(db, 'dataSources'), limit(100))
      : query(collection(db, 'dataSources'), where('ownerId', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as DataSourceDoc)
      .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeUserDataSources(
  uid: string,
  isSharedAdmin: boolean,
  onData: (sources: DataSourceDoc[]) => void
): () => void {
  const path = 'dataSources';
  const q = isSharedAdmin
    ? query(collection(db, 'dataSources'), limit(100))
    : query(collection(db, 'dataSources'), where('ownerId', '==', uid), limit(100));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as DataSourceDoc)
        .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function getDataSourcePublicFallback(sourceId: string): Promise<DataSourceDoc | null> {
  // Note: DataSources are owner-scoped, so public respondents rely on URL params directly.
  if (!sourceId) return null;
  try {
    const snap = await getDoc(doc(db, 'dataSources', sourceId));
    return snap.exists() ? (snap.data() as DataSourceDoc) : null;
  } catch {
    return null;
  }
}

export async function saveDataSource(
  uid: string,
  input: Omit<DataSourceDoc, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & {
    id?: string;
    ownerId?: string;
    createdAt?: unknown;
  }
): Promise<DataSourceDoc> {
  const isNew = !input.id;
  const sourceId = input.id
    ? input.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, SCHEMA_LIMITS.ID_MAX)
    : makeSafeId('src');
  const path = `dataSources/${sourceId}`;

  const cleanParams = (input.trackedParams || [])
    .map((p) => clampStr(p, SCHEMA_LIMITS.PARAM_KEY_MAX))
    .filter(Boolean)
    .slice(0, SCHEMA_LIMITS.MAX_TRACKED_PARAMS);

  const cleanDefaults: Record<string, string> = {};
  Object.entries(input.defaultParams || {})
    .slice(0, SCHEMA_LIMITS.MAX_TRACKED_PARAMS)
    .forEach(([k, v]) => {
      const ck = clampStr(k, SCHEMA_LIMITS.PARAM_KEY_MAX);
      const cv = clampStr(String(v), 120);
      if (ck && cv) cleanDefaults[ck] = cv;
    });

  const payload: DataSourceDoc = {
    id: sourceId,
    ownerId: isNew ? uid : input.ownerId || uid,
    name: clampStr(input.name, SCHEMA_LIMITS.SOURCE_NAME_MAX) || 'Untitled Data Source',
    providerType: input.providerType,
    baseUrl: clampStr(input.baseUrl, SCHEMA_LIMITS.URL_MAX),
    trackedParams: cleanParams,
    defaultParams: cleanDefaults,
    redirectCompleteUrl: clampStr(input.redirectCompleteUrl, SCHEMA_LIMITS.URL_MAX),
    redirectTerminateUrl: clampStr(input.redirectTerminateUrl, SCHEMA_LIMITS.URL_MAX),
    redirectQuotafullUrl: clampStr(input.redirectQuotafullUrl, SCHEMA_LIMITS.URL_MAX),
    callbackUrl: clampStr(input.callbackUrl, SCHEMA_LIMITS.URL_MAX),
    status: input.status,
    notes: clampStr(input.notes, SCHEMA_LIMITS.NOTES_MAX),
    createdAt: isNew ? serverTimestamp() : input.createdAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const ref = doc(db, 'dataSources', sourceId);
    if (isNew) {
      await setDoc(ref, payload);
    } else {
      await updateDoc(ref, {
        name: payload.name,
        providerType: payload.providerType,
        baseUrl: payload.baseUrl,
        trackedParams: payload.trackedParams,
        defaultParams: payload.defaultParams,
        redirectCompleteUrl: payload.redirectCompleteUrl,
        redirectTerminateUrl: payload.redirectTerminateUrl,
        redirectQuotafullUrl: payload.redirectQuotafullUrl,
        callbackUrl: payload.callbackUrl,
        status: payload.status,
        notes: payload.notes,
        updatedAt: serverTimestamp(),
      });
    }
    return payload;
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteDataSource(sourceId: string): Promise<void> {
  const path = `dataSources/${sourceId}`;
  try {
    await deleteDoc(doc(db, 'dataSources', sourceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function batchUpdateSurveys(
  surveyIds: string[],
  patch: {
    status?: SurveyStatus;
    defaultSourceId?: string;
    completionMessage?: string;
    redirectUrl?: string;
  }
): Promise<number> {
  const cleanIds = Array.from(
    new Set(surveyIds.map((id) => id.replace(/[^a-zA-Z0-9_-]/g, '')).filter(Boolean))
  );
  if (cleanIds.length === 0) return 0;

  const updateFields: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.status && ['draft', 'published', 'archived'].includes(patch.status)) {
    updateFields.status = patch.status;
  }
  if (patch.defaultSourceId !== undefined) {
    updateFields.defaultSourceId = clampStr(patch.defaultSourceId, SCHEMA_LIMITS.ID_MAX);
  }
  if (patch.completionMessage !== undefined) {
    updateFields.completionMessage = clampStr(
      patch.completionMessage,
      SCHEMA_LIMITS.COMPLETION_MSG_MAX
    );
  }
  if (patch.redirectUrl !== undefined) {
    updateFields.redirectUrl = clampStr(patch.redirectUrl, SCHEMA_LIMITS.URL_MAX);
  }

  const path = 'surveys/batchUpdate';
  const CHUNK = 200;
  for (let i = 0; i < cleanIds.length; i += CHUNK) {
    const slice = cleanIds.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    slice.forEach((id) => {
      batch.update(doc(db, 'surveys', id), updateFields);
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
  return cleanIds.length;
}

export async function batchDeleteSurveys(surveyIds: string[]): Promise<number> {
  const cleanIds = Array.from(
    new Set(surveyIds.map((id) => id.replace(/[^a-zA-Z0-9_-]/g, '')).filter(Boolean))
  );
  if (cleanIds.length === 0) return 0;

  const path = 'surveys/batchDelete';
  const CHUNK = 200;
  for (let i = 0; i < cleanIds.length; i += CHUNK) {
    const slice = cleanIds.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    slice.forEach((id) => {
      batch.delete(doc(db, 'surveys', id));
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }
  return cleanIds.length;
}

export async function batchUpdateDataSources(
  sourceIds: string[],
  patch: {
    status?: DataSourceStatus;
    providerType?: ProviderType;
    customFaulStatus?: 'operational' | 'maintenance';
    notes?: string;
    trackedParams?: string[];
    trackedParamsMode?: 'replace' | 'append';
    redirectCompleteUrl?: string;
    redirectTerminateUrl?: string;
    redirectQuotafullUrl?: string;
    callbackUrl?: string;
  },
  existingSources: DataSourceDoc[] = []
): Promise<number> {
  const cleanIds = Array.from(
    new Set(sourceIds.map((id) => id.replace(/[^a-zA-Z0-9_-]/g, '')).filter(Boolean))
  );
  if (cleanIds.length === 0) return 0;

  const sourceMap = new Map(existingSources.map((s) => [s.id, s]));
  const path = 'dataSources/batchUpdate';
  const CHUNK = 200;
  for (let i = 0; i < cleanIds.length; i += CHUNK) {
    const slice = cleanIds.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    slice.forEach((id) => {
      const existing = sourceMap.get(id);
      const updateFields: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };
      if (patch.status && ['active', 'paused', 'maintenance'].includes(patch.status)) {
        updateFields.status = patch.status;
        if (existing?.defaultParams?.__faul_kind) {
          const nextDefaults: Record<string, string> = { ...(existing.defaultParams || {}) };
          nextDefaults.__faul_status =
            patch.status === 'maintenance' || patch.status === 'paused'
              ? 'maintenance'
              : 'operational';
          updateFields.defaultParams = nextDefaults;
        }
      }
      if (
        patch.providerType &&
        ['Cint', 'Samplicio', 'Spectrum', 'Qualtrics', 'Dynata', 'Custom'].includes(
          patch.providerType
        )
      ) {
        updateFields.providerType = patch.providerType;
      }
      if (patch.notes !== undefined) {
        updateFields.notes = clampStr(patch.notes, SCHEMA_LIMITS.NOTES_MAX);
      }
      if (patch.redirectCompleteUrl !== undefined) {
        updateFields.redirectCompleteUrl = clampStr(
          patch.redirectCompleteUrl,
          SCHEMA_LIMITS.URL_MAX
        );
      }
      if (patch.redirectTerminateUrl !== undefined) {
        updateFields.redirectTerminateUrl = clampStr(
          patch.redirectTerminateUrl,
          SCHEMA_LIMITS.URL_MAX
        );
      }
      if (patch.redirectQuotafullUrl !== undefined) {
        updateFields.redirectQuotafullUrl = clampStr(
          patch.redirectQuotafullUrl,
          SCHEMA_LIMITS.URL_MAX
        );
      }
      if (patch.callbackUrl !== undefined) {
        updateFields.callbackUrl = clampStr(patch.callbackUrl, SCHEMA_LIMITS.URL_MAX);
      }
      if (Array.isArray(patch.trackedParams)) {
        const cleanPatchParams = patch.trackedParams
          .map((p) => clampStr(p, SCHEMA_LIMITS.PARAM_KEY_MAX))
          .filter(Boolean);
        const merged =
          patch.trackedParamsMode === 'append' && existing
            ? Array.from(new Set([...(existing.trackedParams || []), ...cleanPatchParams]))
            : Array.from(new Set(cleanPatchParams));
        updateFields.trackedParams = merged.slice(0, SCHEMA_LIMITS.MAX_TRACKED_PARAMS);
      }
      if (patch.customFaulStatus && existing) {
        const nextDefaults: Record<string, string> = { ...(existing.defaultParams || {}) };
        nextDefaults.__faul_status = patch.customFaulStatus;
        updateFields.defaultParams = nextDefaults;
        updateFields.status = patch.customFaulStatus === 'maintenance' ? 'maintenance' : 'active';
      }
      batch.update(doc(db, 'dataSources', id), updateFields);
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
  return cleanIds.length;
}

export async function batchDeleteDataSources(sourceIds: string[]): Promise<number> {
  const cleanIds = Array.from(
    new Set(sourceIds.map((id) => id.replace(/[^a-zA-Z0-9_-]/g, '')).filter(Boolean))
  );
  if (cleanIds.length === 0) return 0;

  const path = 'dataSources/batchDelete';
  const CHUNK = 200;
  for (let i = 0; i < cleanIds.length; i += CHUNK) {
    const slice = cleanIds.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    slice.forEach((id) => {
      batch.delete(doc(db, 'dataSources', id));
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }
  return cleanIds.length;
}

export interface BatchDataSourceInput {
  name: string;
  providerType: ProviderType;
  baseUrl: string;
  trackedParams: string[];
  defaultParams: Record<string, string>;
  redirectCompleteUrl: string;
  redirectTerminateUrl: string;
  redirectQuotafullUrl: string;
  callbackUrl: string;
  status: DataSourceStatus;
  notes: string;
}

function buildDataSourcePayload(uid: string, input: BatchDataSourceInput): DataSourceDoc {
  const sourceId = makeSafeId('src');
  const cleanParams = (input.trackedParams || [])
    .map((p) => clampStr(p, SCHEMA_LIMITS.PARAM_KEY_MAX))
    .filter(Boolean)
    .slice(0, SCHEMA_LIMITS.MAX_TRACKED_PARAMS);

  const cleanDefaults: Record<string, string> = {};
  Object.entries(input.defaultParams || {})
    .slice(0, SCHEMA_LIMITS.MAX_TRACKED_PARAMS)
    .forEach(([k, v]) => {
      const ck = clampStr(k, SCHEMA_LIMITS.PARAM_KEY_MAX);
      const cv = clampStr(String(v), 120);
      if (ck && cv) cleanDefaults[ck] = cv;
    });

  return {
    id: sourceId,
    ownerId: uid,
    name: clampStr(input.name, SCHEMA_LIMITS.SOURCE_NAME_MAX) || 'Untitled Data Source',
    providerType: input.providerType,
    baseUrl: clampStr(input.baseUrl, SCHEMA_LIMITS.URL_MAX),
    trackedParams: cleanParams,
    defaultParams: cleanDefaults,
    redirectCompleteUrl: clampStr(input.redirectCompleteUrl, SCHEMA_LIMITS.URL_MAX),
    redirectTerminateUrl: clampStr(input.redirectTerminateUrl, SCHEMA_LIMITS.URL_MAX),
    redirectQuotafullUrl: clampStr(input.redirectQuotafullUrl, SCHEMA_LIMITS.URL_MAX),
    callbackUrl: clampStr(input.callbackUrl, SCHEMA_LIMITS.URL_MAX),
    status: input.status,
    notes: clampStr(input.notes, SCHEMA_LIMITS.NOTES_MAX),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export async function batchSaveDataSources(
  uid: string,
  inputs: BatchDataSourceInput[],
  existingSources: DataSourceDoc[] = []
): Promise<{ createdCount: number; skippedCount: number; createdSources: DataSourceDoc[] }> {
  const path = 'dataSources/batch';
  const existingNames = new Set(existingSources.map((s) => s.name.trim().toLowerCase()));
  const existingUrls = new Set(
    existingSources.map((s) => s.baseUrl.trim().toLowerCase()).filter(Boolean)
  );

  const toCreate: DataSourceDoc[] = [];
  let skippedCount = 0;

  for (const item of inputs) {
    const normName = item.name.trim().toLowerCase();
    const normUrl = item.baseUrl.trim().toLowerCase();
    if ((normName && existingNames.has(normName)) || (normUrl && existingUrls.has(normUrl))) {
      skippedCount++;
      continue;
    }
    const docData = buildDataSourcePayload(uid, item);
    toCreate.push(docData);
    if (normName) existingNames.add(normName);
    if (normUrl) existingUrls.add(normUrl);
  }

  if (toCreate.length === 0) {
    return { createdCount: 0, skippedCount, createdSources: [] };
  }

  try {
    const CHUNK = 200;
    for (let i = 0; i < toCreate.length; i += CHUNK) {
      const batch = writeBatch(db);
      const slice = toCreate.slice(i, i + CHUNK);
      slice.forEach((src) => {
        batch.set(doc(db, 'dataSources', src.id), src);
      });
      await batch.commit();
    }
    return { createdCount: toCreate.length, skippedCount, createdSources: toCreate };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function mapProviderEnum(provider: string): ProviderType {
  const lower = provider.toLowerCase();
  if (lower.includes('cint')) return 'Cint';
  if (lower.includes('samplicio') || lower.includes('lucid')) return 'Samplicio';
  if (lower.includes('spectrum')) return 'Spectrum';
  if (lower.includes('qualtrics')) return 'Qualtrics';
  if (lower.includes('dynata') || lower.includes('ssi')) return 'Dynata';
  return 'Custom';
}

export async function batchImportProviderSurveys(
  uid: string,
  templates: ProviderSurveyTemplate[],
  options: {
    existingSurveys: SurveyDoc[];
    existingSources: DataSourceDoc[];
    isAdmin: boolean;
  }
): Promise<{
  importedSurveysCount: number;
  createdSourcesCount: number;
  skippedCount: number;
  importedSurveyIds: string[];
}> {
  const path = 'surveys/batchProviderImport';
  const existingTitles = new Set(
    options.existingSurveys.map((s) => s.title.trim().toLowerCase())
  );
  const existingCodes = options.existingSurveys
    .map((s) => {
      const m = s.title.match(/^\[([A-Z0-9_-]+)\]/i);
      return m ? m[1].toLowerCase() : '';
    })
    .filter(Boolean);
  const existingCodeSet = new Set(existingCodes);

  const sourceByName = new Map<string, DataSourceDoc>();
  const sourceByUrl = new Map<string, DataSourceDoc>();
  options.existingSources.forEach((s) => {
    sourceByName.set(s.name.trim().toLowerCase(), s);
    if (s.baseUrl.trim()) sourceByUrl.set(s.baseUrl.trim().toLowerCase(), s);
  });

  const routerMap = new Map(BAUL_ROUTER_MODULES.map((r) => [r.id, r]));

  const newSources: DataSourceDoc[] = [];
  const newSurveys: SurveyDoc[] = [];
  let skippedCount = 0;

  for (const tpl of templates) {
    const normTitle = tpl.title.trim().toLowerCase();
    const normCode = tpl.studyCode.trim().toLowerCase();
    if (existingTitles.has(normTitle) || (normCode && existingCodeSet.has(normCode))) {
      skippedCount++;
      continue;
    }

    const routerSpec = routerMap.get(tpl.routerId);
    let linkedSourceId = '';

    if (routerSpec) {
      const cleanName = options.isAdmin
        ? routerSpec.name
        : routerSpec.name.replace(/Baul/gi, 'Router');
      const cleanUrl =
        !options.isAdmin && routerSpec.baseUrl.toLowerCase().includes('baul.app')
          ? ''
          : routerSpec.baseUrl;

      const matched =
        sourceByName.get(cleanName.trim().toLowerCase()) ||
        (cleanUrl ? sourceByUrl.get(cleanUrl.trim().toLowerCase()) : undefined);

      if (matched) {
        linkedSourceId = matched.id;
      } else {
        const defParams: Record<string, string> = {};
        routerSpec.inputs.forEach((inp) => {
          defParams[inp.param] = inp.example;
        });
        const completeOut = routerSpec.outputs.find((o) => o.outcome === 'Complete');
        const termOut = routerSpec.outputs.find((o) => o.outcome.includes('Terminate'));
        const quotaOut = routerSpec.outputs.find((o) => o.outcome.includes('Quota'));

        const srcDoc = buildDataSourcePayload(uid, {
          name: cleanName,
          providerType: mapProviderEnum(routerSpec.provider),
          baseUrl: cleanUrl,
          trackedParams: routerSpec.inputs.map((i) => i.param),
          defaultParams: defParams,
          redirectCompleteUrl:
            !options.isAdmin && completeOut?.urlTemplate.toLowerCase().includes('baul.app')
              ? ''
              : completeOut?.urlTemplate || '',
          redirectTerminateUrl:
            !options.isAdmin && termOut?.urlTemplate.toLowerCase().includes('baul.app')
              ? ''
              : termOut?.urlTemplate || '',
          redirectQuotafullUrl:
            !options.isAdmin && quotaOut?.urlTemplate.toLowerCase().includes('baul.app')
              ? ''
              : quotaOut?.urlTemplate || '',
          callbackUrl: '',
          status: 'active',
          notes: options.isAdmin
            ? `Provider Router (${routerSpec.baulModuleUrl || routerSpec.id}): ${routerSpec.description}`
            : `Router Preset (${routerSpec.provider}): ${routerSpec.description.replace(/baul\.app/gi, 'Router Hub')}`,
        });
        newSources.push(srcDoc);
        sourceByName.set(srcDoc.name.trim().toLowerCase(), srcDoc);
        if (srcDoc.baseUrl.trim()) sourceByUrl.set(srcDoc.baseUrl.trim().toLowerCase(), srcDoc);
        linkedSourceId = srcDoc.id;
      }
    }

    const surveyId = makeSafeId('srv');
    const surveyDoc: SurveyDoc = {
      id: surveyId,
      ownerId: uid,
      title: clampStr(tpl.title, SCHEMA_LIMITS.TITLE_MAX) || 'Provider Survey',
      description: clampStr(
        `${tpl.description} (${tpl.provider} · ${tpl.locale} · ~${tpl.loiMinutes} min LOI)`,
        SCHEMA_LIMITS.DESCRIPTION_MAX
      ),
      status: 'published',
      defaultSourceId: clampStr(linkedSourceId, SCHEMA_LIMITS.ID_MAX),
      completionMessage:
        clampStr(tpl.completionMessage, SCHEMA_LIMITS.COMPLETION_MSG_MAX) ||
        'Thank you for completing this survey.',
      redirectUrl: '',
      questions: sanitizeQuestions(tpl.questions),
      themeAccentColor: sanitizeThemeAccentColor(tpl.themeAccentColor),
      themeFont: ['sans', 'display', 'mono'].includes(tpl.themeFont || 'sans')
        ? tpl.themeFont || 'sans'
        : 'sans',
      logoUrl: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    newSurveys.push(surveyDoc);
    existingTitles.add(normTitle);
    if (normCode) existingCodeSet.add(normCode);
  }

  if (newSurveys.length === 0) {
    return {
      importedSurveysCount: 0,
      createdSourcesCount: 0,
      skippedCount,
      importedSurveyIds: [],
    };
  }

  try {
    const writes: Array<{ col: 'dataSources' | 'surveys'; data: DataSourceDoc | SurveyDoc }> = [
      ...newSources.map((s) => ({ col: 'dataSources' as const, data: s })),
      ...newSurveys.map((s) => ({ col: 'surveys' as const, data: s })),
    ];
    const CHUNK = 200;
    for (let i = 0; i < writes.length; i += CHUNK) {
      const batch = writeBatch(db);
      writes.slice(i, i + CHUNK).forEach((w) => {
        batch.set(doc(db, w.col, w.data.id), w.data);
      });
      await batch.commit();
    }
    return {
      importedSurveysCount: newSurveys.length,
      createdSourcesCount: newSources.length,
      skippedCount,
      importedSurveyIds: newSurveys.map((s) => s.id),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listSurveyResponses(surveyId: string): Promise<SurveyResponseDoc[]> {
  const path = `surveys/${surveyId}/responses`;
  try {
    const q = query(
      collection(db, 'surveys', surveyId, 'responses'),
      orderBy('submittedAt', 'desc'),
      limit(500)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as SurveyResponseDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function submitSurveyResponse(
  survey: SurveyDoc,
  input: {
    answers: SurveyResponseDoc['answers'];
    sourceId: string;
    sourceName: string;
    routerParams: Record<string, string>;
    durationSeconds: number;
    isSample?: boolean;
  }
): Promise<SurveyResponseDoc> {
  const responseId = makeSafeId('rsp');
  const path = `surveys/${survey.id}/responses/${responseId}`;

  const cleanRouterParams: Record<string, string> = {};
  Object.entries(input.routerParams || {})
    .slice(0, 20)
    .forEach(([k, v]) => {
      const ck = clampStr(k, 40);
      const cv = clampStr(String(v), 200);
      if (ck && cv) cleanRouterParams[ck] = cv;
    });

  const cleanAnswers: SurveyResponseDoc['answers'] = {};
  Object.entries(input.answers || {})
    .slice(0, 60)
    .forEach(([k, v]) => {
      if (Array.isArray(v)) {
        cleanAnswers[k] = v.map((item) => clampStr(String(item), 200)).slice(0, 20);
      } else if (typeof v === 'number') {
        cleanAnswers[k] = v;
      } else {
        cleanAnswers[k] = clampStr(String(v), 1500);
      }
    });

  const payload: SurveyResponseDoc = {
    id: responseId,
    surveyId: survey.id,
    surveyOwnerId: survey.ownerId,
    answers: cleanAnswers,
    sourceId: clampStr(input.sourceId, 128) || 'direct',
    sourceName: clampStr(input.sourceName, 100) || 'Direct Link',
    routerParams: cleanRouterParams,
    completionOutcome: 'complete',
    durationSeconds: Math.max(1, Math.min(86400, Math.round(input.durationSeconds))),
    isSample: Boolean(input.isSample),
    submittedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'surveys', survey.id, 'responses', responseId), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function batchSubmitSurveyResponses(
  survey: SurveyDoc,
  items: Array<{
    answers: SurveyResponseDoc['answers'];
    sourceId: string;
    sourceName: string;
    routerParams: Record<string, string>;
    durationSeconds: number;
    isSample?: boolean;
  }>
): Promise<SurveyResponseDoc[]> {
  const path = `surveys/${survey.id}/responses/batch`;
  if (!items.length) return [];

  const createdDocs: SurveyResponseDoc[] = [];
  const CHUNK = 200;

  for (let i = 0; i < items.length; i += CHUNK) {
    const chunk = items.slice(i, i + CHUNK);
    const batch = writeBatch(db);

    for (const input of chunk) {
      const responseId = makeSafeId('rsp');
      const cleanRouterParams: Record<string, string> = {};
      Object.entries(input.routerParams || {})
        .slice(0, 20)
        .forEach(([k, v]) => {
          const ck = clampStr(k, 40);
          const cv = clampStr(String(v), 200);
          if (ck && cv) cleanRouterParams[ck] = cv;
        });

      const cleanAnswers: SurveyResponseDoc['answers'] = {};
      Object.entries(input.answers || {})
        .slice(0, 60)
        .forEach(([k, v]) => {
          if (Array.isArray(v)) {
            cleanAnswers[k] = v.map((item) => clampStr(String(item), 200)).slice(0, 20);
          } else if (typeof v === 'number') {
            cleanAnswers[k] = v;
          } else {
            cleanAnswers[k] = clampStr(String(v), 1500);
          }
        });

      const payload: SurveyResponseDoc = {
        id: responseId,
        surveyId: survey.id,
        surveyOwnerId: survey.ownerId,
        answers: cleanAnswers,
        sourceId: clampStr(input.sourceId, 128) || 'direct',
        sourceName: clampStr(input.sourceName, 100) || 'Direct Link',
        routerParams: cleanRouterParams,
        completionOutcome: 'complete',
        durationSeconds: Math.max(1, Math.min(86400, Math.round(input.durationSeconds))),
        isSample: Boolean(input.isSample),
        submittedAt: serverTimestamp(),
      };

      batch.set(doc(db, 'surveys', survey.id, 'responses', responseId), payload);
      createdDocs.push(payload);
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  return createdDocs;
}

export async function deleteSurveyResponse(surveyId: string, responseId: string): Promise<void> {
  const path = `surveys/${surveyId}/responses/${responseId}`;
  try {
    await deleteDoc(doc(db, 'surveys', surveyId, 'responses', responseId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function batchDeleteSurveyResponses(
  surveyId: string,
  responseIds: string[]
): Promise<number> {
  const cleanSurveyId = surveyId.replace(/[^a-zA-Z0-9_-]/g, '');
  const cleanIds = Array.from(
    new Set(responseIds.map((id) => id.replace(/[^a-zA-Z0-9_-]/g, '')).filter(Boolean))
  );
  if (!cleanSurveyId || cleanIds.length === 0) return 0;

  const path = `surveys/${cleanSurveyId}/responses/batchDelete`;
  const CHUNK = 200;
  for (let i = 0; i < cleanIds.length; i += CHUNK) {
    const slice = cleanIds.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    slice.forEach((respId) => {
      batch.delete(doc(db, 'surveys', cleanSurveyId, 'responses', respId));
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }
  return cleanIds.length;
}

export function sanitizeResponseTags(tags: string[] | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags || []) {
    const clean = clampStr(raw, SCHEMA_LIMITS.TAG_MAX_LEN);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= SCHEMA_LIMITS.MAX_RESPONSE_TAGS) break;
  }
  return out;
}

export async function updateResponseLabels(
  surveyId: string,
  responseId: string,
  input: {
    priority?: ResponsePriority | '';
    department?: string;
    tags?: string[];
  }
): Promise<void> {
  const cleanSurveyId = surveyId.replace(/[^a-zA-Z0-9_-]/g, '');
  const cleanRespId = responseId.replace(/[^a-zA-Z0-9_-]/g, '');
  const path = `surveys/${cleanSurveyId}/responses/${cleanRespId}`;
  const patch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (input.priority !== undefined) {
    if (input.priority === '') {
      patch.priority = deleteField();
    } else if (['low', 'medium', 'high', 'urgent'].includes(input.priority)) {
      patch.priority = input.priority;
    }
  }

  if (input.department !== undefined) {
    patch.department = clampStr(input.department, SCHEMA_LIMITS.DEPARTMENT_MAX);
  }

  if (input.tags !== undefined) {
    patch.tags = sanitizeResponseTags(input.tags);
  }

  try {
    await updateDoc(doc(db, 'surveys', cleanSurveyId, 'responses', cleanRespId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function batchUpdateResponseLabels(
  surveyId: string,
  responseIds: string[],
  patchInput: {
    priority?: ResponsePriority | '';
    department?: string;
    addTags?: string[];
    removeTags?: string[];
    replaceTags?: string[];
    clearTags?: boolean;
  },
  currentResponses: SurveyResponseDoc[]
): Promise<void> {
  const cleanSurveyId = surveyId.replace(/[^a-zA-Z0-9_-]/g, '');
  const path = `surveys/${cleanSurveyId}/responses/batchLabels`;
  const respMap = new Map(currentResponses.map((r) => [r.id, r]));
  const cleanIds = responseIds
    .map((id) => id.replace(/[^a-zA-Z0-9_-]/g, ''))
    .filter(Boolean);

  if (cleanIds.length === 0) return;

  const addTagsClean = sanitizeResponseTags(patchInput.addTags);
  const replaceTagsClean =
    patchInput.replaceTags !== undefined ? sanitizeResponseTags(patchInput.replaceTags) : undefined;
  const removeTagSet = new Set(
    (patchInput.removeTags || []).map((t) => t.trim().toLowerCase()).filter(Boolean)
  );

  const CHUNK = 200;
  for (let i = 0; i < cleanIds.length; i += CHUNK) {
    const slice = cleanIds.slice(i, i + CHUNK);
    const batch = writeBatch(db);

    for (const respId of slice) {
      const updatePatch: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };

      if (patchInput.priority !== undefined) {
        if (patchInput.priority === '') {
          updatePatch.priority = deleteField();
        } else if (['low', 'medium', 'high', 'urgent'].includes(patchInput.priority)) {
          updatePatch.priority = patchInput.priority;
        }
      }

      if (patchInput.department !== undefined) {
        updatePatch.department = clampStr(patchInput.department, SCHEMA_LIMITS.DEPARTMENT_MAX);
      }

      if (patchInput.clearTags) {
        updatePatch.tags = [];
      } else if (replaceTagsClean !== undefined) {
        updatePatch.tags = replaceTagsClean;
      } else if (addTagsClean.length > 0 || removeTagSet.size > 0) {
        const existing = respMap.get(respId)?.tags || [];
        const merged = existing.filter((t) => !removeTagSet.has(t.trim().toLowerCase()));
        updatePatch.tags = sanitizeResponseTags([...merged, ...addTagsClean]);
      }

      batch.update(doc(db, 'surveys', cleanSurveyId, 'responses', respId), updatePatch);
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }
}

export async function loadStarterWorkspacePack(uid: string): Promise<{
  surveyId: string;
}> {
  const path = 'starterPack';
  try {
    const batch = writeBatch(db);

    const srcCintId = makeSafeId('src');
    const srcSamplicioId = makeSafeId('src');
    const srcSpectrumId = makeSafeId('src');
    const surveyId = makeSafeId('srv');

    const sources: DataSourceDoc[] = [
      {
        id: srcCintId,
        ownerId: uid,
        name: 'Cint Global Panel US',
        providerType: 'Cint',
        baseUrl: 'https://s.cint.com/Survey/Start',
        trackedParams: ['pid', 'psid', 'mid', 'sid', 'hash'],
        defaultParams: {
          pid: 'CNT-8421',
          psid: 'panel_us_01',
          mid: 'US_EN',
          sid: 'S9012',
        },
        redirectCompleteUrl: 'https://s.cint.com/Survey/Complete?id={psid}&status=complete',
        redirectTerminateUrl: 'https://s.cint.com/Survey/EarlyScreenOut?id={psid}&status=terminate',
        redirectQuotafullUrl: 'https://s.cint.com/Survey/QuotaFull?id={psid}&status=quotafull',
        callbackUrl: 'https://api.cint.com/v1/callbacks/session',
        status: 'active',
        notes: 'Primary US consumer panel router with HMAC signature verification.',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      {
        id: srcSamplicioId,
        ownerId: uid,
        name: 'Samplicio Lucid Marketplace',
        providerType: 'Samplicio',
        baseUrl: 'https://www.samplicio.us/s/ClientCallBack.aspx',
        trackedParams: ['pid', 'psid', 'mid', 'sid', 'hash'],
        defaultParams: {
          pid: 'LUD-3094',
          psid: 'lucid_r_88',
          mid: 'M_104',
          sid: 'L772',
        },
        redirectCompleteUrl: 'https://www.samplicio.us/s/ClientCallBack.aspx?RIS=10&RID={psid}',
        redirectTerminateUrl: 'https://www.samplicio.us/s/ClientCallBack.aspx?RIS=20&RID={psid}',
        redirectQuotafullUrl: 'https://www.samplicio.us/s/ClientCallBack.aspx?RIS=40&RID={psid}',
        callbackUrl: '',
        status: 'active',
        notes: 'Marketplace sample feed mapping RIS codes on survey exit.',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      {
        id: srcSpectrumId,
        ownerId: uid,
        name: 'PureSpectrum B2B Tech',
        providerType: 'Spectrum',
        baseUrl: 'https://spectrumsurveys.com/start',
        trackedParams: ['pid', 'psid', 'sid', 'hash'],
        defaultParams: {
          pid: 'SPEC-510',
          psid: 'b2b_exec_19',
          sid: 'SP44',
        },
        redirectCompleteUrl: 'https://spectrumsurveys.com/surveydone?st=21&transaction_id={psid}',
        redirectTerminateUrl: 'https://spectrumsurveys.com/surveydone?st=18&transaction_id={psid}',
        redirectQuotafullUrl: 'https://spectrumsurveys.com/surveydone?st=17&transaction_id={psid}',
        callbackUrl: '',
        status: 'paused',
        notes: 'Targeted B2B software decision-makers feed.',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    ];

    sources.forEach((src) => {
      batch.set(doc(db, 'dataSources', src.id), src);
    });

    const sampleSurvey: SurveyDoc = {
      id: surveyId,
      ownerId: uid,
      title: 'Q4 Product Experience & Workflow Pulse',
      description:
        'Benchmark study capturing software buyer satisfaction, primary workflow bottlenecks, and feature priorities across respondent panels.',
      status: 'published',
      defaultSourceId: srcCintId,
      completionMessage:
        'Thank you for sharing your feedback. Your response has been recorded for this research wave.',
      redirectUrl: '',
      questions: [
        {
          id: 'q_role',
          type: 'multiple_choice',
          label: 'Which role best describes your day-to-day responsibilities?',
          required: true,
          allowMultiple: false,
          options: [
            'Product & Strategy',
            'Engineering & Data',
            'Research & Operations',
            'Marketing & Growth',
          ],
        },
        {
          id: 'q_satisfaction',
          type: 'rating',
          label: 'How satisfied are you with your current survey & data routing workflow?',
          required: true,
          minRating: 1,
          maxRating: 5,
          lowLabel: 'Very dissatisfied',
          highLabel: 'Extremely satisfied',
        },
        {
          id: 'q_tools',
          type: 'multiple_choice',
          label: 'Which capabilities do you rely on most each week? (Select all that apply)',
          required: false,
          allowMultiple: true,
          options: [
            'URL Parameter Mapping',
            'Real-Time Charts',
            'CSV Raw Exports',
            'Live Shareable Links',
          ],
        },
        {
          id: 'q_feedback',
          type: 'text',
          label: 'What single improvement would save your research team the most time?',
          required: false,
          multiline: true,
          placeholder: 'Share any specific pain points or workflow requests...',
        },
      ],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    batch.set(doc(db, 'surveys', surveyId), sampleSurvey);

    const roleChoices = [
      'Product & Strategy',
      'Product & Strategy',
      'Research & Operations',
      'Research & Operations',
      'Research & Operations',
      'Engineering & Data',
      'Engineering & Data',
      'Marketing & Growth',
    ];
    const toolPool = [
      ['URL Parameter Mapping', 'CSV Raw Exports'],
      ['Real-Time Charts', 'Live Shareable Links'],
      ['URL Parameter Mapping', 'Real-Time Charts', 'CSV Raw Exports'],
      ['CSV Raw Exports'],
      ['Live Shareable Links', 'URL Parameter Mapping'],
    ];
    const verbatims = [
      'Faster validation of pid and psid tokens before launching a live wave.',
      'One-click CSV export with router parameters already joined in columns.',
      'Cleaner rating distribution charts for stakeholder readouts.',
      'Automatic redirect preview for complete and quotafull exits.',
      'Being able to share a live survey link straight from the builder.',
      'Less manual spreadsheet cleanup after panel fieldwork closes.',
    ];
    const sourcePool = [
      { id: srcCintId, name: 'Cint Global Panel US', pid: 'CNT-8421', mid: 'US_EN' },
      { id: srcSamplicioId, name: 'Samplicio Lucid Marketplace', pid: 'LUD-3094', mid: 'M_104' },
      { id: srcSpectrumId, name: 'PureSpectrum B2B Tech', pid: 'SPEC-510', mid: 'B2B_US' },
    ];

    for (let i = 0; i < 18; i++) {
      const respId = makeSafeId('rsp');
      const src = sourcePool[i % sourcePool.length];
      const ratingVal = [5, 4, 4, 5, 3, 4, 5, 2, 4][i % 9];
      const resp: SurveyResponseDoc = {
        id: respId,
        surveyId,
        surveyOwnerId: uid,
        answers: {
          q_role: roleChoices[i % roleChoices.length],
          q_satisfaction: ratingVal,
          q_tools: toolPool[i % toolPool.length],
          q_feedback: i % 2 === 0 ? verbatims[(i / 2) % verbatims.length] : '',
        },
        sourceId: src.id,
        sourceName: src.name,
        routerParams: {
          pid: src.pid,
          psid: `resp_${1000 + i}`,
          mid: src.mid,
          sid: `W4_${20 + i}`,
          hash: `h${(104729 + i * 7919).toString(16)}`,
        },
        completionOutcome: 'complete',
        durationSeconds: 68 + ((i * 19) % 140),
        isSample: true,
        submittedAt: serverTimestamp(),
      };
      batch.set(doc(db, 'surveys', surveyId, 'responses', respId), resp);
    }

    batch.update(doc(db, 'users', uid), {
      hasLoadedStarterPack: true,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return { surveyId };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listWebhooks(
  uid: string,
  isSharedAdmin: boolean = false
): Promise<WebhookConfig[]> {
  const path = 'webhooks';
  try {
    const q = isSharedAdmin
      ? query(collection(db, 'webhooks'), limit(50))
      : query(collection(db, 'webhooks'), where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as WebhookConfig);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeWebhooks(
  uid: string,
  isSharedAdmin: boolean,
  onData: (webhooks: WebhookConfig[]) => void
): () => void {
  const path = 'webhooks';
  const q = isSharedAdmin
    ? query(collection(db, 'webhooks'), limit(50))
    : query(collection(db, 'webhooks'), where('ownerId', '==', uid), limit(50));

  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as WebhookConfig));
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

function clampInt(val: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

export async function saveWebhook(
  uid: string,
  input: Omit<WebhookConfig, 'id' | 'ownerId' | 'createdAt'> & { id?: string; ownerId?: string }
): Promise<WebhookConfig> {
  const isNew = !input.id;
  const webhookId = input.id ? input.id.replace(/[^a-zA-Z0-9_-]/g, '') : makeSafeId('wh');
  const path = `webhooks/${webhookId}`;

  const rateLimitMaxPerMinute = clampInt(
    input.rateLimitMaxPerMinute,
    30,
    SCHEMA_LIMITS.WEBHOOK_RATE_MIN,
    SCHEMA_LIMITS.WEBHOOK_RATE_MAX
  );
  const burstLimit = clampInt(
    input.burstLimit,
    10,
    SCHEMA_LIMITS.WEBHOOK_BURST_MIN,
    SCHEMA_LIMITS.WEBHOOK_BURST_MAX
  );
  const dailyQuotaLimit = clampInt(
    input.dailyQuotaLimit,
    500,
    SCHEMA_LIMITS.WEBHOOK_DAILY_QUOTA_MIN,
    SCHEMA_LIMITS.WEBHOOK_DAILY_QUOTA_MAX
  );

  const payload: WebhookConfig = {
    id: webhookId,
    ownerId: isNew ? uid : input.ownerId || uid,
    name: clampStr(input.name, 100) || 'Slack / Webhook Notification',
    url: clampStr(input.url, SCHEMA_LIMITS.URL_MAX),
    event: input.event || 'survey.completed',
    active: Boolean(input.active),
    rateLimitMaxPerMinute,
    burstLimit,
    dailyQuotaLimit,
    createdAt: isNew ? serverTimestamp() : undefined,
  };

  try {
    const ref = doc(db, 'webhooks', webhookId);
    if (isNew) {
      await setDoc(ref, payload);
    } else {
      await updateDoc(ref, {
        name: payload.name,
        url: payload.url,
        event: payload.event,
        active: payload.active,
        rateLimitMaxPerMinute: payload.rateLimitMaxPerMinute,
        burstLimit: payload.burstLimit,
        dailyQuotaLimit: payload.dailyQuotaLimit,
      });
    }
    return payload;
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteWebhook(webhookId: string): Promise<void> {
  const path = `webhooks/${webhookId}`;
  try {
    await deleteDoc(doc(db, 'webhooks', webhookId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function batchUpdateWebhooks(
  webhookIds: string[],
  patch: {
    active?: boolean;
    rateLimitMaxPerMinute?: number;
    burstLimit?: number;
    dailyQuotaLimit?: number;
  }
): Promise<number> {
  const cleanIds = Array.from(
    new Set(webhookIds.map((id) => id.replace(/[^a-zA-Z0-9_-]/g, '')).filter(Boolean))
  );
  if (cleanIds.length === 0) return 0;

  const updateFields: Record<string, unknown> = {};
  if (typeof patch.active === 'boolean') {
    updateFields.active = patch.active;
  }
  if (typeof patch.rateLimitMaxPerMinute === 'number') {
    updateFields.rateLimitMaxPerMinute = clampInt(
      patch.rateLimitMaxPerMinute,
      30,
      SCHEMA_LIMITS.WEBHOOK_RATE_MIN,
      SCHEMA_LIMITS.WEBHOOK_RATE_MAX
    );
  }
  if (typeof patch.burstLimit === 'number') {
    updateFields.burstLimit = clampInt(
      patch.burstLimit,
      10,
      SCHEMA_LIMITS.WEBHOOK_BURST_MIN,
      SCHEMA_LIMITS.WEBHOOK_BURST_MAX
    );
  }
  if (typeof patch.dailyQuotaLimit === 'number') {
    updateFields.dailyQuotaLimit = clampInt(
      patch.dailyQuotaLimit,
      500,
      SCHEMA_LIMITS.WEBHOOK_DAILY_QUOTA_MIN,
      SCHEMA_LIMITS.WEBHOOK_DAILY_QUOTA_MAX
    );
  }

  if (Object.keys(updateFields).length === 0) return 0;

  const path = 'webhooks/batchUpdate';
  const CHUNK = 200;
  for (let i = 0; i < cleanIds.length; i += CHUNK) {
    const slice = cleanIds.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    slice.forEach((id) => {
      batch.update(doc(db, 'webhooks', id), updateFields);
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
  return cleanIds.length;
}

export async function batchDeleteWebhooks(webhookIds: string[]): Promise<number> {
  const cleanIds = Array.from(
    new Set(webhookIds.map((id) => id.replace(/[^a-zA-Z0-9_-]/g, '')).filter(Boolean))
  );
  if (cleanIds.length === 0) return 0;

  const path = 'webhooks/batchDelete';
  const CHUNK = 200;
  for (let i = 0; i < cleanIds.length; i += CHUNK) {
    const slice = cleanIds.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    slice.forEach((id) => {
      batch.delete(doc(db, 'webhooks', id));
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }
  return cleanIds.length;
}

export async function listTeamInvites(): Promise<TeamInviteDoc[]> {
  const path = 'teamInvites';
  try {
    const q = query(collection(db, 'teamInvites'), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as TeamInviteDoc)
      .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertTeamInvite(input: {
  email: string;
  role: UserRole;
  assignedBy: string;
  notes?: string;
  routerAccessMode?: RouterAccessMode;
  allowedRouterIds?: string[];
  accessExpiresAt?: string;
}): Promise<TeamInviteDoc> {
  const normalizedEmail = clampStr(input.email.toLowerCase(), 200);
  const inviteId = makeInviteId(normalizedEmail);
  const path = `teamInvites/${inviteId}`;

  try {
    const ref = doc(db, 'teamInvites', inviteId);
    const existingSnap = await getDoc(ref);
    const cleanNotes = clampStr(input.notes, 300);

    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as TeamInviteDoc;
      const nextMode: RouterAccessMode =
        input.routerAccessMode !== undefined
          ? input.routerAccessMode === 'restricted'
            ? 'restricted'
            : 'all'
          : existingData.routerAccessMode === 'restricted'
          ? 'restricted'
          : 'all';
      const nextRouterIds =
        input.allowedRouterIds !== undefined
          ? sanitizeAllowedRouterIds(input.allowedRouterIds)
          : sanitizeAllowedRouterIds(existingData.allowedRouterIds);
      const nextExpiresAt =
        input.accessExpiresAt !== undefined
          ? sanitizeAccessExpiresAt(input.accessExpiresAt)
          : sanitizeAccessExpiresAt(existingData.accessExpiresAt);

      await updateDoc(ref, {
        email: normalizedEmail,
        role: input.role,
        assignedBy: clampStr(input.assignedBy, 200),
        notes: cleanNotes,
        routerAccessMode: nextMode,
        allowedRouterIds: nextMode === 'restricted' ? nextRouterIds : [],
        accessExpiresAt: nextExpiresAt,
        updatedAt: serverTimestamp(),
      });
      return {
        ...existingData,
        email: normalizedEmail,
        role: input.role,
        assignedBy: clampStr(input.assignedBy, 200),
        notes: cleanNotes,
        routerAccessMode: nextMode,
        allowedRouterIds: nextMode === 'restricted' ? nextRouterIds : [],
        accessExpiresAt: nextExpiresAt,
      };
    }

    const nextMode: RouterAccessMode =
      input.routerAccessMode === 'restricted' ? 'restricted' : 'all';
    const nextRouterIds =
      nextMode === 'restricted' ? sanitizeAllowedRouterIds(input.allowedRouterIds) : [];
    const nextExpiresAt = sanitizeAccessExpiresAt(input.accessExpiresAt);

    const payload: TeamInviteDoc = {
      id: inviteId,
      email: normalizedEmail,
      role: input.role,
      assignedBy: clampStr(input.assignedBy, 200),
      notes: cleanNotes,
      routerAccessMode: nextMode,
      allowedRouterIds: nextRouterIds,
      accessExpiresAt: nextExpiresAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteTeamInvite(inviteId: string): Promise<void> {
  const cleanId = inviteId.replace(/[^a-zA-Z0-9_-]/g, '');
  const path = `teamInvites/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'teamInvites', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateUserRole(targetUid: string, role: string): Promise<void> {
  const path = `users/${targetUid}`;
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      role,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function makeRouterKeyDocId(targetId: string, ownerScope: string): string {
  const cleanTarget = targetId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  const cleanScope = ownerScope.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
  return `rkey_${cleanScope}_${cleanTarget}`.slice(0, SCHEMA_LIMITS.ID_MAX);
}

export async function listRouterKeys(
  uid: string,
  isSharedAdmin: boolean = false
): Promise<RouterKeyDoc[]> {
  const path = 'routerKeys';
  try {
    const q = isSharedAdmin
      ? query(collection(db, 'routerKeys'), limit(100))
      : query(collection(db, 'routerKeys'), where('ownerId', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as RouterKeyDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface SaveRouterKeyInput {
  targetId: string;
  targetName: string;
  provider: string;
  endpointUrl: string;
  activeMask: string;
  activeFingerprint: string;
  activeHash: string;
  activeCreatedAt: string;
  graceActive: boolean;
  graceMask?: string | null;
  graceFingerprint?: string | null;
  graceHash?: string | null;
  graceExpiresAt?: string | null;
  rotatedAt?: string | null;
  rotatedBy?: string | null;
  rotationCount: number;
  history?: Array<{
    timestamp?: string;
    at?: string;
    action: string;
    fingerprint: string;
    actor: string;
  }>;
}

export async function saveRouterKeyDoc(
  uid: string,
  input: SaveRouterKeyInput,
  isSharedAdmin: boolean = false
): Promise<RouterKeyDoc> {
  const scopePrefix = isSharedAdmin ? 'shared_admin' : uid;
  const keyId = makeRouterKeyDocId(input.targetId, scopePrefix);
  const path = `routerKeys/${keyId}`;

  const cleanHistory = (input.history || []).slice(0, 20).map((h) => ({
    action: (h.action === 'rotated' || h.action === 'verified' ? h.action : 'provisioned') as
      | 'provisioned'
      | 'rotated'
      | 'verified',
    fingerprint: clampStr(h.fingerprint, 64),
    mask: clampStr(input.activeMask, 80),
    at: clampStr(h.timestamp || h.at || new Date().toISOString(), 64),
    actor: clampStr(h.actor || 'Admin', 120),
  }));

  try {
    const ref = doc(db, 'routerKeys', keyId);
    const snap = await getDoc(ref);
    const baseFields: Record<string, unknown> = {
      targetName: clampStr(input.targetName, 160) || input.targetId,
      provider: clampStr(input.provider, 80) || 'Baul Router',
      endpointUrl: clampStr(input.endpointUrl, 500),
      activeMask: clampStr(input.activeMask, 80),
      activeFingerprint: clampStr(input.activeFingerprint, 64),
      activeHash: clampStr(input.activeHash, 128),
      activeCreatedAt: clampStr(input.activeCreatedAt || new Date().toISOString(), 64),
      graceActive: Boolean(input.graceActive),
      rotatedAt: clampStr(input.rotatedAt || input.activeCreatedAt || new Date().toISOString(), 64),
      rotatedBy: clampStr(input.rotatedBy || 'Admin', 200),
      rotationCount: Math.max(0, Math.round(Number(input.rotationCount || 0))),
      history: cleanHistory,
      updatedAt: serverTimestamp(),
    };

    if (input.graceActive && input.graceHash) {
      baseFields.graceMask = clampStr(input.graceMask || '', 80);
      baseFields.graceFingerprint = clampStr(input.graceFingerprint || '', 64);
      baseFields.graceHash = clampStr(input.graceHash, 128);
      baseFields.graceExpiresAt = clampStr(input.graceExpiresAt || '', 64);
    }

    if (snap.exists()) {
      if (!input.graceActive) {
        baseFields.graceMask = deleteField();
        baseFields.graceFingerprint = deleteField();
        baseFields.graceHash = deleteField();
        baseFields.graceExpiresAt = deleteField();
      }
      await updateDoc(ref, baseFields);
      return { ...(snap.data() as RouterKeyDoc), ...(baseFields as Partial<RouterKeyDoc>), id: keyId };
    }

    const createDoc: RouterKeyDoc = {
      id: keyId,
      ownerId: uid,
      targetId: clampStr(input.targetId, 128),
      targetName: String(baseFields.targetName),
      provider: String(baseFields.provider),
      endpointUrl: String(baseFields.endpointUrl),
      activeMask: String(baseFields.activeMask),
      activeFingerprint: String(baseFields.activeFingerprint),
      activeHash: String(baseFields.activeHash),
      activeCreatedAt: String(baseFields.activeCreatedAt),
      graceActive: Boolean(baseFields.graceActive),
      ...(input.graceActive && input.graceHash
        ? {
            graceMask: String(baseFields.graceMask),
            graceFingerprint: String(baseFields.graceFingerprint),
            graceHash: String(baseFields.graceHash),
            graceExpiresAt: String(baseFields.graceExpiresAt),
          }
        : {}),
      rotatedAt: String(baseFields.rotatedAt),
      rotatedBy: String(baseFields.rotatedBy),
      rotationCount: Number(baseFields.rotationCount),
      history: cleanHistory,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, createDoc);
    return createDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function makeAuthorizedDomainDocId(domain: string): string {
  const normalized = domain.trim().toLowerCase();
  const slug = normalized.replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 80);
  return `dom_${slug}`.slice(0, SCHEMA_LIMITS.ID_MAX) || makeSafeId('dom');
}

export async function listAuthorizedDomains(
  uid: string,
  isSharedAdmin: boolean = false
): Promise<AuthorizedDomainDoc[]> {
  const path = 'authorizedDomains';
  try {
    const q = isSharedAdmin
      ? query(collection(db, 'authorizedDomains'), limit(120))
      : query(collection(db, 'authorizedDomains'), where('ownerId', '==', uid), limit(120));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AuthorizedDomainDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveAuthorizedDomain(
  uid: string,
  input: {
    domain: string;
    origin: string;
    label: string;
    category: AuthorizedDomainCategory;
    status: AuthorizedDomainStatus;
    addedBy: string;
  }
): Promise<AuthorizedDomainDoc> {
  const domainClean = clampStr(input.domain.toLowerCase(), 200);
  const domainId = makeAuthorizedDomainDocId(domainClean);
  const path = `authorizedDomains/${domainId}`;

  try {
    const ref = doc(db, 'authorizedDomains', domainId);
    const snap = await getDoc(ref);
    const originClean = clampStr(input.origin, 260);
    const labelClean = clampStr(input.label || domainClean, 120);
    const addedByClean = clampStr(input.addedBy || PRIMARY_ADMIN_EMAIL, 200);

    if (snap.exists()) {
      await updateDoc(ref, {
        domain: domainClean,
        origin: originClean,
        label: labelClean,
        category: input.category,
        status: input.status,
        addedBy: addedByClean,
        updatedAt: serverTimestamp(),
      });
      return {
        ...(snap.data() as AuthorizedDomainDoc),
        domain: domainClean,
        origin: originClean,
        label: labelClean,
        category: input.category,
        status: input.status,
        addedBy: addedByClean,
      };
    }

    const payload: AuthorizedDomainDoc = {
      id: domainId,
      ownerId: uid,
      domain: domainClean,
      origin: originClean,
      label: labelClean,
      category: input.category,
      status: input.status,
      addedBy: addedByClean,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function batchSaveAuthorizedDomains(
  uid: string,
  items: Array<{
    domain: string;
    origin: string;
    label: string;
    category: AuthorizedDomainCategory;
    status: AuthorizedDomainStatus;
    addedBy: string;
  }>,
  existingDomains: AuthorizedDomainDoc[] = []
): Promise<number> {
  let knownExisting = existingDomains;
  if (!knownExisting || knownExisting.length === 0) {
    knownExisting = (await listAuthorizedDomains(uid, true).catch(() => [])) || [];
  }

  const existingSet = new Set<string>();
  knownExisting.forEach((d) => {
    if (d?.domain) existingSet.add(d.domain.toLowerCase());
    if (d?.id) existingSet.add(d.id.toLowerCase());
  });

  const toCreate = items.filter((item) => {
    if (!item?.domain) return false;
    const domainClean = clampStr(item.domain.toLowerCase(), 200);
    const domainId = makeAuthorizedDomainDocId(domainClean).toLowerCase();
    return !existingSet.has(domainClean) && !existingSet.has(domainId);
  });

  if (toCreate.length === 0) return 0;

  const path = 'authorizedDomains/batchWrite';
  const CHUNK = 100;
  try {
    for (let i = 0; i < toCreate.length; i += CHUNK) {
      const slice = toCreate.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      slice.forEach((item) => {
        const domainClean = clampStr(item.domain.toLowerCase(), 200);
        const domainId = makeAuthorizedDomainDocId(domainClean);
        const originClean = clampStr(item.origin, 260);
        const validOrigin = /^https?:\/\/.+/i.test(originClean)
          ? originClean
          : `https://${domainClean}`;

        const payload: AuthorizedDomainDoc = {
          id: domainId,
          ownerId: uid,
          domain: domainClean,
          origin: validOrigin,
          label: clampStr(item.label || domainClean, 120),
          category: item.category,
          status: item.status,
          addedBy: clampStr(item.addedBy || PRIMARY_ADMIN_EMAIL, 200),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        batch.set(doc(db, 'authorizedDomains', domainId), payload, { merge: false });
        existingSet.add(domainClean);
        existingSet.add(domainId.toLowerCase());
      });
      await batch.commit();
    }
    return toCreate.length;
  } catch (error) {
    console.warn('batchSaveAuthorizedDomains non-fatal sync notice:', error);
    return 0;
  }
}

export async function deleteAuthorizedDomain(domainOrId: string): Promise<void> {
  const cleanId = domainOrId.startsWith('dom_')
    ? domainOrId.replace(/[^a-zA-Z0-9_-]/g, '')
    : makeAuthorizedDomainDocId(domainOrId);
  const path = `authorizedDomains/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'authorizedDomains', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function makeHostingConnectionId(provider: HostingProviderId, projectOrAppId: string): string {
  const base = `${provider}_${(projectOrAppId || 'default').toLowerCase()}`
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 80);
  return `host_${base}`.slice(0, SCHEMA_LIMITS.ID_MAX) || makeSafeId('host');
}

function normalizeHttpUrlForDoc(raw?: string): string {
  const trimmed = clampStr(raw || '', 500);
  if (!trimmed) return '';
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const u = new URL(candidate);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.toString().slice(0, 500);
  } catch {
    return '';
  }
}

export async function listHostingConnections(
  uid: string,
  isSharedAdmin: boolean = false
): Promise<HostingConnectionDoc[]> {
  const path = 'hostingConnections';
  try {
    const q = isSharedAdmin
      ? query(collection(db, 'hostingConnections'), limit(60))
      : query(collection(db, 'hostingConnections'), where('ownerId', '==', uid), limit(60));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as HostingConnectionDoc)
      .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeHostingConnections(
  uid: string,
  isSharedAdmin: boolean,
  onChange: (connections: HostingConnectionDoc[]) => void
): () => void {
  const path = 'hostingConnections';
  const q = isSharedAdmin
    ? query(collection(db, 'hostingConnections'), limit(60))
    : query(collection(db, 'hostingConnections'), where('ownerId', '==', uid), limit(60));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as HostingConnectionDoc)
        .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
      onChange(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function saveHostingConnection(
  uid: string,
  input: {
    id?: string;
    ownerId?: string;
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
    addedBy?: string;
  }
): Promise<HostingConnectionDoc> {
  const connectionId = input.id
    ? input.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, SCHEMA_LIMITS.ID_MAX)
    : makeHostingConnectionId(input.provider, input.projectOrAppId || input.label);
  const path = `hostingConnections/${connectionId}`;

  const cleanLabel = clampStr(input.label, 120) || input.provider.toUpperCase();
  const cleanProject = clampStr(input.projectOrAppId || '', 160);
  const cleanAccount = clampStr(input.accountOrRegion || '', 160);
  const cleanSiteUrl = normalizeHttpUrlForDoc(input.siteUrl);
  const cleanChecked = clampStr(input.lastCheckedAt || '', 64);
  const cleanDeployAt = clampStr(input.lastDeployAt || '', 64);
  const cleanDeployMsg = clampStr(input.lastDeployMessage || '', 300);
  const cleanAddedBy = clampStr(input.addedBy || PRIMARY_ADMIN_EMAIL, 200);

  try {
    const ref = doc(db, 'hostingConnections', connectionId);
    const snap = await getDoc(ref);

    if (snap.exists()) {
      const existingData = snap.data() as HostingConnectionDoc;
      await updateDoc(ref, {
        provider: input.provider,
        label: cleanLabel,
        projectOrAppId: cleanProject,
        accountOrRegion: cleanAccount,
        siteUrl: cleanSiteUrl,
        status: input.status,
        hasDeployHook: Boolean(input.hasDeployHook),
        lastCheckedAt: cleanChecked || existingData.lastCheckedAt || '',
        lastDeployAt: cleanDeployAt || existingData.lastDeployAt || '',
        lastDeployMessage: cleanDeployMsg || existingData.lastDeployMessage || '',
        addedBy: cleanAddedBy,
        updatedAt: serverTimestamp(),
      });
      return {
        ...existingData,
        provider: input.provider,
        label: cleanLabel,
        projectOrAppId: cleanProject,
        accountOrRegion: cleanAccount,
        siteUrl: cleanSiteUrl,
        status: input.status,
        hasDeployHook: Boolean(input.hasDeployHook),
        lastCheckedAt: cleanChecked || existingData.lastCheckedAt || '',
        lastDeployAt: cleanDeployAt || existingData.lastDeployAt || '',
        lastDeployMessage: cleanDeployMsg || existingData.lastDeployMessage || '',
        addedBy: cleanAddedBy,
      };
    }

    const createDoc: HostingConnectionDoc = {
      id: connectionId,
      ownerId: clampStr(input.ownerId || uid, SCHEMA_LIMITS.ID_MAX),
      provider: input.provider,
      label: cleanLabel,
      projectOrAppId: cleanProject,
      accountOrRegion: cleanAccount,
      siteUrl: cleanSiteUrl,
      status: input.status,
      hasDeployHook: Boolean(input.hasDeployHook),
      lastCheckedAt: cleanChecked,
      lastDeployAt: cleanDeployAt,
      lastDeployMessage: cleanDeployMsg,
      addedBy: cleanAddedBy,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, createDoc);
    return createDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteHostingConnection(connectionId: string): Promise<void> {
  const cleanId = connectionId.replace(/[^a-zA-Z0-9_-]/g, '');
  const path = `hostingConnections/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'hostingConnections', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function logComplianceEvent(
  uid: string,
  input: {
    eventType: ComplianceEventType;
    routerId: string;
    routerName: string;
    outcome: 'complete' | 'terminate' | 'quotafull' | 'security' | 'parity';
    actorEmail?: string;
    elapsedSeconds?: number;
    minLoiSeconds?: number;
    missingTokens?: string[];
    missingParams?: string[];
    casingWarnings?: string[];
    caseWarnings?: string[];
    signingMethod?: string;
    enforcedBlock?: boolean;
    compliancePassed?: boolean;
    reason: string;
  }
): Promise<ComplianceEventDoc | null> {
  if (!uid) return null;
  const eventId = makeSafeId('cmp');
  const path = `complianceEvents/${eventId}`;

  const rawTokens = input.missingTokens ?? input.missingParams;
  const cleanMissing = Array.isArray(rawTokens)
    ? rawTokens
        .slice(0, 15)
        .map((t) => clampStr(String(t), 64))
        .filter(Boolean)
    : [];
  const rawCasing = input.casingWarnings ?? input.caseWarnings;
  const cleanCasing = Array.isArray(rawCasing)
    ? rawCasing
        .slice(0, 15)
        .map((w) => clampStr(String(w), 120))
        .filter(Boolean)
    : [];

  const passed =
    input.compliancePassed !== undefined
      ? Boolean(input.compliancePassed)
      : input.enforcedBlock !== undefined
      ? !input.enforcedBlock
      : true;

  const payload: ComplianceEventDoc = {
    id: eventId,
    eventType: input.eventType,
    routerId: clampStr(input.routerId || 'unknown', 100) || 'unknown',
    routerName: clampStr(input.routerName || 'Router Module', 140) || 'Router Module',
    outcome: input.outcome,
    actorUid: clampStr(uid, 128),
    actorEmail: clampStr(input.actorEmail || '', 200),
    elapsedSeconds: Math.max(0, Math.min(86400, Math.round(Number(input.elapsedSeconds || 0)))),
    minLoiSeconds: Math.max(0, Math.min(3600, Math.round(Number(input.minLoiSeconds || 0)))),
    missingTokens: cleanMissing,
    casingWarnings: cleanCasing,
    compliancePassed: passed,
    reason: clampStr(input.reason || '', 300),
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'complianceEvents', eventId), payload);
    return payload;
  } catch (error) {
    // Non-fatal if user lacks verified email; log diagnostic warning instead of crashing QA session
    console.warn(`Compliance event write skipped (${path}):`, error);
    return null;
  }
}

export function subscribeComplianceEvents(
  isAdmin: boolean,
  onChange: (events: ComplianceEventDoc[]) => void
): () => void {
  if (!isAdmin) {
    onChange([]);
    return () => {};
  }
  const path = 'complianceEvents';
  const q = query(collection(db, 'complianceEvents'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as ComplianceEventDoc)
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onChange(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

// ============================================================================
// Authorization Gate, Access Requests & Security Audit Trail
// ============================================================================

export interface UserAuthorizationResult {
  authorized: boolean;
  expired: boolean;
  isAdmin: boolean;
  role: UserRole;
  routerAccessMode: RouterAccessMode;
  allowedRouterIds: string[];
  accessExpiresAt: string;
  invite: TeamInviteDoc | null;
}

function buildAuthResultFromInvite(
  isAdmin: boolean,
  invite: TeamInviteDoc | null
): UserAuthorizationResult {
  const effective = resolveEffectiveRouterAccess({ isAdmin, invite });
  return {
    authorized: effective.authorized,
    expired: effective.expired,
    isAdmin,
    role: isAdmin ? 'admin' : invite?.role || 'regular_user',
    routerAccessMode: effective.routerAccessMode,
    allowedRouterIds: effective.allowedRouterIds,
    accessExpiresAt: effective.accessExpiresAt,
    invite,
  };
}

export async function checkUserAuthorization(user: User): Promise<UserAuthorizationResult> {
  const email = (user.email || '').trim().toLowerCase();
  if (!email) {
    return buildAuthResultFromInvite(false, null);
  }
  if (isAdminEmail(email)) {
    return buildAuthResultFromInvite(true, null);
  }
  try {
    const q = query(collection(db, 'teamInvites'), where('email', '==', email), limit(1));
    const snap = await getDocs(q);
    if (!snap.empty) {
      const invite = snap.docs[0].data() as TeamInviteDoc;
      return buildAuthResultFromInvite(invite.role === 'admin', invite);
    }
  } catch (err) {
    console.warn('Authorization check error:', err);
  }
  return buildAuthResultFromInvite(false, null);
}

export function subscribeUserAuthorization(
  user: User,
  onChange: (result: UserAuthorizationResult) => void
): () => void {
  const email = (user.email || '').trim().toLowerCase();
  if (!email) {
    onChange(buildAuthResultFromInvite(false, null));
    return () => {};
  }
  if (isAdminEmail(email)) {
    onChange(buildAuthResultFromInvite(true, null));
    return () => {};
  }
  const q = query(collection(db, 'teamInvites'), where('email', '==', email), limit(1));
  return onSnapshot(
    q,
    (snap) => {
      if (!snap.empty) {
        const invite = snap.docs[0].data() as TeamInviteDoc;
        onChange(buildAuthResultFromInvite(invite.role === 'admin', invite));
      } else {
        onChange(buildAuthResultFromInvite(false, null));
      }
    },
    (error) => {
      console.warn('subscribeUserAuthorization fallback:', error);
    }
  );
}

function inferSecurityCategory(action: SecurityAuditAction): SecurityAuditCategory {
  if (action.startsWith('access_request.')) return 'access_request';
  if (action.startsWith('role.')) return 'permission';
  return 'auth';
}

function inferSecuritySeverity(action: SecurityAuditAction): SecurityAuditSeverity {
  if (action === 'auth.login_blocked' || action === 'access_request.rejected' || action === 'role.revoked') {
    return 'warning';
  }
  return 'info';
}

export async function logSecurityEvent(
  uid: string,
  input: {
    action: SecurityAuditAction;
    category?: SecurityAuditCategory;
    severity?: SecurityAuditSeverity;
    actorEmail?: string;
    targetEmail?: string;
    assignedRole?: UserRole;
    summary: string;
    details?: string;
  }
): Promise<SecurityAuditLogDoc | null> {
  const cleanUid = clampStr(uid, SCHEMA_LIMITS.ID_MAX);
  if (!cleanUid) return null;

  const logId = makeSafeId('sec');
  const category = input.category || inferSecurityCategory(input.action);
  const severity = input.severity || inferSecuritySeverity(input.action);
  const actorEmail = clampStr(input.actorEmail || '', 200);
  const targetEmail = clampStr(input.targetEmail || '', 200);
  const summary = clampStr(input.summary, 240) || input.action;
  const details = clampStr(input.details || '', 500);
  const userAgent =
    typeof navigator !== 'undefined' ? clampStr(navigator.userAgent, 240) : '';
  const origin =
    typeof window !== 'undefined' ? clampStr(window.location.origin, 260) : '';

  const payload: SecurityAuditLogDoc = {
    id: logId,
    action: input.action,
    category,
    severity,
    actorUid: cleanUid,
    actorEmail,
    summary,
    timestamp: serverTimestamp(),
    ...(targetEmail ? { targetEmail } : {}),
    ...(input.assignedRole ? { assignedRole: input.assignedRole } : {}),
    ...(details ? { details } : {}),
    ...(userAgent ? { userAgent } : {}),
    ...(origin ? { origin } : {}),
  };

  void fetch('/api/security/audit-event', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...payload,
      timestamp: new Date().toISOString(),
    }),
  }).catch(() => undefined);

  try {
    await setDoc(doc(db, 'securityAuditLogs', logId), payload);
    return payload;
  } catch (error) {
    console.warn(`Security audit log Firestore write skipped (securityAuditLogs/${logId}):`, error);
    return null;
  }
}

export async function getAccessRequestForUser(user: User): Promise<AccessRequestDoc | null> {
  const email = (user.email || '').trim().toLowerCase();
  if (!email) return null;
  const requestId = makeAccessRequestId(email);
  try {
    const snap = await getDoc(doc(db, 'accessRequests', requestId));
    if (snap.exists()) return snap.data() as AccessRequestDoc;
    const q = query(collection(db, 'accessRequests'), where('uid', '==', user.uid), limit(1));
    const qSnap = await getDocs(q);
    return qSnap.empty ? null : (qSnap.docs[0].data() as AccessRequestDoc);
  } catch {
    return null;
  }
}

export function subscribeAccessRequest(
  user: User,
  onChange: (req: AccessRequestDoc | null) => void
): () => void {
  const email = (user.email || '').trim().toLowerCase();
  if (!email) {
    onChange(null);
    return () => {};
  }
  const requestId = makeAccessRequestId(email);
  return onSnapshot(
    doc(db, 'accessRequests', requestId),
    (snap) => {
      onChange(snap.exists() ? (snap.data() as AccessRequestDoc) : null);
    },
    () => {
      onChange(null);
    }
  );
}

export async function submitAccessRequest(
  user: User,
  input: {
    requestedRole: AssignableTeamRole;
    reason: string;
  }
): Promise<AccessRequestDoc> {
  const email = clampStr((user.email || '').toLowerCase(), 200);
  if (!email) {
    throw new Error('Verified Google email address is required to request access.');
  }
  const requestId = makeAccessRequestId(email);
  const path = `accessRequests/${requestId}`;
  const ref = doc(db, 'accessRequests', requestId);
  const cleanDisplayName =
    clampStr(user.displayName || email.split('@')[0] || 'Workspace User', 120) || 'Workspace User';
  const cleanPhoto = clampStr(user.photoURL || '', 500);
  const cleanReason = clampStr(input.reason, 400);

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as AccessRequestDoc;
      await updateDoc(ref, {
        displayName: cleanDisplayName,
        ...(cleanPhoto ? { photoURL: cleanPhoto } : {}),
        requestedRole: input.requestedRole,
        reason: cleanReason,
        status: 'pending',
        updatedAt: serverTimestamp(),
      });
      await logSecurityEvent(user.uid, {
        action: 'access_request.created',
        actorEmail: email,
        targetEmail: email,
        assignedRole: input.requestedRole,
        summary: `Access request resubmitted by ${email} for ${input.requestedRole}`,
        details: cleanReason || 'No justification provided',
      });
      return {
        ...existingData,
        displayName: cleanDisplayName,
        requestedRole: input.requestedRole,
        reason: cleanReason,
        status: 'pending',
      };
    }

    const payload: AccessRequestDoc = {
      id: requestId,
      uid: user.uid,
      email,
      displayName: cleanDisplayName,
      ...(cleanPhoto ? { photoURL: cleanPhoto } : {}),
      requestedRole: input.requestedRole,
      reason: cleanReason,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
    await logSecurityEvent(user.uid, {
      action: 'access_request.created',
      actorEmail: email,
      targetEmail: email,
      assignedRole: input.requestedRole,
      summary: `New access request submitted by ${email} (${input.requestedRole})`,
      details: cleanReason || 'No justification provided',
    });
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listAccessRequests(): Promise<AccessRequestDoc[]> {
  const path = 'accessRequests';
  try {
    const q = query(collection(db, 'accessRequests'), limit(150));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as AccessRequestDoc)
      .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeAllAccessRequests(
  isAdmin: boolean,
  onChange: (items: AccessRequestDoc[]) => void
): () => void {
  if (!isAdmin) {
    onChange([]);
    return () => {};
  }
  const q = query(collection(db, 'accessRequests'), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as AccessRequestDoc)
        .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
      onChange(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'accessRequests')
  );
}

export async function reviewAccessRequest(input: {
  request: AccessRequestDoc;
  decision: 'approved' | 'rejected';
  assignedRole?: AssignableTeamRole;
  routerAccessMode?: RouterAccessMode;
  allowedRouterIds?: string[];
  accessExpiresAt?: string;
  reviewerUid: string;
  reviewerEmail: string;
  reviewerNote?: string;
}): Promise<AccessRequestDoc> {
  const { request, decision, reviewerUid } = input;
  const cleanReviewerEmail = clampStr(input.reviewerEmail || PRIMARY_ADMIN_EMAIL, 200);
  const cleanReviewerNote = clampStr(input.reviewerNote || '', 300);
  const resolvedRole: AssignableTeamRole = input.assignedRole || request.requestedRole || 'regular_user';
  const resolvedMode: RouterAccessMode = input.routerAccessMode === 'restricted' ? 'restricted' : 'all';
  const resolvedRouters =
    resolvedMode === 'restricted' ? sanitizeAllowedRouterIds(input.allowedRouterIds) : [];
  const resolvedExpiresAt = sanitizeAccessExpiresAt(input.accessExpiresAt);
  const path = `accessRequests/${request.id}`;

  try {
    if (decision === 'approved') {
      await upsertTeamInvite({
        email: request.email,
        role: resolvedRole,
        assignedBy: cleanReviewerEmail,
        notes: cleanReviewerNote || request.reason || 'Approved via Access Request queue',
        routerAccessMode: resolvedMode,
        allowedRouterIds: resolvedRouters,
        accessExpiresAt: resolvedExpiresAt,
      });

      await updateDoc(doc(db, 'accessRequests', request.id), {
        status: 'approved',
        assignedRole: resolvedRole,
        routerAccessMode: resolvedMode,
        allowedRouterIds: resolvedRouters,
        reviewerEmail: cleanReviewerEmail,
        reviewerNote: cleanReviewerNote,
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await logSecurityEvent(reviewerUid, {
        action: 'access_request.approved',
        actorEmail: cleanReviewerEmail,
        targetEmail: request.email,
        assignedRole: resolvedRole,
        summary: `Approved ${request.email} with role "${resolvedRole}" (${
          resolvedMode === 'restricted' ? `${resolvedRouters.length} router(s)` : 'all routers'
        })`,
        details: cleanReviewerNote || `Original request reason: ${request.reason || 'N/A'}`,
      });

      return {
        ...request,
        status: 'approved',
        assignedRole: resolvedRole,
        routerAccessMode: resolvedMode,
        allowedRouterIds: resolvedRouters,
        reviewerEmail: cleanReviewerEmail,
        reviewerNote: cleanReviewerNote,
      };
    }

    await updateDoc(doc(db, 'accessRequests', request.id), {
      status: 'rejected',
      reviewerEmail: cleanReviewerEmail,
      reviewerNote: cleanReviewerNote,
      reviewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await logSecurityEvent(reviewerUid, {
      action: 'access_request.rejected',
      actorEmail: cleanReviewerEmail,
      targetEmail: request.email,
      assignedRole: request.requestedRole,
      summary: `Rejected access request from ${request.email}`,
      details: cleanReviewerNote || `Requested role: ${request.requestedRole}`,
    });

    return {
      ...request,
      status: 'rejected',
      reviewerEmail: cleanReviewerEmail,
      reviewerNote: cleanReviewerNote,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAccessRequest(requestId: string): Promise<void> {
  const cleanId = requestId.replace(/[^a-zA-Z0-9_-]/g, '');
  const path = `accessRequests/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'accessRequests', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listSecurityAuditLogs(
  isAdmin: boolean,
  maxItems: number = 200
): Promise<SecurityAuditLogDoc[]> {
  if (!isAdmin) return [];
  const path = 'securityAuditLogs';
  try {
    const q = query(collection(db, 'securityAuditLogs'), limit(Math.min(maxItems, 300)));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as SecurityAuditLogDoc)
      .sort((a, b) => toMillis(b.timestamp) - toMillis(a.timestamp));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeSecurityAuditLogs(
  isAdmin: boolean,
  onChange: (items: SecurityAuditLogDoc[]) => void
): () => void {
  if (!isAdmin) {
    onChange([]);
    return () => {};
  }
  const q = query(collection(db, 'securityAuditLogs'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as SecurityAuditLogDoc)
        .sort((a, b) => toMillis(b.timestamp) - toMillis(a.timestamp));
      onChange(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'securityAuditLogs')
  );
}

export async function deleteSecurityAuditLog(logId: string): Promise<void> {
  const cleanId = logId.replace(/[^a-zA-Z0-9_-]/g, '');
  const path = `securityAuditLogs/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'securityAuditLogs', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
