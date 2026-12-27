// ─────────────────────────────────────────────────────────────────────────────
// chat-ms  |  Application — chat application service
// Orchestrates conversation lifecycle, prompt assembly, and the LLM call.
// All LLM-specific work is delegated to the LLM port; persistence is
// delegated to the conversation repository port.
// ─────────────────────────────────────────────────────────────────────────────

import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';

import { CONVERSATION_REPOSITORY } from '../../domain/repositories/conversation.repository';
import type { ConversationRepository } from '../../domain/repositories/conversation.repository';
import { LLM_SERVICE, LlmChatMessage } from '../../domain/services/llm.service';
import type { LlmService } from '../../domain/services/llm.service';
import { ConversationEntity } from '../../domain/entities/conversation.entity';
import { MessageEntity } from '../../domain/entities/message.entity';

import { ChatKind, SendMessageDto } from '../dto/send-message.dto';
import {
    ChatSendResponse,
    ConversationDetailResponse,
    ConversationResponse,
    MessageResponse,
} from '../dto/responses.dto';
import {
    buildSystemPrompt,
    sanitizeAssistantOutput,
} from '../prompts';
import { envs } from '../../../config';

@Injectable()
export class ChatApplicationService {
    constructor(
        @Inject(CONVERSATION_REPOSITORY)
        private readonly conversationRepo: ConversationRepository,
        @Inject(LLM_SERVICE)
        private readonly llm: LlmService,
    ) {}

    // ── Send a message (creates the conversation if needed) ─────────────────

    async sendMessage(dto: SendMessageDto): Promise<ChatSendResponse> {
        if (!dto.content?.trim()) {
            throw new RpcException({
                status: HttpStatus.BAD_REQUEST,
                message: 'El contenido del mensaje no puede estar vacio.',
            });
        }

        const ownerId = dto.ownerId ?? 'anonymous';
        const chatKind: ChatKind = dto.chatKind ?? 'CLINICAL_ASSISTANT';

        // 1. Resolve / create the conversation.
        let conversation: ConversationEntity | null = null;
        if (dto.conversationId) {
            conversation = await this.conversationRepo.findById(dto.conversationId);
            // Only the owner may continue a conversation (404 hides other users' ids).
            if (!conversation || conversation.ownerId !== ownerId) {
                throw new RpcException({
                    status: HttpStatus.NOT_FOUND,
                    message: `Conversacion ${dto.conversationId} no encontrada.`,
                });
            }
        } else {
            conversation = new ConversationEntity({
                id: crypto.randomUUID(),
                ownerId,
                kind: 'LLM_ASSISTANT',
                title: dto.title?.trim() || this.defaultTitleFor(chatKind),
                systemPrompt: null,
                patientId: dto.patientId ?? null,
                participants: [ownerId],
                messages: [],
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
            });
            await this.conversationRepo.create(conversation);
        }

        // 2. Persist the user turn.
        const userMessage = MessageEntity.create({
            conversationId: conversation.id,
            role: 'USER',
            content: dto.content.trim(),
            authorId: ownerId,
            metadata: {
                source: dto.source,
                chatKind,
            },
        });
        conversation.appendMessage(userMessage);

        // 3. Assemble the prompt from history + context.
        const systemPrompt =
            conversation.systemPrompt ??
            buildSystemPrompt({
                chatKind,
                patientId: conversation.patientId ?? undefined,
                patientContext: dto.patientContext,
                patientSummary: dto.patientSummary,
                patientName: dto.patientName,
                doctorName: dto.doctorName,
                specialty: dto.specialty,
                upcomingAppointments: dto.upcomingAppointments,
                diseaseRecommendations: dto.diseaseRecommendations,
            });

        const history: LlmChatMessage[] = [
            { role: 'system', content: systemPrompt },
            ...conversation.messages.map<LlmChatMessage>(m => ({
                role:
                    m.role === 'USER'
                        ? 'user'
                        : m.role === 'ASSISTANT'
                          ? 'assistant'
                          : 'system',
                content: m.content,
            })),
        ];

        // 4. Call the LLM.
        const startedAt = Date.now();
        let llmResult;
        try {
            llmResult = await this.llm.chat(history, {
                model: envs.ollamaModel,
                temperature: 0.2,
                maxTokens: 900,
            });
        } catch (err: any) {
            throw new RpcException({
                status: HttpStatus.BAD_GATEWAY,
                message: `Error al consultar el modelo local: ${err?.message ?? 'desconocido'}`,
            });
        }

        const cleaned = sanitizeAssistantOutput(llmResult.content);

        // 5. Persist the assistant turn.
        const assistantMessage = MessageEntity.create({
            conversationId: conversation.id,
            role: 'ASSISTANT',
            content: cleaned,
            authorId: llmResult.model,
            metadata: {
                promptTokens: llmResult.promptTokens,
                completionTokens: llmResult.completionTokens,
                durationMs: Date.now() - startedAt,
                chatKind,
            },
        });
        conversation.appendMessage(assistantMessage);
        await this.conversationRepo.update(conversation);

        // 6. Shape the response.
        return {
            conversation: this.toConversationResponse(conversation, chatKind),
            userMessage: this.toMessageResponse(userMessage),
            assistantMessage: this.toMessageResponse(assistantMessage),
            usage: {
                model: llmResult.model,
                promptTokens: llmResult.promptTokens,
                completionTokens: llmResult.completionTokens,
                totalDurationMs: Date.now() - startedAt,
            },
        };
    }

