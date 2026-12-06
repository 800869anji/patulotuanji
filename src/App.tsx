import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  AlertCircle,
  ArrowDown,
  EyeOff,
  Loader2,
  LogIn,
  Menu,
  MessageSquareDashed,
  PanelLeft,
  RefreshCw,
  Settings,
  X,
} from 'lucide-react';
import { ChatComposer } from './components/ChatComposer';
import { JarvisLogo } from './components/JarvisLogo';
import { MessageList } from './components/MessageList';
import { WelcomeScreen } from './components/WelcomeScreen';
import { WorkspaceSidebar } from './components/WorkspaceSidebar';
import { auth, googleProvider } from './firebase';
import { useVoiceAssistant } from './hooks/useVoiceAssistant';
import {
  clearAllMemoriesFromFirestore,
  deleteMemoryFromFirestore,
  deleteThreadFromFirestore,
  ensureUserProfile,
  loadThreadMessagesFromFirestore,
  persistTurnToFirestore,
  saveMemoryToFirestore,
  saveUserSettingsToFirestore,
  subscribeRecentChats,
  subscribeUserMemories,
} from './services/firestoreChat';
import type {
  ChatMessage,
  ChatThreadSummary,
  GroundingSource,
  JarvisVoiceName,
  LocalChatThread,
  MemoryCategory,
  MemoryItem,
  ResponseDepth,
  UserSettings,
  WorkspaceTab,
} from './types/chat';
import { buildApiMessages, parseSseBuffer, validateUserMessage } from './utils/chatLogic';
import { createThreadId } from './utils/chatThreads';
import {
  createMemoryId,
  isDuplicateMemory,
  mergeNewMemories,
  normalizeMemoryContent,
} from './utils/memory';
import {
  clampSpeakingRate,
  loadLocalWorkspace,
  saveLocalWorkspace,
  upsertLocalThread,
} from './utils/storage';
import { formatConversationMarkdown, parseVoiceCommand } from './utils/voiceCommands';

function createMessageId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

const PREVIEW_MESSAGE_ID = '__voice_preview__';
const CLIENT_STREAM_INACTIVITY_MS = 35_000;
const DUPLICATE_SUBMIT_WINDOW_MS = 800;

function getInitialDesktopSidebarOpen(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth >= 1024;
}

