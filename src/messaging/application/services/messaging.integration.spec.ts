/**
 * Integration tests against a real PostgreSQL database with the real migration.
 * Enabled only when MESSAGING_TEST_DATABASE_URL points to a disposable database:
 *
 *   MESSAGING_TEST_DATABASE_URL=postgresql://... npx prisma migrate deploy
 *   MESSAGING_TEST_DATABASE_URL=postgresql://... npm run test:messaging:integration
 *
 * Other services (appointment-ms, encounter-ms, patient-ms, doctor-ms) are
 * replaced by a scripted NATS client; every id below is generated per run.
 */
import { randomUUID } from 'crypto';
import { RpcException } from '@nestjs/microservices';

import { MessagingPrismaService } from '../../infrastructure/messaging-prisma.service';
import { FakeNatsClient } from '../../testing/fake-nats-client';
import type { Actor } from '../../domain/messaging.types';
import { CareRelationshipService } from './care-relationship.service';
import { MessagingApplicationService } from './messaging.application.service';
import { ProfileDirectoryService } from './profile-directory.service';

const enabled = !!process.env.MESSAGING_TEST_DATABASE_URL;
const describeDb = enabled ? describe : describe.skip;

function rpcStatus(err: unknown): number | undefined {
    if (!(err instanceof RpcException)) return undefined;
    const e = err.getError() as { status?: number };
    return typeof e === 'object' ? e.status : undefined;
}

async function expectStatus(promise: Promise<unknown>, status: number) {
    let caught: unknown;
    try {
        await promise;
    } catch (err) {
        caught = err;
    }
    expect(rpcStatus(caught)).toBe(status);
}

const clientId = () => randomUUID().replace(/-/g, '');

