import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  Globe,
  KeyRound,
  Plus,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  ShieldOff,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AuthorizedDomainCategory,
  AuthorizedDomainDoc,
  DataSourceDoc,
} from '../types/survey';
import {
  SYNCED_ADMIN_EMAILS,
  batchSaveAuthorizedDomains,
  deleteAuthorizedDomain,
  listAuthorizedDomains,
  listRouterKeys,
  saveAuthorizedDomain,
  saveRouterKeyDoc,
} from '../lib/firestoreService';

interface KeyRotationAuditEntry {
  timestamp: string;
  action: 'initialized' | 'rotated' | 'grace_revoked';
  fingerprint: string;
  graceWindowHours?: number;
  actor: string;
}

export interface RouterApiKeyRecord {
  ownerId?: string;
  targetId: string;
  targetName: string;
  provider: string;
  endpointUrl: string;
  activeMask: string;
  activeFingerprint: string;
  activeHash?: string;
  activeCreatedAt: string;
  graceActive: boolean;
  graceMask: string | null;
  graceFingerprint: string | null;
  graceHash?: string | null;
  graceExpiresAt: string | null;
  rotatedAt: string | null;
  rotatedBy: string | null;
  rotationCount: number;
  history: KeyRotationAuditEntry[];
}

interface ServerDomainEntry {
  id: string;
  domain: string;
  origin: string;
  label: string;
  category: AuthorizedDomainCategory;
  status: 'authorized' | 'revoked';
  addedBy: string;
  updatedAt?: string;
}

interface ApiKeyRotationModalProps {
  ownerId: string;
  adminEmail: string;
  dataSources: DataSourceDoc[];
  initialTargetSource?: DataSourceDoc | null;
  initialView?: 'keys' | 'domains';
  onClose: () => void;
  onCopyKey: (val: string) => void;
}

const GRACE_WINDOWS = [
  { hours: 1, label: '1 Hour (Fast Cutover)' },
  { hours: 24, label: '24 Hours (Recommended)' },
  { hours: 72, label: '72 Hours (Multi-Team)' },
  { hours: 168, label: '7 Days (Extended)' },
] as const;

