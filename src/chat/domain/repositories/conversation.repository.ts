// ─────────────────────────────────────────────────────────────────────────────
// chat-ms  |  Domain — conversation repository port
// In-memory now, Prisma/Mongo later. The application layer depends only on this
// interface, so swapping implementations is a one-line DI change.
// ─────────────────────────────────────────────────────────────────────────────

import { ConversationEntity } from '../entities/conversation.entity';

export const CONVERSATION_REPOSITORY = 'IConversationRepository';

export interface ConversationRepository {
    create(conversation: ConversationEntity): Promise<ConversationEntity>;
    findById(id: string): Promise<ConversationEntity | null>;
    findByOwner(ownerId: string): Promise<ConversationEntity[]>;
    update(conversation: ConversationEntity): Promise<ConversationEntity>;
    remove(id: string): Promise<void>;
}
