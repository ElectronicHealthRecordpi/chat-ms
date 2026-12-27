// ─────────────────────────────────────────────────────────────────────────────
// chat-ms  |  Domain — LLM port
// Provider-agnostic interface. Today the adapter is Ollama (qwen2.5:7b); a
// future adapter could swap in vLLM, OpenAI-compatible endpoints, etc.
// ─────────────────────────────────────────────────────────────────────────────

export const LLM_SERVICE = 'ILlmService';

export interface LlmChatMessage {
    role: 'system' | 'user' | 'assistant';
    content: string;
}

export interface LlmChatOptions {
    model?: string;
    temperature?: number;
    maxTokens?: number;
    /** Stop the LLM from drifting past this many tokens of output */
    topP?: number;
    /** Abort signal so the gateway can cancel a request */
    signal?: AbortSignal;
}

export interface LlmChatResult {
    content: string;
    model: string;
    promptTokens: number;
    completionTokens: number;
    totalDurationMs: number;
}

export interface LlmService {
    chat(messages: LlmChatMessage[], options?: LlmChatOptions): Promise<LlmChatResult>;
    health(): Promise<{ available: boolean; model: string; error?: string }>;
}
