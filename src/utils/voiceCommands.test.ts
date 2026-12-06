import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dedupeGroundingSources,
  formatConversationMarkdown,
  formatRecordingDuration,
  parseVoiceCommand,
  stripMarkdownForSpeech,
} from './voiceCommands';

test('parseVoiceCommand detects spoken control commands with optional JARVIS wake phrase', () => {
  assert.deepEqual(parseVoiceCommand('Hey Jarvis, new chat.'), { kind: 'new_chat' });
  assert.deepEqual(parseVoiceCommand('Clear conversation!'), { kind: 'new_chat' });
  assert.deepEqual(parseVoiceCommand('Jarvis enable web search'), {
    kind: 'set_web_search',
    enabled: true,
  });
  assert.deepEqual(parseVoiceCommand('Turn off web search'), {
    kind: 'set_web_search',
    enabled: false,
  });
  assert.deepEqual(parseVoiceCommand('Switch to detailed mode'), {
    kind: 'set_depth',
    depth: 'detailed',
  });
  assert.deepEqual(parseVoiceCommand('Quick mode'), {
    kind: 'set_depth',
    depth: 'quick',
  });
  assert.deepEqual(parseVoiceCommand('Mute voice'), {
    kind: 'set_auto_speak',
    enabled: false,
  });
  assert.deepEqual(parseVoiceCommand('Export chat'), { kind: 'export_chat' });
});

test('parseVoiceCommand passes natural questions through as chat prompts', () => {
  assert.deepEqual(parseVoiceCommand('What is the latest news in space exploration?'), {
    kind: 'send_prompt',
    text: 'What is the latest news in space exploration?',
  });
});

test('stripMarkdownForSpeech removes markdown syntax and code fences cleanly', () => {
  const input = '## Summary\nUse **TypeScript** with `generics`:\n```ts\nconst x = 1;\n```\nSee [Docs](https://example.com).';
  const spoken = stripMarkdownForSpeech(input);
  assert.equal(spoken.includes('```'), false);
  assert.equal(spoken.includes('**'), false);
  assert.equal(spoken.includes('https://'), false);
  assert.match(spoken, /Summary Use TypeScript with generics/);
  assert.match(spoken, /Code snippet omitted/);
  assert.match(spoken, /See Docs\./);
});

test('dedupeGroundingSources filters unsafe protocols and deduplicates URLs', () => {
  const result = dedupeGroundingSources([
    { title: 'MDN', uri: 'https://developer.mozilla.org/en-US/' },
    { title: 'Duplicate MDN', uri: 'https://developer.mozilla.org/en-US/' },
    { title: 'Unsafe', uri: 'javascript:alert(1)' },
    { title: '', uri: 'https://www.wikipedia.org/' },
  ]);

  assert.equal(result.length, 2);
  assert.equal(result[0].title, 'MDN');
  assert.equal(result[1].title, 'wikipedia.org');
});

test('formatRecordingDuration formats seconds as MM:SS', () => {
  assert.equal(formatRecordingDuration(0), '00:00');
  assert.equal(formatRecordingDuration(9), '00:09');
  assert.equal(formatRecordingDuration(75), '01:15');
});

test('formatConversationMarkdown renders transcript with citations', () => {
  const md = formatConversationMarkdown([
    { id: 'u1', role: 'user', content: 'Hello JARVIS', createdAt: 1 },
    {
      id: 'a1',
      role: 'assistant',
      content: 'Hello! Here is the info.',
      createdAt: 2,
      sources: [{ title: 'Example', uri: 'https://example.com' }],
    },
  ]);

  assert.match(md, /## You/);
  assert.match(md, /## JARVIS/);
  assert.match(md, /\[Example\]\(https:\/\/example\.com\)/);
});
