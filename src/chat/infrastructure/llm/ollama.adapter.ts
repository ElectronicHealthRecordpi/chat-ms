// ─────────────────────────────────────────────────────────────────────────────
// chat-ms  |  Infrastructure — Ollama LLM adapter
// Implements the LLM port against a local Ollama instance using its native
// /api/chat HTTP endpoint. No SDK dependency — just fetch + AbortController
// for cancellable, time-boxed requests.
// ─────────────────────────────────────────────────────────────────────────────

import { Injectable, Logger } from '@nestjs/common';

import {
    LLM_SERVICE,
    LlmChatMessage,
    LlmChatOptions,
    LlmChatResult,
    LlmService,
} from '../../domain/services/llm.service';
import { envs } from '../../../config';

interface OllamaChatRequest {
    model: string;
    messages: LlmChatMessage[];
    stream: false;
    options?: {
        temperature?: number;
        num_predict?: number;
        top_p?: number;
    };
}

interface OllamaChatResponse {
    model: string;
    message: { role: 'assistant'; content: string };
    done: boolean;
    done_reason?: string;
    prompt_eval_count?: number;
    eval_count?: number;
    total_duration?: number;          // nanoseconds
    load_duration?: number;            // nanoseconds
    prompt_eval_duration?: number;     // nanoseconds
    eval_duration?: number;            // nanoseconds
}

@Injectable()
export class OllamaLlmAdapter implements LlmService {
    private readonly logger = new Logger(OllamaLlmAdapter.name);
    private readonly baseUrl: string;
    private readonly defaultModel: string;
    private readonly timeoutMs: number;

    constructor() {
        this.baseUrl = envs.ollamaBaseUrl.replace(/\/$/, '');
        this.defaultModel = envs.ollamaModel;
        this.timeoutMs = envs.ollamaTimeoutMs;
        this.logger.log(
            `OllamaLlmAdapter ready  base=${this.baseUrl}  model=${this.defaultModel}`,
        );
    }

    async chat(
        messages: LlmChatMessage[],
        options: LlmChatOptions = {},
    ): Promise<LlmChatResult> {
        const body: OllamaChatRequest = {
            model: options.model ?? this.defaultModel,
            messages,
            stream: false,
            options: {
                temperature: options.temperature ?? 0.2,
                num_predict: options.maxTokens ?? 900,
                top_p: options.topP ?? 0.9,
            },
        };

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

        let response: Response;
        try {
            response = await fetch(`${this.baseUrl}/api/chat`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
                signal: options.signal ?? controller.signal,
            });
        } catch (err: any) {
            clearTimeout(timeout);
            const reason =
                err?.name === 'AbortError'
                    ? `timeout after ${this.timeoutMs}ms`
                    : (err?.message ?? 'unknown error');
            throw new Error(
                `No se pudo conectar con Ollama en ${this.baseUrl}: ${reason}`,
            );
        }

        clearTimeout(timeout);

        if (!response.ok) {
            const text = await response.text().catch(() => '');
            throw new Error(
                `Ollama respondio con estado ${response.status}: ${text.slice(0, 300)}`,
            );
        }

        const data = (await response.json()) as OllamaChatResponse;

        if (!data?.message?.content) {
            throw new Error('Ollama devolvio una respuesta vacia o malformada.');
        }

        return {
            content: data.message.content,
            model: data.model,
            promptTokens: data.prompt_eval_count ?? 0,
            completionTokens: data.eval_count ?? 0,
            totalDurationMs: data.total_duration
                ? Math.round(data.total_duration / 1_000_000)
                : 0,
        };
    }

    async health(): Promise<{ available: boolean; model: string; error?: string }> {
        try {
            const controller = new AbortController();
            const t = setTimeout(() => controller.abort(), 5_000);
            const r = await fetch(`${this.baseUrl}/api/tags`, { signal: controller.signal });
            clearTimeout(t);
            if (!r.ok) {
                return { available: false, model: this.defaultModel, error: `HTTP ${r.status}` };
            }
            const data = (await r.json()) as { models?: { name: string }[] };
            const found = (data.models ?? []).some(m => m.name === this.defaultModel);
            return {
                available: found,
                model: this.defaultModel,
                error: found ? undefined : `Modelo ${this.defaultModel} no instalado en Ollama`,
            };
        } catch (err: any) {
            return {
                available: false,
                model: this.defaultModel,
                error: err?.message ?? 'no se pudo conectar con Ollama',
            };
        }
    }
}

export const OllamaLlmAdapterProvider = {
    provide: LLM_SERVICE,
    useClass: OllamaLlmAdapter,
};
