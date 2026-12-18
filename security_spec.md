# Security Specification & Threat Model

## 1. Data Invariants

1. **User Isolation & Anti-Escalation**: `/users/{userId}` can only be read, created, or updated by `request.auth.uid == userId` with a verified email token (or read/updated by the verified primary administrator). Non-admin users cannot escalate `role` beyond `'regular_user'` on create or alter `role` on update. Listing `/users` is strictly denied.
2. **Admin-Controlled Team Invites**: `/teamInvites/{inviteId}` holds workspace role assignments keyed by normalized email metadata. Only the verified synced primary administrators (`imon247bd@gmail.com` and `muhaminuli@gmail.com`) can list all team invites, create, update, or delete invites. Verified users may read/query only invites matching their own verified email.
3. **Data Source Ownership & Synced Admin Access**: Every `/dataSources/{sourceId}` document belongs to its creator `ownerId` (or is managed by a verified synced admin). Reads, list queries, updates, and deletes are restricted to the verified owner or synced admins.
4. **Webhook Ownership & Schema Validation**: Every `/webhooks/{webhookId}` document belongs to its creator `ownerId` (or synced admins), enforces valid HTTP(S) URL strings and allowlisted event names, and locks immutable `id`, `ownerId`, and `createdAt` fields.
5. **Survey Ownership, Branding & Publishing Boundary**:
   - Draft and archived `/surveys/{surveyId}` documents can only be read by `ownerId == request.auth.uid` or verified synced admins.
   - Published surveys (`status == 'published'`) allow unauthenticated `get` by ID so shareable links (`?survey=<id>`) work for respondents, while `list` remains restricted to `resource.data.ownerId == request.auth.uid` or verified synced admins.
   - Verified branding fields (`themeAccentColor`, `themeFont`, `logoUrl`) are validated against strict allowlists and length bounds.
6. **Master Gate on Responses**: Every `/surveys/{surveyId}/responses/{responseId}` document must reference an existing parent survey (`/surveys/{surveyId}`) via `exists()` and `get()`.
   - Public `create` is permitted only when the parent survey has `status == 'published'` (or when the authenticated owner or synced admin is seeding/testing), and `surveyOwnerId` matches the parent survey's `ownerId`.
   - Core answer payloads are immutable; only triage labels (`priority`, `department`, `tags`, `updatedAt`) may be updated by the parent survey owner or synced admins. Only the parent survey owner or synced admins may `get`, `list`, or `delete` responses.
7. **Temporal Integrity & Path Hardening**: All document IDs must match `^[a-zA-Z0-9_\-]+$` (1–128 chars). All timestamps (`createdAt`, `updatedAt`, `submittedAt`) must equal `request.time`.
8. **Synced Key Metadata & Authorized Domains**: `/routerKeys/{keyId}` stores only SHA-256 key digests, masked previews, fingerprints, and grace rotation metadata (never plaintext secrets or private service account keys), synchronized solely across verified owners and primary admins (`imon247bd@gmail.com` & `muhaminuli@gmail.com`). `/authorizedDomains/{domainId}` maintains validated HTTP(S) origins synchronized across the same admin accounts.
9. **Server-Side SSRF Defense**: Outbound HTTP probes and webhook dispatches block non-HTTP(S) schemes, localhost/loopback hosts, link-local metadata endpoints (`169.254.0.0/16`), and private IPv4/IPv6 ranges.
10. **Non-Secret Cloud Hosting Registry**: `/hostingConnections/{connectionId}` stores only provider IDs, non-secret project/app names, public site URLs, status, and audit timestamps (API tokens, keys, FTP passwords, and secret deploy hook URLs are never written to Firestore or client storage).
11. **Zero-Trust Access Gate & Approval Workflow**: `/accessRequests/{requestId}` allows verified users to submit and view only their own pending/resubmitted access request (`uid == request.auth.uid && email == request.auth.token.email`). Only verified Synced Primary Admins (`imon247bd@gmail.com`, `muhaminuli@gmail.com`) may approve, reject, list all requests, or manage `/teamInvites/{inviteId}`. Non-admin users cannot self-assign invites or escalate status/assignedRole.
12. **Immutable Security & Login Audit Trail**: `/securityAuditLogs/{logId}` accepts `create` only from verified users where `actorUid == request.auth.uid` and `timestamp == request.time`, forbids all `update` mutations, and restricts `get`, `list`, and `delete` strictly to Synced Primary Admins.
13. **Granular Router Scope & Temporary Expiry Enforcement**: `/teamInvites/{inviteId}` optionally carries `routerAccessMode` (`'all'` or `'restricted'`), bounded `allowedRouterIds` (`size <= 45`), and `accessExpiresAt` (ISO timestamp string). Only Synced Primary Admins may configure or update router allowances or expiry dates on invites or approved access requests.

