import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_SESSION,
  DEFAULT_SPEAKING_RATE,
  DEFAULT_WORKSPACE,
  SESSION_STORAGE_KEY,
  WORKSPACE_STORAGE_KEY,
  clampSpeakingRate,
  loadLocalWorkspace,
  loadPersistedSession,
  saveLocalWorkspace,
  savePersistedSession,
  upsertLocalThread,
  type StorageLike,
} from './storage';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test('clampSpeakingRate bounds out-of-range and invalid values safely', () => {
  assert.equal(clampSpeakingRate(undefined), DEFAULT_SPEAKING_RATE);
  assert.equal(clampSpeakingRate(Number.NaN), DEFAULT_SPEAKING_RATE);
  assert.equal(clampSpeakingRate(0.2), 0.75);
  assert.equal(clampSpeakingRate(2.4), 1.5);
  assert.equal(clampSpeakingRate(1.15000001), 1.15);
});

test('loadPersistedSession returns defaults when storage is empty or corrupted', () => {
  const storage = createMemoryStorage();
  assert.deepEqual(loadPersistedSession(storage), DEFAULT_SESSION);

  storage.setItem(SESSION_STORAGE_KEY, '{not-valid-json');
  assert.deepEqual(loadPersistedSession(storage), DEFAULT_SESSION);
});

test('savePersistedSession and loadPersistedSession round-trip valid conversation state', () => {
  const storage = createMemoryStorage();
  savePersistedSession(storage, {
    messages: [
      { id: 'u1', role: 'user', content: 'Plan my SQL study week', createdAt: 1000 },
      { id: 'a1', role: 'assistant', content: 'Day 1: SELECT & WHERE', createdAt: 1001 },
      { id: 'a2', role: 'assistant', content: '   ', createdAt: 1002 },
    ],
    depth: 'detailed',
    voiceName: 'Fenrir',
    autoSpeak: true,
    architectMode: true,
    memoryEnabled: false,
    speakingRate: 1.25,
  });

  const restored = loadPersistedSession(storage);
  assert.equal(restored.messages.length, 2);
  assert.equal(restored.depth, 'detailed');
  assert.equal(restored.voiceName, 'Fenrir');
  assert.equal(restored.autoSpeak, true);
  assert.equal(restored.architectMode, true);
  assert.equal(restored.memoryEnabled, false);
  assert.equal(restored.speakingRate, 1.25);
});

test('loadLocalWorkspace migrates legacy v1 session into Recent Chats automatically', () => {
  const storage = createMemoryStorage();
  savePersistedSession(storage, {
    messages: [
      { id: 'u1', role: 'user', content: 'Learn PostgreSQL indexing', createdAt: 5000 },
      { id: 'a1', role: 'assistant', content: 'Start with B-Tree indexes.', createdAt: 5005 },
    ],
    depth: 'quick',
    voiceName: 'Kore',
    autoSpeak: false,
    architectMode: false,
    memoryEnabled: true,
    speakingRate: 1.1,
  });

  const workspace = loadLocalWorkspace(storage);
  assert.equal(workspace.threads.length, 1);
  assert.equal(workspace.activeThreadId, workspace.threads[0].id);
  assert.equal(workspace.threads[0].title, 'Learn PostgreSQL indexing');
  assert.equal(workspace.memories.length, 0);
  assert.equal(workspace.settings.depth, 'quick');
  assert.equal(workspace.settings.voiceName, 'Kore');
  assert.equal(workspace.settings.memoryEnabled, true);
  assert.equal(workspace.settings.speakingRate, 1.1);
});

test('saveLocalWorkspace and upsertLocalThread persist threads, memories, and settings', () => {
  const storage = createMemoryStorage();
  let threads = upsertLocalThread(
    [],
    'chat-older',
    [
      { id: 'u1', role: 'user', content: 'First topic', createdAt: 100 },
      { id: 'a1', role: 'assistant', content: 'First reply', createdAt: 101 },
    ],
    1000
  );
  threads = upsertLocalThread(
    threads,
    'chat-newer',
    [
      { id: 'u2', role: 'user', content: 'Second topic', createdAt: 200 },
      { id: 'a2', role: 'assistant', content: 'Second reply', createdAt: 201 },
    ],
    2000
  );

  saveLocalWorkspace(storage, {
    threads,
    activeThreadId: 'chat-newer',
    memories: [
      {
        id: 'mem-1',
        content: 'Prefers TypeScript and concise answers',
        category: 'preference',
        source: 'manual',
        createdAt: 1500,
        updatedAt: 1500,
      },
    ],
    settings: {
      depth: 'detailed',
      voiceName: 'Zephyr',
      autoSpeak: true,
      architectMode: true,
      memoryEnabled: true,
      speakingRate: 1.35,
    },
  });

  const loaded = loadLocalWorkspace(storage);
  assert.equal(loaded.threads.length, 2);
  assert.equal(loaded.threads[0].id, 'chat-newer');
  assert.equal(loaded.threads[1].id, 'chat-older');
  assert.equal(loaded.activeThreadId, 'chat-newer');
  assert.equal(loaded.memories.length, 1);
  assert.equal(loaded.memories[0].content, 'Prefers TypeScript and concise answers');
  assert.equal(loaded.settings.speakingRate, 1.35);

  storage.setItem(WORKSPACE_STORAGE_KEY, 'corrupted');
  assert.deepEqual(loadLocalWorkspace(storage), DEFAULT_WORKSPACE);
});