describeDb('MessagingApplicationService (PostgreSQL)', () => {
    const prisma = new MessagingPrismaService();

    let client: FakeNatsClient;
    let service: MessagingApplicationService;
    /** Pairs "patientId:doctorId" with an active care relationship. */
    let relationships: Set<string>;

    let patient: Actor;
    let doctor: Actor;
    let otherPatient: Actor;
    let unrelatedDoctor: Actor;

    beforeAll(async () => {
        await prisma.$connect();
    });

    afterAll(async () => {
        await prisma.$disconnect();
    });

    beforeEach(() => {
        patient = { profileId: randomUUID(), role: 'PATIENT' };
        doctor = { profileId: randomUUID(), role: 'DOCTOR' };
        otherPatient = { profileId: randomUUID(), role: 'PATIENT' };
        unrelatedDoctor = { profileId: randomUUID(), role: 'DOCTOR' };
        relationships = new Set([`${patient.profileId}:${doctor.profileId}`]);

        const exists = ({ patientId, doctorId }: { patientId: string; doctorId: string }) => ({
            exists: relationships.has(`${patientId}:${doctorId}`),
        });
        const contacts = ({ profileId, role }: { profileId: string; role: string }) => ({
            contactIds: [...relationships]
                .map((pair) => pair.split(':'))
                .filter(([p, d]) => (role === 'PATIENT' ? p : d) === profileId)
                .map(([p, d]) => (role === 'PATIENT' ? d : p)),
        });

        client = new FakeNatsClient()
            .on('care-relationship.exists', exists)
            .on('encounter.care-relationship.exists', () => ({ exists: false }))
            .on('care-relationship.contacts', contacts)
            .on('encounter.care-relationship.contacts', () => ({ contactIds: [] }))
            .on('find-one-patient', ({ id }: { id: string }) => ({ name: 'Paciente', lastName: id.slice(0, 4), ci: 'secret' }))
            .on('find-one-doctor', ({ id }: { id: string }) => ({ name: 'Dra.', lastName: id.slice(0, 4) }));

        const proxy = client.asClientProxy();
        service = new MessagingApplicationService(
            prisma,
            new CareRelationshipService(proxy),
            new ProfileDirectoryService(proxy),
            proxy,
        );
    });

    const open = () => service.openConversation({ actor: patient, counterpartId: doctor.profileId });
    const send = (actor: Actor, conversationId: string, body: string, id = clientId()) =>
        service.sendMessage({ actor, conversationId, body, clientMessageId: id });

    it('lets a patient write to an authorized doctor and the doctor reply', async () => {
        const conversation = await open();
        expect(conversation.counterpart.name).toContain('Dra.');

        await send(patient, conversation.id, 'Buenos días, doctora');
        await send(doctor, conversation.id, 'Buenos días, ¿en qué le ayudo?');

        const page = await service.listMessages({ actor: doctor, conversationId: conversation.id });
        expect(page.data.map((m) => m.body)).toEqual(['Buenos días, doctora', 'Buenos días, ¿en qué le ayudo?']);
        expect(page.data.map((m) => m.senderRole)).toEqual(['PATIENT', 'DOCTOR']);
    });

    it('never exposes other profile fields from patient-ms', async () => {
        const conversation = await service.openConversation({ actor: doctor, counterpartId: patient.profileId });
        expect(JSON.stringify(conversation)).not.toContain('secret');
    });

    it('refuses to open a conversation without a care relationship', async () => {
        await expectStatus(service.openConversation({ actor: patient, counterpartId: unrelatedDoctor.profileId }), 403);
    });

    it('hides conversations from third parties (404 on read, list and send)', async () => {
        const conversation = await open();
        await send(patient, conversation.id, 'privado');

        await expectStatus(service.getConversation({ actor: otherPatient, conversationId: conversation.id }), 404);
        await expectStatus(service.listMessages({ actor: otherPatient, conversationId: conversation.id }), 404);
        await expectStatus(send(otherPatient, conversation.id, 'intruso'), 404);
        await expectStatus(service.markRead({ actor: unrelatedDoctor, conversationId: conversation.id }), 404);
        expect((await service.listConversations({ actor: otherPatient })).data).toHaveLength(0);
    });

    it('rejects sends to a conversation that does not exist', async () => {
        await expectStatus(send(patient, randomUUID(), 'hola'), 404);
    });

    it('is idempotent for retried sends with the same clientMessageId', async () => {
        const conversation = await open();
        const id = clientId();
        const [a, b] = await Promise.all([
            send(patient, conversation.id, 'reintento', id),
            send(patient, conversation.id, 'reintento', id),
        ]);
        expect(a.id).toBe(b.id);
        const page = await service.listMessages({ actor: patient, conversationId: conversation.id });
        expect(page.data).toHaveLength(1);
    });

    it('keeps unread counts and read receipts consistent', async () => {
        const conversation = await open();
        await send(patient, conversation.id, 'uno');
        await send(patient, conversation.id, 'dos');

        const created = client.emitted.filter((e) => e.pattern === 'messaging.message.created');
        expect(created.map((e) => e.payload.firstUnread)).toEqual([true, false]);
        expect(created[0].payload.recipientId).toBe(doctor.profileId);

        expect(await service.unreadCount({ actor: doctor })).toEqual({ unread: 2, conversations: 1 });
        expect(await service.unreadCount({ actor: patient })).toEqual({ unread: 0, conversations: 0 });
        const [listed] = (await service.listConversations({ actor: doctor })).data;
        expect(listed.unreadCount).toBe(2);
        expect(listed.lastMessage?.body).toBe('dos');

        const result = await service.markRead({ actor: doctor, conversationId: conversation.id });
        expect(result.marked).toBe(2);
        expect(await service.unreadCount({ actor: doctor })).toEqual({ unread: 0, conversations: 0 });

        const readEvent = client.emitted.find((e) => e.pattern === 'messaging.conversation.read');
        expect(readEvent?.payload).toMatchObject({ readerId: doctor.profileId, counterpartId: patient.profileId });
        const page = await service.listMessages({ actor: patient, conversationId: conversation.id });
        expect(page.data.every((m) => m.readAt !== null)).toBe(true);

        // A new message after reading is again the first unread one.
        await send(patient, conversation.id, 'tres');
        const last = client.emitted.filter((e) => e.pattern === 'messaging.message.created').pop();
        expect(last?.payload.firstUnread).toBe(true);
    });

    it('paginates history in chronological order with before/after cursors', async () => {
        const conversation = await open();
        const sent: string[] = [];
        for (let i = 0; i < 5; i++) {
            const m = await send(i % 2 ? doctor : patient, conversation.id, `m${i}`);
            sent.push(m.id);
        }

        const latest = await service.listMessages({ actor: patient, conversationId: conversation.id, limit: 2 });
        expect(latest.data.map((m) => m.body)).toEqual(['m3', 'm4']);
        expect(latest.hasMore).toBe(true);

        const older = await service.listMessages({
            actor: patient,
            conversationId: conversation.id,
            before: latest.data[0].id,
            limit: 10,
        });
        expect(older.data.map((m) => m.body)).toEqual(['m0', 'm1', 'm2']);
        expect(older.hasMore).toBe(false);

        const newer = await service.listMessages({ actor: patient, conversationId: conversation.id, after: sent[1] });
        expect(newer.data.map((m) => m.body)).toEqual(['m2', 'm3', 'm4']);
    });

    it('orders conversations by most recent activity', async () => {
        const second: Actor = { profileId: randomUUID(), role: 'DOCTOR' };
        relationships.add(`${patient.profileId}:${second.profileId}`);
        const a = await open();
        const b = await service.openConversation({ actor: patient, counterpartId: second.profileId });

        await send(patient, a.id, 'primero');
        await send(patient, b.id, 'después');
        expect((await service.listConversations({ actor: patient })).data.map((c) => c.id)).toEqual([b.id, a.id]);

        await send(patient, a.id, 'otra vez');
        expect((await service.listConversations({ actor: patient })).data.map((c) => c.id)).toEqual([a.id, b.id]);
    });

    it('rate-limits a sender that floods a conversation', async () => {
        const conversation = await open();
        const limit = Number(process.env.MESSAGING_MAX_MESSAGES_PER_MINUTE);
        for (let i = 0; i < limit; i++) await send(patient, conversation.id, `msg ${i}`);
        await expectStatus(send(patient, conversation.id, 'uno más'), 429);
    });

    it('blocks new messages when the care relationship ends but keeps the history readable', async () => {
        const conversation = await open();
        await send(patient, conversation.id, 'antes');

        relationships.clear();
        const fresh = new MessagingApplicationService(
            prisma,
            new CareRelationshipService(client.asClientProxy()),
            new ProfileDirectoryService(client.asClientProxy()),
            client.asClientProxy(),
        );
        await expectStatus(
            fresh.sendMessage({ actor: patient, conversationId: conversation.id, body: 'después', clientMessageId: clientId() }),
            403,
        );
        const view = await fresh.getConversation({ actor: patient, conversationId: conversation.id });
        expect(view.canSend).toBe(false);
        const page = await fresh.listMessages({ actor: patient, conversationId: conversation.id });
        expect(page.data.map((m) => m.body)).toEqual(['antes']);
    });

    it('sanitizes the stored body', async () => {
        const conversation = await open();
        const m = await send(patient, conversation.id, '  hola\u0000‮ mundo  ');
        expect(m.body).toBe('hola mundo');
    });
});
