// ─────────────────────────────────────────────────────────────────────────────
// chat-ms  |  Domain — message entity
// A single turn within a conversation. Future-proof: same shape will work for
// user-to-user messages (where `role` is just a label, not LLM-specific).
// ─────────────────────────────────────────────────────────────────────────────

export type MessageRole = 'SYSTEM' | 'USER' | 'ASSISTANT';

export interface MessageProps {
    id: string;
    conversationId: string;
    role: MessageRole;
    content: string;
    authorId?: string | null;     // userId for USER, model name for ASSISTANT
    createdAt: string;             // ISO 8601
    metadata?: Record<string, unknown>;
}

export class MessageEntity {
    readonly id: string;
    readonly conversationId: string;
    readonly role: MessageRole;
    readonly content: string;
    readonly authorId?: string | null;
    readonly createdAt: string;
    readonly metadata?: Record<string, unknown>;

    constructor(props: MessageProps) {
        this.id = props.id;
        this.conversationId = props.conversationId;
        this.role = props.role;
        this.content = props.content;
        this.authorId = props.authorId ?? null;
        this.createdAt = props.createdAt;
        this.metadata = props.metadata;
    }

    static create(props: Omit<MessageProps, 'id' | 'createdAt'> & { id?: string; createdAt?: string }): MessageEntity {
        return new MessageEntity({
            id: props.id ?? crypto.randomUUID(),
            conversationId: props.conversationId,
            role: props.role,
            content: props.content,
            authorId: props.authorId,
            createdAt: props.createdAt ?? new Date().toISOString(),
            metadata: props.metadata,
        });
    }
}