## 2. Adversarial Payloads (The Dirty Dozen)

1. **Identity Spoofing on Survey Create**: `{ ownerId: "other-user-uid", ... }` -> Rejected (`incoming().ownerId == request.auth.uid`).
2. **Self Role Escalation on Profile Update**: `{ role: "admin", updatedAt: serverTimestamp }` by non-admin -> Rejected (`incoming().role == existing().role || isAdmin()`).
3. **Shadow Field Injection on Survey Update**: `{ title: "Valid", isAdmin: true, updatedAt: serverTimestamp }` -> Rejected (`affectedKeys().hasOnly([...])` & `keys().hasOnly([...])`).
4. **Non-Admin Team Invite Forgery**: `create` on `/teamInvites/inv_1` by non-admin email -> Rejected (`isAdmin()`).
5. **Webhook URL / Schema Poisoning**: `{ url: "javascript:alert(1)", extraField: true }` -> Rejected (`isValidWebhook()`).
6. **Oversized ID Poisoning**: Document ID of 500 characters or containing `/` / `$` -> Rejected (`isValidId()`).
7. **Unverified Email Token Write**: Write with `request.auth.token.email_verified == false` -> Rejected (`isVerifiedUser()`).
8. **Cross-Tenant List Scraping**: `list` query on `/surveys`, `/dataSources`, or `/webhooks` without matching `ownerId == request.auth.uid` -> Rejected (`resource.data.ownerId == request.auth.uid`).
9. **Draft Survey Leakage**: Unauthenticated `get` on `/surveys/{draftId}` where `status == 'draft'` -> Rejected (`existing().status == 'published'`).
10. **Orphan Response Creation**: `create` on `/surveys/nonexistent/responses/r1` -> Rejected (`exists(...)` check on parent survey).
11. **Response Tampering / Mutation**: `update` on `/surveys/{id}/responses/{respId}` -> Rejected (except allowed owner triage labels).
12. **SSRF Internal Network Probe / Webhook**: Server probe to `http://169.254.169.254/latest/meta-data` or `http://127.0.0.1:3000` -> Rejected (`assertSafeExternalUrl()` returns HTTP 400).
13. **Self-Approval on Access Request**: Non-admin creating or updating `/accessRequests/{id}` with `status: 'approved'` or `assignedRole: 'team_admin'` -> Rejected (`isAdmin()` required for review fields).
14. **Security Audit Log Tampering**: Any `update` on `/securityAuditLogs/{logId}` or `list`/`get` by non-admin -> Rejected (`allow update: if false`, `isAdmin()` on reads).
15. **Invalid Hex Color Injection on Survey**: `{ themeAccentColor: "url(javascript:1)" }` -> Rejected (`themeAccentColor.matches('^#[0-9a-fA-F]{6}$')`).
16. **Router Scope Tampering on Invite / Request**: Non-admin attempting to inject `allowedRouterIds` or `routerAccessMode` onto `/accessRequests/{id}` or `/teamInvites/{id}` -> Rejected (`isAdmin()` + strict field allowlists).

