import { Module } from '@nestjs/common';
import { ChatModule } from './chat/chat.module';
import { MessagingModule } from './messaging/messaging.module';

@Module({
    imports: [ChatModule, MessagingModule],
})
export class AppModule {}
