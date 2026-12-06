import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChatMessage, ChatThreadSummary } from '../types/chat';
import {
  DOC_ID_PATTERN,
  MAX_SOURCES_PER_MESSAGE,
  deriveChatPreview,
  deriveChatTitle,
  filterThreads,
  formatRelativeTime,
  sanitizeDocId,
  sanitizeSourcesForFirestore,
  sortThreadsByRecency,
} from './chatThreads';

test('deriveChatTitle extracts clean, bounded title from first user prompt', () => {
  const messages: ChatMessage[] = [
    { id: 'u1', role: 'user', content: '  # Build a **5-day SQL** study plan\nwith daily goals  ', createdAt: 1 },
    { id: 'a1', role: 'assistant', content: 'Here is your plan.', createdAt: 2 },
  ];
  assert.equal(deriveChatTitle(messages), 'Build a 5-day SQL study plan with daily goals');

  const longTitle = deriveChatTitle([
    { id: 'u2', role: 'user', content: 'A'.repeat(150), createdAt: 1 },
  ]);
  assert.ok(longTitle.length <= 64);
  assert.ok(longTitle.endsWith('...'));
});

test('deriveChatPreview summarizes latest non-empty message cleanly', () => {
  const messages: ChatMessage[] = [
    { id: 'u1', role: 'user', content: 'Show debounce', createdAt: 1 },
    { id: 'a1', role: 'assistant', content: 'Use:\n```ts\nconst x = 1;\n```\nDone!', createdAt: 2 },
  ];
  assert.equal(deriveChatPreview(messages), 'Use: [code] Done!');
});

test('sanitizeDocId enforces strict Firestore ID regex and bounds', () => {
  assert.equal(sanitizeDocId('chat_123-abc'), 'chat_123-abc');
  const cleaned = sanitizeDocId('bad$id/with spaces!');
  assert.match(cleaned, DOC_ID_PATTERN);
  assert.ok(cleaned.length > 0 && cleaned.length <= 128);
});

test('sanitizeSourcesForFirestore filters unsafe URLs, deduplicates, and caps at 10', () => {
  const input = [
    { title: 'Bad', uri: 'javascript:alert(1)' },
    ...Array.from({ length: 14 }, (_, i) => ({
      title: `Source ${i}`,
      uri: `https://example.com/${i}`,
    })),
    { title: 'Dup', uri: 'https://example.com/0' },
  ];
  const output = sanitizeSourcesForFirestore(input);
  assert.equal(output.length, MAX_SOURCES_PER_MESSAGE);
  assert.equal(output[0]?.uri, 'https://example.com/0');
});

test('sortThreadsByRecency and filterThreads order and search threads predictably', () => {
  const threads: ChatThreadSummary[] = [
    { id: 't1', title: 'SQL Study Plan', preview: 'Day 1 SELECT', messageCount: 2, createdAt: 10, updatedAt: 100 },
    { id: 't2', title: 'React Hooks', preview: 'useEffect cleanup', messageCount: 4, createdAt: 20, updatedAt: 300 },
    { id: 't3', title: 'Dinner Ideas', preview: 'Garlic salmon', messageCount: 2, createdAt: 30, updatedAt: 200 },
  ];

  const sorted = sortThreadsByRecency(threads);
  assert.deepEqual(
    sorted.map((t) => t.id),
    ['t2', 't3', 't1']
  );

  assert.deepEqual(
    filterThreads(sorted, 'cleanup').map((t) => t.id),
    ['t2']
  );
  assert.deepEqual(
    filterThreads(sorted, 'SQL').map((t) => t.id),
    ['t1']
  );
});

test('formatRelativeTime produces crisp human-readable labels', () => {
  const now = 1_700_000_000_000;
  assert.equal(formatRelativeTime(now - 20_000, now), 'Just now');
  assert.equal(formatRelativeTime(now - 5 * 60_000, now), '5m ago');
  assert.equal(formatRelativeTime(now - 3 * 3_600_000, now), '3h ago');
  assert.equal(formatRelativeTime(now - 26 * 3_600_000, now), 'Yesterday');
  assert.equal(formatRelativeTime(now - 4 * 86_400_000, now), '4d ago');
});
