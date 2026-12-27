// ─────────────────────────────────────────────────────────────────────────────
// chat-ms  |  Domain — conversation aggregate
// Holds the ordered message history and metadata. Future-proof: when user-to-
// user messaging lands, `participants` becomes the source of truth.
// ─────────────────────────────────────────────────────────────────────────────

import { MessageEntity } from './message.entity';

export type ConversationKind = 'LLM_ASSISTANT' | 'DIRECT' /* future: user-to-user */;

export interface ConversationProps {
    id: string;
    ownerId: string;                       // user who started the conversation
    kind: ConversationKind;
    title?: string | null;
    systemPrompt?: string | null;          // LLM system prompt override
    patientId?: string | null;             // medical-history context anchor
    participants: string[];                // future: include other userIds for DIRECT
    messages: MessageEntity[];
    createdAt: string;
    updatedAt: string;
}

export class ConversationEntity {
    readonly id: string;
    readonly ownerId: string;
    readonly kind: ConversationKind;
    readonly title?: string | null;
    readonly systemPrompt?: string | null;
    readonly patientId?: string | null;
    readonly participants: string[];
    private _messages: MessageEntity[];
    readonly createdAt: string;
    updatedAt: string;

    constructor(props: ConversationProps) {
        this.id = props.id;
        this.ownerId = props.ownerId;
        this.kind = props.kind;
        this.title = props.title ?? null;
        this.systemPrompt = props.systemPrompt ?? null;
        this.patientId = props.patientId ?? null;
        this.participants = props.participants;
        this._messages = props.messages;
        this.createdAt = props.createdAt;
        this.updatedAt = props.updatedAt;
    }

    get messages(): MessageEntity[] {
        return [...this._messages];
    }

    appendMessage(message: MessageEntity): void {
        this._messages.push(message);
        this.updatedAt = new Date().toISOString();
    }

    getMessageCount(): number {
        return this._messages.length;
    }

    getLastMessage(): MessageEntity | undefined {
        return this._messages[this._messages.length - 1];
    }
}
