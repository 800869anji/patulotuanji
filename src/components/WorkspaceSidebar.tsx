import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Brain,
  Cloud,
  Download,
  EyeOff,
  HardDrive,
  Loader2,
  LogIn,
  LogOut,
  MessageSquare,
  MessageSquareDashed,
  Mic,
  Plus,
  Search,
  Settings,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  ChatThreadSummary,
  JarvisVoiceName,
  MemoryItem,
  ResponseDepth,
  WorkspaceTab,
} from '../types/chat';
import { filterThreads, formatRelativeTime } from '../utils/chatThreads';
import { MAX_MEMORY_LENGTH, MEMORY_CATEGORY_LABELS } from '../utils/memory';
import {
  DEFAULT_SPEAKING_RATE,
  MAX_SPEAKING_RATE,
  MIN_SPEAKING_RATE,
  SPEAKING_RATE_STEP,
} from '../utils/storage';
import { VOICE_COMMAND_EXAMPLES, VOICE_OPTIONS } from '../utils/voiceCommands';

interface WorkspaceSidebarProps {
  isOpen: boolean;
  onCloseMobile: () => void;
  activeTab: WorkspaceTab;
  onChangeTab: (tab: WorkspaceTab) => void;

  // Auth
  user: User | null;
  authReady: boolean;
  isSigningIn: boolean;
  onSignIn: () => void;
  onSignOut: () => void;

  // Recent chats & temporary mode
  threads: ChatThreadSummary[];
  isLoadingThreads: boolean;
  activeThreadId: string | null;
  isTemporaryChat: boolean;
  onSelectThread: (threadId: string) => void;
  onNewChat: () => void;
  onStartTemporaryChat: () => void;
  onDeleteThread: (threadId: string) => void;

  // Settings & Long-Term Memory
  architectMode: boolean;
  onToggleArchitectMode: () => void;
  memoryEnabled: boolean;
  onToggleMemoryEnabled: () => void;
  memories: MemoryItem[];
  onAddMemory: (content: string) => void;
  onDeleteMemory: (memoryId: string) => void;
  onClearMemories: () => void;
  depth: ResponseDepth;
  onChangeDepth: (depth: ResponseDepth) => void;
  autoSpeak: boolean;
  onToggleAutoSpeak: () => void;
  voiceName: JarvisVoiceName;
  onSelectVoice: (voice: JarvisVoiceName) => void;
  speakingRate: number;
  onChangeSpeakingRate: (rate: number) => void;
  onPreviewVoice: (voice: JarvisVoiceName) => void;
  isPreviewLoading: boolean;
  isPreviewPlaying: boolean;
  canExport: boolean;
  onExportChat: () => void;
}

const DEPTH_OPTIONS: { value: ResponseDepth; label: string }[] = [
  { value: 'quick', label: 'Quick' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'detailed', label: 'Detailed' },
];

