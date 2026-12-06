import type {
  ChatMessage,
  JarvisVoiceName,
  LocalChatThread,
  MemoryItem,
  ResponseDepth,
  UserSettings,
} from '../types/chat';
import { MAX_HISTORY_MESSAGES } from './chatLogic';
import {
  createThreadId,
  deriveChatPreview,
  deriveChatTitle,
  sanitizeDocId,
  sortThreadsByRecency,
} from './chatThreads';
import { MAX_MEMORIES, normalizeMemoryItem } from './memory';

export const SESSION_STORAGE_KEY = 'jarvis_architect_session_v1';
export const WORKSPACE_STORAGE_KEY = 'jarvis_workspace_v2';
export const MAX_LOCAL_THREADS = 30;

export const MIN_SPEAKING_RATE = 0.75;
export const MAX_SPEAKING_RATE = 1.5;
export const SPEAKING_RATE_STEP = 0.05;
export const DEFAULT_SPEAKING_RATE = 1.0;

export interface PersistedSession extends UserSettings {
  messages: ChatMessage[];
}

export interface LocalWorkspaceState {
  threads: LocalChatThread[];
  activeThreadId: string | null;
  memories: MemoryItem[];
  settings: UserSettings;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const VALID_DEPTHS = new Set<ResponseDepth>(['quick', 'balanced', 'detailed']);
const VALID_VOICES = new Set<JarvisVoiceName>(['Charon', 'Kore', 'Fenrir', 'Puck', 'Zephyr']);

export const DEFAULT_SETTINGS: UserSettings = {
  depth: 'balanced',
  voiceName: 'Charon',
  autoSpeak: false,
  architectMode: true,
  memoryEnabled: true,
  speakingRate: DEFAULT_SPEAKING_RATE,
};

export const DEFAULT_SESSION: PersistedSession = {
  messages: [],
  ...DEFAULT_SETTINGS,
};

export const DEFAULT_WORKSPACE: LocalWorkspaceState = {
  threads: [],
  activeThreadId: null,
  memories: [],
  settings: { ...DEFAULT_SETTINGS },
};

/**
 * Clamps and normalizes speaking playback rate to a safe, natural range [0.75, 1.5].
 */
export function clampSpeakingRate(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_SPEAKING_RATE;
  }
  const clamped = Math.min(MAX_SPEAKING_RATE, Math.max(MIN_SPEAKING_RATE, value));
  return Math.round(clamped * 100) / 100;
}

export function normalizeSettings(raw: Partial<UserSettings> | null | undefined): UserSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SETTINGS };
  }
  return {
    depth: raw.depth && VALID_DEPTHS.has(raw.depth) ? raw.depth : DEFAULT_SETTINGS.depth,
    voiceName:
      raw.voiceName && VALID_VOICES.has(raw.voiceName) ? raw.voiceName : DEFAULT_SETTINGS.voiceName,
    autoSpeak: typeof raw.autoSpeak === 'boolean' ? raw.autoSpeak : DEFAULT_SETTINGS.autoSpeak,
    architectMode:
      typeof raw.architectMode === 'boolean' ? raw.architectMode : DEFAULT_SETTINGS.architectMode,
    memoryEnabled:
      typeof raw.memoryEnabled === 'boolean' ? raw.memoryEnabled : DEFAULT_SETTINGS.memoryEnabled,
    speakingRate: clampSpeakingRate(raw.speakingRate),
  };
}

function isValidMessage(value: unknown): value is ChatMessage {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === 'string' &&
    item.id.length > 0 &&
    (item.role === 'user' || item.role === 'assistant') &&
    typeof item.content === 'string' &&
    item.content.trim().length > 0 &&
    typeof item.createdAt === 'number' &&
    Number.isFinite(item.createdAt)
  );
}

function normalizeLocalThread(value: unknown): LocalChatThread | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const messages = Array.isArray(raw.messages)
    ? raw.messages.filter(isValidMessage).slice(-MAX_HISTORY_MESSAGES)
    : [];
  if (messages.length === 0) return null;

  const id =
    typeof raw.id === 'string' && raw.id.trim() ? sanitizeDocId(raw.id, 'chat') : createThreadId();
  const createdAt =
    typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt)
      ? raw.createdAt
      : messages[0].createdAt;
  const updatedAt =
    typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)
      ? raw.updatedAt
      : messages[messages.length - 1].createdAt;
  const title =
    typeof raw.title === 'string' && raw.title.trim().length > 0
      ? raw.title.trim().slice(0, 120)
      : deriveChatTitle(messages);
  const preview =
    typeof raw.preview === 'string'
      ? raw.preview.trim().slice(0, 240)
      : deriveChatPreview(messages);

  return {
    id,
    title,
    preview,
    messageCount: messages.length,
    createdAt,
    updatedAt,
    messages,
  };
}

/**
 * Loads legacy single-session JARVIS storage safely (retained for backward compatibility).
 */
export function loadPersistedSession(storage: StorageLike | null | undefined): PersistedSession {
  if (!storage) {
    return { ...DEFAULT_SESSION };
  }

  try {
    const raw = storage.getItem(SESSION_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_SESSION };
    }

    const parsed = JSON.parse(raw) as Partial<PersistedSession>;
    const messages = Array.isArray(parsed.messages)
      ? parsed.messages.filter(isValidMessage).slice(-MAX_HISTORY_MESSAGES)
      : [];

    return {
      messages,
      ...normalizeSettings(parsed),
    };
  } catch {
    return { ...DEFAULT_SESSION };
  }
}

