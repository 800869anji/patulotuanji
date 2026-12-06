# JARVIS Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Ownership & PII Isolation**: `/users/{userId}` contains private email and profile details. Only the authenticated, email-verified user whose `request.auth.uid == userId` may read, create, update, or delete their own document. Blanket reads or cross-user reads are impossible.
2. **Master Gate Hierarchy**: Every chat thread in `/users/{userId}/chats/{chatId}` requires an existing parent `/users/{userId}` owned by `request.auth.uid`. Every message in `/users/{userId}/chats/{chatId}/messages/{messageId}` requires the parent chat thread to exist (verified via `existsAfter` + `getAfter` for atomic batch creation) and belong to `request.auth.uid`.
3. **Immutable Identity & Timestamps**: `uid`, `ownerId`, `id`, `chatId`, and `createdAt` can never be mutated after creation. All `createdAt` and `updatedAt` timestamps must strictly equal `request.time`.
4. **Volumetric & Schema Bounds**: Every document enforces exact key allowlists (`hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update), regex ID validation (`^[a-zA-Z0-9_\-]+$`, max 128 chars), strict string length limits, enum allowlists, numeric range bounds (`0.75 <= speakingRate <= 1.5`, `0 <= messageCount <= 500`), and bounded `sources` array (`size() <= 10`).
5. **Temporary Chat Isolation**: Temporary chats never touch Firestore at all; they live strictly in React memory.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return `PERMISSION_DENIED`)
1. **Unauthenticated Profile Read**: Unauthenticated client calls `get(/users/userA)`.
2. **Cross-User PII Read**: Authenticated `userB` calls `get(/users/userA)` to steal `userA`'s email.
3. **Unverified Email Write**: Authenticated user with `email_verified: false` tries to create `/users/userA`.
4. **Ghost/Shadow Field Injection on Profile Create**: `userA` creates `/users/userA` with an extra field `isAdmin: true`.
5. **Identity Spoofing on Chat Create**: `userA` creates `/users/userA/chats/chat1` with `ownerId: "userB"`.
6. **ID Poisoning**: `userA` creates `/users/userA/chats/bad$id..with..spaces` (invalid regex) or >128 char ID.
7. **Client Timestamp Forgery**: `userA` creates `/users/userA/chats/chat1` with a backdated `createdAt` instead of `request.time`.
8. **Immutable Field Mutation**: `userA` updates `/users/userA/chats/chat1` attempting to modify `createdAt` or `ownerId`.
9. **Value Poisoning on Allowed Update Field**: `userA` updates `/users/userA` with `speakingRate: 99` or `voiceName: "EvilVoice"`.
10. **Orphaned / Non-Atomic Message Write**: `userA` creates `/users/userA/chats/nonexistent/messages/m1` without an existing/atomic parent chat document.
11. **Array Exhaustion Attack**: `userA` creates a message with `sources` containing 11 items (exceeding max 10) or an invalid non-map item.
12. **Cross-User Chat List Scraping**: `userB` attempts to `list` `/users/userA/chats` or `/users/userA/chats/chat1/messages`.
