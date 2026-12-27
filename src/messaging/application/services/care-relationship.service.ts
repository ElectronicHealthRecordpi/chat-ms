// ─────────────────────────────────────────────────────────────────────────────
// chat-ms  |  Application — care relationship (messaging authorization)
//
// A patient and a doctor may message each other when they share at least one
// non-cancelled appointment (appointment-ms; referrals also create one) or a
// non-cancelled clinical encounter (encounter-ms).
// The check fails closed: if neither source can be reached, access is denied.
// ─────────────────────────────────────────────────────────────────────────────

import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { ClientProxy, RpcException } from '@nestjs/microservices';

import { NATS_SERVICE } from '../../../config';
import type { Actor } from '../../domain/messaging.types';
import { natsRequest, TtlCache } from './nats-request';

const POSITIVE_TTL_MS = 60_000;
const NEGATIVE_TTL_MS = 15_000;

const SOURCES = [
    { name: 'appointment-ms', exists: 'care-relationship.exists', contacts: 'care-relationship.contacts' },
    { name: 'encounter-ms', exists: 'encounter.care-relationship.exists', contacts: 'encounter.care-relationship.contacts' },
] as const;

export interface ContactIdsResult {
    contactIds: Set<string>;
    /** True when one of the sources failed and the list may be incomplete. */
    partial: boolean;
}

@Injectable()
export class CareRelationshipService {
    private readonly logger = new Logger(CareRelationshipService.name);
    private readonly cache = new TtlCache<boolean>();

    constructor(@Inject(NATS_SERVICE) private readonly client: ClientProxy) {}

    async exists(patientId: string, doctorId: string): Promise<boolean> {
        const key = `${patientId}:${doctorId}`;
        const cached = this.cache.get(key);
        if (cached !== undefined) return cached;

        const results = await Promise.allSettled(
            SOURCES.map((s) => natsRequest<{ exists: boolean }>(this.client, s.exists, { patientId, doctorId })),
        );

        const related = results.some((r) => r.status === 'fulfilled' && r.value?.exists === true);
        if (related) {
            this.cache.set(key, true, POSITIVE_TTL_MS);
            return true;
        }
        if (results.every((r) => r.status === 'rejected')) {
            this.logFailures(results);
            throw new RpcException({
                status: HttpStatus.SERVICE_UNAVAILABLE,
                message: 'No se pudo verificar la relación de atención. Intenta nuevamente.',
            });
        }
        // One source answered "no" and the other failed: deny without caching the doubt.
        if (results.some((r) => r.status === 'rejected')) {
            this.logFailures(results);
            return false;
        }
        this.cache.set(key, false, NEGATIVE_TTL_MS);
        return false;
    }

    async contactIds(actor: Actor): Promise<ContactIdsResult> {
        const results = await Promise.allSettled(
            SOURCES.map((s) =>
                natsRequest<{ contactIds: string[] }>(this.client, s.contacts, {
                    profileId: actor.profileId,
                    role: actor.role,
                }),
            ),
        );
        if (results.every((r) => r.status === 'rejected')) {
            this.logFailures(results);
            throw new RpcException({
                status: HttpStatus.SERVICE_UNAVAILABLE,
                message: 'No se pudieron cargar tus contactos autorizados. Intenta nuevamente.',
            });
        }
        const contactIds = new Set<string>();
        for (const r of results) {
            if (r.status === 'fulfilled') r.value?.contactIds?.forEach((id) => contactIds.add(id));
        }
        const partial = results.some((r) => r.status === 'rejected');
        if (partial) this.logFailures(results);
        return { contactIds, partial };
    }

    private logFailures(results: PromiseSettledResult<unknown>[]) {
        results.forEach((r, i) => {
            if (r.status === 'rejected') {
                const reason = r.reason instanceof Error ? r.reason.message : 'error';
                this.logger.warn(`care-relationship source ${SOURCES[i].name} unavailable: ${reason}`);
            }
        });
    }
}
