import test from 'node:test';
import assert from 'node:assert/strict';
import { isSafeUrl, parseInlineMarkdown, parseMarkdown } from './markdown';

test('isSafeUrl allows only http and https protocols', () => {
  assert.equal(isSafeUrl('https://example.com/docs'), true);
  assert.equal(isSafeUrl('http://localhost:3000'), true);
  assert.equal(isSafeUrl('javascript:alert(1)'), false);
  assert.equal(isSafeUrl('data:text/html,<h1>x</h1>'), false);
  assert.equal(isSafeUrl('not-a-url'), false);
});

test('parseInlineMarkdown handles bold, italic, code, and safe/unsafe links', () => {
  const nodes = parseInlineMarkdown(
    'Use `const x = 1` with **bold** and *italic* and [Docs](https://example.com) and [Bad](javascript:alert(1))'
  );

  assert.ok(nodes.some((n) => n.type === 'code' && n.value === 'const x = 1'));
  assert.ok(nodes.some((n) => n.type === 'bold'));
  assert.ok(nodes.some((n) => n.type === 'italic'));
  assert.ok(nodes.some((n) => n.type === 'link' && n.href === 'https://example.com'));
  assert.equal(
    nodes.some((n) => n.type === 'link' && n.label === 'Bad'),
    false
  );
});

test('parseMarkdown extracts headings, lists, and fenced code blocks cleanly', () => {
  const md = [
    '## Quick Guide',
    '',
    'Here is an example:',
    '',
    '```ts',
    'const greet = (name: string) => `Hi ${name}`;',
    '```',
    '',
    '- Step one',
    '- Step two',
    '',
    '1. First',
    '2. Second',
  ].join('\n');

  const blocks = parseMarkdown(md);
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[1].type, 'paragraph');
  assert.equal(blocks[2].type, 'code');
  if (blocks[2].type === 'code') {
    assert.equal(blocks[2].language, 'ts');
    assert.equal(blocks[2].code, 'const greet = (name: string) => `Hi ${name}`;');
  }
  assert.equal(blocks[3].type, 'ul');
  if (blocks[3].type === 'ul') {
    assert.equal(blocks[3].items.length, 2);
  }
  assert.equal(blocks[4].type, 'ol');
  if (blocks[4].type === 'ol') {
    assert.equal(blocks[4].items.length, 2);
  }
});

test('parseMarkdown handles unclosed fenced code block during streaming', () => {
  const partial = '```python\ndef add(a, b):\n  return a + b';
  const blocks = parseMarkdown(partial);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].type, 'code');
  if (blocks[0].type === 'code') {
    assert.equal(blocks[0].language, 'python');
    assert.match(blocks[0].code, /return a \+ b/);
  }
});
