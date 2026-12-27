// ─────────────────────────────────────────────────────────────────────────────
// chat-ms  |  Application — patient ↔ doctor messaging use cases
//
// Security model
//   • The caller (`actor`) is always resolved by the gateway from the JWT.
//   • A conversation is only visible to its two participants; any other caller
//     gets 404 so the existence of the conversation is not revealed.
//   • Opening a conversation and sending require an active care relationship.
//   • Sends are idempotent per (conversation, sender, clientMessageId) and
//     rate-limited per sender.
//   • Message bodies are never logged.
// ─────────────────────────────────────────────────────────────────────────────

import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { ClientProxy, RpcException } from '@nestjs/microservices';
import { Conversation, Message, Prisma } from '@prisma/client';

import { envs, NATS_SERVICE } from '../../../config';
import { MessagingPrismaService } from '../../infrastructure/messaging-prisma.service';
import {
    Actor,
    ConversationReadEvent,
    ConversationView,
    MESSAGING_EVENTS,
    MessageCreatedEvent,
    MessageView,
    ParticipantRole,
} from '../../domain/messaging.types';
import {
    ConversationRefDto,
    ListContactsDto,
    ListConversationsDto,
    ListMessagesDto,
    MarkReadDto,
    OpenConversationDto,
    SendMessageDto,
    UnreadCountDto,
} from '../dto';
import { CareRelationshipService } from './care-relationship.service';
import { ProfileDirectoryService } from './profile-directory.service';

const DEFAULT_PAGE_SIZE = 30;

// C0 controls except TAB (\x09), LF (\x0A) and CR (\x0D), plus DEL and the
// Unicode bidi overrides that can be used to disguise text.
// eslint-disable-next-line no-control-regex
const UNSAFE_CHARS = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F‪-‮⁦-⁩]/g;

type ConversationWithLast = Conversation & { messages: Message[] };

export function sanitizeBody(raw: string, maxLength: number): string {
    const body = raw.replace(/\r\n?/g, '\n').replace(UNSAFE_CHARS, '').replace(/\n{4,}/g, '\n\n\n').trim();
    if (!body) {
        throw new RpcException({ status: HttpStatus.BAD_REQUEST, message: 'El mensaje no puede estar vacío' });
    }
    if (body.length > maxLength) {
        throw new RpcException({
            status: HttpStatus.BAD_REQUEST,
            message: `El mensaje no puede superar ${maxLength} caracteres`,
        });
    }
    return body;
}