export default function App() {
  const initialWorkspaceRef = useRef(
    loadLocalWorkspace(typeof window !== 'undefined' ? window.localStorage : null)
  );

  // Auth state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);

  // Sidebar / navigation state
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(getInitialDesktopSidebarOpen);
  const [sidebarTab, setSidebarTab] = useState<WorkspaceTab>('recent');

  // Saved chats & memories (guest local vs cloud Firestore) + Temporary Chat state
  const [localThreads, setLocalThreads] = useState<LocalChatThread[]>(
    () => initialWorkspaceRef.current.threads
  );
  const [cloudThreads, setCloudThreads] = useState<ChatThreadSummary[]>([]);
  const [localMemories, setLocalMemories] = useState<MemoryItem[]>(
    () => initialWorkspaceRef.current.memories
  );
  const [cloudMemories, setCloudMemories] = useState<MemoryItem[]>([]);
  const [isLoadingThreads, setIsLoadingThreads] = useState(false);
  const [isLoadingThreadMessages, setIsLoadingThreadMessages] = useState(false);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(
    () => initialWorkspaceRef.current.activeThreadId
  );
  const [isTemporaryChat, setIsTemporaryChat] = useState(false);

  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    const activeId = initialWorkspaceRef.current.activeThreadId;
    if (!activeId) return [];
    const found = initialWorkspaceRef.current.threads.find((t) => t.id === activeId);
    return found ? found.messages : [];
  });
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isWebSearchPending, setIsWebSearchPending] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedMessages, setLastFailedMessages] = useState<ChatMessage[] | null>(null);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);

  // Settings & assistant controls
  const [webSearch, setWebSearch] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState<boolean>(
    () => initialWorkspaceRef.current.settings.autoSpeak
  );
  const [depth, setDepth] = useState<ResponseDepth>(
    () => initialWorkspaceRef.current.settings.depth
  );
  const [voiceName, setVoiceName] = useState<JarvisVoiceName>(
    () => initialWorkspaceRef.current.settings.voiceName
  );
  const [speakingRate, setSpeakingRate] = useState<number>(
    () => initialWorkspaceRef.current.settings.speakingRate
  );
  const [architectMode, setArchitectMode] = useState<boolean>(
    () => initialWorkspaceRef.current.settings.architectMode
  );
  const [memoryEnabled, setMemoryEnabled] = useState<boolean>(
    () => initialWorkspaceRef.current.settings.memoryEnabled
  );
  const [commandFeedback, setCommandFeedback] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const scrollContainerRef = useRef<HTMLElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const shouldAutoScrollRef = useRef(true);
  const feedbackTimerRef = useRef<number | null>(null);
  const lastCloudSettingsJsonRef = useRef<string | null>(null);
  const cloudProfileReadyRef = useRef(false);

  // Synchronous submission lock & duplicate-message guard
  const isSubmittingRef = useRef(false);
  const lastSubmissionRef = useRef<{ text: string; at: number } | null>(null);

  const userRef = useRef<User | null>(user);
  const webSearchRef = useRef(webSearch);
  const depthRef = useRef(depth);
  const autoSpeakRef = useRef(autoSpeak);
  const voiceNameRef = useRef(voiceName);
  const speakingRateRef = useRef(speakingRate);
  const architectModeRef = useRef(architectMode);
  const memoryEnabledRef = useRef(memoryEnabled);
  const messagesRef = useRef(messages);
  const activeThreadIdRef = useRef(activeThreadId);
  const isTemporaryChatRef = useRef(isTemporaryChat);
  const cloudThreadsRef = useRef(cloudThreads);

  const activeMemories: MemoryItem[] = useMemo(
    () => (user ? cloudMemories : localMemories),
    [user, cloudMemories, localMemories]
  );
  const activeMemoriesRef = useRef<MemoryItem[]>(activeMemories);

  userRef.current = user;
  webSearchRef.current = webSearch;
  depthRef.current = depth;
  autoSpeakRef.current = autoSpeak;
  voiceNameRef.current = voiceName;
  speakingRateRef.current = speakingRate;
  architectModeRef.current = architectMode;
  memoryEnabledRef.current = memoryEnabled;
  messagesRef.current = messages;
  activeThreadIdRef.current = activeThreadId;
  isTemporaryChatRef.current = isTemporaryChat;
  cloudThreadsRef.current = cloudThreads;
  activeMemoriesRef.current = activeMemories;

  const currentSettings: UserSettings = useMemo(
    () => ({
      depth,
      voiceName,
      autoSpeak,
      architectMode,
      memoryEnabled,
      speakingRate,
    }),
    [depth, voiceName, autoSpeak, architectMode, memoryEnabled, speakingRate]
  );

  const recentThreads: ChatThreadSummary[] = useMemo(
    () => (user ? cloudThreads : localThreads),
    [user, cloudThreads, localThreads]
  );

  const showFeedback = useCallback((message: string) => {
    setCommandFeedback(message);
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setCommandFeedback(null);
      feedbackTimerRef.current = null;
    }, 4500);
  }, []);

  // Firebase Auth state listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  // Load cloud profile/settings & subscribe to cloud Recent Chats + Memories when signed in
  useEffect(() => {
    if (!authReady) return;

    if (!user) {
      cloudProfileReadyRef.current = false;
      lastCloudSettingsJsonRef.current = null;
      setCloudThreads([]);
      setCloudMemories([]);
      setIsLoadingThreads(false);
      return;
    }

    let cancelled = false;
    setIsLoadingThreads(true);

    if (!isTemporaryChatRef.current) {
      setActiveThreadId(null);
      setMessages([]);
    }

    const fallback: UserSettings = {
      depth: depthRef.current,
      voiceName: voiceNameRef.current,
      autoSpeak: autoSpeakRef.current,
      architectMode: architectModeRef.current,
      memoryEnabled: memoryEnabledRef.current,
      speakingRate: speakingRateRef.current,
    };

    void ensureUserProfile(user, fallback)
      .then((syncedSettings) => {
        if (cancelled) return;
        lastCloudSettingsJsonRef.current = JSON.stringify(syncedSettings);
        cloudProfileReadyRef.current = true;
        setDepth(syncedSettings.depth);
        setVoiceName(syncedSettings.voiceName);
        setAutoSpeak(syncedSettings.autoSpeak);
        setArchitectMode(syncedSettings.architectMode);
        setMemoryEnabled(syncedSettings.memoryEnabled);
        setSpeakingRate(syncedSettings.speakingRate);
      })
      .catch(() => {
        if (!cancelled) {
          setError('Unable to sync account settings right now. Your chats still work locally.');
        }
      });

    const unsubChats = subscribeRecentChats(
      user.uid,
      (threads) => {
        if (cancelled) return;
        setCloudThreads(threads);
        setIsLoadingThreads(false);
      },
      () => {
        if (!cancelled) {
          setIsLoadingThreads(false);
          setError('Unable to load recent chats from your account.');
        }
      }
    );

    const unsubMemories = subscribeUserMemories(
      user.uid,
      (memories) => {
        if (cancelled) return;
        setCloudMemories(memories);
      },
      () => {
        // Non-fatal if memories fail to stream
      }
    );

    return () => {
      cancelled = true;
      unsubChats();
      unsubMemories();
    };
  }, [authReady, user]);

  // Debounced cloud settings sync (skips no-ops to protect Firestore write quota)
  useEffect(() => {
    if (!user || !cloudProfileReadyRef.current) return;
    const serialized = JSON.stringify(currentSettings);
    if (serialized === lastCloudSettingsJsonRef.current) return;

    const timer = window.setTimeout(() => {
      void saveUserSettingsToFirestore(user, currentSettings)
        .then(() => {
          lastCloudSettingsJsonRef.current = serialized;
        })
        .catch(() => {
          setError('Could not save settings to your account. Please try again.');
        });
    }, 800);

    return () => window.clearTimeout(timer);
  }, [user, currentSettings]);

  // Persist local guest workspace (threads + memories + settings) — NEVER saves temporary chats
  useEffect(() => {
    if (typeof window === 'undefined' || user) return;
    saveLocalWorkspace(window.localStorage, {
      threads: localThreads,
      activeThreadId: isTemporaryChat ? null : activeThreadId,
      memories: localMemories,
      settings: currentSettings,
    });
  }, [user, localThreads, localMemories, activeThreadId, isTemporaryChat, currentSettings]);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 96;
    shouldAutoScrollRef.current = nearBottom;
    setShowScrollToBottom(!nearBottom && messages.length > 0);
  }, [messages.length]);

  useEffect(() => {
    if (shouldAutoScrollRef.current) {
      scrollToBottom(isLoading ? 'auto' : 'smooth');
    }
  }, [messages, isLoading, scrollToBottom]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const extractAndPersistMemories = useCallback(
    async (userMessage: string, assistantReply: string) => {
      if (!memoryEnabledRef.current || isTemporaryChatRef.current) return;

      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 12_000);
      try {
        const existingList = activeMemoriesRef.current.map((m) => m.content);
        const res = await fetch('/api/memory/extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userMessage,
            assistantReply,
            existingMemories: existingList,
          }),
          signal: controller.signal,
        });
        if (!res.ok) return;

        const data = (await res.json()) as {
          memories?: Array<{ content: string; category?: MemoryCategory }>;
        };
        if (!Array.isArray(data.memories) || data.memories.length === 0) return;

        const { merged, added } = mergeNewMemories(
          activeMemoriesRef.current,
          data.memories.map((m) => ({
            content: m.content,
            category: m.category,
            source: 'auto' as const,
          }))
        );
        if (added.length === 0) return;

        const currentUser = userRef.current;
        if (currentUser) {
          for (const item of added) {
            await saveMemoryToFirestore(currentUser.uid, item).catch(() => {});
          }
        } else {
          setLocalMemories(merged);
        }

        const preview = added[0].content;
        showFeedback(
          added.length === 1
            ? `Saved to memory: ${preview}`
            : `Saved ${added.length} facts to memory.`
        );
      } catch {
        // Non-blocking background extraction
      } finally {
        window.clearTimeout(timeoutId);
      }
    },
    [showFeedback]
  );

  const speakAfterStreamRef = useRef<
    (messageId: string, text: string, voice: JarvisVoiceName) => void
  >(() => {});

  const streamConversation = useCallback(
    async (
      conversationSnapshot: ChatMessage[],
      options?: { speakReply?: boolean; depthOverride?: ResponseDepth; webSearchOverride?: boolean }
    ) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const assistantId = createMessageId('assistant');
      const placeholderAssistant: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        createdAt: Date.now(),
      };

      const activeWebSearch = options?.webSearchOverride ?? webSearchRef.current;
      const activeDepth = options?.depthOverride ?? depthRef.current;
      const shouldSpeak = options?.speakReply ?? autoSpeakRef.current;
      const startedInTemporaryMode = isTemporaryChatRef.current;
      const latestUserMessage = conversationSnapshot[conversationSnapshot.length - 1];
      const promptMemories =
        memoryEnabledRef.current && !startedInTemporaryMode
          ? activeMemoriesRef.current.map((m) => m.content)
          : [];

      let timedOut = false;
      let inactivityTimer: number | null = null;
      const resetInactivityWatchdog = () => {
        if (inactivityTimer !== null) {
          window.clearTimeout(inactivityTimer);
        }
        inactivityTimer = window.setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, CLIENT_STREAM_INACTIVITY_MS);
      };

      isSubmittingRef.current = true;
      setError(null);
      setLastFailedMessages(null);
      setIsLoading(true);
      setIsWebSearchPending(activeWebSearch);
      setStreamingMessageId(assistantId);
      shouldAutoScrollRef.current = true;
      setMessages([...conversationSnapshot, placeholderAssistant]);
      resetInactivityWatchdog();

      try {
        const response = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: buildApiMessages(conversationSnapshot),
            webSearch: activeWebSearch,
            depth: activeDepth,
            architectMode: architectModeRef.current,
            memories: promptMemories,
          }),
          signal: controller.signal,
        });

        resetInactivityWatchdog();

        if (!response.ok) {
          let serverError = `Request failed (${response.status}). Please try again.`;
          try {
            const data = (await response.json()) as { error?: string };
            if (data?.error) serverError = data.error;
          } catch {
            // Use fallback error
          }
          throw new Error(serverError);
        }

        if (!response.body) {
          throw new Error('Unable to read the response stream. Please try again.');
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let accumulatedText = '';
        let collectedSources: GroundingSource[] | undefined;
        let webGrounded = false;
        let streamError: string | null = null;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          resetInactivityWatchdog();

          buffer += decoder.decode(value, { stream: true });
          const { events, remaining } = parseSseBuffer(buffer);
          buffer = remaining;

          for (const evt of events) {
            if (evt.type === 'chunk') {
              accumulatedText += evt.text;
              const currentText = accumulatedText;
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, content: currentText } : m))
              );
            } else if (evt.type === 'sources') {
              collectedSources = evt.sources;
              webGrounded = true;
              const sources = evt.sources;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, sources, webGrounded: true } : m
                )
              );
            } else if (evt.type === 'meta') {
              webGrounded = evt.webGrounded;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, webGrounded: evt.webGrounded } : m
                )
              );
            } else if (evt.type === 'error') {
              streamError = evt.error;
            }
          }

          if (streamError) {
            break;
          }
        }

        if (streamError) {
          throw new Error(streamError);
        }

        if (!accumulatedText.trim() && !controller.signal.aborted) {
          throw new Error('JARVIS returned an empty response. Please try again.');
        }

        const completedAssistant: ChatMessage = {
          ...placeholderAssistant,
          content: accumulatedText,
          createdAt: Date.now(),
          ...(collectedSources && collectedSources.length > 0 ? { sources: collectedSources } : {}),
          ...(webGrounded ? { webGrounded: true } : {}),
        };
        const completedConversation = [...conversationSnapshot, completedAssistant];

        setMessages(completedConversation);

        // Persist completed turn & extract durable memories ONLY when NOT in Temporary Chat mode
        if (!startedInTemporaryMode && !controller.signal.aborted) {
          const existingThreadId = activeThreadIdRef.current;
          const threadId = existingThreadId ?? createThreadId();
          const isNewThread = !existingThreadId;

          if (isNewThread) {
            setActiveThreadId(threadId);
            activeThreadIdRef.current = threadId;
          }

          const currentUser = userRef.current;
          if (currentUser) {
            const existingSummary = cloudThreadsRef.current.find((t) => t.id === threadId);
            const newTurnMessages = latestUserMessage
              ? [latestUserMessage, completedAssistant]
              : [completedAssistant];
            void persistTurnToFirestore({
              uid: currentUser.uid,
              chatId: threadId,
              isNewThread,
              existingTitle: existingSummary?.title,
              allMessages: completedConversation,
              newMessages: newTurnMessages,
            }).catch(() => {
              setError('Your reply was received, but cloud sync failed for this turn.');
            });
          } else {
            setLocalThreads((prev) => upsertLocalThread(prev, threadId, completedConversation));
          }

          if (latestUserMessage && memoryEnabledRef.current) {
            void extractAndPersistMemories(latestUserMessage.content, accumulatedText);
          }
        }

        if (shouldSpeak && accumulatedText.trim() && !controller.signal.aborted) {
          speakAfterStreamRef.current(assistantId, accumulatedText, voiceNameRef.current);
        }
      } catch (err) {
        if (controller.signal.aborted && !timedOut) {
          setMessages((prev) =>
            prev.filter((m) => !(m.id === assistantId && m.content.trim().length === 0))
          );
          return;
        }

        const message = timedOut
          ? 'JARVIS timed out waiting for a response. Please tap Retry to try again.'
          : err instanceof Error && err.message
            ? err.message
            : 'Unable to reach JARVIS right now. Please check your connection and try again.';

        setMessages(conversationSnapshot);
        setError(message);
        setLastFailedMessages(conversationSnapshot);
      } finally {
        if (inactivityTimer !== null) {
          window.clearTimeout(inactivityTimer);
        }
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        isSubmittingRef.current = false;
        setIsLoading(false);
        setIsWebSearchPending(false);
        setStreamingMessageId(null);
      }
    },
    [extractAndPersistMemories]
  );

  const handleExportChat = useCallback(() => {
    const current = messagesRef.current;
    if (current.length === 0) return;

    const markdown = formatConversationMarkdown(current);
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `jarvis-chat-${new Date().toISOString().slice(0, 10)}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showFeedback('Conversation exported as Markdown.');
  }, [showFeedback]);

  const handleSendText = useCallback(
    (
      rawText: string,
      options?: { viaVoice?: boolean; speakReply?: boolean; depthOverride?: ResponseDepth }
    ) => {
      if (isLoading || isSubmittingRef.current) return;

      const validation = validateUserMessage(rawText);
      if (!validation.valid || !validation.trimmed) {
        setError(validation.error ?? 'Please enter a message before sending.');
        return;
      }

      // Guard against rapid duplicate submissions (double-click or rapid double Enter)
      const now = Date.now();
      if (
        lastSubmissionRef.current &&
        lastSubmissionRef.current.text === validation.trimmed &&
        now - lastSubmissionRef.current.at < DUPLICATE_SUBMIT_WINDOW_MS
      ) {
        return;
      }
      lastSubmissionRef.current = { text: validation.trimmed, at: now };
      isSubmittingRef.current = true;

      const userMessage: ChatMessage = {
        id: createMessageId('user'),
        role: 'user',
        content: validation.trimmed,
        createdAt: now,
        viaVoice: options?.viaVoice,
      };

      const nextConversation = [...messagesRef.current, userMessage];
      setInput('');
      void streamConversation(nextConversation, {
        speakReply: options?.speakReply,
        depthOverride: options?.depthOverride,
      });
    },
    [isLoading, streamConversation]
  );

  const handleNewChatRef = useRef<() => void>(() => {});
  const stopSpeakingRef = useRef<() => void>(() => {});

  const handleVoiceTranscript = useCallback(
    (transcript: string) => {
      const action = parseVoiceCommand(transcript);

      switch (action.kind) {
        case 'new_chat':
          handleNewChatRef.current();
          showFeedback('Voice command: Started a new chat.');
          return;
        case 'set_web_search':
          setWebSearch(action.enabled);
          showFeedback(
            action.enabled ? 'Voice command: Web search enabled.' : 'Voice command: Web search disabled.'
          );
          return;
        case 'set_auto_speak':
          setAutoSpeak(action.enabled);
          if (!action.enabled) {
            stopSpeakingRef.current();
          }
          showFeedback(
            action.enabled
              ? 'Voice command: Spoken replies enabled.'
              : 'Voice command: Spoken replies muted.'
          );
          return;
        case 'stop_speaking':
          stopSpeakingRef.current();
          showFeedback('Voice command: Stopped speaking.');
          return;
        case 'set_depth':
          setDepth(action.depth);
          showFeedback(`Voice command: Switched to ${action.depth} mode.`);
          return;
        case 'export_chat':
          if (messagesRef.current.length > 0) {
            handleExportChat();
          } else {
            showFeedback('Voice command: Nothing to export yet.');
          }
          return;
        case 'open_info':
          setSidebarTab('settings');
          setIsSidebarOpen(true);
          return;
        case 'send_prompt':
          if (action.text) {
            handleSendText(action.text, { viaVoice: true, speakReply: true });
          }
          return;
      }
    },
    [handleExportChat, handleSendText, showFeedback]
  );

  const voice = useVoiceAssistant({
    speakingRate,
    onTranscript: handleVoiceTranscript,
    onError: (msg) => setError(msg),
  });

  speakAfterStreamRef.current = voice.speakMessage;
  stopSpeakingRef.current = voice.stopSpeaking;

  const resetActiveCanvas = useCallback(() => {
    abortControllerRef.current?.abort();
    isSubmittingRef.current = false;
    voice.stopSpeaking();
    setMessages([]);
    setInput('');
    setError(null);
    setLastFailedMessages(null);
    setIsLoading(false);
    setIsWebSearchPending(false);
    setStreamingMessageId(null);
    setShowScrollToBottom(false);
  }, [voice]);

  const handleNewChat = useCallback(() => {
    resetActiveCanvas();
    setIsTemporaryChat(false);
    setActiveThreadId(null);
    inputRef.current?.focus();
  }, [resetActiveCanvas]);

  handleNewChatRef.current = handleNewChat;

  const handleStartTemporaryChat = useCallback(() => {
    resetActiveCanvas();
    setIsTemporaryChat(true);
    setActiveThreadId(null);
    inputRef.current?.focus();
  }, [resetActiveCanvas]);

  const handleToggleTemporaryChat = useCallback(() => {
    if (isTemporaryChat) {
      handleNewChat();
    } else {
      handleStartTemporaryChat();
    }
  }, [isTemporaryChat, handleNewChat, handleStartTemporaryChat]);

  const handleSelectThread = useCallback(
    (threadId: string) => {
      abortControllerRef.current?.abort();
      isSubmittingRef.current = false;
      voice.stopSpeaking();
      setIsTemporaryChat(false);
      setActiveThreadId(threadId);
      setError(null);
      setLastFailedMessages(null);
      setIsLoading(false);
      setIsWebSearchPending(false);
      setStreamingMessageId(null);
      setShowScrollToBottom(false);

      if (user) {
        setIsLoadingThreadMessages(true);
        setMessages([]);
        void loadThreadMessagesFromFirestore(user.uid, threadId)
          .then((loaded) => {
            if (activeThreadIdRef.current === threadId) {
              setMessages(loaded);
            }
          })
          .catch(() => {
            setError('Unable to load messages for this chat.');
          })
          .finally(() => {
            setIsLoadingThreadMessages(false);
          });
      } else {
        const found = localThreads.find((t) => t.id === threadId);
        setMessages(found ? found.messages : []);
      }
    },
    [user, localThreads, voice]
  );

  const handleDeleteThread = useCallback(
    (threadId: string) => {
      if (activeThreadId === threadId && !isTemporaryChat) {
        resetActiveCanvas();
        setActiveThreadId(null);
      }

      if (user) {
        void deleteThreadFromFirestore(user.uid, threadId)
          .then(() => {
            showFeedback('Chat removed from Recent Chats.');
          })
          .catch(() => {
            setError('Could not delete that chat right now.');
          });
      } else {
        setLocalThreads((prev) => prev.filter((t) => t.id !== threadId));
        showFeedback('Chat removed from Recent Chats.');
      }
    },
    [activeThreadId, isTemporaryChat, resetActiveCanvas, showFeedback, user]
  );

  const handleAddMemory = useCallback(
    (rawContent: string) => {
      const content = normalizeMemoryContent(rawContent);
      if (!content) return;

      if (isDuplicateMemory(activeMemoriesRef.current, content)) {
        showFeedback('That memory is already saved.');
        return;
      }

      const now = Date.now();
      const item: MemoryItem = {
        id: createMemoryId(),
        content,
        category: 'context',
        source: 'manual',
        createdAt: now,
        updatedAt: now,
      };

      if (user) {
        void saveMemoryToFirestore(user.uid, item)
          .then(() => {
            showFeedback('Memory saved to your account.');
          })
          .catch(() => {
            setError('Could not save that memory right now.');
          });
      } else {
        setLocalMemories((prev) => [item, ...prev]);
        showFeedback('Memory saved locally.');
      }
    },
    [showFeedback, user]
  );

  const handleDeleteMemory = useCallback(
    (memoryId: string) => {
      if (user) {
        void deleteMemoryFromFirestore(user.uid, memoryId)
          .then(() => {
            showFeedback('Memory deleted.');
          })
          .catch(() => {
            setError('Could not delete that memory right now.');
          });
      } else {
        setLocalMemories((prev) => prev.filter((m) => m.id !== memoryId));
        showFeedback('Memory deleted.');
      }
    },
    [showFeedback, user]
  );

  const handleClearMemories = useCallback(() => {
    if (user) {
      void clearAllMemoriesFromFirestore(user.uid)
        .then(() => {
          showFeedback('All memories cleared.');
        })
        .catch(() => {
          setError('Could not clear memories right now.');
        });
    } else {
      setLocalMemories([]);
      showFeedback('All memories cleared.');
    }
  }, [showFeedback, user]);

  const handleSignIn = useCallback(async () => {
    if (isSigningIn) return;
    setIsSigningIn(true);
    setError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      showFeedback('Signed in with Google. Recent chats, memories, and settings now sync.');
    } catch (err) {
      const code =
        typeof err === 'object' && err && 'code' in err
          ? String((err as { code: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        // User intentionally dismissed login popup
      } else if (code === 'auth/popup-blocked') {
        setError('Your browser blocked the sign-in popup. Please allow popups and try again.');
      } else {
        setError('Unable to complete Google sign-in right now. Please try again.');
      }
    } finally {
      setIsSigningIn(false);
    }
  }, [isSigningIn, showFeedback]);

  const handleSignOut = useCallback(async () => {
    try {
      resetActiveCanvas();
      setActiveThreadId(null);
      setIsTemporaryChat(false);
      await signOut(auth);
      const guestWorkspace = loadLocalWorkspace(
        typeof window !== 'undefined' ? window.localStorage : null
      );
      setLocalThreads(guestWorkspace.threads);
      setLocalMemories(guestWorkspace.memories);
      setDepth(guestWorkspace.settings.depth);
      setVoiceName(guestWorkspace.settings.voiceName);
      setAutoSpeak(guestWorkspace.settings.autoSpeak);
      setArchitectMode(guestWorkspace.settings.architectMode);
      setMemoryEnabled(guestWorkspace.settings.memoryEnabled);
      setSpeakingRate(guestWorkspace.settings.speakingRate);
      showFeedback('Signed out.');
    } catch {
      setError('Could not sign out right now. Please try again.');
    }
  }, [resetActiveCanvas, showFeedback]);

  const handleOpenSettings = useCallback(() => {
    setSidebarTab('settings');
    setIsSidebarOpen(true);
  }, []);

  const handleSubmit = useCallback(() => {
    handleSendText(input);
  }, [handleSendText, input]);

  const handleStop = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  const handleRetry = useCallback(() => {
    if (!lastFailedMessages || isLoading || isSubmittingRef.current) return;
    void streamConversation(lastFailedMessages);
  }, [lastFailedMessages, isLoading, streamConversation]);

  const handleExplainMore = useCallback(
    (_message: ChatMessage) => {
      handleSendText(
        'Please expand on your previous response with more detailed information, practical examples, and key takeaways.',
        { depthOverride: 'detailed' }
      );
    },
    [handleSendText]
  );

  const handlePreviewVoice = useCallback(
    (selectedVoice: JarvisVoiceName) => {
      void voice.speakMessage(
        PREVIEW_MESSAGE_ID,
        'Hello, I am JARVIS, your personal AI assistant. Ready whenever you are.',
        selectedVoice
      );
    },
    [voice]
  );

  const hasMessages = messages.length > 0;
  const userInitial = (user?.displayName || user?.email || 'U').trim().charAt(0).toUpperCase();

  return (
    <div className="relative flex h-[100dvh] w-full overflow-hidden bg-[#070B14] text-slate-100">
      {/* Subtle architectural blue ambient horizon */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_at_top,_rgba(56,189,248,0.09)_0%,_rgba(37,99,235,0.03)_42%,_rgba(7,11,20,0)_74%)]"
      />

      {/* Skip link for keyboard & screen-reader users */}
      <a
        href="#jarvis-message-input"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-blue-600 focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to message input
      </a>

      {/* Recent Chats & Settings Sidebar / Mobile Drawer */}
      <WorkspaceSidebar
        isOpen={isSidebarOpen}
        onCloseMobile={() => {
          if (typeof window !== 'undefined' && window.innerWidth < 1024) {
            setIsSidebarOpen(false);
          }
        }}
        activeTab={sidebarTab}
        onChangeTab={setSidebarTab}
        user={user}
        authReady={authReady}
        isSigningIn={isSigningIn}
        onSignIn={() => void handleSignIn()}
        onSignOut={() => void handleSignOut()}
        threads={recentThreads}
        isLoadingThreads={isLoadingThreads}
        activeThreadId={activeThreadId}
        isTemporaryChat={isTemporaryChat}
        onSelectThread={handleSelectThread}
        onNewChat={handleNewChat}
        onStartTemporaryChat={handleStartTemporaryChat}
        onDeleteThread={handleDeleteThread}
        architectMode={architectMode}
        onToggleArchitectMode={() => setArchitectMode((prev) => !prev)}
        memoryEnabled={memoryEnabled}
        onToggleMemoryEnabled={() => setMemoryEnabled((prev) => !prev)}
        memories={activeMemories}
        onAddMemory={handleAddMemory}
        onDeleteMemory={handleDeleteMemory}
        onClearMemories={handleClearMemories}
        depth={depth}
        onChangeDepth={setDepth}
        autoSpeak={autoSpeak}
        onToggleAutoSpeak={() => {
          setAutoSpeak((prev) => {
            if (prev) voice.stopSpeaking();
            return !prev;
          });
        }}
        voiceName={voiceName}
        onSelectVoice={setVoiceName}
        speakingRate={speakingRate}
        onChangeSpeakingRate={(rate) => setSpeakingRate(clampSpeakingRate(rate))}
        onPreviewVoice={handlePreviewVoice}
        isPreviewLoading={voice.loadingAudioMessageId === PREVIEW_MESSAGE_ID}
        isPreviewPlaying={voice.speakingMessageId === PREVIEW_MESSAGE_ID}
        canExport={hasMessages}
        onExportChat={handleExportChat}
      />

      {/* Main Assistant Column */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Compact responsive top bar */}
        <header className="sticky top-0 z-20 flex h-[52px] shrink-0 items-center justify-between gap-2 border-b border-slate-800/75 bg-[#070B14]/90 px-3 backdrop-blur-md sm:h-14 sm:px-5">
          <div className="flex items-center gap-2 whitespace-nowrap shrink-0">
            <button
              type="button"
              onClick={() => setIsSidebarOpen((prev) => !prev)}
              aria-label="Toggle recent chats and settings"
              aria-expanded={isSidebarOpen}
              data-testid="sidebar-toggle-button"
              className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl border border-slate-800 bg-[#0D1424] text-slate-300 transition-colors hover:border-sky-400/35 hover:bg-[#121D33] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 sm:min-h-[38px] sm:min-w-[38px]"
            >
              <Menu className="h-4 w-4 lg:hidden" aria-hidden="true" />
              <PanelLeft className="hidden h-4 w-4 lg:block" aria-hidden="true" />
            </button>

            <JarvisLogo
              size={25}
              active={
                isLoading || voice.voiceState === 'recording' || Boolean(voice.speakingMessageId)
              }
            />
            <span className="font-display text-sm font-semibold tracking-[0.16em] text-slate-50 sm:text-base">
              JARVIS
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 sm:gap-2">
            {/* Temporary Chat toggle */}
            <button
              type="button"
              onClick={handleToggleTemporaryChat}
              aria-pressed={isTemporaryChat}
              data-testid="temporary-chat-toggle"
              className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 whitespace-nowrap shrink-0 sm:min-h-[38px] sm:px-3 sm:text-[13px] ${
                isTemporaryChat
                  ? 'border-dashed border-sky-400/75 bg-sky-500/15 text-sky-200 hover:bg-sky-500/22'
                  : 'border-slate-800 bg-[#0D1424] text-slate-300 hover:border-sky-400/35 hover:bg-[#121D33] hover:text-white'
              }`}
            >
              <MessageSquareDashed className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
              <span className="sm:hidden">Temp</span>
              <span className="hidden sm:inline">Temporary</span>
            </button>

            {/* Direct Settings shortcut */}
            <button
              type="button"
              onClick={handleOpenSettings}
              aria-label="Open settings"
              data-testid="header-settings-button"
              className="inline-flex min-h-[42px] min-w-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-800 bg-[#0D1424] px-2.5 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-sky-400/35 hover:bg-[#121D33] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 whitespace-nowrap shrink-0 sm:min-h-[38px] sm:min-w-0 sm:px-3 sm:text-[13px]"
            >
              <Settings className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
              <span className="hidden sm:inline">Settings</span>
            </button>

            {/* Login / Account button */}
            {user ? (
              <button
                type="button"
                onClick={handleOpenSettings}
                aria-label={`Account settings for ${user.displayName || user.email || 'user'}`}
                data-testid="header-account-button"
                className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl border border-sky-400/35 bg-[#0D1424] p-1 transition-colors hover:border-sky-400/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 sm:min-h-[38px] sm:min-w-[38px]"
              >
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="h-7 w-7 rounded-lg object-cover"
                  />
                ) : (
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/20 font-display text-xs font-semibold text-sky-200">
                    {userInitial}
                  </span>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSignIn()}
                disabled={isSigningIn}
                data-testid="header-signin-button"
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 whitespace-nowrap shrink-0 disabled:opacity-60 sm:min-h-[38px] sm:px-3.5 sm:text-[13px]"
              >
                {isSigningIn ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Sign in</span>
              </button>
            )}
          </div>
        </header>

        {/* Temporary Chat unmistakable indicator banner */}
        {isTemporaryChat && (
          <div
            data-testid="temporary-chat-banner"
            className="relative z-10 border-b border-dashed border-sky-400/30 bg-[#0A1326]/95 px-4 py-2"
          >
            <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2 text-xs text-sky-200">
                <EyeOff className="h-3.5 w-3.5 shrink-0 text-sky-400" aria-hidden="true" />
                <p className="truncate sm:whitespace-normal">
                  <strong className="font-semibold text-sky-100">Temporary Chat</strong>
                  <span className="hidden text-slate-300 sm:inline">
                    {' '}
                    — Not saved to Recent Chats, memory, or your account.
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={handleNewChat}
                className="shrink-0 rounded-lg border border-sky-400/35 bg-sky-500/12 px-2.5 py-1 text-[11px] font-medium text-sky-200 transition-colors hover:bg-sky-500/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 whitespace-nowrap"
              >
                Exit temporary
              </button>
            </div>
          </div>
        )}

        {/* Main scrollable conversation canvas */}
        <main
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="relative z-10 flex flex-1 flex-col overflow-y-auto overscroll-y-contain"
        >
          {isLoadingThreadMessages ? (
            <div className="flex flex-1 items-center justify-center px-4 text-sm text-slate-400">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-sky-400" aria-hidden="true" />
              <span>Loading conversation…</span>
            </div>
          ) : hasMessages ? (
            <MessageList
              messages={messages}
              isLoading={isLoading}
              isWebSearchPending={isWebSearchPending}
              streamingMessageId={streamingMessageId}
              speakingMessageId={voice.speakingMessageId}
              loadingAudioMessageId={voice.loadingAudioMessageId}
              onSpeakMessage={(id, content) => void voice.speakMessage(id, content, voiceName)}
              onExplainMore={handleExplainMore}
            />
          ) : (
            <WelcomeScreen onSelectPrompt={(p) => handleSendText(p)} disabled={isLoading} />
          )}
        </main>

        {/* Scroll-to-latest floating helper when user scrolls up */}
        {showScrollToBottom && (
          <div className="pointer-events-none absolute inset-x-0 bottom-32 z-20 flex justify-center px-4">
            <button
              type="button"
              onClick={() => {
                shouldAutoScrollRef.current = true;
                scrollToBottom('smooth');
                setShowScrollToBottom(false);
              }}
              aria-label="Scroll to latest message"
              className="pointer-events-auto inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-slate-700/90 bg-[#0D1424]/95 px-3.5 py-2 text-xs font-medium text-slate-200 shadow-lg transition-colors hover:border-sky-400/40 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
            >
              <ArrowDown className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
              <span>Latest</span>
            </button>
          </div>
        )}

        {/* Accessible error banner with retry & dismiss */}
        {error && (
          <div className="relative z-20 mx-auto w-full max-w-3xl px-3 pb-2.5 sm:px-6">
            <div
              role="alert"
              data-testid="chat-error-banner"
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-500/35 bg-red-950/55 px-4 py-3 text-sm text-red-100"
            >
              <div className="flex min-w-0 flex-1 items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
                <p className="leading-snug">{error}</p>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {lastFailedMessages && webSearch && (
                  <button
                    type="button"
                    onClick={() => {
                      setWebSearch(false);
                      void streamConversation(lastFailedMessages, { webSearchOverride: false });
                    }}
                    disabled={isLoading}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-100 transition-colors hover:bg-sky-500/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 whitespace-nowrap shrink-0"
                  >
                    <span>Retry without search</span>
                  </button>
                )}
                {lastFailedMessages && (
                  <button
                    type="button"
                    onClick={handleRetry}
                    disabled={isLoading}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-400/35 bg-red-500/15 px-3 py-1.5 text-xs font-medium text-red-100 transition-colors hover:bg-red-500/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400 whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Retry</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setLastFailedMessages(null);
                  }}
                  aria-label="Dismiss error"
                  className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-red-300 transition-colors hover:bg-red-500/20 hover:text-red-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Bottom message input composer with voice & search controls */}
        <ChatComposer
          value={input}
          onChange={setInput}
          onSubmit={handleSubmit}
          onStop={handleStop}
          isLoading={isLoading}
          webSearch={webSearch}
          onToggleWebSearch={() => setWebSearch((prev) => !prev)}
          autoSpeak={autoSpeak}
          onToggleAutoSpeak={() => {
            setAutoSpeak((prev) => {
              if (prev) voice.stopSpeaking();
              return !prev;
            });
          }}
          depth={depth}
          onChangeDepth={setDepth}
          voiceState={voice.voiceState}
          recordingSeconds={voice.recordingSeconds}
          onStartRecording={() => void voice.startRecording()}
          onStopRecording={voice.stopAndTranscribe}
          onCancelRecording={voice.cancelRecording}
          commandFeedback={commandFeedback}
          onDismissCommandFeedback={() => setCommandFeedback(null)}
          inputRef={inputRef}
        />
      </div>
    </div>
  );
}
