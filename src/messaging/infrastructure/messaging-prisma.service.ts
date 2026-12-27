// ─────────────────────────────────────────────────────────────────────────────
// chat-ms  |  Infrastructure — Prisma client for the messaging database
// ─────────────────────────────────────────────────────────────────────────────

import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class MessagingPrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger(MessagingPrismaService.name);

    async onModuleInit() {
        let retries = 5;
        while (retries > 0) {
            try {
                await this.$connect();
                return;
            } catch (error) {
                retries--;
                if (retries === 0) throw error;
                this.logger.warn(`Messaging DB not ready, retrying... (${retries} left)`);
                await new Promise((res) => setTimeout(res, 3000));
            }
        }
    }

    async onModuleDestroy() {
        await this.$disconnect();
    }
}
