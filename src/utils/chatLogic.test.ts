import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildApiMessages,
  MAX_MESSAGE_LENGTH,
  parseSseBuffer,
  sanitizeConversationPayload,
  toGeminiHistory,
  validateUserMessage,
} from './chatLogic';

test('validateUserMessage rejects blank and oversized inputs', () => {
  assert.equal(validateUserMessage('').valid, false);
  assert.equal(validateUserMessage('   \n\t  ').valid, false);
  assert.equal(validateUserMessage('a'.repeat(MAX_MESSAGE_LENGTH + 1)).valid, false);

  const ok = validateUserMessage('  Hello JARVIS  ');
  assert.equal(ok.valid, true);
  assert.equal(ok.trimmed, 'Hello JARVIS');
});

test('sanitizeConversationPayload validates structure and extracts latest user turn', () => {
  assert.equal(sanitizeConversationPayload([]).ok, false);
  assert.equal(sanitizeConversationPayload([{ role: 'assistant', content: 'Hi' }]).ok, false);
  assert.equal(sanitizeConversationPayload([{ role: 'system', content: 'Bad' }]).ok, false);

  const result = sanitizeConversationPayload([
    { role: 'user', content: 'First question' },
    { role: 'assistant', content: 'First answer' },
    { role: 'user', content: '  Follow up  ' },
  ]);

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.latestMessage, 'Follow up');
    assert.equal(result.history.length, 2);
    assert.equal(result.history[0].role, 'user');
    assert.equal(result.history[1].role, 'assistant');
  }
});

test('toGeminiHistory maps roles and merges consecutive same-role messages', () => {
  const mapped = toGeminiHistory([
    { role: 'assistant', content: 'Orphan leading reply should be dropped' },
    { role: 'user', content: 'Part 1' },
    { role: 'user', content: 'Part 2' },
    { role: 'assistant', content: 'Reply' },
  ]);

  assert.equal(mapped.length, 2);
  assert.equal(mapped[0].role, 'user');
  assert.equal(mapped[0].parts[0].text, 'Part 1\n\nPart 2');
  assert.equal(mapped[1].role, 'model');
  assert.equal(mapped[1].parts[0].text, 'Reply');
});

test('parseSseBuffer handles complete events and retains partial trailing frames', () => {
  const raw =
    'data: {"type":"chunk","text":"Hello "}\n\n' +
    'data: {"type":"chunk","text":"world"}\n\n' +
    'data: {"type":"chunk","text":"incomp';

  const { events, remaining } = parseSseBuffer(raw);
  assert.equal(events.length, 2);
  assert.deepEqual(events[0], { type: 'chunk', text: 'Hello ' });
  assert.deepEqual(events[1], { type: 'chunk', text: 'world' });
  assert.equal(remaining, 'data: {"type":"chunk","text":"incomp');

  const second = parseSseBuffer(
    remaining +
      'lete"}\n\n' +
      'data: {"type":"sources","sources":[{"title":"Docs","uri":"https://example.com"}]}\n\n' +
      'data: {"type":"done"}\n\n'
  );
  assert.equal(second.events.length, 3);
  assert.deepEqual(second.events[0], { type: 'chunk', text: 'incomplete' });
  assert.deepEqual(second.events[1], {
    type: 'sources',
    sources: [{ title: 'Docs', uri: 'https://example.com' }],
  });
  assert.deepEqual(second.events[2], { type: 'done' });
  assert.equal(second.remaining, '');
});

test('buildApiMessages omits empty assistant placeholders', () => {
  const apiMsgs = buildApiMessages([
    { id: '1', role: 'user', content: 'Hi', createdAt: 1 },
    { id: '2', role: 'assistant', content: '   ', createdAt: 2 },
  ]);

  assert.deepEqual(apiMsgs, [{ role: 'user', content: 'Hi' }]);
});
