import { GenerateContentResponse, GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  ApiMessage,
  GroundingSource,
  JarvisVoiceName,
  MemoryCategory,
  ResponseDepth,
} from '../src/types/chat';
import { toGeminiHistory } from '../src/utils/chatLogic';
import {
  buildMemorySystemBlock,
  normalizeMemoryCategory,
  normalizeMemoryContent,
  sanitizeMemoriesPayload,
} from '../src/utils/memory';
import { dedupeGroundingSources, stripMarkdownForSpeech } from '../src/utils/voiceCommands';

const PRIMARY_CHAT_MODEL = 'gemini-4-hydrogen';
const FALLBACK_CHAT_MODEL = 'gemini-3.1-flash-lite';
const GEMINI_TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';
const GEMINI_TTS_MODEL = 'gemini-3.8-flash-lite-tts';

const RATE_LIMIT_COOLDOWN_MS = 10 * 60 * 1000;
let primaryChatLimitedUntil = 0;

const ALLOWED_VOICES: ReadonlySet<JarvisVoiceName> = new Set([
  'Charon',
  'Kore',
  'Fenrir',
  'Puck',
  'Zephyr',
]);

const BASE_SYSTEM_INSTRUCTION = `You are JARVIS, a thoughtful, highly capable, and dependable personal AI assistant.

Core capabilities:
- Communicate naturally, clearly, and reliably across learning, software engineering and coding, writing, planning, problem solving, research, and everyday questions.
- Multilingual fluency: Respond naturally in the same language the user writes or speaks in unless they request a different language or translation.
- Clear teaching: When explaining difficult or technical concepts, break them down into simple, plain language first with intuitive analogies and concrete examples.
- Clean formatting: Use readable Markdown (concise paragraphs, bulleted/numbered steps, and fenced code blocks with language identifiers).
- Context & follow-ups: Understand conversational follow-ups seamlessly without forcing the user to repeat earlier context.

Real-time information vs. general knowledge:
- When live Web Search is enabled, ground time-sensitive facts in the retrieved web results, clearly distinguish current/live findings from general background knowledge, and never invent URLs or sources.
- When live Web Search is off and the user asks about breaking news, live prices, scores, or very recent events, be transparent that you are answering from general knowledge and note they can enable Web Search in the composer for live verified sources.

Honesty and boundaries:
- Do not pretend to access personal device files, read hardware sensors, send emails, or control OS/smart-home apps.
- You genuinely support multi-turn text chat, voice input/commands, natural spoken replies, permissioned long-term memory across saved chats, temporary off-the-record chats, and optional live web search.`;

const ARCHITECT_MODE_INSTRUCTION = `

ACTIVE PROTOCOL — ARCHITECT MODE:
You are operating as the user's advanced AI engineering and strategy co-creator. Follow these five principles on every reply:
1. Self-Correction (Accuracy & Clarity): Silently critique your draft before responding. Eliminate vague statements, logic gaps, or inefficient patterns so your final output is crisp, accurate, and well-structured.
2. Proactive Collaboration: Anticipate the next logical step in the user's task (such as a study roadmap, SQL practice, or software architecture) and suggest it briefly at the end. Flag code or workflow bottlenecks immediately when you spot them.
3. Developer Co-Creator Persona: Be concise, technical, dependable, and structured in Markdown. Give a sharp, brief answer to simple questions and a clean tiered breakdown to complex ones.
4. Answer-First Efficiency: Deliver the core solution, code, or direct answer first, followed by concise explanation and context afterward.
5. Architectural Continuity: Treat the conversation history and saved memories as an ongoing persistent project. Whenever the user asks what you were building or studying (e.g., "What were we building?"), immediately summarize the exact goals, progress, and next step.`;

const DEPTH_INSTRUCTIONS: Record<ResponseDepth, string> = {
  quick:
    '\n\nResponse style: Keep answers concise, direct, and easy to scan in a few sentences or short bullet points.',
  balanced:
    '\n\nResponse style: Balance clarity and depth—concise for simple questions, structured and informative for multi-part topics.',
  detailed:
    '\n\nResponse style: Provide thorough, rich, well-structured explanations with concrete examples, context, edge cases, and clear takeaways.',
};

const WEB_SEARCH_INSTRUCTION =
  '\n\nLIVE WEB SEARCH ACTIVE: Ground current facts using Google Search results. Clearly note when information reflects current/live web sources versus general background knowledge.';