    // ── List conversations for an owner ────────────────────────────────────

    async listConversations(ownerId: string): Promise<ConversationResponse[]> {
        if (!ownerId) {
            throw new RpcException({
                status: HttpStatus.BAD_REQUEST,
                message: 'ownerId es requerido.',
            });
        }
        const list = await this.conversationRepo.findByOwner(ownerId);
        return list
            .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
            .map(c => this.toConversationResponse(c, this.detectChatKind(c)));
    }

    // ── Get a single conversation with its full message history ────────────

    async getConversation(id: string, ownerId: string): Promise<ConversationDetailResponse> {
        const c = await this.conversationRepo.findById(id);
        if (!c || c.ownerId !== ownerId) {
            throw new RpcException({
                status: HttpStatus.NOT_FOUND,
                message: `Conversacion ${id} no encontrada.`,
            });
        }
        return {
            ...this.toConversationResponse(c, this.detectChatKind(c)),
            messages: c.messages.map(m => this.toMessageResponse(m)),
        };
    }

    // ── Delete a conversation ──────────────────────────────────────────────

    async deleteConversation(id: string, ownerId: string): Promise<{ id: string; message: string }> {
        const c = await this.conversationRepo.findById(id);
        if (!c || c.ownerId !== ownerId) {
            throw new RpcException({
                status: HttpStatus.NOT_FOUND,
                message: `Conversacion ${id} no encontrada.`,
            });
        }
        await this.conversationRepo.remove(id);
        return { id, message: 'Conversacion eliminada correctamente.' };
    }

    // ── LLM health probe (for the UI status indicator) ─────────────────────

    async health(): Promise<{
        llm: { available: boolean; model: string; error?: string };
        service: string;
    }> {
        const probe = await this.llm.health();
        return { llm: probe, service: 'chat-ms' };
    }

    // ── Mapping helpers ────────────────────────────────────────────────────

    private defaultTitleFor(chatKind: ChatKind): string {
        return chatKind === 'PATIENT_ASSISTANT'
            ? 'Nueva consulta al asistente'
            : 'Nueva consulta clinica';
    }

    /**
     * Best-effort detection of the chat kind from the conversation history.
     * Used for list/get since the ConversationEntity itself doesn't store
     * the kind (we treat LLM_ASSISTANT as the umbrella kind and disambiguate
     * by reading the most recent message metadata).
     */
    private detectChatKind(c: ConversationEntity): ChatKind {
        for (let i = c.messages.length - 1; i >= 0; i -= 1) {
            const k = (c.messages[i] as any).metadata?.chatKind;
            if (k === 'PATIENT_ASSISTANT' || k === 'CLINICAL_ASSISTANT') return k;
        }
        return 'CLINICAL_ASSISTANT';
    }

    private toConversationResponse(c: ConversationEntity, chatKind: ChatKind): ConversationResponse {
        const last = c.getLastMessage();
        const preview = last
            ? last.content.length > 120
                ? `${last.content.slice(0, 120)}…`
                : last.content
            : null;
        return {
            id: c.id,
            ownerId: c.ownerId,
            kind: c.kind,
            title: c.title ?? null,
            patientId: c.patientId ?? null,
            participants: c.participants,
            createdAt: c.createdAt,
            updatedAt: c.updatedAt,
            messageCount: c.getMessageCount(),
            lastMessagePreview: preview,
            chatKind,
        };
    }

    private toMessageResponse(m: MessageEntity): MessageResponse {
        return {
            id: m.id,
            conversationId: m.conversationId,
            role: m.role,
            content: m.content,
            authorId: m.authorId ?? null,
            createdAt: m.createdAt,
        };
    }
}
