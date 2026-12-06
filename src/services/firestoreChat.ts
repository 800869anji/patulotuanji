import type { User } from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../firebase';
import type { ChatMessage, ChatThreadSummary, MemoryItem, UserSettings } from '../types/chat';
import {
  MAX_THREAD_PREVIEW_LENGTH,
  MAX_THREAD_TITLE_LENGTH,
  deriveChatPreview,
  deriveChatTitle,
  sanitizeDocId,
  sanitizeMessageContent,
  sanitizeSourcesForFirestore,
  sortThreadsByRecency,
} from '../utils/chatThreads';
import {
  MAX_MEMORIES,
  normalizeMemoryCategory,
  normalizeMemoryContent,
  normalizeMemorySource,
} from '../utils/memory';
import { clampSpeakingRate, normalizeSettings } from '../utils/storage';

const MAX_RECENT_CHATS_QUERY = 50;
const MAX_MESSAGES_PER_THREAD_QUERY = 100;

function toEpochMs(value: unknown, fallback: number = Date.now()): number {
  if (value instanceof Timestamp) {
    return value.toMillis();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  return fallback;
}

function sanitizeProfileStrings(user: User) {
  return {
    displayName: (user.displayName ?? '').trim().slice(0, 120),
    email: (user.email ?? '').trim().slice(0, 254),
    photoURL: (user.photoURL ?? '').trim().slice(0, 1000),
  };
}

/**
 * Ensures /users/{uid} exists and returns the user's cloud-synced settings.
 */
export async function ensureUserProfile(
  user: User,
  fallbackSettings: UserSettings
): Promise<UserSettings> {
  const uid = sanitizeDocId(user.uid, 'user');
  const path = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  try {
    const snap = await getDoc(userRef);
    const profileStrings = sanitizeProfileStrings(user);

    if (!snap.exists()) {
      const normalized = normalizeSettings(fallbackSettings);
      await setDoc(userRef, {
        uid,
        ...profileStrings,
        depth: normalized.depth,
        voiceName: normalized.voiceName,
        autoSpeak: normalized.autoSpeak,
        architectMode: normalized.architectMode,
        memoryEnabled: normalized.memoryEnabled,
        speakingRate: clampSpeakingRate(normalized.speakingRate),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return normalized;
    }

    const data = snap.data() as Partial<UserSettings> & {
      displayName?: string;
      email?: string;
      photoURL?: string;
    };
    const loadedSettings = normalizeSettings(data);

    // Refresh basic Google profile metadata only if it actually changed
    if (
      data.displayName !== profileStrings.displayName ||
      data.email !== profileStrings.email ||
      data.photoURL !== profileStrings.photoURL
    ) {
      await updateDoc(userRef, {
        ...profileStrings,
        updatedAt: serverTimestamp(),
      });
    }

    return loadedSettings;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Updates user settings on /users/{uid} with strict schema compliance.
 */
export async function saveUserSettingsToFirestore(
  user: User,
  settings: UserSettings
): Promise<void> {
  const uid = sanitizeDocId(user.uid, 'user');
  const path = `users/${uid}`;
  const userRef = doc(db, 'users', uid);
  const normalized = normalizeSettings(settings);

  try {
    await updateDoc(userRef, {
      depth: normalized.depth,
      voiceName: normalized.voiceName,
      autoSpeak: normalized.autoSpeak,
      architectMode: normalized.architectMode,
      memoryEnabled: normalized.memoryEnabled,
      speakingRate: clampSpeakingRate(normalized.speakingRate),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Live-subscribes to the signed-in user's long-term memories (bounded by limit(40)).
 */
export function subscribeUserMemories(
  uid: string,
  onMemories: (memories: MemoryItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const safeUid = sanitizeDocId(uid, 'user');
  const path = `users/${safeUid}/memories`;
  const q = query(
    collection(db, 'users', safeUid, 'memories'),
    where('ownerId', '==', safeUid),
    limit(MAX_MEMORIES)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: MemoryItem[] = snapshot.docs
        .map((docSnap) => {
          const d = docSnap.data();
          const content = normalizeMemoryContent(d.content);
          if (!content) return null;
          const createdAt = toEpochMs(d.createdAt, Date.now());
          const updatedAt = toEpochMs(d.updatedAt, createdAt);
          return {
            id: docSnap.id,
            content,
            category: normalizeMemoryCategory(d.category),
            source: normalizeMemorySource(d.source),
            createdAt,
            updatedAt,
          };
        })
        .filter((item): item is MemoryItem => item !== null)
        .sort((a, b) => b.updatedAt - a.updatedAt);

      onMemories(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

/**
 * Persists a single permissioned memory item to /users/{uid}/memories/{memoryId}.
 */
export async function saveMemoryToFirestore(uid: string, item: MemoryItem): Promise<void> {
  const safeUid = sanitizeDocId(uid, 'user');
  const safeMemoryId = sanitizeDocId(item.id, 'mem');
  const content = normalizeMemoryContent(item.content);
  if (!content) return;

  const path = `users/${safeUid}/memories/${safeMemoryId}`;
  try {
    await setDoc(doc(db, 'users', safeUid, 'memories', safeMemoryId), {
      id: safeMemoryId,
      ownerId: safeUid,
      content,
      category: normalizeMemoryCategory(item.category),
      source: normalizeMemorySource(item.source),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

/**
 * Deletes a single memory item from /users/{uid}/memories/{memoryId}.
 */
export async function deleteMemoryFromFirestore(uid: string, memoryId: string): Promise<void> {
  const safeUid = sanitizeDocId(uid, 'user');
  const safeMemoryId = sanitizeDocId(memoryId, 'mem');
  const path = `users/${safeUid}/memories/${safeMemoryId}`;

  try {
    await deleteDoc(doc(db, 'users', safeUid, 'memories', safeMemoryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Deletes all stored memories for a user in a single bounded batch.
 */
export async function clearAllMemoriesFromFirestore(uid: string): Promise<void> {
  const safeUid = sanitizeDocId(uid, 'user');
  const path = `users/${safeUid}/memories`;

  try {
    const q = query(
      collection(db, 'users', safeUid, 'memories'),
      where('ownerId', '==', safeUid),
      limit(MAX_MEMORIES)
    );
    const snap = await getDocs(q);
    if (snap.empty) return;

    const batch = writeBatch(db);
    for (const memDoc of snap.docs) {
      batch.delete(memDoc.ref);
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Live-subscribes to the signed-in user's recent chats (bounded by limit(50), no composite index needed).
 */
export function subscribeRecentChats(
  uid: string,
  onThreads: (threads: ChatThreadSummary[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const safeUid = sanitizeDocId(uid, 'user');
  const path = `users/${safeUid}/chats`;
  const q = query(
    collection(db, 'users', safeUid, 'chats'),
    where('ownerId', '==', safeUid),
    limit(MAX_RECENT_CHATS_QUERY)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const threads: ChatThreadSummary[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        const createdAt = toEpochMs(d.createdAt, Date.now());
        const updatedAt = toEpochMs(d.updatedAt, createdAt);
        return {
          id: docSnap.id,
          title: typeof d.title === 'string' && d.title.trim() ? d.title : 'Untitled chat',
          preview: typeof d.preview === 'string' ? d.preview : '',
          messageCount: typeof d.messageCount === 'number' ? d.messageCount : 0,
          createdAt,
          updatedAt,
        };
      });
      onThreads(sortThreadsByRecency(threads));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

/**
 * Loads messages for a specific saved chat thread (one-time read, bounded to 100 messages).
 */
export async function loadThreadMessagesFromFirestore(
  uid: string,
  chatId: string
): Promise<ChatMessage[]> {
  const safeUid = sanitizeDocId(uid, 'user');
  const safeChatId = sanitizeDocId(chatId, 'chat');
  const path = `users/${safeUid}/chats/${safeChatId}/messages`;

  try {
    const q = query(
      collection(db, 'users', safeUid, 'chats', safeChatId, 'messages'),
      where('ownerId', '==', safeUid),
      where('chatId', '==', safeChatId),
      limit(MAX_MESSAGES_PER_THREAD_QUERY)
    );
    const snap = await getDocs(q);

    const messages: ChatMessage[] = snap.docs
      .map((docSnap) => {
        const d = docSnap.data();
        const role: ChatMessage['role'] = d.role === 'assistant' ? 'assistant' : 'user';
        const content = typeof d.content === 'string' ? d.content : '';
        const clientCreatedAt =
          typeof d.clientCreatedAt === 'number' && Number.isFinite(d.clientCreatedAt)
            ? d.clientCreatedAt
            : toEpochMs(d.createdAt, Date.now());
        const sources = Array.isArray(d.sources)
          ? sanitizeSourcesForFirestore(d.sources)
          : undefined;

        const msg: ChatMessage = {
          id: docSnap.id,
          role,
          content,
          createdAt: clientCreatedAt,
          viaVoice: Boolean(d.viaVoice),
        };
        if (sources && sources.length > 0) {
          msg.sources = sources;
          msg.webGrounded = true;
        }
        return msg;
      })
      .filter((m) => m.content.trim().length > 0)
      .sort((a, b) => a.createdAt - b.createdAt);

    return messages;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Atomically writes new turn messages and creates/updates the parent thread doc in one batch.
 * Never called when Temporary Chat mode is active.
 */
export async function persistTurnToFirestore(params: {
  uid: string;
  chatId: string;
  isNewThread: boolean;
  existingTitle?: string;
  allMessages: ChatMessage[];
  newMessages: ChatMessage[];
}): Promise<void> {
  const safeUid = sanitizeDocId(params.uid, 'user');
  const safeChatId = sanitizeDocId(params.chatId, 'chat');
  const chatPath = `users/${safeUid}/chats/${safeChatId}`;

  const nonEmptyNew = params.newMessages.filter((m) => m.content.trim().length > 0);
  if (nonEmptyNew.length === 0) return;

  const title = (params.existingTitle?.trim() || deriveChatTitle(params.allMessages)).slice(
    0,
    MAX_THREAD_TITLE_LENGTH
  );
  const preview = deriveChatPreview(params.allMessages).slice(0, MAX_THREAD_PREVIEW_LENGTH);
  const messageCount = Math.min(
    500,
    params.allMessages.filter((m) => m.content.trim().length > 0).length
  );

  try {
    const batch = writeBatch(db);
    const chatRef = doc(db, 'users', safeUid, 'chats', safeChatId);

    if (params.isNewThread) {
      batch.set(chatRef, {
        id: safeChatId,
        ownerId: safeUid,
        title,
        preview,
        messageCount,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(chatRef, {
        title,
        preview,
        messageCount,
        updatedAt: serverTimestamp(),
      });
    }

    for (const msg of nonEmptyNew) {
      const safeMsgId = sanitizeDocId(msg.id, 'msg');
      const msgRef = doc(db, 'users', safeUid, 'chats', safeChatId, 'messages', safeMsgId);
      batch.set(msgRef, {
        id: safeMsgId,
        chatId: safeChatId,
        ownerId: safeUid,
        role: msg.role,
        content: sanitizeMessageContent(msg.content),
        viaVoice: Boolean(msg.viaVoice),
        sources: sanitizeSourcesForFirestore(msg.sources),
        clientCreatedAt:
          typeof msg.createdAt === 'number' && msg.createdAt > 0 ? msg.createdAt : Date.now(),
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, chatPath);
  }
}

/**
 * Deletes a saved chat thread and its messages atomically in a batch.
 */
export async function deleteThreadFromFirestore(uid: string, chatId: string): Promise<void> {
  const safeUid = sanitizeDocId(uid, 'user');
  const safeChatId = sanitizeDocId(chatId, 'chat');
  const chatPath = `users/${safeUid}/chats/${safeChatId}`;

  try {
    const messagesQuery = query(
      collection(db, 'users', safeUid, 'chats', safeChatId, 'messages'),
      where('ownerId', '==', safeUid),
      where('chatId', '==', safeChatId),
      limit(MAX_MESSAGES_PER_THREAD_QUERY)
    );
    const messagesSnap = await getDocs(messagesQuery);

    const batch = writeBatch(db);
    for (const msgDoc of messagesSnap.docs) {
      batch.delete(msgDoc.ref);
    }
    batch.delete(doc(db, 'users', safeUid, 'chats', safeChatId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, chatPath);
  }
}