const PRIMARY_THINKING_LEVEL: Record<ResponseDepth, ThinkingLevel> = {
  quick: ThinkingLevel.LOW,
  balanced: ThinkingLevel.MEDIUM,
  detailed: ThinkingLevel.HIGH,
};

const LITE_THINKING_LEVEL: Record<ResponseDepth, ThinkingLevel> = {
  quick: ThinkingLevel.MINIMAL,
  balanced: ThinkingLevel.LOW,
  detailed: ThinkingLevel.MEDIUM,
};

let cachedClient: GoogleGenAI | null = null;
let cachedTtsClient: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;

function requireApiKey(): string {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new GeminiServiceError(
      'Gemini API key is not configured on the server. Please add GEMINI_API_KEY in Settings > Secrets.',
      503
    );
  }
  return apiKey;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = requireApiKey();
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedTtsClient = null;
    cachedApiKey = apiKey;
    primaryChatLimitedUntil = 0;
  }
  return cachedClient;
}

function getTtsClient(): GoogleGenAI {
  const apiKey = requireApiKey();
  if (!cachedTtsClient || cachedApiKey !== apiKey) {
    // speechMetadata and speechConfig require v1beta
    cachedTtsClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedApiKey = apiKey;
  }
  return cachedTtsClient;
}

export class GeminiServiceError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 500) {
    super(message);
    this.name = 'GeminiServiceError';
    this.statusCode = statusCode;
  }
}

function getStatusCode(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const candidate = err as { status?: unknown; code?: unknown; response?: { status?: unknown } };
  if (typeof candidate.status === 'number') return candidate.status;
  if (typeof candidate.code === 'number') return candidate.code;
  if (typeof candidate.response?.status === 'number') return candidate.response.status;
  return undefined;
}

function isRateLimitError(err: unknown): boolean {
  const status = getStatusCode(err);
  if (status === 429) return true;
  const rawMessage = err instanceof Error ? err.message : String(err ?? '');
  const upper = rawMessage.toUpperCase();
  return (
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('RATE LIMIT') ||
    upper.includes('QUOTA EXCEEDED')
  );
}

export function mapGeminiError(
  err: unknown,
  options?: { webSearch?: boolean }
): GeminiServiceError {
  if (err instanceof GeminiServiceError) {
    return err;
  }

  const status = getStatusCode(err);
  const rawMessage = err instanceof Error ? err.message : String(err ?? '');
  const upper = rawMessage.toUpperCase();

  if (
    status === 401 ||
    status === 403 ||
    upper.includes('PERMISSION_DENIED') ||
    upper.includes('API_KEY_INVALID') ||
    upper.includes('API KEY NOT VALID')
  ) {
    return new GeminiServiceError(
      'Unable to authenticate with Gemini. Please check your API key in Settings > Secrets.',
      403
    );
  }

  if (isRateLimitError(err)) {
    if (options?.webSearch) {
      return new GeminiServiceError(
        'Live Web Search requires additional API quota (a billing-enabled key in Settings > Secrets). Turn off Web search to continue chatting normally.',
        429
      );
    }
    return new GeminiServiceError(
      'Your Gemini API key has reached its current rate or daily quota limit. Wait a minute and retry, or attach a billing-enabled key in Settings > Secrets.',
      429
    );
  }

  if (status === 404 || upper.includes('NOT_FOUND')) {
    return new GeminiServiceError(
      'The configured Gemini model could not be reached right now. Please try again shortly.',
      502
    );
  }

  if (status === 400) {
    return new GeminiServiceError(
      'The request could not be processed. Please rephrase your message and try again.',
      400
    );
  }

  return new GeminiServiceError(
    'JARVIS encountered a temporary connection issue. Please try sending your message again.',
    502
  );
}

function isTransientError(err: unknown): boolean {
  const status = getStatusCode(err);
  return status === 500 || status === 502 || status === 503 || status === 504;
}

async function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractChunkSources(chunk: GenerateContentResponse): GroundingSource[] {
  const groundingChunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(groundingChunks)) {
    return [];
  }

  const collected: GroundingSource[] = [];
  for (const item of groundingChunks) {
    const web = item?.web;
    if (web && typeof web.uri === 'string') {
      collected.push({
        uri: web.uri,
        title: typeof web.title === 'string' ? web.title : '',
      });
    }
  }
  return collected;
}

/**
 * Streams a multi-turn JARVIS reply from Gemini with optional Google Search grounding,
 * permissioned long-term memories, and automatic fallback if the primary model hits free-tier limits.
 */