/**
 * Persists legacy single-session state safely.
 */
export function savePersistedSession(
  storage: StorageLike | null | undefined,
  session: PersistedSession
): void {
  if (!storage) return;

  try {
    const sanitizedMessages = session.messages
      .filter((m) => m.content.trim().length > 0)
      .slice(-MAX_HISTORY_MESSAGES);

    storage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({
        messages: sanitizedMessages,
        ...normalizeSettings(session),
      })
    );
  } catch {
    // Storage may be full or disabled in private browsing
  }
}

/**
 * Loads multi-thread local workspace (Recent Chats + Memories + Settings) and migrates legacy v1 session.
 */
export function loadLocalWorkspace(storage: StorageLike | null | undefined): LocalWorkspaceState {
  if (!storage) {
    return { ...DEFAULT_WORKSPACE, settings: { ...DEFAULT_SETTINGS }, threads: [], memories: [] };
  }

  try {
    const rawV2 = storage.getItem(WORKSPACE_STORAGE_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as Partial<LocalWorkspaceState>;
      const threads = Array.isArray(parsed.threads)
        ? sortThreadsByRecency(
            parsed.threads
              .map(normalizeLocalThread)
              .filter((t): t is LocalChatThread => t !== null)
          ).slice(0, MAX_LOCAL_THREADS)
        : [];
      const activeThreadId =
        typeof parsed.activeThreadId === 'string' &&
        threads.some((t) => t.id === parsed.activeThreadId)
          ? parsed.activeThreadId
          : null;
      const memories = Array.isArray(parsed.memories)
        ? parsed.memories
            .map(normalizeMemoryItem)
            .filter((m): m is MemoryItem => m !== null)
            .sort((a, b) => b.updatedAt - a.updatedAt)
            .slice(0, MAX_MEMORIES)
        : [];

      return {
        threads,
        activeThreadId,
        memories,
        settings: normalizeSettings(parsed.settings),
      };
    }

    // Migrate legacy single-session storage if present
    const legacy = loadPersistedSession(storage);
    const migratedThreads: LocalChatThread[] = [];
    let activeThreadId: string | null = null;

    if (legacy.messages.length > 0) {
      const threadId = createThreadId();
      migratedThreads.push({
        id: threadId,
        title: deriveChatTitle(legacy.messages),
        preview: deriveChatPreview(legacy.messages),
        messageCount: legacy.messages.length,
        createdAt: legacy.messages[0].createdAt,
        updatedAt: legacy.messages[legacy.messages.length - 1].createdAt,
        messages: legacy.messages,
      });
      activeThreadId = threadId;
    }

    return {
      threads: migratedThreads,
      activeThreadId,
      memories: [],
      settings: normalizeSettings(legacy),
    };
  } catch {
    return { ...DEFAULT_WORKSPACE, settings: { ...DEFAULT_SETTINGS }, threads: [], memories: [] };
  }
}

/**
 * Persists multi-thread local workspace safely without throwing on quota limits.
 */
export function saveLocalWorkspace(
  storage: StorageLike | null | undefined,
  workspace: LocalWorkspaceState
): void {
  if (!storage) return;

  try {
    const sanitizedThreads = sortThreadsByRecency(
      workspace.threads
        .map((t) => normalizeLocalThread(t))
        .filter((t): t is LocalChatThread => t !== null)
    ).slice(0, MAX_LOCAL_THREADS);

    const activeThreadId =
      workspace.activeThreadId && sanitizedThreads.some((t) => t.id === workspace.activeThreadId)
        ? workspace.activeThreadId
        : null;

    const sanitizedMemories = workspace.memories
      .map(normalizeMemoryItem)
      .filter((m): m is MemoryItem => m !== null)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_MEMORIES);

    storage.setItem(
      WORKSPACE_STORAGE_KEY,
      JSON.stringify({
        threads: sanitizedThreads,
        activeThreadId,
        memories: sanitizedMemories,
        settings: normalizeSettings(workspace.settings),
      })
    );
  } catch {
    // Storage may be full or disabled in private browsing
  }
}

/**
 * Upserts a completed conversation into the local Recent Chats list (never called for temporary chats).
 */
export function upsertLocalThread(
  threads: LocalChatThread[],
  threadId: string,
  messages: ChatMessage[],
  nowMs: number = Date.now()
): LocalChatThread[] {
  const validMessages = messages
    .filter((m) => m.content.trim().length > 0)
    .slice(-MAX_HISTORY_MESSAGES);
  if (validMessages.length === 0) return threads;

  const existing = threads.find((t) => t.id === threadId);
  const nextThread: LocalChatThread = {
    id: sanitizeDocId(threadId, 'chat'),
    title: existing?.title || deriveChatTitle(validMessages),
    preview: deriveChatPreview(validMessages),
    messageCount: validMessages.length,
    createdAt: existing?.createdAt ?? validMessages[0].createdAt ?? nowMs,
    updatedAt: nowMs,
    messages: validMessages,
  };

  const remaining = threads.filter((t) => t.id !== nextThread.id);
  return sortThreadsByRecency([nextThread, ...remaining]).slice(0, MAX_LOCAL_THREADS);
}
