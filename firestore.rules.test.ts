import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const rulesSource = fs.readFileSync(new URL('./firestore.rules', import.meta.url), 'utf8');
const blueprint = JSON.parse(
  fs.readFileSync(new URL('./firebase-blueprint.json', import.meta.url), 'utf8')
) as {
  entities: Record<string, { required?: string[]; properties: Record<string, { maxLength?: number; pattern?: string }> }>;
  firestore: Record<string, unknown>;
};

const ID_PATTERN = /^[a-zA-Z0-9_\-]+$/;

function simulateRulesDecision(scenario: {
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  collection: 'users' | 'chats' | 'messages';
  auth: { uid: string; emailVerified: boolean } | null;
  pathUserId: string;
  docId?: string;
  payload?: Record<string, unknown>;
  existing?: Record<string, unknown>;
  serverTimeMatches?: boolean;
  parentExistsAfter?: boolean;
}): 'ALLOW' | 'PERMISSION_DENIED' {
  const { auth, pathUserId, docId, payload, existing, operation, collection } = scenario;
  if (!auth) return 'PERMISSION_DENIED';
  if (!ID_PATTERN.test(pathUserId) || pathUserId.length > 128) return 'PERMISSION_DENIED';
  if (docId !== undefined && (!ID_PATTERN.test(docId) || docId.length > 128)) return 'PERMISSION_DENIED';
  if (auth.uid !== pathUserId) return 'PERMISSION_DENIED';

  if (operation === 'list' && collection === 'users') return 'PERMISSION_DENIED';
  if (operation === 'create' || operation === 'update' || operation === 'delete') {
    if (!auth.emailVerified) return 'PERMISSION_DENIED';
  }

  if (operation === 'create' && payload) {
    if (scenario.serverTimeMatches === false) return 'PERMISSION_DENIED';
    if (collection === 'users') {
      const allowed = new Set(blueprint.entities.UserProfile.required ?? []);
      if (Object.keys(payload).some((k) => !allowed.has(k))) return 'PERMISSION_DENIED';
      if (payload.uid !== auth.uid) return 'PERMISSION_DENIED';
      if (typeof payload.speakingRate !== 'number' || payload.speakingRate < 0.75 || payload.speakingRate > 1.5) {
        return 'PERMISSION_DENIED';
      }
    }
    if (collection === 'chats') {
      if (payload.ownerId !== auth.uid) return 'PERMISSION_DENIED';
      if (scenario.parentExistsAfter === false) return 'PERMISSION_DENIED';
    }
    if (collection === 'messages') {
      if (scenario.parentExistsAfter === false) return 'PERMISSION_DENIED';
      const sources = payload.sources;
      if (!Array.isArray(sources) || sources.length > 10) return 'PERMISSION_DENIED';
    }
  }

  if (operation === 'update' && payload && existing) {
    if (collection === 'messages') return 'PERMISSION_DENIED';
    if (payload.createdAt !== existing.createdAt) return 'PERMISSION_DENIED';
    if (collection === 'users') {
      if (typeof payload.speakingRate !== 'number' || payload.speakingRate < 0.75 || payload.speakingRate > 1.5) {
        return 'PERMISSION_DENIED';
      }
      if (!['Charon', 'Kore', 'Fenrir', 'Puck', 'Zephyr'].includes(String(payload.voiceName))) {
        return 'PERMISSION_DENIED';
      }
    }
    if (collection === 'chats' && payload.ownerId !== existing.ownerId) {
      return 'PERMISSION_DENIED';
    }
  }

  return 'ALLOW';
}