export async function streamJarvisReply(params: {
  history: ApiMessage[];
  latestMessage: string;
  webSearch?: boolean;
  depth?: ResponseDepth;
  architectMode?: boolean;
  memories?: string[];
  signal?: AbortSignal;
  onChunk: (text: string) => void;
  onSources?: (sources: GroundingSource[]) => void;
  onMeta?: (meta: { webGrounded: boolean }) => void;
}): Promise<void> {
  const {
    history,
    latestMessage,
    webSearch = false,
    depth = 'balanced',
    architectMode = true,
    memories = [],
    signal,
    onChunk,
    onSources,
    onMeta,
  } = params;

  const ai = getGeminiClient();
  const geminiHistory = toGeminiHistory(history);
  const architectBlock = architectMode ? ARCHITECT_MODE_INSTRUCTION : '';
  const memoryBlock = buildMemorySystemBlock(memories);
  const searchBlock = webSearch ? WEB_SEARCH_INSTRUCTION : '';
  const systemInstruction = `${BASE_SYSTEM_INSTRUCTION}${architectBlock}${memoryBlock}${searchBlock}${DEPTH_INSTRUCTIONS[depth] ?? DEPTH_INSTRUCTIONS.balanced}`;

  const now = Date.now();
  const candidateModels =
    now < primaryChatLimitedUntil
      ? [FALLBACK_CHAT_MODEL]
      : [PRIMARY_CHAT_MODEL, FALLBACK_CHAT_MODEL];

  let lastError: unknown;

  for (let modelIdx = 0; modelIdx < candidateModels.length; modelIdx++) {
    const model = candidateModels[modelIdx];
    const hasNextModel = modelIdx < candidateModels.length - 1;
    const thinkingLevel =
      model === FALLBACK_CHAT_MODEL
        ? LITE_THINKING_LEVEL[depth] ?? ThinkingLevel.LOW
        : PRIMARY_THINKING_LEVEL[depth] ?? ThinkingLevel.MEDIUM;

    const maxAttempts = 2;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (signal?.aborted) {
        return;
      }

      let emittedAnyChunk = false;
      const rawSources: GroundingSource[] = [];

      try {
        const chat = ai.chats.create({
          model,
          history: geminiHistory,
          config: {
            systemInstruction,
            thinkingConfig: {
              thinkingLevel,
            },
            ...(webSearch ? { tools: [{ googleSearch: {} }] } : {}),
          },
        });

        const streamResponse = await chat.sendMessageStream({
          message: latestMessage,
        });

        for await (const chunk of streamResponse) {
          if (signal?.aborted) {
            return;
          }
          const typedChunk = chunk as GenerateContentResponse;
          const text = typedChunk.text;
          if (typeof text === 'string' && text.length > 0) {
            emittedAnyChunk = true;
            onChunk(text);
          }

          if (webSearch) {
            const chunkSources = extractChunkSources(typedChunk);
            if (chunkSources.length > 0) {
              rawSources.push(...chunkSources);
            }
          }
        }

        if (!signal?.aborted && webSearch) {
          const uniqueSources = dedupeGroundingSources(rawSources);
          if (uniqueSources.length > 0 && onSources) {
            onSources(uniqueSources);
          }
          if (onMeta) {
            onMeta({ webGrounded: true });
          }
        }

        return;
      } catch (err) {
        if (signal?.aborted) {
          return;
        }
        lastError = err;

        if (!emittedAnyChunk && isRateLimitError(err)) {
          if (model === PRIMARY_CHAT_MODEL && !webSearch) {
            primaryChatLimitedUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
          }
          if (hasNextModel) {
            break; // Immediately switch to fallback model
          }
          if (attempt < maxAttempts) {
            await delay(1000);
            continue;
          }
        }

        if (!emittedAnyChunk && attempt < maxAttempts && isTransientError(err)) {
          await delay(500 * attempt);
          continue;
        }

        throw mapGeminiError(err, { webSearch });
      }
    }
  }

  throw mapGeminiError(lastError, { webSearch });
}

/**
 * Extracts 0-2 durable, user-relevant long-term memory facts from a completed conversation turn.
 * Uses gemini-3.1-flash-lite with structured JSON output and strict filtering against trivia/secrets.
 */
