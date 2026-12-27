// ─────────────────────────────────────────────────────────────────────────────
// chat-ms  |  Infrastructure — in-memory conversation repository
// Swappable with a Prisma/Mongo implementation by changing one DI binding in
// chat.module.ts. Holds conversations in process memory until persistence is
// added (planned for the user-to-user phase).
// ─────────────────────────────────────────────────────────────────────────────

import { Injectable, Logger } from '@nestjs/common';

import { CONVERSATION_REPOSITORY, ConversationRepository } from '../../domain/repositories/conversation.repository';
import { ConversationEntity } from '../../domain/entities/conversation.entity';

@Injectable()
export class InMemoryConversationRepository implements ConversationRepository {
    private readonly logger = new Logger(InMemoryConversationRepository.name);
    private readonly store = new Map<string, ConversationEntity>();

    async create(conversation: ConversationEntity): Promise<ConversationEntity> {
        this.store.set(conversation.id, conversation);
        this.logger.debug(`conversation.created id=${conversation.id} owner=${conversation.ownerId}`);
        return conversation;
    }

    async findById(id: string): Promise<ConversationEntity | null> {
        return this.store.get(id) ?? null;
    }

    async findByOwner(ownerId: string): Promise<ConversationEntity[]> {
        const list: ConversationEntity[] = [];
        for (const c of this.store.values()) {
            if (c.ownerId === ownerId) list.push(c);
        }
        return list;
    }

    async update(conversation: ConversationEntity): Promise<ConversationEntity> {
        if (!this.store.has(conversation.id)) {
            throw new Error(`Conversation ${conversation.id} does not exist`);
        }
        this.store.set(conversation.id, conversation);
        return conversation;
    }

    async remove(id: string): Promise<void> {
        this.store.delete(id);
    }
}

/** Convenience symbol for the DI binding (keeps the token next to the impl). */
export const InMemoryConversationRepositoryProvider = {
    provide: CONVERSATION_REPOSITORY,
    useClass: InMemoryConversationRepository,
};