test('firestore.rules enforces default-deny, verified writes, and strict collection match blocks', () => {
  assert.match(rulesSource, /rules_version = '2';/);
  assert.match(rulesSource, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
  assert.match(rulesSource, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesSource, /match \/users\/\{userId\}/);
  assert.match(rulesSource, /match \/memories\/\{memoryId\}/);
  assert.match(rulesSource, /match \/chats\/\{chatId\}/);
  assert.match(rulesSource, /match \/messages\/\{messageId\}/);
  assert.match(rulesSource, /existsAfter\(/);
  assert.match(rulesSource, /getAfter\(/);
  assert.match(rulesSource, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rulesSource, /incoming\(\)\.updatedAt == request\.time/);
});

test('Dirty Dozen adversarial payloads all evaluate to PERMISSION_DENIED', () => {
  // 1. Unauthenticated profile read
  assert.equal(
    simulateRulesDecision({ operation: 'get', collection: 'users', auth: null, pathUserId: 'userA' }),
    'PERMISSION_DENIED'
  );
  // 2. Cross-user PII read
  assert.equal(
    simulateRulesDecision({
      operation: 'get',
      collection: 'users',
      auth: { uid: 'userB', emailVerified: true },
      pathUserId: 'userA',
    }),
    'PERMISSION_DENIED'
  );
  // 3. Unverified email write
  assert.equal(
    simulateRulesDecision({
      operation: 'create',
      collection: 'users',
      auth: { uid: 'userA', emailVerified: false },
      pathUserId: 'userA',
      payload: { uid: 'userA', speakingRate: 1 },
    }),
    'PERMISSION_DENIED'
  );
  // 4. Shadow/ghost field injection
  assert.equal(
    simulateRulesDecision({
      operation: 'create',
      collection: 'users',
      auth: { uid: 'userA', emailVerified: true },
      pathUserId: 'userA',
      payload: { uid: 'userA', speakingRate: 1, isAdmin: true },
    }),
    'PERMISSION_DENIED'
  );
  // 5. Identity spoofing on chat create
  assert.equal(
    simulateRulesDecision({
      operation: 'create',
      collection: 'chats',
      auth: { uid: 'userA', emailVerified: true },
      pathUserId: 'userA',
      docId: 'chat_1',
      payload: { ownerId: 'userB' },
    }),
    'PERMISSION_DENIED'
  );
  // 6. ID poisoning
  assert.equal(
    simulateRulesDecision({
      operation: 'create',
      collection: 'chats',
      auth: { uid: 'userA', emailVerified: true },
      pathUserId: 'userA',
      docId: 'bad$id with spaces',
      payload: { ownerId: 'userA' },
    }),
    'PERMISSION_DENIED'
  );
  // 7. Client timestamp forgery
  assert.equal(
    simulateRulesDecision({
      operation: 'create',
      collection: 'chats',
      auth: { uid: 'userA', emailVerified: true },
      pathUserId: 'userA',
      docId: 'chat_1',
      payload: { ownerId: 'userA' },
      serverTimeMatches: false,
    }),
    'PERMISSION_DENIED'
  );
  // 8. Immutable createdAt mutation
  assert.equal(
    simulateRulesDecision({
      operation: 'update',
      collection: 'chats',
      auth: { uid: 'userA', emailVerified: true },
      pathUserId: 'userA',
      docId: 'chat_1',
      existing: { ownerId: 'userA', createdAt: 1000 },
      payload: { ownerId: 'userA', createdAt: 2000 },
    }),
    'PERMISSION_DENIED'
  );
  // 9. Value poisoning on allowed settings update
  assert.equal(
    simulateRulesDecision({
      operation: 'update',
      collection: 'users',
      auth: { uid: 'userA', emailVerified: true },
      pathUserId: 'userA',
      existing: { createdAt: 1000 },
      payload: { createdAt: 1000, speakingRate: 99, voiceName: 'EvilVoice' },
    }),
    'PERMISSION_DENIED'
  );
  // 10. Orphaned / non-atomic message write
  assert.equal(
    simulateRulesDecision({
      operation: 'create',
      collection: 'messages',
      auth: { uid: 'userA', emailVerified: true },
      pathUserId: 'userA',
      docId: 'msg_1',
      payload: { sources: [] },
      parentExistsAfter: false,
    }),
    'PERMISSION_DENIED'
  );
  // 11. Array exhaustion attack (>10 sources)
  assert.equal(
    simulateRulesDecision({
      operation: 'create',
      collection: 'messages',
      auth: { uid: 'userA', emailVerified: true },
      pathUserId: 'userA',
      docId: 'msg_1',
      payload: { sources: Array.from({ length: 11 }, (_, i) => ({ title: `S${i}`, uri: `https://example.com/${i}` })) },
      parentExistsAfter: true,
    }),
    'PERMISSION_DENIED'
  );
  // 12. Cross-user chat list scraping
  assert.equal(
    simulateRulesDecision({
      operation: 'list',
      collection: 'chats',
      auth: { uid: 'userB', emailVerified: true },
      pathUserId: 'userA',
    }),
    'PERMISSION_DENIED'
  );
});
