export type MessageRole = 'user' | 'assistant';

export type ResponseDepth = 'quick' | 'balanced' | 'detailed';

export type JarvisVoiceName = 'Charon' | 'Kore' | 'Fenrir' | 'Puck' | 'Zephyr';

export type WorkspaceTab = 'recent' | 'settings';

export type MemoryCategory = 'preference' | 'goal' | 'project' | 'context';

export type MemorySource = 'manual' | 'auto';

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface MemoryItem {
  id: string;
  content: string;
  category: MemoryCategory;
  source: MemorySource;
  createdAt: number;
  updatedAt: number;
}

export interface ChatMessage {
  id: string;
  role: MessageRole;
  content: string;
  createdAt: number;
  sources?: GroundingSource[];
  viaVoice?: boolean;
  webGrounded?: boolean;
}

export interface UserSettings {
  depth: ResponseDepth;
  voiceName: JarvisVoiceName;
  autoSpeak: boolean;
  architectMode: boolean;
  memoryEnabled: boolean;
  speakingRate: number;
}

export interface ChatThreadSummary {
  id: string;
  title: string;
  preview: string;
  messageCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface LocalChatThread extends ChatThreadSummary {
  messages: ChatMessage[];
}

export interface ApiMessage {
  role: MessageRole;
  content: string;
}

export interface ChatRequestPayload {
  messages: ApiMessage[];
  webSearch?: boolean;
  depth?: ResponseDepth;
  architectMode?: boolean;
  memories?: string[];
}

export type StreamEvent =
  | { type: 'chunk'; text: string }
  | { type: 'sources'; sources: GroundingSource[] }
  | { type: 'meta'; webGrounded: boolean }
  | { type: 'done' }
  | { type: 'error'; error: string };

export interface StarterPrompt {
  id: string;
  category: string;
  title: string;
  prompt: string;
}
