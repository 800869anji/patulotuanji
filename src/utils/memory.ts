import type { MemoryCategory, MemoryItem, MemorySource } from '../types/chat';
import { sanitizeDocId } from './chatThreads';

export const MAX_MEMORIES = 40;
export const MAX_MEMORY_LENGTH = 300;
export const MAX_MEMORIES_IN_PROMPT = 25;

const VALID_CATEGORIES = new Set<MemoryCategory>(['preference', 'goal', 'project', 'context']);
const VALID_SOURCES = new Set<MemorySource>(['manual', 'auto']);

export const MEMORY_CATEGORY_LABELS: Record<MemoryCategory, string> = {
  preference: 'Preference',
  goal: 'Goal',
  project: 'Project',
  context: 'Context',
};

export function createMemoryId(): string {
  return `mem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizeMemoryCategory(value: unknown): MemoryCategory {
  if (typeof value === 'string' && VALID_CATEGORIES.has(value as MemoryCategory)) {
    return value as MemoryCategory;
  }
  return 'context';
}

export function normalizeMemorySource(value: unknown): MemorySource {
  if (typeof value === 'string' && VALID_SOURCES.has(value as MemorySource)) {
    return value as MemorySource;
  }
  return 'manual';
}

/**
 * Cleans and bounds a memory fact string to respect schema volumetric limits (1..300 chars).
 */
export function normalizeMemoryContent(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_MEMORY_LENGTH);
}

function canonicalKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\u024f\u0900-\u097f\u4e00-\u9fff\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Detects exact or near-duplicate memories so JARVIS does not store repetitive facts.
 */
export function isDuplicateMemory(existing: MemoryItem[], candidateContent: string): boolean {
  const key = canonicalKey(candidateContent);
  if (!key) return true;

  return existing.some((item) => {
    const existingKey = canonicalKey(item.content);
    if (!existingKey) return false;
    return existingKey === key || existingKey.includes(key) || key.includes(existingKey);
  });
}

/**
 * Validates and normalizes an unknown memory item from storage or API.
 */
export function normalizeMemoryItem(value: unknown): MemoryItem | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const content = normalizeMemoryContent(raw.content);
  if (!content) return null;

  const now = Date.now();
  const createdAt =
    typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : now;
  const updatedAt =
    typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : createdAt;

  return {
    id:
      typeof raw.id === 'string' && raw.id.trim()
        ? sanitizeDocId(raw.id, 'mem')
        : createMemoryId(),
    content,
    category: normalizeMemoryCategory(raw.category),
    source: normalizeMemorySource(raw.source),
    createdAt,
    updatedAt,
  };
}

/**
 * Merges candidate extracted memories into an existing list with deduplication and recency sorting.
 */
export function mergeNewMemories(
  existing: MemoryItem[],
  candidates: Array<{ content: string; category?: MemoryCategory; source?: MemorySource }>,
  nowMs: number = Date.now()
): { merged: MemoryItem[]; added: MemoryItem[] } {
  const next = [...existing];
  const added: MemoryItem[] = [];

  for (const candidate of candidates) {
    const content = normalizeMemoryContent(candidate.content);
    if (!content || isDuplicateMemory(next, content)) continue;

    const item: MemoryItem = {
      id: createMemoryId(),
      content,
      category: normalizeMemoryCategory(candidate.category),
      source: normalizeMemorySource(candidate.source ?? 'auto'),
      createdAt: nowMs + added.length,
      updatedAt: nowMs + added.length,
    };
    next.unshift(item);
    added.push(item);
  }

  const merged = next
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_MEMORIES);

  return { merged, added };
}

/**
 * Sanitizes a raw string array of memories sent to backend endpoints.
 */
export function sanitizeMemoriesPayload(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const entry of raw) {
    const cleaned = normalizeMemoryContent(entry);
    if (!cleaned) continue;
    const key = canonicalKey(cleaned);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= MAX_MEMORIES_IN_PROMPT) break;
  }

  return result;
}

/**
 * Builds the concise memory context section injected into the server-side Gemini system instruction.
 */
export function buildMemorySystemBlock(memories: string[]): string {
  const clean = sanitizeMemoriesPayload(memories);
  if (clean.length === 0) return '';

  const bullets = clean.map((m) => `- ${m}`).join('\n');
  return `\n\nUSER LONG-TERM MEMORY (User-approved facts from previous sessions — use naturally when relevant, never invent details beyond these facts):\n${bullets}`;
}
