// ─────────────────────────────────────────────────────────────────────────────
// chat-ms  |  Presentation — NATS controller
// Every endpoint exposed by chat-ms is one MessagePattern handler. The gateway
// sends messages through NATS using the same cmd key.
// ─────────────────────────────────────────────────────────────────────────────

import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';

import { ChatApplicationService } from '../application/services/chat.application.service';
import { SendMessageDto } from '../application/dto/send-message.dto';

@Controller()
export class ChatController {
    constructor(private readonly service: ChatApplicationService) {}

    /** Send a message (creates a new conversation if conversationId is absent). */
    @MessagePattern({ cmd: 'chat.send' })
    send(@Payload() dto: SendMessageDto) {
        return this.service.sendMessage(dto);
    }

    /** List all conversations owned by a user. */
    @MessagePattern({ cmd: 'chat.conversations.list' })
    listConversations(@Payload() payload: { ownerId: string }) {
        return this.service.listConversations(payload.ownerId);
    }

    /** Get a single conversation with its full message history. */
    @MessagePattern({ cmd: 'chat.conversation.get' })
    getConversation(@Payload() payload: { id: string; ownerId: string }) {
        return this.service.getConversation(payload.id, payload.ownerId);
    }

    /** Delete a conversation. */
    @MessagePattern({ cmd: 'chat.conversation.delete' })
    deleteConversation(@Payload() payload: { id: string; ownerId: string }) {
        return this.service.deleteConversation(payload.id, payload.ownerId);
    }

    /** Health probe — verifies Ollama + model availability. */
    @MessagePattern({ cmd: 'chat.health' })
    health() {
        return this.service.health();
    }
}
