import { useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { ChatMessage } from '../types/chat';
import { formatMessageTime } from '../utils/chatLogic';
import { formatSourceDomain } from '../utils/voiceCommands';
import { JarvisLogo } from './JarvisLogo';
import { MarkdownContent } from './MarkdownContent';

interface MessageListProps {
  messages: ChatMessage[];
  isLoading: boolean;
  isWebSearchPending?: boolean;
  streamingMessageId: string | null;
  speakingMessageId: string | null;
  loadingAudioMessageId: string | null;
  onSpeakMessage: (messageId: string, content: string) => void;
  onExplainMore: (message: ChatMessage) => void;
}

function CopyMessageButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may not be available in all contexts
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={copied ? 'Response copied' : 'Copy response'}
      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-400 transition-colors hover:bg-slate-800/70 hover:text-slate-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 whitespace-nowrap shrink-0"
    >
      {copied ? (
        <>
          <Check className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
          <span>Copied</span>
        </>
      ) : (
        <>
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Copy</span>
        </>
      )}
    </button>
  );
}

export function MessageList({
  messages,
  isLoading,
  isWebSearchPending = false,
  streamingMessageId,
  speakingMessageId,
  loadingAudioMessageId,
  onSpeakMessage,
  onExplainMore,
}: MessageListProps) {
  return (
    <section
      role="log"
      aria-live="polite"
      aria-relevant="additions text"
      aria-label="Chat messages"
      data-testid="message-list"
      className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6 sm:px-6 sm:py-8"
    >
      {messages.map((message) => {
        const isUser = message.role === 'user';
        const isStreamingThis = isLoading && message.id === streamingMessageId;
        const isWaitingFirstToken = isStreamingThis && message.content.length === 0;
        const isSpeakingThis = speakingMessageId === message.id;
        const isLoadingAudioThis = loadingAudioMessageId === message.id;
        const hasSources = Boolean(message.sources && message.sources.length > 0);
        const isWebGrounded = Boolean(message.webGrounded || hasSources);

        if (isUser) {
          return (
            <article
              key={message.id}
              data-testid="chat-message-user"
              className="flex flex-col items-end"
            >
              <div className="max-w-[88%] rounded-2xl rounded-br-sm border border-sky-400/20 bg-[#102342] px-4 py-3 text-[15px] leading-[1.6] text-slate-100 sm:max-w-[76%] sm:px-5 sm:py-3.5 sm:text-[15.5px]">
                <p className="whitespace-pre-wrap break-words">{message.content}</p>
              </div>
              <div className="mt-1.5 flex items-center gap-1.5 px-1 text-xs text-slate-500">
                <span>You</span>
                {message.viaVoice && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-sky-400/80">Voice</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <time
                  className="font-mono tabular-nums"
                  dateTime={new Date(message.createdAt).toISOString()}
                >
                  {formatMessageTime(message.createdAt)}
                </time>
              </div>
            </article>
          );
        }

        return (
          <article
            key={message.id}
            data-testid="chat-message-assistant"
            className="flex items-start gap-3 sm:gap-4"
          >
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-sky-400/20 bg-[#0D1528]">
              <JarvisLogo size={22} active={isStreamingThis || isSpeakingThis} />
            </div>

            <div className="min-w-0 flex-1">
              <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                <span className="font-display font-semibold tracking-wide text-slate-200">
                  JARVIS
                </span>
                {isWebGrounded && !isStreamingThis && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      data-testid="web-grounded-label"
                      className="inline-flex items-center gap-1 text-sky-400"
                    >
                      <Globe className="h-3 w-3" aria-hidden="true" />
                      <span>Web search</span>
                    </span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <time
                  className="font-mono tabular-nums text-slate-500"
                  dateTime={new Date(message.createdAt).toISOString()}
                >
                  {formatMessageTime(message.createdAt)}
                </time>
              </div>

              {isWaitingFirstToken ? (
                <div
                  role="status"
                  data-testid="typing-indicator"
                  aria-label={isWebSearchPending ? 'JARVIS is searching the web' : 'JARVIS is typing'}
                  className="inline-flex items-center gap-3 rounded-xl border border-slate-800/80 bg-[#0D1424] px-4 py-3 text-sm text-slate-300"
                >
                  <span className="flex items-center gap-1" aria-hidden="true">
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-sky-400 [animation-delay:-0.24s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-sky-400 [animation-delay:-0.12s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-sky-400" />
                  </span>
                  <span>{isWebSearchPending ? 'Searching the web…' : 'JARVIS is typing…'}</span>
                </div>
              ) : (
                <>
                  <div className="rounded-2xl border border-slate-800/80 bg-[#0D1424]/85 px-4 py-3.5 sm:px-5 sm:py-4">
                    <MarkdownContent content={message.content} />

                    {isStreamingThis && (
                      <div
                        aria-hidden="true"
                        className="mt-2 inline-flex items-center gap-1.5 text-[11px] text-sky-400/80"
                      >
                        <span className="h-2.5 w-1.5 animate-pulse rounded-xs bg-sky-400" />
                        <span>Responding…</span>
                      </div>
                    )}

                    {message.sources && message.sources.length > 0 && (
                      <div
                        data-testid="message-sources"
                        className="mt-4 border-t border-slate-800/80 pt-3"
                      >
                        <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-400">
                          <Globe className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                          <span>Live web sources</span>
                        </div>
                        <ul className="space-y-1.5">
                          {message.sources.map((src) => (
                            <li key={src.uri} className="text-xs">
                              <a
                                href={src.uri}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="group inline-flex max-w-full items-center gap-1.5 text-sky-400 transition-colors hover:text-sky-300"
                              >
                                <span className="truncate underline decoration-sky-400/30 underline-offset-2 group-hover:decoration-sky-300">
                                  {src.title}
                                </span>
                                <span className="shrink-0 text-slate-500">
                                  · {formatSourceDomain(src.uri)}
                                </span>
                                <ExternalLink
                                  className="h-3 w-3 shrink-0 opacity-70"
                                  aria-hidden="true"
                                />
                              </a>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>

                  {!isStreamingThis && message.content.trim().length > 0 && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onSpeakMessage(message.id, message.content)}
                        aria-label={
                          isSpeakingThis
                            ? 'Stop speaking response'
                            : isLoadingAudioThis
                              ? 'Generating speech'
                              : 'Listen to response'
                        }
                        className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 whitespace-nowrap shrink-0 ${
                          isSpeakingThis || isLoadingAudioThis
                            ? 'bg-sky-500/15 text-sky-300'
                            : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
                        }`}
                      >
                        {isLoadingAudioThis ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" aria-hidden="true" />
                            <span>Preparing…</span>
                          </>
                        ) : isSpeakingThis ? (
                          <>
                            <VolumeX className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                            <span>Stop audio</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Listen</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={isLoading}
                        onClick={() => onExplainMore(message)}
                        aria-label="Explain more about this response"
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-400 transition-colors hover:bg-slate-800/70 hover:text-slate-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0"
                      >
                        <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Explain more</span>
                      </button>

                      <CopyMessageButton text={message.content} />
                    </div>
                  )}
                </>
              )}
            </div>
          </article>
        );
      })}
    </section>
  );
}
