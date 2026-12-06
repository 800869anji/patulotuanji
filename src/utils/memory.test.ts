import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_MEMORIES,
  MAX_MEMORY_LENGTH,
  buildMemorySystemBlock,
  isDuplicateMemory,
  mergeNewMemories,
  normalizeMemoryContent,
  sanitizeMemoriesPayload,
} from './memory';

test('normalizeMemoryContent trims, collapses spaces, and respects 300-char limit', () => {
  assert.equal(normalizeMemoryContent('  Prefers   TypeScript\nover JS  '), 'Prefers TypeScript over JS');
  assert.equal(normalizeMemoryContent('x'.repeat(500)).length, MAX_MEMORY_LENGTH);
  assert.equal(normalizeMemoryContent(null), '');
});

test('isDuplicateMemory detects case-insensitive and overlapping facts', () => {
  const existing = [
    {
      id: 'mem-1',
      content: 'Learning SQL and PostgreSQL fundamentals',
      category: 'goal' as const,
      source: 'manual' as const,
      createdAt: 100,
      updatedAt: 100,
    },
  ];
  assert.equal(isDuplicateMemory(existing, 'learning sql and postgresql fundamentals!'), true);
  assert.equal(isDuplicateMemory(existing, 'Learning SQL'), true);
  assert.equal(isDuplicateMemory(existing, 'Prefers dark mode interfaces'), false);
});

test('mergeNewMemories deduplicates, tracks newly added items, and caps total size', () => {
  const initial = Array.from({ length: MAX_MEMORIES }, (_, i) => ({
    id: `mem-${i}`,
    content: `Unique fact number ${i}`,
    category: 'context' as const,
    source: 'auto' as const,
    createdAt: i + 1,
    updatedAt: i + 1,
  }));

  const { merged, added } = mergeNewMemories(
    initial,
    [
      { content: 'Unique fact number 0', category: 'context' },
      { content: 'Building JARVIS personal AI assistant', category: 'project' },
    ],
    5000
  );

  assert.equal(added.length, 1);
  assert.equal(added[0].content, 'Building JARVIS personal AI assistant');
  assert.equal(merged.length, MAX_MEMORIES);
  assert.equal(merged[0].content, 'Building JARVIS personal AI assistant');
});

test('sanitizeMemoriesPayload and buildMemorySystemBlock format clean system context', () => {
  const sanitized = sanitizeMemoriesPayload([
    '  Speaks English and Telugu  ',
    'speaks english and telugu',
    '',
    'Prefers concise code examples',
  ]);
  assert.deepEqual(sanitized, ['Speaks English and Telugu', 'Prefers concise code examples']);

  const block = buildMemorySystemBlock(sanitized);
  assert.match(block, /USER LONG-TERM MEMORY/);
  assert.match(block, /- Speaks English and Telugu/);
  assert.equal(buildMemorySystemBlock([]), '');
});