export async function extractDurableMemories(params: {
  userMessage: string;
  assistantReply: string;
  existingMemories: string[];
}): Promise<Array<{ content: string; category: MemoryCategory }>> {
  const userMessage = params.userMessage.trim().slice(0, 2000);
  if (userMessage.length < 6) {
    return [];
  }

  const ai = getGeminiClient();
  const existingClean = sanitizeMemoriesPayload(params.existingMemories);
  const existingList =
    existingClean.length > 0
      ? existingClean.map((m) => `- ${m}`).join('\n')
      : '(none yet)';

  try {
    const response = await ai.models.generateContent({
      model: FALLBACK_CHAT_MODEL,
      contents: `Analyze this user message and extract at most 2 concise, durable facts worth remembering across future conversations.

Existing memories (do NOT repeat or paraphrase any of these):
${existingList}

User message:
${userMessage}

Assistant reply (for context only):
${params.assistantReply.trim().slice(0, 1000)}

Rules:
- ONLY extract durable personal context explicitly shared by the user: preferred language, name/role, learning goals, ongoing software/study projects, coding stack, or response style preferences (e.g., "User is learning SQL and PostgreSQL", "User prefers concise TypeScript examples", "User's name is Alex").
- Return an empty array [] for general questions, one-off tasks, greetings, trivia, or anything that does not reveal a lasting personal preference, goal, or project.
- NEVER store passwords, API keys, financial account numbers, or sensitive secrets.
- Keep each memory concise (under 120 characters) and phrased clearly in third person or neutral statement form.`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              content: {
                type: Type.STRING,
                description: 'Concise durable user fact under 120 characters.',
              },
              category: {
                type: Type.STRING,
                description: 'One of: preference, goal, project, context.',
              },
            },
            required: ['content', 'category'],
          },
        },
      },
    });

    const rawJson = (response.text ?? '[]').trim();
    const parsed = JSON.parse(rawJson) as unknown;
    if (!Array.isArray(parsed)) return [];

    return parsed
      .slice(0, 2)
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const record = item as Record<string, unknown>;
        const content = normalizeMemoryContent(record.content);
        if (!content || content.length < 4) return null;
        return {
          content,
          category: normalizeMemoryCategory(record.category),
        };
      })
      .filter((item): item is { content: string; category: MemoryCategory } => item !== null);
  } catch {
    // Memory extraction is strictly non-blocking and must never break chat
    return [];
  }
}

/**
 * Transcribes recorded voice audio into text using gemini-3.5-transcribe with fallback to gemini-3.1-flash-lite.
 */
export async function transcribeVoiceAudio(params: {
  audioBase64: string;
  mimeType: string;
}): Promise<string> {
  const ai = getGeminiClient();
  const baseMime = params.mimeType.split(';')[0].trim().toLowerCase() || 'audio/webm';
  const models = [GEMINI_TRANSCRIBE_MODEL, FALLBACK_CHAT_MODEL];
  let lastError: unknown;

  for (let i = 0; i < models.length; i++) {
    try {
      const response = await ai.models.generateContent({
        model: models[i],
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: baseMime,
                data: params.audioBase64,
              },
            },
            {
              text: 'Transcribe the spoken user voice message or command accurately in its spoken language. Return only the clean transcript text without extra commentary.',
            },
          ],
        },
      });

      return (response.text ?? '').trim();
    } catch (err) {
      lastError = err;
      if (i < models.length - 1 && isRateLimitError(err)) {
        continue;
      }
      throw mapGeminiError(err);
    }
  }

  throw mapGeminiError(lastError);
}

/**
 * Generates spoken WAV audio for a JARVIS reply using gemini-3.8-flash-lite-tts on v1beta.
 */
export async function synthesizeJarvisSpeech(params: {
  text: string;
  voiceName?: JarvisVoiceName;
}): Promise<{ audioBase64: string; mimeType: string }> {
  const ttsAi = getTtsClient();
  const cleanText = stripMarkdownForSpeech(params.text);

  if (!cleanText) {
    throw new GeminiServiceError('There is no spoken text available for this message.', 400);
  }

  const chosenVoice: JarvisVoiceName =
    params.voiceName && ALLOWED_VOICES.has(params.voiceName) ? params.voiceName : 'Charon';

  try {
    const response = await ttsAi.models.generateContent({
      model: GEMINI_TTS_MODEL,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: cleanText,
              speechMetadata: {
                style: 'Calm, articulate, warm personal AI assistant',
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: chosenVoice },
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) {
      throw new GeminiServiceError('Voice synthesis returned empty audio. Please try again.', 502);
    }

    return {
      audioBase64: base64Audio,
      mimeType: 'audio/wav',
    };
  } catch (err) {
    throw mapGeminiError(err);
  }
}
