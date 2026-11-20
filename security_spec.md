# Security Specification — TakmirLog Firestore Rules

## 1. Architecture & Trust Boundary
- TakmirLog authenticates devices via a backend-verified Ketua Takmir PIN (`TAKM1R`) and HMAC-signed session tokens (`/api/auth/verify`), rather than client-side Firebase Auth logins.
- All Firestore reads and writes execute exclusively on the trusted backend (Express / Vercel Serverless Functions via `firebase-admin`).
- Therefore, direct client SDK access to Firestore must be **completely denied (`false`)** across all collections and documents, giving attackers zero direct Firestore attack surface even if `firebaseConfig` identifiers are known.

## 2. Data Invariants
1. `workspaces/{workspaceId}` must never be readable or writable from unauthenticated/client SDK requests.
2. `workspaces/{workspaceId}/weeks/{weekId}` must never be readable, listable, or writable from client SDK requests.
3. Path IDs (`workspaceId`, `weekId`) are constrained by `isValidId` (`^[a-zA-Z0-9_-]+$`, max length 128).
4. Unknown/shadow collections matched by `/{document=**}` are denied by default.

## 3. Dirty Dozen Attack Vectors (All Must Yield PERMISSION_DENIED)
1. Anonymous client `getDoc` on `/workspaces/default`.
2. Anonymous client `list` (`getDocs`) on `/workspaces`.
3. Anonymous client `setDoc` creating `/workspaces/default` with forged `takmirList`.
4. Anonymous client `updateDoc` mutating `/workspaces/default.masterSchedule`.
5. Anonymous client `deleteDoc` on `/workspaces/default`.
6. Signed-in arbitrary Firebase user `getDoc` on `/workspaces/default/weeks/2026-11-20`.
7. Signed-in arbitrary user `list` query on `/workspaces/default/weeks`.
8. Signed-in arbitrary user `setDoc` with oversized 1MB `label` string (resource poisoning).
9. Signed-in arbitrary user `updateDoc` injecting shadow field `isAdmin: true` (shadow update).
10. Signed-in arbitrary user `setDoc` with poisoned path ID `../../etc/passwd`.
11. Signed-in arbitrary user `deleteDoc` on `/workspaces/default/weeks/2026-11-13`.
12. Any client write or read to an undeclared collection `/shadow_admins/attacker`.
