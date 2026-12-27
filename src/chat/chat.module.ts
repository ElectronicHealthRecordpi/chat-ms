import { Module } from '@nestjs/common';

import { ChatController } from './presentation/chat.controller';
import { ChatApplicationService } from './application/services/chat.application.service';
import { InMemoryConversationRepositoryProvider } from './infrastructure/repositories/in-memory-conversation.repository';
import { OllamaLlmAdapterProvider } from './infrastructure/llm/ollama.adapter';

@Module({
    controllers: [ChatController],
    providers: [
        ChatApplicationService,
        InMemoryConversationRepositoryProvider,
        OllamaLlmAdapterProvider,
    ],
})
export class ChatModule {}
