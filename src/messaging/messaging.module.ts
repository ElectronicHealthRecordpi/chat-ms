import { Module } from '@nestjs/common';

import { NatsModule } from '../transports/nats.module';
import { MessagingController } from './presentation/messaging.controller';
import { MessagingApplicationService } from './application/services/messaging.application.service';
import { CareRelationshipService } from './application/services/care-relationship.service';
import { ProfileDirectoryService } from './application/services/profile-directory.service';
import { MessagingPrismaService } from './infrastructure/messaging-prisma.service';

@Module({
    imports: [NatsModule],
    controllers: [MessagingController],
    providers: [
        MessagingApplicationService,
        CareRelationshipService,
        ProfileDirectoryService,
        MessagingPrismaService,
    ],
})
export class MessagingModule {}
