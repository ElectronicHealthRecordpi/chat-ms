// ─────────────────────────────────────────────────────────────────────────────
// chat-ms  |  Presentation — patient ↔ doctor messaging over NATS
// Every payload carries `actor`, set by the gateway from the verified JWT.
// ─────────────────────────────────────────────────────────────────────────────

import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';

import { MessagingApplicationService } from '../application/services/messaging.application.service';
import {
    ConversationRefDto,
    ListContactsDto,
    ListConversationsDto,
    ListMessagesDto,
    MarkReadDto,
    OpenConversationDto,
    SendMessageDto,
    UnreadCountDto,
} from '../application/dto';

@Controller()
export class MessagingController {
    constructor(private readonly service: MessagingApplicationService) {}

    @MessagePattern({ cmd: 'messaging.contacts.list' })
    listContacts(@Payload() dto: ListContactsDto) {
        return this.service.listContacts(dto);
    }

    @MessagePattern({ cmd: 'messaging.conversations.list' })
    listConversations(@Payload() dto: ListConversationsDto) {
        return this.service.listConversations(dto);
    }

    @MessagePattern({ cmd: 'messaging.conversation.open' })
    openConversation(@Payload() dto: OpenConversationDto) {
        return this.service.openConversation(dto);
    }

    @MessagePattern({ cmd: 'messaging.conversation.get' })
    getConversation(@Payload() dto: ConversationRefDto) {
        return this.service.getConversation(dto);
    }

    @MessagePattern({ cmd: 'messaging.messages.list' })
    listMessages(@Payload() dto: ListMessagesDto) {
        return this.service.listMessages(dto);
    }

    @MessagePattern({ cmd: 'messaging.message.send' })
    sendMessage(@Payload() dto: SendMessageDto) {
        return this.service.sendMessage(dto);
    }

    @MessagePattern({ cmd: 'messaging.conversation.read' })
    markRead(@Payload() dto: MarkReadDto) {
        return this.service.markRead(dto);
    }

    @MessagePattern({ cmd: 'messaging.unread.count' })
    unreadCount(@Payload() dto: UnreadCountDto) {
        return this.service.unreadCount(dto);
    }
}
