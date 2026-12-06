import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import type { JarvisVoiceName, ResponseDepth } from './src/types/chat';
import { sanitizeConversationPayload } from './src/utils/chatLogic';
import { sanitizeMemoriesPayload } from './src/utils/memory';
import {
  GeminiServiceError,
  extractDurableMemories,
  streamJarvisReply,
  synthesizeJarvisSpeech,
  transcribeVoiceAudio,
} from './server/gemini';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const STREAM_TIMEOUT_MS = 50_000;
const SSE_HEARTBEAT_MS = 12_000;

const ALLOWED_DEPTHS: ReadonlySet<ResponseDepth> = new Set(['quick', 'balanced', 'detailed']);
const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/aac',
]);

async function startServer() {
  const app = express();

  app.use('/api/transcribe', express.json({ limit: '10mb' }));
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'jarvis',
      capabilities: ['chat', 'memory', 'transcribe', 'tts'],
    });
  });

  app.post('/api/chat', async (req: Request, res: Response) => {
    const validated = sanitizeConversationPayload(req.body?.messages);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const webSearch = req.body?.webSearch === true;
    const architectMode = req.body?.architectMode !== false;
    const rawDepth = req.body?.depth;
    const depth: ResponseDepth = ALLOWED_DEPTHS.has(rawDepth) ? rawDepth : 'balanced';
    const memories = sanitizeMemoriesPayload(req.body?.memories);

    const abortController = new AbortController();
    let timedOut = false;

    const timeoutHandle = setTimeout(() => {
      timedOut = true;
      abortController.abort();
    }, STREAM_TIMEOUT_MS);

    res.on('close', () => {
      clearTimeout(timeoutHandle);
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    const heartbeatHandle = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, SSE_HEARTBEAT_MS);

    try {
      let receivedAnyText = false;

      await streamJarvisReply({
        history: validated.history,
        latestMessage: validated.latestMessage,
        webSearch,
        depth,
        architectMode,
        memories,
        signal: abortController.signal,
        onChunk: (text) => {
          receivedAnyText = true;
          writeEvent({ type: 'chunk', text });
        },
        onSources: (sources) => {
          writeEvent({ type: 'sources', sources });
        },
        onMeta: (meta) => {
          writeEvent({ type: 'meta', webGrounded: meta.webGrounded });
        },
      });

      if (timedOut) {
        writeEvent({
          type: 'error',
          error: 'JARVIS took too long to respond. Please try again.',
        });
      } else if (!abortController.signal.aborted) {
        if (!receivedAnyText) {
          writeEvent({
            type: 'error',
            error: 'JARVIS returned an empty response. Please try asking again.',
          });
        } else {
          writeEvent({ type: 'done' });
        }
      }
    } catch (err) {
      if (timedOut) {
        writeEvent({
          type: 'error',
          error: 'JARVIS took too long to respond. Please try again.',
        });
      } else if (!abortController.signal.aborted) {
        const message =
          err instanceof GeminiServiceError
            ? err.message
            : 'JARVIS could not complete that request. Please try again.';
        writeEvent({ type: 'error', error: message });
      }
    } finally {
      clearTimeout(timeoutHandle);
      clearInterval(heartbeatHandle);
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  app.post('/api/memory/extract', async (req: Request, res: Response) => {
    const userMessage = typeof req.body?.userMessage === 'string' ? req.body.userMessage.trim() : '';
    const assistantReply =
      typeof req.body?.assistantReply === 'string' ? req.body.assistantReply.trim() : '';
    const existingMemories = sanitizeMemoriesPayload(req.body?.existingMemories);

    if (!userMessage) {
      res.json({ memories: [] });
      return;
    }

    const extracted = await extractDurableMemories({
      userMessage,
      assistantReply,
      existingMemories,
    });
    res.json({ memories: extracted });
  });

  app.post('/api/transcribe', async (req: Request, res: Response) => {
    const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
    const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : 'audio/webm';
    const baseMime = rawMime.split(';')[0].trim().toLowerCase();

    if (!audioBase64 || audioBase64.length < 32) {
      res.status(400).json({ error: 'Recorded audio was empty. Please try speaking again.' });
      return;
    }

    if (!ALLOWED_AUDIO_MIMES.has(baseMime)) {
      res.status(400).json({ error: 'Unsupported audio recording format.' });
      return;
    }

    try {
      const text = await transcribeVoiceAudio({ audioBase64, mimeType: baseMime });
      if (!text) {
        res.status(422).json({ error: 'Could not hear any speech clearly. Please try again.' });
        return;
      }
      res.json({ text });
    } catch (err) {
      const status = err instanceof GeminiServiceError ? err.statusCode : 502;
      const message =
        err instanceof GeminiServiceError
          ? err.message
          : 'Unable to transcribe audio right now. Please try again.';
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/tts', async (req: Request, res: Response) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const voiceName =
      typeof req.body?.voiceName === 'string' ? (req.body.voiceName as JarvisVoiceName) : undefined;

    if (!text) {
      res.status(400).json({ error: 'Please provide text to speak.' });
      return;
    }

    try {
      const result = await synthesizeJarvisSpeech({ text, voiceName });
      res.json(result);
    } catch (err) {
      const status = err instanceof GeminiServiceError ? err.statusCode : 502;
      const message =
        err instanceof GeminiServiceError
          ? err.message
          : 'Unable to synthesize speech right now. Please try again.';
      res.status(status).json({ error: message });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`JARVIS server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start JARVIS server:', err);
  process.exit(1);
});