export function ApiKeyRotationModal({
  ownerId,
  adminEmail,
  dataSources,
  initialTargetSource,
  initialView = 'keys',
  onClose,
  onCopyKey,
}: ApiKeyRotationModalProps) {
  const [modalTab, setModalTab] = useState<'keys' | 'domains'>(initialView);
  const [keys, setKeys] = useState<RouterApiKeyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingAllKeys, setSavingAllKeys] = useState(false);
  const [selectedTargetId, setSelectedTargetId] = useState<string>(
    initialTargetSource?.id || 'baul_ep_menuprincipal'
  );
  const [graceHours, setGraceHours] = useState<number>(24);
  const [rotatingId, setRotatingId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [oneTimeReveal, setOneTimeReveal] = useState<{
    targetId: string;
    targetName: string;
    generatedKey: string;
    fingerprint: string;
    graceExpiresAt: string | null;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  // Zero-downtime verification tester
  const [verifyCandidate, setVerifyCandidate] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<{
    valid: boolean;
    matchedSlot: string;
    fingerprint?: string;
    graceExpiresAt?: string | null;
  } | null>(null);

  // Authorized Domains state
  const [domains, setDomains] = useState<ServerDomainEntry[]>([]);
  const [loadingDomains, setLoadingDomains] = useState(false);
  const [newDomainInput, setNewDomainInput] = useState('');
  const [newDomainLabel, setNewDomainLabel] = useState('');
  const [newDomainCategory, setNewDomainCategory] =
    useState<AuthorizedDomainCategory>('custom');
  const [savingDomain, setSavingDomain] = useState(false);

  const persistSingleKeyRecord = useCallback(
    async (rec: RouterApiKeyRecord) => {
      if (!ownerId || !rec.activeHash) return;
      try {
        await saveRouterKeyDoc(
          ownerId,
          {
            targetId: rec.targetId,
            targetName: rec.targetName,
            provider: rec.provider,
            endpointUrl: rec.endpointUrl,
            activeMask: rec.activeMask,
            activeFingerprint: rec.activeFingerprint,
            activeHash: rec.activeHash,
            activeCreatedAt: rec.activeCreatedAt,
            graceActive: rec.graceActive,
            graceMask: rec.graceMask,
            graceFingerprint: rec.graceFingerprint,
            graceHash: rec.graceHash,
            graceExpiresAt: rec.graceExpiresAt,
            rotatedAt: rec.rotatedAt,
            rotatedBy: rec.rotatedBy,
            rotationCount: rec.rotationCount,
            history: rec.history,
          },
          true
        );
      } catch {
        // Error surfaced in ErrorBoundary if fatal; keep interactive state responsive
      }
    },
    [ownerId]
  );

  const loadKeys = useCallback(async () => {
    if (!ownerId) return;
    setLoading(true);
    setError(null);
    try {
      const persisted = await listRouterKeys(ownerId, true).catch(() => []);
      const resp = await fetch('/api/routers/keys/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ownerId,
          sharedAdminGroup: true,
          persistedKeys: persisted,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error || 'Failed to load router integration keys.');
        return;
      }
      const list = Array.isArray(data.keys) ? (data.keys as RouterApiKeyRecord[]) : [];
      setKeys(list);
      if (initialTargetSource) {
        setSelectedTargetId(initialTargetSource.id);
      } else if (list.length > 0 && !list.some((k) => k.targetId === selectedTargetId)) {
        setSelectedTargetId(list[0].targetId);
      }

      // Ensure any unpersisted keys are stored in Firestore for both admins
      const persistedTargets = new Set(persisted.map((p) => p.targetId));
      const missing = list.filter((k) => !persistedTargets.has(k.targetId) && k.activeHash);
      if (missing.length > 0) {
        await Promise.all(missing.map((rec) => persistSingleKeyRecord(rec)));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch router key inventory.');
    } finally {
      setLoading(false);
    }
  }, [ownerId, initialTargetSource, selectedTargetId, persistSingleKeyRecord]);

  const loadDomains = useCallback(async () => {
    if (!ownerId) return;
    setLoadingDomains(true);
    try {
      const [fsDomains, serverRes] = await Promise.all([
        listAuthorizedDomains(ownerId, true).catch(() => [] as AuthorizedDomainDoc[]),
        fetch('/api/security/domains').then((r) => r.json()).catch(() => ({ domains: [] })),
      ]);

      const serverList: ServerDomainEntry[] = Array.isArray(serverRes?.domains)
        ? serverRes.domains
        : [];
      const mergedMap = new Map<string, ServerDomainEntry>();
      for (const s of serverList) {
        mergedMap.set(s.domain.toLowerCase(), s);
      }
      for (const f of fsDomains) {
        mergedMap.set(f.domain.toLowerCase(), {
          id: f.id,
          domain: f.domain,
          origin: f.origin,
          label: f.label,
          category: f.category,
          status: f.status,
          addedBy: f.addedBy,
        });
      }

      // Also include any custom DataSource hostnames as candidate authorized partner domains
      for (const ds of dataSources) {
        if (!ds.baseUrl) continue;
        try {
          const parsed = new URL(ds.baseUrl);
          const host = parsed.host.toLowerCase();
          if (host && !mergedMap.has(host)) {
            mergedMap.set(host, {
              id: `dom_ds_${ds.id}`,
              domain: host,
              origin: `${parsed.protocol}//${parsed.host}`,
              label: `${ds.name} (${ds.providerType})`,
              category: 'router_partner',
              status: 'authorized',
              addedBy: SYNCED_ADMIN_EMAILS.join(' & '),
            });
          }
        } catch {
          // ignore invalid URL
        }
      }

      const merged = Array.from(mergedMap.values()).sort(
        (a, b) => a.category.localeCompare(b.category) || a.domain.localeCompare(b.domain)
      );
      setDomains(merged);

      // Push Firestore domains back into server CORS allowlist & persist any unstored defaults
      await fetch('/api/security/domains/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domains: merged }),
      }).catch(() => undefined);

      if (merged.length > fsDomains.length) {
        await batchSaveAuthorizedDomains(
          ownerId,
          merged.map((d) => ({
            domain: d.domain,
            origin: d.origin,
            label: d.label,
            category: d.category,
            status: d.status,
            addedBy: d.addedBy || SYNCED_ADMIN_EMAILS.join(' & '),
          })),
          fsDomains
        ).catch(() => undefined);
      }
    } finally {
      setLoadingDomains(false);
    }
  }, [ownerId, dataSources]);

  useEffect(() => {
    void loadKeys();
    void loadDomains();
  }, [loadKeys, loadDomains]);

  // Merge seeded server keys + saved user data sources cleanly
  const combinedTargets: {
    targetId: string;
    targetName: string;
    provider: string;
    endpointUrl: string;
    record?: RouterApiKeyRecord;
  }[] = [];

  const seenIds = new Set<string>();
  for (const k of keys) {
    seenIds.add(k.targetId);
    combinedTargets.push({
      targetId: k.targetId,
      targetName: k.targetName,
      provider: k.provider,
      endpointUrl: k.endpointUrl,
      record: k,
    });
  }
  for (const src of dataSources) {
    if (!seenIds.has(src.id)) {
      seenIds.add(src.id);
      combinedTargets.push({
        targetId: src.id,
        targetName: src.name,
        provider: src.providerType,
        endpointUrl: src.baseUrl,
        record: undefined,
      });
    }
  }

  const activeSelection =
    combinedTargets.find((t) => t.targetId === selectedTargetId) || combinedTargets[0] || null;
  const activeRecord = activeSelection?.record;

  const handleSaveAllKeysToFirestore = async () => {
    setSavingAllKeys(true);
    setError(null);
    try {
      let provisionedCount = 0;
      const updatedList = [...keys];

      // Provision any unprovisioned Data Sources first
      for (const target of combinedTargets) {
        if (target.record) {
          await persistSingleKeyRecord(target.record);
          provisionedCount += 1;
        } else {
          const resp = await fetch('/api/routers/keys/rotate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ownerId,
              sharedAdminGroup: true,
              targetId: target.targetId,
              targetName: target.targetName,
              provider: target.provider,
              endpointUrl: target.endpointUrl,
              graceWindowHours: graceHours,
              rotatedBy: adminEmail || SYNCED_ADMIN_EMAILS.join(' & '),
            }),
          });
          const data = await resp.json();
          if (resp.ok && data.record) {
            const rec = data.record as RouterApiKeyRecord;
            updatedList.push(rec);
            await persistSingleKeyRecord(rec);
            provisionedCount += 1;
          }
        }
      }
      setKeys(updatedList);
      setSyncNotice(
        `Saved & synced ${provisionedCount} router/data-source keys to Firestore for ${SYNCED_ADMIN_EMAILS.join(' & ')}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save all keys.');
    } finally {
      setSavingAllKeys(false);
    }
  };

  const handleRotate = async (target: {
    targetId: string;
    targetName: string;
    provider: string;
    endpointUrl: string;
  }) => {
    setRotatingId(target.targetId);
    setError(null);
    setVerifyResult(null);
    try {
      const resp = await fetch('/api/routers/keys/rotate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ownerId,
          sharedAdminGroup: true,
          targetId: target.targetId,
          targetName: target.targetName,
          provider: target.provider,
          endpointUrl: target.endpointUrl,
          graceWindowHours: graceHours,
          rotatedBy: adminEmail || 'Admin',
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.record) {
        setError(data.error || 'Key rotation failed.');
        return;
      }
      const updated = data.record as RouterApiKeyRecord;
      setKeys((prev) => {
        const exists = prev.some((k) => k.targetId === updated.targetId);
        return exists
          ? prev.map((k) => (k.targetId === updated.targetId ? updated : k))
          : [updated, ...prev];
      });
      await persistSingleKeyRecord(updated);
      setSyncNotice(
        `Rotated & saved ${updated.targetName} (${updated.activeFingerprint}) for both primary admins.`
      );
      if (data.generatedKey) {
        setOneTimeReveal({
          targetId: updated.targetId,
          targetName: updated.targetName,
          generatedKey: data.generatedKey,
          fingerprint: updated.activeFingerprint,
          graceExpiresAt: updated.graceExpiresAt,
        });
        setVerifyCandidate(data.generatedKey);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to rotate key.');
    } finally {
      setRotatingId(null);
    }
  };

  const handleRevokeGrace = async (targetId: string) => {
    setRevokingId(targetId);
    setError(null);
    setVerifyResult(null);
    try {
      const resp = await fetch('/api/routers/keys/revoke-grace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ownerId,
          sharedAdminGroup: true,
          targetId,
          actor: adminEmail || 'Admin',
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.record) {
        setError(data.error || 'Unable to revoke grace key.');
        return;
      }
      const updated = data.record as RouterApiKeyRecord;
      setKeys((prev) => prev.map((k) => (k.targetId === updated.targetId ? updated : k)));
      await persistSingleKeyRecord(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke grace key.');
    } finally {
      setRevokingId(null);
    }
  };

  const handleVerifyKey = async () => {
    if (!activeSelection || !verifyCandidate.trim()) return;
    setVerifying(true);
    setVerifyResult(null);
    try {
      const resp = await fetch('/api/routers/keys/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ownerId,
          sharedAdminGroup: true,
          targetId: activeSelection.targetId,
          candidateKey: verifyCandidate.trim(),
        }),
      });
      const data = await resp.json();
      setVerifyResult(data);
    } finally {
      setVerifying(false);
    }
  };

  const handleAddAuthorizedDomain = async () => {
    const raw = newDomainInput.trim();
    if (!raw) return;
    setSavingDomain(true);
    setError(null);
    try {
      const resp = await fetch('/api/security/domains/authorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain: raw,
          label: newDomainLabel.trim() || raw,
          category: newDomainCategory,
          status: 'authorized',
          addedBy: adminEmail || SYNCED_ADMIN_EMAILS.join(' & '),
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.entry) {
        setError(data.error || 'Failed to authorize domain.');
        return;
      }
      const entry = data.entry as ServerDomainEntry;
      await saveAuthorizedDomain(ownerId, {
        domain: entry.domain,
        origin: entry.origin,
        label: entry.label,
        category: entry.category,
        status: 'authorized',
        addedBy: entry.addedBy,
      });
      setDomains((prev) => {
        const next = prev.filter((d) => d.domain !== entry.domain);
        return [entry, ...next];
      });
      setNewDomainInput('');
      setNewDomainLabel('');
      setSyncNotice(`Authorized ${entry.domain} for ${SYNCED_ADMIN_EMAILS.join(' & ')}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save domain.');
    } finally {
      setSavingDomain(false);
    }
  };

  const handleToggleDomainStatus = async (entry: ServerDomainEntry) => {
    const nextStatus: 'authorized' | 'revoked' =
      entry.status === 'authorized' ? 'revoked' : 'authorized';
    await saveAuthorizedDomain(ownerId, {
      domain: entry.domain,
      origin: entry.origin,
      label: entry.label,
      category: entry.category,
      status: nextStatus,
      addedBy: adminEmail || entry.addedBy,
    });
    const updated = { ...entry, status: nextStatus };
    setDomains((prev) => prev.map((d) => (d.domain === entry.domain ? updated : d)));
    await fetch('/api/security/domains/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domains: [updated] }),
    }).catch(() => undefined);
  };

  const handleAuthorizeAllDomains = async () => {
    setSavingDomain(true);
    try {
      const updated = domains.map((d) => ({
        ...d,
        status: 'authorized' as const,
        addedBy: SYNCED_ADMIN_EMAILS.join(' & '),
      }));
      await fetch('/api/security/domains/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domains: updated }),
      });
      await Promise.all(
        updated.map((d) =>
          saveAuthorizedDomain(ownerId, {
            domain: d.domain,
            origin: d.origin,
            label: d.label,
            category: d.category,
            status: 'authorized',
            addedBy: d.addedBy,
          })
        )
      );
      setDomains(updated);
      setSyncNotice(
        `All ${updated.length} domains authorized & synced for ${SYNCED_ADMIN_EMAILS.join(' & ')}.`
      );
    } finally {
      setSavingDomain(false);
    }
  };

  const handleDeleteDomain = async (entry: ServerDomainEntry) => {
    await deleteAuthorizedDomain(entry.domain);
    await fetch(`/api/security/domains/${encodeURIComponent(entry.domain)}`, {
      method: 'DELETE',
    }).catch(() => undefined);
    setDomains((prev) => prev.filter((d) => d.domain !== entry.domain));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
      <div className="bg-white border border-slate-200 rounded-xl max-w-5xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            {modalTab === 'keys' ? (
              <KeyRound className="w-5 h-5 text-slate-800" />
            ) : (
              <Globe className="w-5 h-5 text-emerald-700" />
            )}
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                API Keys &amp; Authorized Domains (Dual-Admin Synced)
              </h2>
              <p className="text-xs text-slate-500">
                Synced across {SYNCED_ADMIN_EMAILS.join(' & ')} · SHA-256 digests &amp; CORS origins saved in Firestore.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
              <button
                type="button"
                onClick={() => setModalTab('keys')}
                className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                  modalTab === 'keys'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                API Keys ({combinedTargets.length})
              </button>
              <button
                type="button"
                onClick={() => setModalTab('domains')}
                className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                  modalTab === 'domains'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Authorized Domains ({domains.filter((d) => d.status === 'authorized').length})
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                void loadKeys();
                void loadDomains();
              }}
              disabled={loading || loadingDomains}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading || loadingDomains ? 'animate-spin' : ''}`}
              />
              <span>Sync Now</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
              aria-label="Close API key & domain security modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {syncNotice && (
          <div className="px-6 py-2 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between gap-2 text-xs text-emerald-900">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{syncNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setSyncNotice(null)}
              className="text-emerald-700 hover:text-emerald-950 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {modalTab === 'keys' ? (
          <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
            {/* Integration Selector List */}
            <aside className="w-full md:w-72 border-b md:border-b-0 md:border-r border-slate-200 bg-slate-50 overflow-y-auto p-3 space-y-1.5 shrink-0 max-h-56 md:max-h-none">
              <div className="px-2 py-1 flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Integrations ({combinedTargets.length})
                </span>
                <button
                  type="button"
                  disabled={savingAllKeys}
                  onClick={() => void handleSaveAllKeysToFirestore()}
                  className="text-[10px] font-semibold text-indigo-700 hover:text-indigo-900 cursor-pointer disabled:opacity-50"
                >
                  {savingAllKeys ? 'Saving...' : 'Save All Keys'}
                </button>
              </div>
              {combinedTargets.map((item) => {
                const isSelected = activeSelection?.targetId === item.targetId;
                return (
                  <button
                    key={item.targetId}
                    type="button"
                    onClick={() => {
                      setSelectedTargetId(item.targetId);
                      setVerifyResult(null);
                    }}
                    className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-white border-slate-300 shadow-xs'
                        : 'bg-transparent border-transparent hover:bg-white/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 truncate">
                        {item.targetName}
                      </span>
                      {item.record?.graceActive && (
                        <span className="text-[10px] font-mono font-semibold text-amber-700 shrink-0">
                          DUAL
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 truncate">
                      {item.provider}
                      {item.record ? ` · ${item.record.activeFingerprint}` : ' · Unprovisioned'}
                    </p>
                  </button>
                );
              })}
            </aside>

            {/* Active Integration Key Lifecycle Panel */}
            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {error && (
                <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg px-3.5 py-2.5 font-mono">
                  {error}
                </div>
              )}

              {oneTimeReveal && (
                <div className="bg-emerald-50 border border-emerald-300 rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-emerald-950">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>
                        New Key Provisioned for {oneTimeReveal.targetName} (Shown Once)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOneTimeReveal(null)}
                      className="text-xs text-emerald-800 hover:text-emerald-950 cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                  <p className="text-xs text-emerald-900">
                    Copy this key to your external router client now. Only its SHA-256 fingerprint (
                    {oneTimeReveal.fingerprint}) and hash digest are synced across{' '}
                    {SYNCED_ADMIN_EMAILS.join(' & ')}.
                    {oneTimeReveal.graceExpiresAt
                      ? ` Previous key remains valid until ${new Date(
                          oneTimeReveal.graceExpiresAt
                        ).toLocaleString()}.`
                      : ''}
                  </p>
                  <div className="flex items-center gap-2 bg-white border border-emerald-200 rounded-lg px-3 py-2">
                    <code className="flex-1 font-mono text-xs text-slate-900 break-all select-all">
                      {oneTimeReveal.generatedKey}
                    </code>
                    <button
                      type="button"
                      onClick={() => onCopyKey(oneTimeReveal.generatedKey)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-slate-900 rounded hover:bg-slate-800 shrink-0 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Key</span>
                    </button>
                  </div>
                </div>
              )}

              {activeSelection && (
                <>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
                    <div className="min-w-0">
                      <p className="text-xs font-mono text-slate-500">
                        {activeSelection.provider}
                      </p>
                      <h3 className="font-display text-lg font-bold text-slate-900 truncate">
                        {activeSelection.targetName}
                      </h3>
                      {activeSelection.endpointUrl && (
                        <p className="font-mono text-xs text-slate-500 truncate mt-0.5">
                          {activeSelection.endpointUrl}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <select
                        value={graceHours}
                        onChange={(e) => setGraceHours(Number(e.target.value))}
                        className="px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 font-medium"
                        aria-label="Grace overlap window"
                      >
                        {GRACE_WINDOWS.map((w) => (
                          <option key={w.hours} value={w.hours}>
                            {w.label}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        disabled={rotatingId === activeSelection.targetId}
                        onClick={() => void handleRotate(activeSelection)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        <RotateCw
                          className={`w-3.5 h-3.5 ${
                            rotatingId === activeSelection.targetId ? 'animate-spin' : ''
                          }`}
                        />
                        <span>
                          {rotatingId === activeSelection.targetId
                            ? 'Rotating...'
                            : activeRecord
                            ? 'Rotate & Save Key'
                            : 'Provision & Save Key'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Key Slots Status Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-emerald-700" />
                          <span>Primary Active Key</span>
                        </span>
                        <span className="font-mono text-[11px] font-semibold text-emerald-700">
                          ACTIVE · SYNCED
                        </span>
                      </div>
                      {activeRecord ? (
                        <>
                          <p className="font-mono text-xs text-slate-900 bg-white border border-slate-200 rounded px-2.5 py-1.5">
                            {activeRecord.activeMask}
                          </p>
                          <div className="text-[11px] text-slate-500 font-mono space-y-0.5 tabular-nums">
                            <p>SHA-256 fp: {activeRecord.activeFingerprint}</p>
                            <p>
                              Provisioned:{' '}
                              {new Date(activeRecord.activeCreatedAt).toLocaleString()}
                            </p>
                            <p>Total rotations: {activeRecord.rotationCount}</p>
                          </div>
                        </>
                      ) : (
                        <p className="text-xs text-slate-500">
                          Click &ldquo;Provision &amp; Save Key&rdquo; to mint and sync an integration key across both admin accounts.
                        </p>
                      )}
                    </div>

                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                          <Clock className="w-4 h-4 text-amber-600" />
                          <span>Overlapping Grace Key</span>
                        </span>
                        <span
                          className={`font-mono text-[11px] font-semibold ${
                            activeRecord?.graceActive ? 'text-amber-700' : 'text-slate-400'
                          }`}
                        >
                          {activeRecord?.graceActive ? 'ACCEPTING' : 'NONE'}
                        </span>
                      </div>
                      {activeRecord?.graceActive && activeRecord.graceMask ? (
                        <>
                          <p className="font-mono text-xs text-slate-800 bg-white border border-slate-200 rounded px-2.5 py-1.5">
                            {activeRecord.graceMask}
                          </p>
                          <div className="text-[11px] text-slate-500 font-mono space-y-0.5 tabular-nums">
                            <p>SHA-256 fp: {activeRecord.graceFingerprint}</p>
                            <p>
                              Expires:{' '}
                              {activeRecord.graceExpiresAt
                                ? new Date(activeRecord.graceExpiresAt).toLocaleString()
                                : '—'}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={revokingId === activeSelection.targetId}
                            onClick={() => void handleRevokeGrace(activeSelection.targetId)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-red-700 bg-white border border-red-200 rounded hover:bg-red-50 cursor-pointer disabled:opacity-50"
                          >
                            <ShieldOff className="w-3 h-3" />
                            <span>
                              {revokingId === activeSelection.targetId
                                ? 'Revoking...'
                                : 'Revoke Grace Key Immediately'}
                            </span>
                          </button>
                        </>
                      ) : (
                        <p className="text-xs text-slate-500 leading-relaxed">
                          No overlapping grace key active. When you rotate the active key, the previous key automatically enters this dual-acceptance slot for the selected grace window.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Live Key Verification Tester */}
                  {activeRecord && (
                    <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                      <div>
                        <h4 className="text-xs font-semibold text-slate-900">
                          Verify Key Acceptance (Zero-Downtime Handshake Test)
                        </h4>
                        <p className="text-[11px] text-slate-500">
                          Paste either the active key or overlapping grace key to confirm live server validation.
                        </p>
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={verifyCandidate}
                          onChange={(e) => setVerifyCandidate(e.target.value)}
                          placeholder="baul_live_..."
                          className="flex-1 px-3 py-1.5 font-mono text-xs border border-slate-200 rounded-lg bg-slate-50"
                        />
                        <button
                          type="button"
                          disabled={verifying || !verifyCandidate.trim()}
                          onClick={() => void handleVerifyKey()}
                          className="px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          {verifying ? 'Verifying...' : 'Verify Against Server'}
                        </button>
                      </div>
                      {verifyResult && (
                        <p
                          className={`font-mono text-xs ${
                            verifyResult.valid ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {verifyResult.valid
                            ? `VALID (${verifyResult.matchedSlot.toUpperCase()} slot · fp ${verifyResult.fingerprint})`
                            : 'REJECTED — key does not match active or non-expired grace hash.'}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Audit History */}
                  {activeRecord && activeRecord.history.length > 0 && (
                    <div className="border border-slate-200 rounded-xl overflow-hidden">
                      <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 text-xs font-semibold text-slate-700">
                        Rotation Audit Log
                      </div>
                      <div className="divide-y divide-slate-100 text-xs">
                        {activeRecord.history.map((entry, idx) => (
                          <div
                            key={`${entry.timestamp}-${idx}`}
                            className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]"
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className={`font-semibold ${
                                  entry.action === 'rotated'
                                    ? 'text-emerald-700'
                                    : entry.action === 'grace_revoked'
                                    ? 'text-amber-700'
                                    : 'text-slate-700'
                                }`}
                              >
                                {entry.action.toUpperCase()}
                              </span>
                              <span className="text-slate-600">fp {entry.fingerprint}</span>
                              {entry.graceWindowHours && (
                                <span className="text-slate-500">
                                  ({entry.graceWindowHours}h grace)
                                </span>
                              )}
                            </div>
                            <span className="text-slate-500 tabular-nums">
                              {entry.actor} · {new Date(entry.timestamp).toLocaleString()}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-6 space-y-5">
            {error && (
              <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg px-3.5 py-2.5 font-mono">
                {error}
              </div>
            )}

            {/* Dual-Admin Domain Authorization Bar */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-700" />
                  <h3 className="text-sm font-bold text-slate-900">
                    Synchronized Primary Admin Access &amp; Origin Allowlist
                  </h3>
                </div>
                <p className="text-xs text-slate-600">
                  Authorized for{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    {SYNCED_ADMIN_EMAILS[0]}
                  </span>{' '}
                  &amp;{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    {SYNCED_ADMIN_EMAILS[1]}
                  </span>
                  . Persists CORS, router callbacks, and AI Studio preview origins across sessions.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    onCopyKey(domains.map((d) => d.domain).join('\n'))
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Domain List</span>
                </button>
                <button
                  type="button"
                  disabled={savingDomain}
                  onClick={() => void handleAuthorizeAllDomains()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>
                    {savingDomain ? 'Authorizing...' : 'Authorize All Domains for Both Admins'}
                  </span>
                </button>
              </div>
            </div>

            {/* Add Custom Domain Form */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="text-xs font-semibold text-slate-900">
                Add &amp; Authorize New Domain / Origin
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <input
                  type="text"
                  value={newDomainInput}
                  onChange={(e) => setNewDomainInput(e.target.value)}
                  placeholder="https://custom-router.example.com"
                  className="sm:col-span-5 px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-slate-50"
                />
                <input
                  type="text"
                  value={newDomainLabel}
                  onChange={(e) => setNewDomainLabel(e.target.value)}
                  placeholder="Label (e.g. Custom Partner Router)"
                  className="sm:col-span-3 px-3 py-2 text-xs border border-slate-200 rounded-lg bg-slate-50"
                />
                <select
                  value={newDomainCategory}
                  onChange={(e) =>
                    setNewDomainCategory(e.target.value as AuthorizedDomainCategory)
                  }
                  className="sm:col-span-2 px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="custom">Custom</option>
                  <option value="router_partner">Partner Router</option>
                  <option value="app_runtime">App Runtime</option>
                  <option value="oauth_origin">OAuth Origin</option>
                </select>
                <button
                  type="button"
                  disabled={savingDomain || !newDomainInput.trim()}
                  onClick={() => void handleAddAuthorizedDomain()}
                  className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Authorize</span>
                </button>
              </div>
            </div>

            {/* Domain Table */}
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between text-xs font-semibold text-slate-700">
                <span>Authorized Domains Registry ({domains.length})</span>
                <span className="font-mono text-[11px] text-slate-500">
                  Firebase Auth Console &rarr; Authentication &rarr; Settings &rarr; Authorized domains
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {domains.map((entry) => (
                  <div
                    key={entry.domain}
                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:bg-slate-50"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-slate-900 break-all">
                          {entry.domain}
                        </span>
                        <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                          {entry.category.replace('_', ' ')}
                        </span>
                        <span
                          className={`text-[10px] font-mono font-semibold uppercase ${
                            entry.status === 'authorized'
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {entry.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 truncate">
                        {entry.label} · Added by {entry.addedBy}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onCopyKey(entry.domain)}
                        className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 cursor-pointer"
                      >
                        Copy
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleDomainStatus(entry)}
                        className={`px-2.5 py-1 text-[11px] font-semibold border rounded cursor-pointer ${
                          entry.status === 'authorized'
                            ? 'text-amber-700 bg-white border-amber-200 hover:bg-amber-50'
                            : 'text-emerald-700 bg-white border-emerald-200 hover:bg-emerald-50'
                        }`}
                      >
                        {entry.status === 'authorized' ? 'Revoke' : 'Authorize'}
                      </button>
                      {entry.category === 'custom' && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteDomain(entry)}
                          className="p-1 text-red-600 hover:text-red-800 cursor-pointer"
                          title="Delete custom domain"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
