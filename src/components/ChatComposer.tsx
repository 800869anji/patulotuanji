import { useEffect, type FormEvent, type KeyboardEvent } from 'react';
import {
  ArrowUp,
  Globe,
  Loader2,
  Mic,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { VoiceInputState } from '../hooks/useVoiceAssistant';
import type { ResponseDepth } from '../types/chat';
import { MAX_MESSAGE_LENGTH } from '../utils/chatLogic';
import { formatRecordingDuration } from '../utils/voiceCommands';

interface ChatComposerProps {
  value: string;
  onChange: (next: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  isLoading: boolean;
  webSearch: boolean;
  onToggleWebSearch: () => void;
  autoSpeak: boolean;
  onToggleAutoSpeak: () => void;
  depth: ResponseDepth;
  onChangeDepth: (depth: ResponseDepth) => void;
  voiceState: VoiceInputState;
  recordingSeconds: number;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onCancelRecording: () => void;
  commandFeedback: string | null;
  onDismissCommandFeedback: () => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
}

const DEPTH_OPTIONS: Array<{ value: ResponseDepth; label: string }> = [
  { value: 'quick', label: 'Quick' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'detailed', label: 'Detailed' },
];

export function ChatComposer({
  value,
  onChange,
  onSubmit,
  onStop,
  isLoading,
  webSearch,
  onToggleWebSearch,
  autoSpeak,
  onToggleAutoSpeak,
  depth,
  onChangeDepth,
  voiceState,
  recordingSeconds,
  onStartRecording,
  onStopRecording,
  onCancelRecording,
  commandFeedback,
  onDismissCommandFeedback,
  inputRef,
}: ChatComposerProps) {
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, 160);
    el.style.height = `${nextHeight}px`;
  }, [value, inputRef]);

  const isRecording = voiceState === 'recording';
  const isTranscribing = voiceState === 'transcribing';
  const canSend = value.trim().length > 0 && !isLoading && voiceState === 'idle';
  const nearLimit = value.length > MAX_MESSAGE_LENGTH * 0.85;

  const handleFormSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (isRecording) {
      onStopRecording();
      return;
    }
    if (isLoading) {
      onStop();
      return;
    }
    if (canSend) {
      onSubmit();
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (canSend) {
        onSubmit();
      }
    }
  };

  return (
    <footer className="sticky bottom-0 z-20 border-t border-slate-800/75 bg-[#070B14]/95 backdrop-blur-md">
      <div className="mx-auto w-full max-w-3xl px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-3 sm:pb-3.5">
        {commandFeedback && (
          <div
            role="status"
            data-testid="voice-command-feedback"
            className="mb-2 flex items-center justify-between gap-3 rounded-xl border border-sky-400/30 bg-[#0D182E] px-3.5 py-2 text-xs text-sky-100 sm:text-[13px]"
          >
            <span>{commandFeedback}</span>
            <button
              type="button"
              onClick={onDismissCommandFeedback}
              aria-label="Dismiss notification"
              className="flex min-h-[32px] min-w-[32px] shrink-0 items-center justify-center rounded-lg text-sky-300 transition-colors hover:bg-sky-400/15 hover:text-sky-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {(isRecording || isTranscribing) && (
          <div
            role="status"
            data-testid="voice-recording-banner"
            className="mb-2 flex items-center justify-between gap-3 rounded-xl border border-sky-400/35 bg-[#0C1B36] px-3.5 py-2 text-xs text-sky-100 sm:text-[13px]"
          >
            <div className="flex items-center gap-2.5">
              {isRecording ? (
                <>
                  <Mic className="h-4 w-4 text-sky-400" aria-hidden="true" />
                  <span>Listening…</span>
                  <span className="font-mono tabular-nums text-sky-300">
                    {formatRecordingDuration(recordingSeconds)}
                  </span>
                </>
              ) : (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-sky-400" aria-hidden="true" />
                  <span>Transcribing voice…</span>
                </>
              )}
            </div>

            {isRecording && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onCancelRecording}
                  className="inline-flex min-h-[34px] items-center rounded-lg px-2.5 py-1 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 whitespace-nowrap shrink-0"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={onStopRecording}
                  className="inline-flex min-h-[34px] items-center rounded-lg bg-blue-600 px-3 py-1 text-xs font-medium text-white transition-colors hover:bg-blue-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 whitespace-nowrap shrink-0"
                >
                  Send voice
                </button>
              </div>
            )}
          </div>
        )}

        <div className="rounded-2xl border border-slate-700/80 bg-[#0D1424] transition-colors focus-within:border-sky-400/60 focus-within:ring-2 focus-within:ring-sky-400/20">
          <form onSubmit={handleFormSubmit} className="flex items-end gap-2 p-1.5 sm:p-2">
            <label htmlFor="jarvis-message-input" className="sr-only">
              Message JARVIS
            </label>
            <textarea
              id="jarvis-message-input"
              ref={inputRef}
              rows={1}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={handleKeyDown}
              maxLength={MAX_MESSAGE_LENGTH}
              disabled={isRecording || isTranscribing}
              placeholder={
                isRecording
                  ? 'Listening...'
                  : isTranscribing
                    ? 'Transcribing...'
                    : 'Message JARVIS...'
              }
              aria-describedby={nearLimit ? 'jarvis-char-limit' : undefined}
              className="max-h-40 min-h-[44px] flex-1 resize-none bg-transparent px-2.5 py-2.5 text-[15px] leading-relaxed text-slate-100 placeholder:text-slate-500 focus:outline-none disabled:opacity-60 sm:text-[15.5px]"
            />

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                disabled={isLoading || isTranscribing}
                onClick={isRecording ? onStopRecording : onStartRecording}
                aria-label={isRecording ? 'Stop and send voice recording' : 'Start voice command'}
                aria-pressed={isRecording}
                title={isRecording ? 'Stop & send voice' : 'Voice input & commands'}
                className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:cursor-not-allowed disabled:opacity-50 ${
                  isRecording
                    ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                    : 'border-transparent text-slate-300 hover:bg-slate-800/80 hover:text-sky-300'
                }`}
              >
                {isTranscribing ? (
                  <Loader2 className="h-[18px] w-[18px] animate-spin text-sky-400" aria-hidden="true" />
                ) : isRecording ? (
                  <Square className="h-4 w-4 fill-current text-sky-300" aria-hidden="true" />
                ) : (
                  <Mic className="h-[18px] w-[18px]" aria-hidden="true" />
                )}
              </button>

              {isLoading ? (
                <button
                  type="button"
                  onClick={onStop}
                  aria-label="Stop generating response"
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-slate-700 text-slate-100 transition-colors hover:bg-slate-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
                >
                  <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!canSend}
                  aria-label="Send message"
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-blue-600 text-white transition-colors hover:bg-blue-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
                >
                  <ArrowUp className="h-5 w-5" aria-hidden="true" />
                </button>
              )}
            </div>
          </form>

          {/* Compact single-row capability controls: Web Search, Auto-Speak, and Response Depth */}
          <div className="flex items-center justify-between gap-1.5 border-t border-slate-800/75 px-2 py-1.5 sm:gap-2 sm:px-2.5">
            <div className="flex items-center gap-1 sm:gap-1.5">
              <button
                type="button"
                onClick={onToggleWebSearch}
                aria-pressed={webSearch}
                aria-label="Web search"
                className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 whitespace-nowrap shrink-0 sm:gap-1.5 sm:px-2.5 sm:text-xs ${
                  webSearch
                    ? 'bg-sky-500/15 text-sky-300 ring-1 ring-inset ring-sky-400/35'
                    : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
                }`}
              >
                <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="sm:hidden">Search</span>
                <span className="hidden sm:inline">Web search</span>
              </button>

              <button
                type="button"
                onClick={onToggleAutoSpeak}
                aria-pressed={autoSpeak}
                aria-label="Auto-speak"
                className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 whitespace-nowrap shrink-0 sm:gap-1.5 sm:px-2.5 sm:text-xs ${
                  autoSpeak
                    ? 'bg-sky-500/15 text-sky-300 ring-1 ring-inset ring-sky-400/35'
                    : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
                }`}
              >
                {autoSpeak ? (
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span className="sm:hidden">Speak</span>
                <span className="hidden sm:inline">Auto-speak</span>
              </button>
            </div>

            <div
              role="group"
              aria-label="Response detail level"
              className="flex items-center gap-0.5 rounded-lg bg-[#080E1B] p-0.5"
            >
              {DEPTH_OPTIONS.map((opt) => {
                const active = depth === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChangeDepth(opt.value)}
                    className={`min-h-[28px] rounded-md px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 whitespace-nowrap shrink-0 sm:min-h-[30px] sm:px-2.5 sm:text-xs ${
                      active
                        ? 'bg-[#162542] text-sky-200'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {nearLimit && (
          <p id="jarvis-char-limit" className="mt-1.5 text-right font-mono text-xs tabular-nums text-slate-400">
            {value.length.toLocaleString()} / {MAX_MESSAGE_LENGTH.toLocaleString()}
          </p>
        )}
      </div>
    </footer>
  );
}