function normalize(text: string): string {
    return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

function toMessageView(m: Message): MessageView {
    return {
        id: m.id,
        conversationId: m.conversationId,
        senderId: m.senderId,
        senderRole: m.senderRole,
        body: m.body,
        clientMessageId: m.clientMessageId,
        createdAt: m.createdAt.toISOString(),
        readAt: m.readAt ? m.readAt.toISOString() : null,
    };
}

function counterpartOf(conversation: Conversation, actor: Actor): { id: string; role: ParticipantRole } {
    return actor.role === 'PATIENT'
        ? { id: conversation.doctorId, role: 'DOCTOR' }
        : { id: conversation.patientId, role: 'PATIENT' };
}

function participantFilter(actor: Actor): Prisma.ConversationWhereInput {
    return actor.role === 'PATIENT' ? { patientId: actor.profileId } : { doctorId: actor.profileId };
}

@Injectable()
export class MessagingApplicationService {
    private readonly logger = new Logger(MessagingApplicationService.name);

    constructor(
        private readonly prisma: MessagingPrismaService,
        private readonly careRelationship: CareRelationshipService,
        private readonly profiles: ProfileDirectoryService,
        @Inject(NATS_SERVICE) private readonly client: ClientProxy,
    ) {}

    // ── Contacts ─────────────────────────────────────────────────────────────

    async listContacts(dto: ListContactsDto) {
        const { actor } = dto;
        const { contactIds, partial } = await this.careRelationship.contactIds(actor);
        const counterpartRole: ParticipantRole = actor.role === 'PATIENT' ? 'DOCTOR' : 'PATIENT';
        const ids = [...contactIds];

        const [profiles, conversations] = await Promise.all([
            this.profiles.getMany(ids, counterpartRole),
            this.prisma.conversation.findMany({
                where: {
                    ...participantFilter(actor),
                    [actor.role === 'PATIENT' ? 'doctorId' : 'patientId']: { in: ids },
                },
                select: { id: true, patientId: true, doctorId: true },
            }),
        ]);
        const conversationByCounterpart = new Map(
            conversations.map((c) => [actor.role === 'PATIENT' ? c.doctorId : c.patientId, c.id]),
        );

        const term = dto.search ? normalize(dto.search) : '';
        const data = profiles
            .filter((p) => !term || normalize(p.name).includes(term))
            .sort((a, b) => a.name.localeCompare(b.name, 'es'))
            .map((p) => ({ ...p, conversationId: conversationByCounterpart.get(p.id) ?? null }));

        return { data, partial };
    }

    // ── Conversations ────────────────────────────────────────────────────────

    async listConversations(dto: ListConversationsDto) {
        const { actor } = dto;
        const conversations = await this.prisma.conversation.findMany({
            where: participantFilter(actor),
            include: { messages: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 } },
            orderBy: [{ lastMessageAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
        });

        // Which counterparts can still be messaged — one lookup for the whole list.
        let allowed: Set<string> | null = null;
        try {
            allowed = (await this.careRelationship.contactIds(actor)).contactIds;
        } catch {
            allowed = null; // unknown: the send endpoint enforces the rule anyway
        }

        const views = await this.toConversationViews(conversations, actor, allowed);
        const term = dto.search ? normalize(dto.search) : '';
        return { data: term ? views.filter((v) => normalize(v.counterpart.name).includes(term)) : views };
    }

    async openConversation(dto: OpenConversationDto) {
        const { actor, counterpartId } = dto;
        const patientId = actor.role === 'PATIENT' ? actor.profileId : counterpartId;
        const doctorId = actor.role === 'DOCTOR' ? actor.profileId : counterpartId;

        if (!(await this.careRelationship.exists(patientId, doctorId))) {
            throw new RpcException({
                status: HttpStatus.FORBIDDEN,
                message: 'Solo puedes escribir a profesionales o pacientes con los que tienes una relación de atención',
            });
        }

        let conversation: Conversation;
        try {
            conversation = await this.prisma.conversation.upsert({
                where: { patientId_doctorId: { patientId, doctorId } },
                create: { patientId, doctorId },
                update: {},
            });
        } catch (err) {
            // Two concurrent opens of the same pair: the loser reads the winner's row.
            if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
                conversation = await this.prisma.conversation.findUniqueOrThrow({
                    where: { patientId_doctorId: { patientId, doctorId } },
                });
            } else {
                throw err;
            }
        }
        return this.getConversation({ actor, conversationId: conversation.id });
    }

    async getConversation(dto: ConversationRefDto): Promise<ConversationView> {
        const conversation = await this.prisma.conversation.findFirst({
            where: { id: dto.conversationId, ...participantFilter(dto.actor) },
            include: { messages: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 } },
        });
        if (!conversation) throw this.notFound();

        const counterpart = counterpartOf(conversation, dto.actor);
        const canSend = await this.careRelationship
            .exists(conversation.patientId, conversation.doctorId)
            .catch(() => true);
        const [view] = await this.toConversationViews([conversation], dto.actor, canSend ? new Set([counterpart.id]) : new Set());
        return view;
    }

    // ── Messages ─────────────────────────────────────────────────────────────

    async listMessages(dto: ListMessagesDto) {
        const conversation = await this.assertParticipant(dto.conversationId, dto.actor);
        const limit = dto.limit ?? DEFAULT_PAGE_SIZE;

        if (dto.before && dto.after) {
            throw new RpcException({ status: HttpStatus.BAD_REQUEST, message: 'Usa before o after, no ambos' });
        }

        const cursorId = dto.before ?? dto.after;
        let where: Prisma.MessageWhereInput = { conversationId: conversation.id };
        let direction: 'asc' | 'desc' = 'desc';

        if (cursorId) {
            const cursor = await this.prisma.message.findFirst({
                where: { id: cursorId, conversationId: conversation.id },
                select: { id: true, createdAt: true },
            });
            if (!cursor) {
                throw new RpcException({ status: HttpStatus.BAD_REQUEST, message: 'Cursor de paginación inválido' });
            }
            const op = dto.before ? 'lt' : 'gt';
            direction = dto.before ? 'desc' : 'asc';
            where = {
                conversationId: conversation.id,
                OR: [
                    { createdAt: { [op]: cursor.createdAt } },
                    { createdAt: cursor.createdAt, id: { [op]: cursor.id } },
                ],
            };
        }

        const rows = await this.prisma.message.findMany({
            where,
            orderBy: [{ createdAt: direction }, { id: direction }],
            take: limit + 1,
        });
        const hasMore = rows.length > limit;
        const page = rows.slice(0, limit);
        // Always return chronological (oldest → newest) order.
        const data = (direction === 'desc' ? page.reverse() : page).map(toMessageView);

        return { data, hasMore };
    }

    async sendMessage(dto: SendMessageDto): Promise<MessageView> {
        const { actor } = dto;
        const conversation = await this.assertParticipant(dto.conversationId, actor);

        // Idempotent retry: the same clientMessageId returns the stored message.
        const existing = await this.prisma.message.findUnique({
            where: {
                conversationId_senderId_clientMessageId: {
                    conversationId: conversation.id,
                    senderId: actor.profileId,
                    clientMessageId: dto.clientMessageId,
                },
            },
        });
        if (existing) return toMessageView(existing);

        if (!(await this.careRelationship.exists(conversation.patientId, conversation.doctorId))) {
            throw new RpcException({
                status: HttpStatus.FORBIDDEN,
                message: 'La relación de atención con este contacto ya no está activa; no es posible enviar mensajes',
            });
        }

        await this.enforceRateLimit(actor.profileId);
        const body = sanitizeBody(dto.body, envs.messagingMaxBodyLength);

        let message: Message;
        try {
            message = await this.prisma.$transaction(async (tx) => {
                const created = await tx.message.create({
                    data: {
                        conversationId: conversation.id,
                        senderId: actor.profileId,
                        senderRole: actor.role,
                        body,
                        clientMessageId: dto.clientMessageId,
                    },
                });
                await tx.conversation.update({
                    where: { id: conversation.id },
                    data: { lastMessageAt: created.createdAt },
                });
                return created;
            });
        } catch (err) {
            // Concurrent retry with the same clientMessageId won the race.
            if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
                const winner = await this.prisma.message.findUniqueOrThrow({
                    where: {
                        conversationId_senderId_clientMessageId: {
                            conversationId: conversation.id,
                            senderId: actor.profileId,
                            clientMessageId: dto.clientMessageId,
                        },
                    },
                });
                return toMessageView(winner);
            }
            throw err;
        }

        const view = toMessageView(message);
        await this.publishMessageCreated(conversation, actor, view);
        return view;
    }

    async markRead(dto: MarkReadDto) {
        const conversation = await this.assertParticipant(dto.conversationId, dto.actor);
        const counterpart = counterpartOf(conversation, dto.actor);

        const unread = await this.prisma.message.findMany({
            where: { conversationId: conversation.id, senderId: counterpart.id, readAt: null },
            select: { id: true },
        });
        if (unread.length === 0) return { marked: 0, readAt: null };

        const readAt = new Date();
        const ids = unread.map((m) => m.id);
        const result = await this.prisma.message.updateMany({
            where: { id: { in: ids }, readAt: null },
            data: { readAt },
        });

        const event: ConversationReadEvent = {
            conversationId: conversation.id,
            readerId: dto.actor.profileId,
            counterpartId: counterpart.id,
            readAt: readAt.toISOString(),
            messageIds: ids,
        };
        this.emit(MESSAGING_EVENTS.conversationRead, event);

        return { marked: result.count, readAt: event.readAt };
    }

    async unreadCount(dto: UnreadCountDto) {
        const where: Prisma.MessageWhereInput = {
            readAt: null,
            senderId: { not: dto.actor.profileId },
            conversation: participantFilter(dto.actor),
        };
        const [unread, grouped] = await Promise.all([
            this.prisma.message.count({ where }),
            this.prisma.message.groupBy({ by: ['conversationId'], where, _count: { _all: true } }),
        ]);
        return { unread, conversations: grouped.length };
    }

    // ── Helpers ──────────────────────────────────────────────────────────────

    private async assertParticipant(conversationId: string, actor: Actor): Promise<Conversation> {
        const conversation = await this.prisma.conversation.findFirst({
            where: { id: conversationId, ...participantFilter(actor) },
        });
        if (!conversation) throw this.notFound();
        return conversation;
    }

    private notFound() {
        return new RpcException({ status: HttpStatus.NOT_FOUND, message: 'Conversación no encontrada' });
    }

    private async enforceRateLimit(senderId: string) {
        const since = new Date(Date.now() - 60_000);
        const recent = await this.prisma.message.count({ where: { senderId, createdAt: { gte: since } } });
        if (recent >= envs.messagingMaxMessagesPerMinute) {
            throw new RpcException({
                status: HttpStatus.TOO_MANY_REQUESTS,
                message: 'Estás enviando mensajes demasiado rápido. Espera un momento e inténtalo de nuevo.',
            });
        }
    }

    private async toConversationViews(
        conversations: ConversationWithLast[],
        actor: Actor,
        allowed: Set<string> | null,
    ): Promise<ConversationView[]> {
        if (conversations.length === 0) return [];
        const ids = conversations.map((c) => c.id);
        const counterpartRole: ParticipantRole = actor.role === 'PATIENT' ? 'DOCTOR' : 'PATIENT';

        const [unreadGroups, profiles] = await Promise.all([
            this.prisma.message.groupBy({
                by: ['conversationId'],
                where: { conversationId: { in: ids }, senderId: { not: actor.profileId }, readAt: null },
                _count: { _all: true },
            }),
            this.profiles.getMany(conversations.map((c) => counterpartOf(c, actor).id), counterpartRole),
        ]);
        const unreadBy = new Map(unreadGroups.map((g) => [g.conversationId, g._count._all]));

        return conversations.map((c, i) => {
            const last = c.messages[0];
            return {
                id: c.id,
                counterpart: profiles[i],
                lastMessage: last ? toMessageView(last) : null,
                lastMessageAt: c.lastMessageAt ? c.lastMessageAt.toISOString() : null,
                unreadCount: unreadBy.get(c.id) ?? 0,
                canSend: allowed === null ? true : allowed.has(profiles[i].id),
                createdAt: c.createdAt.toISOString(),
            };
        });
    }

    private async publishMessageCreated(conversation: Conversation, actor: Actor, message: MessageView) {
        const recipient = counterpartOf(conversation, actor);
        const [unreadForRecipient, sender] = await Promise.all([
            this.prisma.message.count({
                where: { conversationId: conversation.id, senderId: actor.profileId, readAt: null },
            }),
            this.profiles.get(actor.profileId, actor.role),
        ]);
        const event: MessageCreatedEvent = {
            message,
            senderName: sender.name,
            recipientId: recipient.id,
            recipientRole: recipient.role,
            firstUnread: unreadForRecipient === 1,
        };
        this.emit(MESSAGING_EVENTS.messageCreated, event);
    }

    /** Fire-and-forget: a delivery problem must not fail a message already stored. */
    private emit(pattern: string, payload: unknown) {
        this.client.emit(pattern, payload).subscribe({
            error: (err: unknown) =>
                this.logger.warn(`Could not publish ${pattern}: ${err instanceof Error ? err.message : 'error'}`),
        });
    }
}
