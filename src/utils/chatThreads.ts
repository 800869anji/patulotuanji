import type { ChatMessage, ChatThreadSummary, GroundingSource } from '../types/chat';
import { isSafeUrl } from './markdown';

export const MAX_THREAD_TITLE_LENGTH = 120;
export const MAX_THREAD_PREVIEW_LENGTH = 240;
export const MAX_MESSAGE_CONTENT_LENGTH = 32000;
export const MAX_DOC_ID_LENGTH = 128;
export const MAX_SOURCES_PER_MESSAGE = 10;
export const MAX_SOURCE_TITLE_LENGTH = 200;
export const MAX_SOURCE_URI_LENGTH = 1000;
export const DOC_ID_PATTERN = /^[a-zA-Z0-9_\-]+$/;

/**
 * Ensures an ID strictly conforms to the Firestore security rules regex ^[a-zA-Z0-9_\-]+$.
 */
export function sanitizeDocId(raw: string, fallbackPrefix = 'id'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, MAX_DOC_ID_LENGTH);
  if (cleaned.length > 0 && DOC_ID_PATTERN.test(cleaned)) {
    return cleaned;
  }
  return `${fallbackPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`.slice(
    0,
    MAX_DOC_ID_LENGTH
  );
}

/**
 * Creates a clean thread ID matching ^[a-zA-Z0-9_\-]+$.
 */
export function createThreadId(): string {
  return `chat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Derives a concise, human-friendly title from the opening user message.
 */
export function deriveChatTitle(messages: ChatMessage[]): string {
  const firstUser = messages.find((m) => m.role === 'user' && m.content.trim().length > 0);
  const raw = (firstUser?.content ?? messages[0]?.content ?? 'New conversation')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#*_>`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!raw) return 'New conversation';
  if (raw.length <= 64) return raw;
  return `${raw.slice(0, 61).trimEnd()}...`;
}

/**
 * Derives a compact preview snippet from the latest non-empty message.
 */
export function deriveChatPreview(messages: ChatMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const content = messages[i]?.content?.trim();
    if (!content) continue;
    const cleaned = content
      .replace(/```[\s\S]*?```/g, '[code]')
      .replace(/[#*_>`~]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) continue;
    return cleaned.length <= 140 ? cleaned : `${cleaned.slice(0, 137).trimEnd()}...`;
  }
  return '';
}

/**
 * Sanitizes message grounding sources so outgoing Firestore payloads strictly match schema limits.
 */
export function sanitizeSourcesForFirestore(
  sources: GroundingSource[] | undefined
): GroundingSource[] {
  if (!Array.isArray(sources) || sources.length === 0) return [];
  const seen = new Set<string>();
  const result: GroundingSource[] = [];

  for (const item of sources) {
    if (!item || typeof item.uri !== 'string' || !isSafeUrl(item.uri)) continue;
    const uri = item.uri.trim().slice(0, MAX_SOURCE_URI_LENGTH);
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);

    const rawTitle = typeof item.title === 'string' && item.title.trim() ? item.title.trim() : uri;
    const title = rawTitle.slice(0, MAX_SOURCE_TITLE_LENGTH);
    result.push({ title, uri });
    if (result.length >= MAX_SOURCES_PER_MESSAGE) break;
  }

  return result;
}

/**
 * Truncates message content to respect the blueprint's 32,000-character limit.
 */
export function sanitizeMessageContent(content: string): string {
  return content.trim().slice(0, MAX_MESSAGE_CONTENT_LENGTH);
}

/**
 * Sorts chat threads by most recently updated first, with deterministic ID tie-breaking.
 */
export function sortThreadsByRecency<T extends ChatThreadSummary>(threads: T[]): T[] {
  return [...threads].sort((a, b) => {
    if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt;
    return b.id.localeCompare(a.id);
  });
}

/**
 * Filters chat threads by case-insensitive title or preview query.
 */
export function filterThreads<T extends ChatThreadSummary>(threads: T[], rawQuery: string): T[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return threads;
  return threads.filter(
    (t) => t.title.toLowerCase().includes(q) || t.preview.toLowerCase().includes(q)
  );
}

/**
 * Formats a timestamp into a compact relative label for the Recent Chats list.
 */
export function formatRelativeTime(timestampMs: number, nowMs: number = Date.now()): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return '';
  const diffMs = Math.max(0, nowMs - timestampMs);
  const diffMin = Math.floor(diffMs / 60_000);

  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;

  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;

  return new Date(timestampMs).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}
