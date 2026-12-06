import type { ApiMessage, ChatMessage, StarterPrompt, StreamEvent } from '../types/chat';

export const MAX_MESSAGE_LENGTH = 8000;
export const MAX_HISTORY_MESSAGES = 40;

export const STARTER_PROMPTS: StarterPrompt[] = [
  {
    id: 'learning',
    category: 'Learning',
    title: 'Explain HTTPS simply',
    prompt: 'Explain how HTTPS encryption keeps my browsing private in simple, everyday terms.',
  },
  {
    id: 'coding',
    category: 'Coding',
    title: 'TypeScript debounce helper',
    prompt: 'Write a clean, type-safe TypeScript debounce function and show how to use it for a search input.',
  },
  {
    id: 'planning',
    category: 'Planning',
    title: '5-day SQL study plan',
    prompt: 'Create a practical 5-day study plan to learn SQL fundamentals with 45 minutes per day.',
  },
  {
    id: 'everyday',
    category: 'Everyday',
    title: 'Quick weeknight dinners',
    prompt: 'Suggest 3 healthy, flavorful weeknight dinners I can cook in under 20 minutes with common ingredients.',
  },
];

export interface ValidationResult {
  valid: boolean;
  error?: string;
  trimmed?: string;
}

/**
 * Validates user text before sending a chat message.
 */
export function validateUserMessage(input: string): ValidationResult {
  const trimmed = input.trim();
  if (!trimmed) {
    return { valid: false, error: 'Please enter a message before sending.' };
  }
  if (trimmed.length > MAX_MESSAGE_LENGTH) {
    return {
      valid: false,
      error: `Message is too long. Please keep it under ${MAX_MESSAGE_LENGTH.toLocaleString()} characters.`,
    };
  }
  return { valid: true, trimmed };
}

/**
 * Validates and sanitizes an incoming message list for the server API.
 * Ensures non-empty array, valid roles, bounded length, and final message from user.
 */
export function sanitizeConversationPayload(
  rawMessages: unknown
): { ok: true; history: ApiMessage[]; latestMessage: string } | { ok: false; error: string } {
  if (!Array.isArray(rawMessages) || rawMessages.length === 0) {
    return { ok: false, error: 'Conversation must include at least one message.' };
  }

  const sanitized: ApiMessage[] = [];
  for (const item of rawMessages) {
    if (!item || typeof item !== 'object') {
      return { ok: false, error: 'Invalid message format.' };
    }
    const role = (item as Record<string, unknown>).role;
    const content = (item as Record<string, unknown>).content;

    if (role !== 'user' && role !== 'assistant') {
      return { ok: false, error: 'Invalid message role.' };
    }
    if (typeof content !== 'string') {
      return { ok: false, error: 'Message content must be text.' };
    }

    const trimmed = content.trim();
    if (!trimmed) {
      continue;
    }

    if (trimmed.length > MAX_MESSAGE_LENGTH) {
      return {
        ok: false,
        error: `Message exceeds maximum length of ${MAX_MESSAGE_LENGTH} characters.`,
      };
    }

    sanitized.push({ role, content: trimmed });
  }

  if (sanitized.length === 0) {
    return { ok: false, error: 'Please provide a non-empty message.' };
  }

  const bounded = sanitized.slice(-MAX_HISTORY_MESSAGES);
  const last = bounded[bounded.length - 1];
  if (last.role !== 'user') {
    return { ok: false, error: 'The latest message must come from the user.' };
  }

  return {
    ok: true,
    history: bounded.slice(0, -1),
    latestMessage: last.content,
  };
}

/**
 * Converts sanitized prior history into Gemini Content objects (`user` / `model`).
 * Merges consecutive same-role messages defensively so Gemini turn alternation stays valid.
 */
export function toGeminiHistory(
  history: ApiMessage[]
): Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> {
  const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];

  for (const msg of history) {
    const geminiRole: 'user' | 'model' = msg.role === 'assistant' ? 'model' : 'user';
    const prev = contents[contents.length - 1];

    if (prev && prev.role === geminiRole) {
      prev.parts[0].text = `${prev.parts[0].text}\n\n${msg.content}`;
    } else {
      contents.push({
        role: geminiRole,
        parts: [{ text: msg.content }],
      });
    }
  }

  // Gemini chat history should begin with a user turn when non-empty
  while (contents.length > 0 && contents[0].role !== 'user') {
    contents.shift();
  }

  return contents;
}

/**
 * Parses an incremental SSE text buffer into structured StreamEvents + leftover partial chunk.
 */
export function parseSseBuffer(buffer: string): { events: StreamEvent[]; remaining: string } {
  const normalized = buffer.replace(/\r\n/g, '\n');
  const blocks = normalized.split('\n\n');
  const remaining = blocks.pop() ?? '';
  const events: StreamEvent[] = [];

  for (const block of blocks) {
    const lines = block.split('\n');
    const dataLines: string[] = [];

    for (const line of lines) {
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (dataLines.length === 0) {
      continue;
    }

    const rawData = dataLines.join('\n').trim();
    if (!rawData) {
      continue;
    }

    try {
      const parsed = JSON.parse(rawData) as Partial<StreamEvent>;
      if (parsed.type === 'chunk' && typeof parsed.text === 'string') {
        events.push({ type: 'chunk', text: parsed.text });
      } else if (parsed.type === 'sources' && Array.isArray(parsed.sources)) {
        const validSources = parsed.sources.filter(
          (item): item is { title: string; uri: string } =>
            Boolean(
              item &&
                typeof item === 'object' &&
                typeof item.title === 'string' &&
                typeof item.uri === 'string'
            )
        );
        if (validSources.length > 0) {
          events.push({ type: 'sources', sources: validSources });
        }
      } else if (parsed.type === 'meta' && typeof parsed.webGrounded === 'boolean') {
        events.push({ type: 'meta', webGrounded: parsed.webGrounded });
      } else if (parsed.type === 'done') {
        events.push({ type: 'done' });
      } else if (parsed.type === 'error' && typeof parsed.error === 'string') {
        events.push({ type: 'error', error: parsed.error });
      }
    } catch {
      // Ignore malformed partial frames safely
    }
  }

  return { events, remaining };
}

/**
 * Formats a Unix millisecond timestamp as a short readable time (e.g. "07:42 PM").
 */
export function formatMessageTime(timestamp: number): string {
  const date = new Date(timestamp);
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Converts UI ChatMessages into minimal API payload objects, excluding empty placeholder messages.
 */
export function buildApiMessages(messages: ChatMessage[]): ApiMessage[] {
  return messages
    .filter((m) => m.content.trim().length > 0)
    .map((m) => ({
      role: m.role,
      content: m.content,
    }));
}
