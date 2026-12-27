// ─────────────────────────────────────────────────────────────────────────────
// chat-ms  |  Application — response DTOs
// Plain JSON shapes returned over NATS to the gateway.
// ─────────────────────────────────────────────────────────────────────────────

export interface MessageResponse {
    id: string;
    conversationId: string;
    role: 'SYSTEM' | 'USER' | 'ASSISTANT';
    content: string;
    authorId: string | null;
    createdAt: string;
}

export interface ConversationResponse {
    id: string;
    ownerId: string;
    kind: 'LLM_ASSISTANT' | 'DIRECT';
    chatKind: 'PATIENT_ASSISTANT' | 'CLINICAL_ASSISTANT';
    title: string | null;
    patientId: string | null;
    participants: string[];
    createdAt: string;
    updatedAt: string;
    messageCount: number;
    lastMessagePreview?: string | null;
}

export interface ConversationDetailResponse extends ConversationResponse {
    messages: MessageResponse[];
}

export interface ChatSendResponse {
    conversation: ConversationResponse;
    userMessage: MessageResponse;
    assistantMessage: MessageResponse;
    usage: {
        model: string;
        promptTokens: number;
        completionTokens: number;
        totalDurationMs: number;
    };
}
