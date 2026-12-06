import type {
  ChatMessage,
  GroundingSource,
  JarvisVoiceName,
  ResponseDepth,
} from '../types/chat';
import { isSafeUrl } from './markdown';

export type VoiceCommandAction =
  | { kind: 'new_chat' }
  | { kind: 'set_web_search'; enabled: boolean }
  | { kind: 'set_auto_speak'; enabled: boolean }
  | { kind: 'stop_speaking' }
  | { kind: 'set_depth'; depth: ResponseDepth }
  | { kind: 'export_chat' }
  | { kind: 'open_info' }
  | { kind: 'send_prompt'; text: string };

export const VOICE_OPTIONS: Array<{ name: JarvisVoiceName; label: string; tone: string }> = [
  { name: 'Charon', label: 'Charon', tone: 'Calm, poised' },
  { name: 'Kore', label: 'Kore', tone: 'Clear, crisp' },
  { name: 'Fenrir', label: 'Fenrir', tone: 'Warm, deep' },
  { name: 'Puck', label: 'Puck', tone: 'Bright, upbeat' },
  { name: 'Zephyr', label: 'Zephyr', tone: 'Smooth, natural' },
];

export const VOICE_COMMAND_EXAMPLES: Array<{ phrase: string; effect: string }> = [
  { phrase: '"New chat" or "Clear chat"', effect: 'Starts a fresh conversation' },
  { phrase: '"Enable web search" / "Disable web search"', effect: 'Toggles live web grounding' },
  { phrase: '"Detailed mode" / "Quick mode"', effect: 'Changes answer depth' },
  { phrase: '"Enable voice replies" / "Mute voice"', effect: 'Toggles spoken JARVIS replies' },
  { phrase: '"Export chat"', effect: 'Downloads the conversation as Markdown' },
  { phrase: 'Anything else you say', effect: 'Sends your spoken question straight to JARVIS' },
];

/**
 * Parses a transcribed spoken phrase into either an in-app voice command or a regular chat prompt.
 */
export function parseVoiceCommand(rawTranscript: string): VoiceCommandAction {
  const trimmed = rawTranscript.trim();
  const normalized = trimmed
    .toLowerCase()
    .replace(/^hey\s+jarvis[,\s]*/i, '')
    .replace(/^jarvis[,\s]*/i, '')
    .replace(/[.!?]+$/g, '')
    .trim();

  if (!normalized) {
    return { kind: 'send_prompt', text: '' };
  }

  if (
    /^(new chat|start a? ?new chat|clear chat|clear conversation|reset chat|start over)$/.test(
      normalized
    )
  ) {
    return { kind: 'new_chat' };
  }

  if (/^(enable|turn on|activate|use)\s+(web\s+)?search(\s+mode)?$/.test(normalized)) {
    return { kind: 'set_web_search', enabled: true };
  }

  if (/^(disable|turn off|stop)\s+(web\s+)?search(\s+mode)?$/.test(normalized)) {
    return { kind: 'set_web_search', enabled: false };
  }

  if (
    /^(enable|turn on)\s+(auto\s*speak|voice\s*replies|voice\s*output|spoken\s*replies)|read replies aloud$/.test(
      normalized
    )
  ) {
    return { kind: 'set_auto_speak', enabled: true };
  }

  if (
    /^(disable|turn off)\s+(auto\s*speak|voice\s*replies|voice\s*output|spoken\s*replies)|^(mute voice|mute jarvis)$/.test(
      normalized
    )
  ) {
    return { kind: 'set_auto_speak', enabled: false };
  }

  if (/^(stop speaking|stop talking|be quiet|quiet)$/.test(normalized)) {
    return { kind: 'stop_speaking' };
  }

  if (/^(switch to\s+)?(detailed|deep|in-depth)(\s+mode)?$/.test(normalized)) {
    return { kind: 'set_depth', depth: 'detailed' };
  }

  if (/^(switch to\s+)?(quick|brief|concise|short)(\s+mode)?$/.test(normalized)) {
    return { kind: 'set_depth', depth: 'quick' };
  }

  if (/^(switch to\s+)?(balanced|normal|default)(\s+mode)?$/.test(normalized)) {
    return { kind: 'set_depth', depth: 'balanced' };
  }

  if (/^(export|download|save)\s+(chat|conversation)$/.test(normalized)) {
    return { kind: 'export_chat' };
  }

  if (/^(open|show)\s+(info|guide|help|voice commands)$/.test(normalized)) {
    return { kind: 'open_info' };
  }

  return { kind: 'send_prompt', text: trimmed };
}

/**
 * Strips Markdown formatting so spoken TTS output sounds natural and stays bounded in length.
 */
export function stripMarkdownForSpeech(markdown: string, maxChars = 1400): string {
  const cleaned = markdown
    .replace(/```[\s\S]*?```/g, ' Code snippet omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+[.)]\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length <= maxChars) {
    return cleaned;
  }

  const slice = cleaned.slice(0, maxChars);
  const lastPeriod = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('? '), slice.lastIndexOf('! '));
  return lastPeriod > maxChars * 0.5 ? slice.slice(0, lastPeriod + 1) : `${slice.trim()}...`;
}

/**
 * Deduplicates and validates grounding sources returned by Google Search grounding.
 */
export function dedupeGroundingSources(sources: GroundingSource[]): GroundingSource[] {
  const seen = new Set<string>();
  const result: GroundingSource[] = [];

  for (const source of sources) {
    const uri = source.uri?.trim();
    if (!uri || !isSafeUrl(uri) || seen.has(uri)) {
      continue;
    }
    seen.add(uri);

    let fallbackTitle = uri;
    try {
      fallbackTitle = new URL(uri).hostname.replace(/^www\./, '');
    } catch {
      // Keep raw URI fallback
    }

    result.push({
      uri,
      title: source.title?.trim() || fallbackTitle,
    });
  }

  return result.slice(0, 8);
}

/**
 * Extracts a short readable domain label from a URL for compact citation display.
 */
export function formatSourceDomain(uri: string): string {
  try {
    return new URL(uri).hostname.replace(/^www\./, '');
  } catch {
    return uri;
  }
}

/**
 * Formats recording duration in seconds as MM:SS.
 */
export function formatRecordingDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Exports a conversation into clean, portable Markdown.
 */
export function formatConversationMarkdown(messages: ChatMessage[]): string {
  const lines: string[] = [
    '# JARVIS Conversation',
    '',
    `Exported on ${new Date().toISOString()}`,
    '',
    '---',
    '',
  ];

  for (const msg of messages) {
    if (!msg.content.trim()) continue;
    const speaker = msg.role === 'user' ? 'You' : 'JARVIS';
    lines.push(`## ${speaker}`);
    lines.push('');
    lines.push(msg.content.trim());
    if (msg.sources && msg.sources.length > 0) {
      lines.push('');
      lines.push('**Sources:**');
      for (const src of msg.sources) {
        lines.push(`- [${src.title}](${src.uri})`);
      }
    }
    lines.push('');
  }

  return lines.join('\n').trim() + '\n';
}
