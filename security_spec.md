# Security Specification — IDLEB GAME

## 1. Data Invariants
1. **Default Deny**: No Firestore document is readable or writable unless explicitly permitted by its collection rule.
2. **Release Integrity**: A `Release` document can only be created, modified, or deleted by a verified Admin (`request.auth.token.email_verified == true` AND either bootstrapped owner email `idlebx9@gmail.com` or existing `/admins/{uid}` record).
3. **Draft Protection**: Unauthenticated visitors and non-admin users can only `get` or `list` releases where `resource.data.isPublished == true`. Drafts are strictly hidden.
4. **Download URL Hardening**: `downloadUrl` must strictly match `^https://` or `^/api/downloads/[a-zA-Z0-9._-]+\\.(apk|xapk|aab)$`, blocking `javascript:`, `data:`, and `vbscript:` injection schemes.
5. **Channel Link Hardening**: Social/contact URLs in `settings/public` must be empty strings or start with `https://` / `http://`.
6. **Privilege Escalation Prevention**: Non-owners can never create, edit, or delete `/admins/{uid}` records. Only the verified owner admin can manage additional admins.
7. **Immutable Audit Logs**: `/auditLogs/{logId}` is strictly append-only (`create` allowed for verified admins with `actorUid == request.auth.uid` and `createdAt == request.time`). `update` and `delete` are denied for everyone, including admins.
8. **Counter Isolation**: Public download tracking lives exclusively in `/stats/{releaseId}` so public visitors can never mutate `/releases/{releaseId}`. Public updates may only increment `count` by **exactly +1** (`incoming().count == existing().count + 1`).

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Anonymous Release Creation**: Unauthenticated client sends `POST /releases/r1` with valid Release fields.
2. **Non-Admin Release Hijack**: Signed-in non-admin user attempts `UPDATE /releases/r1` changing `downloadUrl` to malware site.
3. **Shadow / Ghost Field Injection**: Admin sends `CREATE /releases/r2` with an extra undeclared field `isVerifiedByGoogle: true`.
4. **XSS Download Link Poisoning**: Admin attempts `CREATE /releases/r3` with `downloadUrl: "javascript:alert(1)"`.
5. **Email Spoofing Attack**: Attacker sends token with `email: "idlebx9@gmail.com"` and `email_verified: false` attempting to write `settings/public`.
6. **ID Poisoning Attack**: Attacker attempts `GET /releases/<1500-char-string>`.
7. **Draft Release Leak**: Anonymous visitor runs `LIST /releases` without `where('isPublished', '==', true)`.
8. **Self-Admin Escalation**: Signed-in regular user sends `CREATE /admins/{theirUid}` with `role: "owner"`.
9. **Audit Log Erasure**: Even an admin sends `DELETE /auditLogs/log1` attempting to hide activity.
10. **Download Counter Tampering**: Anonymous visitor sends `UPDATE /stats/r1` with `count: 999999` (jumping more than +1) or `count: 0` (resetting).
11. **Timestamp Forgery**: Admin sends `CREATE /releases/r4` with a backdated client timestamp instead of `request.time`.
12. **Array Exhaustion (Denial of Wallet)**: Admin sends `CREATE /releases/r5` with a `changelog` array of 500 strings (exceeds `size() <= 30`).

## 3. Red Team Verification Checklist
- Identity spoofing blocked via `authorUid == request.auth.uid` on create and immutability on update.
- `isValidRelease`, `isValidSiteSettings`, `isValidDownloadStat`, `isValidAdminUser`, `isValidAuditLog` wrap every `create` and `update`.
- Every string has explicit `.size()` min/max bounds matching `firebase-blueprint.json`.
- Zero blanket `allow read: if isSignedIn();` rules.
- `request.resource` never referenced in `allow read` or `allow delete`.
- All `allow list` rules explicitly evaluate `resource.data` or `isAdmin()`.
