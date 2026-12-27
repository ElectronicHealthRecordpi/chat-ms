import { RpcException } from '@nestjs/microservices';

import { FakeNatsClient } from '../../testing/fake-nats-client';
import { CareRelationshipService } from './care-relationship.service';
import { sanitizeBody } from './messaging.application.service';

const P = '11111111-1111-4111-8111-111111111111';
const D = '22222222-2222-4222-8222-222222222222';

describe('CareRelationshipService', () => {
    it('authorizes when an appointment links the pair', async () => {
        const client = new FakeNatsClient()
            .on('care-relationship.exists', () => ({ exists: true }))
            .on('encounter.care-relationship.exists', () => ({ exists: false }));
        await expect(new CareRelationshipService(client.asClientProxy()).exists(P, D)).resolves.toBe(true);
    });

    it('authorizes from encounters even if appointment-ms is down', async () => {
        const client = new FakeNatsClient().on('encounter.care-relationship.exists', () => ({ exists: true }));
        await expect(new CareRelationshipService(client.asClientProxy()).exists(P, D)).resolves.toBe(true);
    });

    it('denies when no source links the pair', async () => {
        const client = new FakeNatsClient()
            .on('care-relationship.exists', () => ({ exists: false }))
            .on('encounter.care-relationship.exists', () => ({ exists: false }));
        await expect(new CareRelationshipService(client.asClientProxy()).exists(P, D)).resolves.toBe(false);
    });

    it('fails closed (503) when no source can be reached', async () => {
        const service = new CareRelationshipService(new FakeNatsClient().asClientProxy());
        await expect(service.exists(P, D)).rejects.toBeInstanceOf(RpcException);
    });

    it('merges contacts from both sources and flags partial results', async () => {
        const client = new FakeNatsClient().on('care-relationship.contacts', () => ({ contactIds: [D] }));
        const result = await new CareRelationshipService(client.asClientProxy()).contactIds({ profileId: P, role: 'PATIENT' });
        expect([...result.contactIds]).toEqual([D]);
        expect(result.partial).toBe(true);
    });
});

describe('sanitizeBody', () => {
    it('strips control and bidi-override characters and trims', () => {
        expect(sanitizeBody('  hola\u0000 ‮mundo\u0007 ', 100)).toBe('hola mundo');
    });

    it('normalizes line endings and collapses long blank runs', () => {
        expect(sanitizeBody('a\r\n\r\n\r\n\r\n\r\nb', 100)).toBe('a\n\n\nb');
    });

    it('rejects empty and oversized messages', () => {
        expect(() => sanitizeBody(' \u0000 ', 100)).toThrow(RpcException);
        expect(() => sanitizeBody('x'.repeat(101), 100)).toThrow(RpcException);
    });
});