function UserAvatar({ user, size = 'md' }: { user: User; size?: 'sm' | 'md' }) {
  const [imgFailed, setImgFailed] = useState(false);
  const initial = (user.displayName || user.email || 'U').trim().charAt(0).toUpperCase();
  const dimensions = size === 'sm' ? 'h-7 w-7 text-xs' : 'h-9 w-9 text-sm';

  if (user.photoURL && !imgFailed) {
    return (
      <img
        src={user.photoURL}
        alt={user.displayName || 'Account avatar'}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${dimensions} shrink-0 rounded-full border border-sky-400/35 object-cover`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`${dimensions} flex shrink-0 items-center justify-center rounded-full border border-sky-400/40 bg-sky-500/15 font-display font-semibold text-sky-200`}
    >
      {initial}
    </span>
  );
}

export function WorkspaceSidebar({
  isOpen,
  onCloseMobile,
  activeTab,
  onChangeTab,
  user,
  authReady,
  isSigningIn,
  onSignIn,
  onSignOut,
  threads,
  isLoadingThreads,
  activeThreadId,
  isTemporaryChat,
  onSelectThread,
  onNewChat,
  onStartTemporaryChat,
  onDeleteThread,
  architectMode,
  onToggleArchitectMode,
  memoryEnabled,
  onToggleMemoryEnabled,
  memories,
  onAddMemory,
  onDeleteMemory,
  onClearMemories,
  depth,
  onChangeDepth,
  autoSpeak,
  onToggleAutoSpeak,
  voiceName,
  onSelectVoice,
  speakingRate,
  onChangeSpeakingRate,
  onPreviewVoice,
  isPreviewLoading,
  isPreviewPlaying,
  canExport,
  onExportChat,
}: WorkspaceSidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [memoryDraft, setMemoryDraft] = useState('');
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mediaQuery = window.matchMedia('(min-width: 1024px)');
    const syncBreakpoint = () => setIsDesktop(mediaQuery.matches);
    syncBreakpoint();
    mediaQuery.addEventListener('change', syncBreakpoint);
    return () => mediaQuery.removeEventListener('change', syncBreakpoint);
  }, []);

  useEffect(() => {
    if (!isOpen || isDesktop) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseMobile();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, isDesktop, onCloseMobile]);

  const visibleThreads = useMemo(
    () => filterThreads(threads, searchQuery),
    [threads, searchQuery]
  );

  const sidebarContent = (
    <div
      data-testid="workspace-sidebar"
      className="flex h-full w-full flex-col bg-[#080E1B] text-slate-100"
    >
      {/* Top tab bar + mobile close */}
      <div className="flex items-center gap-2 border-b border-slate-800/80 px-3 py-3">
        <div
          role="tablist"
          aria-label="JARVIS workspace sections"
          className="grid flex-1 grid-cols-2 gap-1 rounded-xl border border-slate-800/90 bg-[#050912] p-1"
        >
          <button
            type="button"
            role="tab"
            id="tab-recent"
            aria-selected={activeTab === 'recent'}
            aria-controls="panel-recent"
            onClick={() => onChangeTab('recent')}
            className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 whitespace-nowrap ${
              activeTab === 'recent'
                ? 'bg-[#121D33] text-slate-50 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <MessageSquare
              className={`h-3.5 w-3.5 ${activeTab === 'recent' ? 'text-sky-400' : 'text-slate-500'}`}
              aria-hidden="true"
            />
            <span>Recent</span>
          </button>

          <button
            type="button"
            role="tab"
            id="tab-settings"
            aria-selected={activeTab === 'settings'}
            aria-controls="panel-settings"
            onClick={() => onChangeTab('settings')}
            className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 whitespace-nowrap ${
              activeTab === 'settings'
                ? 'bg-[#121D33] text-slate-50 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Settings
              className={`h-3.5 w-3.5 ${activeTab === 'settings' ? 'text-sky-400' : 'text-slate-500'}`}
              aria-hidden="true"
            />
            <span>Settings</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close sidebar"
          className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 lg:hidden"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* RECENT CHATS TAB */}
      {activeTab === 'recent' && (
        <div
          role="tabpanel"
          id="panel-recent"
          aria-labelledby="tab-recent"
          className="flex min-h-0 flex-1 flex-col"
        >
          {/* Quick launch buttons */}
          <div className="grid grid-cols-2 gap-2 px-3 pt-3">
            <button
              type="button"
              onClick={() => {
                onNewChat();
                onCloseMobile();
              }}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 whitespace-nowrap"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>New chat</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onStartTemporaryChat();
                onCloseMobile();
              }}
              aria-pressed={isTemporaryChat}
              className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 whitespace-nowrap ${
                isTemporaryChat
                  ? 'border-dashed border-sky-400/75 bg-sky-500/15 text-sky-200'
                  : 'border-dashed border-slate-700 bg-[#0D1424] text-slate-300 hover:border-sky-400/45 hover:text-white'
              }`}
            >
              <MessageSquareDashed className="h-3.5 w-3.5 shrink-0 text-sky-400" aria-hidden="true" />
              <span>Temporary</span>
            </button>
          </div>

          {isTemporaryChat && (
            <div className="mx-3 mt-2.5 flex items-start gap-2 rounded-xl border border-dashed border-sky-400/35 bg-sky-500/8 px-3 py-2 text-[11px] leading-snug text-sky-200">
              <EyeOff className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" aria-hidden="true" />
              <span>Temporary chat active — messages will not be saved here.</span>
            </div>
          )}

          {/* Search box */}
          {threads.length > 0 && (
            <div className="px-3 pt-3">
              <div className="relative flex items-center">
                <Search
                  className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-500"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search recent chats..."
                  aria-label="Search recent chats"
                  className="h-9 w-full rounded-xl border border-slate-800 bg-[#050912] pr-8 pl-8 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2 flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:text-slate-100"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Thread list */}
          <div className="mt-2.5 flex-1 overflow-y-auto px-3 pb-3">
            {isLoadingThreads ? (
              <div className="space-y-2 py-2" aria-label="Loading recent chats">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-16 animate-pulse rounded-xl border border-slate-800/70 bg-[#0D1424]/70"
                  />
                ))}
              </div>
            ) : visibleThreads.length === 0 ? (
              <div className="mt-6 rounded-2xl border border-slate-800/80 bg-[#0A1120] px-4 py-6 text-center">
                <MessageSquare
                  className="mx-auto h-5 w-5 text-slate-500"
                  aria-hidden="true"
                />
                <p className="mt-2.5 text-xs font-medium text-slate-200">
                  {threads.length === 0 ? 'No recent chats yet' : 'No matching chats'}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                  {threads.length === 0
                    ? 'Start a conversation and JARVIS will organize your saved threads here.'
                    : 'Try a different keyword or clear the search filter.'}
                </p>
              </div>
            ) : (
              <ul className="space-y-1.5" data-testid="recent-chats-list">
                {visibleThreads.map((thread) => {
                  const isActive = !isTemporaryChat && activeThreadId === thread.id;
                  return (
                    <li
                      key={thread.id}
                      className={`group flex items-stretch gap-1 rounded-xl border transition-colors ${
                        isActive
                          ? 'border-sky-400/50 bg-sky-500/12'
                          : 'border-slate-800/80 bg-[#0B1221] hover:border-slate-700 hover:bg-[#10192E]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectThread(thread.id);
                          onCloseMobile();
                        }}
                        className="flex min-h-[56px] min-w-0 flex-1 flex-col justify-center px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sky-400"
                      >
                        <span
                          className={`truncate text-xs font-medium ${
                            isActive ? 'text-slate-50' : 'text-slate-200'
                          }`}
                        >
                          {thread.title}
                        </span>
                        {thread.preview && (
                          <span className="mt-0.5 truncate text-[11px] text-slate-400">
                            {thread.preview}
                          </span>
                        )}
                        <span className="mt-1 flex items-center gap-2 font-mono text-[10px] tabular-nums text-slate-500">
                          <span>{formatRelativeTime(thread.updatedAt)}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {thread.messageCount} {thread.messageCount === 1 ? 'msg' : 'msgs'}
                          </span>
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteThread(thread.id);
                        }}
                        aria-label={`Delete chat ${thread.title}`}
                        className="my-auto mr-1.5 flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-red-500/15 hover:text-red-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* SETTINGS TAB */}
      {activeTab === 'settings' && (
        <div
          role="tabpanel"
          id="panel-settings"
          aria-labelledby="tab-settings"
          className="flex-1 space-y-4 overflow-y-auto px-3 py-3 text-sm text-slate-300"
        >
          {/* Account & Login */}
          <section
            aria-labelledby="settings-account-heading"
            className="rounded-xl border border-slate-800/90 bg-[#0B1221] p-3.5"
          >
            <h3
              id="settings-account-heading"
              className="font-display text-xs font-semibold uppercase tracking-[0.08em] text-slate-400"
            >
              Account &amp; Sync
            </h3>

            {!authReady ? (
              <div className="mt-2.5 flex items-center gap-2 text-xs text-slate-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" aria-hidden="true" />
                <span>Checking sign-in status…</span>
              </div>
            ) : user ? (
              <div className="mt-2.5 space-y-3">
                <div className="flex items-center gap-2.5">
                  <UserAvatar user={user} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-slate-100">
                      {user.displayName || 'Signed-in user'}
                    </p>
                    <p className="truncate text-[11px] text-slate-400">{user.email}</p>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5">
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-sky-300">
                    <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Cloud sync active</span>
                  </span>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0D1424] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-red-400/40 hover:bg-red-500/10 hover:text-red-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 whitespace-nowrap"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Sign out</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-2.5 space-y-2.5">
                <p className="text-xs leading-relaxed text-slate-400">
                  Sign in with Google to sync your Recent Chats and Settings across devices. Temporary chats are never saved.
                </p>
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={isSigningIn}
                  data-testid="settings-signin-button"
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:opacity-60"
                >
                  {isSigningIn ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <LogIn className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{isSigningIn ? 'Signing in…' : 'Sign in with Google'}</span>
                </button>
              </div>
            )}
          </section>

          {/* Architect Mode */}
          <section
            aria-labelledby="settings-architect-heading"
            className="rounded-xl border border-sky-400/25 bg-[#0B1221] p-3.5"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3
                  id="settings-architect-heading"
                  className="font-display text-xs font-semibold text-slate-100"
                >
                  Architect Mode
                </h3>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                  Solution-first developer persona, self-critiqued precision, and proactive next steps.
                </p>
              </div>
              <button
                type="button"
                aria-pressed={architectMode}
                onClick={onToggleArchitectMode}
                className={`min-h-[36px] shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 whitespace-nowrap ${
                  architectMode
                    ? 'bg-blue-600 text-white hover:bg-blue-500'
                    : 'border border-slate-700 bg-[#0D1424] text-slate-300 hover:border-slate-600'
                }`}
              >
                {architectMode ? 'Active' : 'Off'}
              </button>
            </div>
          </section>

          {/* Long-Term Memory (Permissioned, Viewable, Manageable) */}
          <section
            aria-labelledby="settings-memory-heading"
            data-testid="long-term-memory-section"
            className="space-y-3 rounded-xl border border-slate-800/90 bg-[#0B1221] p-3.5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <Brain className="h-3.5 w-3.5 shrink-0 text-sky-400" aria-hidden="true" />
                  <h3
                    id="settings-memory-heading"
                    className="font-display text-xs font-semibold text-slate-100"
                  >
                    Long-Term Memory
                  </h3>
                  <span
                    data-testid="memory-count"
                    className="font-mono text-[11px] tabular-nums text-slate-500"
                  >
                    ({memories.length})
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                  With your permission, JARVIS remembers helpful preferences and goals across saved chats. Temporary chats are never remembered.
                </p>
              </div>
              <button
                type="button"
                aria-pressed={memoryEnabled}
                data-testid="memory-permission-toggle"
                onClick={onToggleMemoryEnabled}
                className={`min-h-[34px] shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 whitespace-nowrap ${
                  memoryEnabled
                    ? 'bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/40'
                    : 'border border-slate-700 bg-[#0D1424] text-slate-300'
                }`}
              >
                {memoryEnabled ? 'On' : 'Off'}
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = memoryDraft.trim();
                if (!trimmed) return;
                onAddMemory(trimmed);
                setMemoryDraft('');
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={memoryDraft}
                onChange={(e) => setMemoryDraft(e.target.value)}
                maxLength={MAX_MEMORY_LENGTH}
                placeholder="Add a fact or preference..."
                aria-label="Add a long-term memory"
                data-testid="add-memory-input"
                className="h-9 min-w-0 flex-1 rounded-lg border border-slate-800 bg-[#070C17] px-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!memoryDraft.trim()}
                data-testid="add-memory-button"
                className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg border border-sky-400/35 bg-sky-500/12 px-2.5 text-xs font-medium text-sky-200 transition-colors hover:bg-sky-500/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Add
              </button>
            </form>

            {memories.length === 0 ? (
              <p className="rounded-lg border border-slate-800/70 bg-[#070C17] px-3 py-2.5 text-[11px] leading-relaxed text-slate-500">
                No memories saved yet. Add one above, or enable Memory so JARVIS learns durable goals and preferences as you chat.
              </p>
            ) : (
              <div className="space-y-2">
                <ul
                  data-testid="memory-list"
                  className="max-h-44 space-y-1.5 overflow-y-auto pr-0.5"
                >
                  {memories.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-start justify-between gap-2 rounded-lg border border-slate-800/80 bg-[#070C17] px-2.5 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-xs leading-snug text-slate-200">
                          {item.content}
                        </p>
                        <p className="mt-1 font-mono text-[10px] text-slate-500">
                          {MEMORY_CATEGORY_LABELS[item.category]} ·{' '}
                          {item.source === 'auto' ? 'Learned' : 'Added'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteMemory(item.id)}
                        aria-label={`Delete memory ${item.content}`}
                        className="flex min-h-[30px] min-w-[30px] shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-red-500/15 hover:text-red-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={onClearMemories}
                    data-testid="clear-memories-button"
                    className="rounded-md px-2 py-1 text-[11px] font-medium text-slate-400 transition-colors hover:bg-red-500/10 hover:text-red-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
                  >
                    Clear all memories
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Response defaults */}
          <section
            aria-labelledby="settings-response-heading"
            className="space-y-3 rounded-xl border border-slate-800/90 bg-[#0B1221] p-3.5"
          >
            <h3
              id="settings-response-heading"
              className="font-display text-xs font-semibold text-slate-100"
            >
              Response Preferences
            </h3>

            <div>
              <span className="text-[11px] font-medium text-slate-400">Answer detail</span>
              <div
                role="group"
                aria-label="Default answer detail"
                className="mt-1.5 grid grid-cols-3 gap-1 rounded-xl border border-slate-800 bg-[#050912] p-1"
              >
                {DEPTH_OPTIONS.map((opt) => {
                  const active = depth === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onChangeDepth(opt.value)}
                      className={`min-h-[34px] rounded-lg px-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 ${
                        active
                          ? 'bg-[#121D33] text-sky-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-slate-800/80 pt-3">
              <div>
                <p className="text-xs font-medium text-slate-200">Auto-speak replies</p>
                <p className="text-[11px] text-slate-400">Read JARVIS replies aloud automatically</p>
              </div>
              <button
                type="button"
                aria-pressed={autoSpeak}
                onClick={onToggleAutoSpeak}
                className={`min-h-[34px] shrink-0 rounded-lg px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 ${
                  autoSpeak
                    ? 'bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/40'
                    : 'border border-slate-700 bg-[#0D1424] text-slate-300'
                }`}
              >
                {autoSpeak ? 'On' : 'Off'}
              </button>
            </div>
          </section>

          {/* Speaking Voice & Speaking Rate */}
          <section
            aria-labelledby="settings-voice-heading"
            className="space-y-3 rounded-xl border border-slate-800/90 bg-[#0B1221] p-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <h3
                id="settings-voice-heading"
                className="font-display text-xs font-semibold text-slate-100"
              >
                JARVIS Speaking Voice
              </h3>
              <button
                type="button"
                onClick={() => onPreviewVoice(voiceName)}
                className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-500/10 px-2.5 py-1 text-[11px] font-medium text-sky-200 transition-colors hover:bg-sky-500/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 whitespace-nowrap"
              >
                {isPreviewLoading ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    <span>Loading…</span>
                  </>
                ) : isPreviewPlaying ? (
                  <>
                    <VolumeX className="h-3 w-3" aria-hidden="true" />
                    <span>Stop</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3 w-3" aria-hidden="true" />
                    <span>Preview</span>
                  </>
                )}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {VOICE_OPTIONS.map((option) => {
                const selected = option.name === voiceName;
                return (
                  <button
                    key={option.name}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onSelectVoice(option.name)}
                    className={`flex min-h-[46px] flex-col items-start justify-center rounded-xl border px-2.5 py-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 ${
                      selected
                        ? 'border-sky-400/60 bg-sky-500/12 text-slate-50'
                        : 'border-slate-800 bg-[#070C17] text-slate-300 hover:border-slate-700 hover:bg-[#0D1528]'
                    }`}
                  >
                    <span className="font-display text-xs font-semibold">{option.label}</span>
                    <span className="text-[10px] text-slate-400">{option.tone}</span>
                  </button>
                );
              })}
            </div>

            {/* Speaking rate slider */}
            <div className="rounded-xl border border-slate-800/90 bg-[#070C17] px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="jarvis-speaking-rate"
                  className="text-xs font-medium text-slate-200"
                >
                  Speaking rate
                </label>
                <div className="flex items-center gap-1.5">
                  <span
                    data-testid="speaking-rate-value"
                    className="font-mono text-xs font-medium tabular-nums text-sky-300"
                  >
                    {speakingRate.toFixed(2)}×
                  </span>
                  {speakingRate !== DEFAULT_SPEAKING_RATE && (
                    <button
                      type="button"
                      onClick={() => onChangeSpeakingRate(DEFAULT_SPEAKING_RATE)}
                      className="min-h-[28px] rounded-md px-2 py-0.5 text-[11px] font-medium text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              <input
                id="jarvis-speaking-rate"
                type="range"
                min={MIN_SPEAKING_RATE}
                max={MAX_SPEAKING_RATE}
                step={SPEAKING_RATE_STEP}
                value={speakingRate}
                aria-valuetext={`${speakingRate.toFixed(2)} times normal speed`}
                onChange={(e) => onChangeSpeakingRate(Number(e.target.value))}
                className="mt-2 h-6 w-full cursor-pointer accent-sky-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
              />

              <div className="mt-0.5 flex items-center justify-between font-mono text-[10px] tabular-nums text-slate-500">
                <span>0.75×</span>
                <span>1.00× Normal</span>
                <span>1.50×</span>
              </div>
            </div>
          </section>

          {/* Voice Commands Guide */}
          <section
            aria-labelledby="settings-voice-commands-heading"
            className="rounded-xl border border-slate-800/90 bg-[#0B1221] p-3.5"
          >
            <div className="flex items-center gap-1.5">
              <Mic className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
              <h3
                id="settings-voice-commands-heading"
                className="font-display text-xs font-semibold text-slate-100"
              >
                Voice Commands
              </h3>
            </div>
            <div className="mt-2.5 divide-y divide-slate-800/80 rounded-lg border border-slate-800/80 bg-[#070C17]">
              {VOICE_COMMAND_EXAMPLES.map((cmd) => (
                <div key={cmd.phrase} className="px-2.5 py-2">
                  <p className="font-mono text-[11px] text-sky-300">{cmd.phrase}</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">{cmd.effect}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Export current chat */}
          <button
            type="button"
            disabled={!canExport}
            onClick={onExportChat}
            className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-slate-700/90 bg-[#0D1424] px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-sky-400/40 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
            <span>Export current chat (.md)</span>
          </button>
        </div>
      )}

      {/* Compact Account / Sync Status Footer */}
      <div className="border-t border-slate-800/80 bg-[#060B16] px-3 py-2.5">
        {user ? (
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onChangeTab('settings')}
              className="flex min-w-0 flex-1 items-center gap-2 rounded-lg p-1 text-left transition-colors hover:bg-slate-800/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
            >
              <UserAvatar user={user} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-slate-100">
                  {user.displayName || user.email}
                </p>
                <p className="flex items-center gap-1 text-[10px] text-sky-300/90">
                  <Cloud className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">Synced to account</span>
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={onSignOut}
              aria-label="Sign out"
              title="Sign out"
              className="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2 text-[11px] text-slate-400">
              <HardDrive className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
              <span className="truncate">Saved locally</span>
            </div>
            <button
              type="button"
              onClick={onSignIn}
              disabled={isSigningIn}
              className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/12 px-2.5 py-1 text-xs font-medium text-sky-200 transition-colors hover:bg-sky-500/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 whitespace-nowrap disabled:opacity-60"
            >
              {isSigningIn ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Sign in</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );

  if (!isOpen) return null;

  if (isDesktop) {
    return (
      <aside
        aria-label="JARVIS recent chats and settings"
        className="h-full w-[312px] shrink-0 border-r border-slate-800/80"
      >
        {sidebarContent}
      </aside>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="JARVIS recent chats and settings"
      className="fixed inset-0 z-40 flex"
    >
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-sm"
        onClick={onCloseMobile}
        aria-hidden="true"
      />
      <aside className="relative z-10 flex h-full w-[min(88vw,340px)] flex-col border-r border-slate-800 shadow-2xl">
        {sidebarContent}
      </aside>
    </div>
  );
}
