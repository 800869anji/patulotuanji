# JARVIS — Personal AI Assistant

JARVIS is a responsive, futuristic personal AI assistant built for Android phone browsers, tablets, and desktop screens. All Gemini API calls run securely on the Express backend so API keys never reach the browser.

## Key Capabilities

- **Advanced Streaming AI Chat**: Multi-turn streaming responses (`POST /api/chat` over Server-Sent Events) powered by `gemini-4-hydrogen` with automatic fallback to `gemini-3.1-flash-lite`, multilingual fluency, Markdown/code rendering, and Architect Mode.
- **Real-Time Web Search**: Optional Google Search grounding with clickable live web sources and clear provenance indicators distinguishing live web answers from general knowledge.
- **Permissioned Long-Term Memory**: Remembers durable user preferences, learning goals, and ongoing projects across sessions (`POST /api/memory/extract`). View, manually add, toggle on/off, or delete memories anytime in **Settings**. Temporary chats are never remembered.
- **Voice Assistant (STT + TTS)**: Speak questions or hands-free voice commands via microphone recording (`POST /api/transcribe` with `gemini-3.5-transcribe`), and listen to natural replies (`POST /api/tts` with `gemini-3.8-flash-lite-tts`) with 5 selectable voices and an adjustable **Speaking rate** slider (`0.75×`–`1.50×`).
- **Recent Chats, Temporary Chats & Google Login**: Organize and search saved conversations in the **Recent** tab, sign in with Google (Firebase Auth + Firestore) to sync Recent Chats, Memories, and Settings across devices, or switch to **Temporary Chat** for off-the-record sessions.
- **Reliability Guards**: Server SSE heartbeats, stream/voice timeout watchdogs (preventing stuck loading states), synchronous duplicate-submission guards, clear typing indicators, and one-tap Retry.

## Configuration & API Keys

- **`GEMINI_API_KEY`**: Managed automatically on the server via Google AI Studio (**Settings > Secrets**) or a local `.env` file based on `.env.example`.
- **Live Web Search Quota**: Google Search grounding may require a billing-enabled Gemini API key in **Settings > Secrets** if free-tier search quota is exhausted.
- **Firebase Auth & Firestore**: Configured via `firebase-applet-config.json` with hardened owner-only security rules in `firestore.rules`.

## Commands

```bash
# Run development server (Express + Vite on port 3000)
npm run dev

# Run unit & security rule tests
npx tsx --test src/utils/chatLogic.test.ts src/utils/markdown.test.ts src/utils/voiceCommands.test.ts src/utils/storage.test.ts src/utils/chatThreads.test.ts src/utils/memory.test.ts firestore.rules.test.ts

# Type-check & build for production
npm run lint
npm run build
```
