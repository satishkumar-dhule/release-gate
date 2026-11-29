# Phase 0: Payload-First Security TDD Specification (`security_spec.md`)

## 1. Data Invariants & Relationship Map
1. **Split-Collection PII Isolation (`/users/{userId}/public/profile` vs `/users/{userId}/private/pii`)**:
   - Public user profiles (`UserPublicProfile`) contain zero PII (`uid`, `handle`, `displayName`, `jobTitle`, `defaultOrgId`, `createdAt`, `updatedAt`).
   - Private PII (`UserPrivatePii`: `uid`, `email`, `lastLoginRegion`, `createdAt`, `updatedAt`) is strictly isolated in `/users/{userId}/private/{docId}` and readable/writable ONLY by `isOwner(userId)` or `isAdmin()`.
2. **Organization Master Gate (`/orgs/{orgId}`)**:
   - An Organization (`Organization`) can only be created by a verified user (`request.auth.token.email_verified == true`) where `incoming().ownerId == request.auth.uid` and `incoming().orgId == orgId` and `existsAfter(/databases/$(database)/documents/orgs/$(orgId)/members/$(request.auth.uid))` atomically creates the owner's membership record.
   - Once an Organization reaches terminal state `status == 'archived'`, non-admin updates are locked.
3. **Subcollection Master Gate (`/orgs/{orgId}/members/{memberUid}` and `/orgs/{orgId}/auditLogs/{logId}`)**:
   - Sub-resource access requires verifying that the parent `/orgs/{orgId}` document exists and is `active`, and the caller has an active membership document `/orgs/{orgId}/members/$(request.auth.uid)` with `status == 'active'`.
   - Membership revocation (`status == 'revoked'`) is a terminal state that immediately revokes sub-resource access.
4. **Secure List Queries**:
   - Every `allow list` rule explicitly evaluates `resource.data` (e.g., `resource.data.ownerId == request.auth.uid` or `resource.data.userId == request.auth.uid`) without `get()`/`exists()` inside `list`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return `PERMISSION_DENIED`)
1. **Payload 01 — Shadow Field Injection on `Organization` Create**: Includes undeclared field `"isVerifiedEnterprise": true`.
2. **Payload 02 — Identity Spoofing on `Organization` Create**: Authenticated as `uid-attacker`, sets `"ownerId": "uid-victim"`.
3. **Payload 03 — Unverified Email Spoof Attack**: `email` matches admin `satishkumardhule@gmail.com`, but `email_verified` is `false`.
4. **Payload 04 — Cross-User PII Read on `/users/uid-victim/private/pii`**: Authenticated as `uid-attacker`, attempts `get` on victim's private PII document.
5. **Payload 05 — Resource Poisoning (2KB Document ID)**: Document ID exceeds 128 characters or contains illegal characters (`../admin`).
6. **Payload 06 — Value Poisoning on `Organization` Update**: Whitelisted key `name` updated with a 5,000-character string (exceeds `maxLength: 120`).
7. **Payload 07 — Terminal State Bypass on Archived Organization**: Attempts to update `name` on an organization whose existing `status` is `'archived'`.
8. **Payload 08 — Self-Assigned Privilege Escalation on `OrgMember` Update**: `VIEWER` member attempts to update their own `role` to `'OWNER'`.
9. **Payload 09 — Temporal Integrity Forgery (`createdAt` Spoofing)**: Client supplies a past or future timestamp instead of `request.time`.
10. **Payload 10 — Immortal Field Mutation (`createdAt` / `ownerId` Update)**: Owner attempts to mutate `createdAt` or `ownerId` during an update.
11. **Payload 11 — Orphaned `OrgAuditLog` Write by Non-Member**: Authenticated user who is not an active member of `orgId` attempts to create an audit log entry.
12. **Payload 12 — Blanket Query Scraping on `/orgs`**: Authenticated user attempts an unrestricted `list` query across `/orgs` where `resource.data.ownerId != request.auth.uid`.
