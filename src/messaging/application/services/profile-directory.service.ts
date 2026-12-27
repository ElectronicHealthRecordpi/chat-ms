// ─────────────────────────────────────────────────────────────────────────────
// chat-ms  |  Application — participant display names
// Names are read from patient-ms / doctor-ms (owners of that data) and kept
// in a short-lived cache. Only the display name leaves this service; the rest
// of the profile (CI, phone, clinical data) is discarded immediately.
// ─────────────────────────────────────────────────────────────────────────────

import { Inject, Injectable, Logger } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';

import { NATS_SERVICE } from '../../../config';
import type { ParticipantProfile, ParticipantRole } from '../../domain/messaging.types';
import { natsRequest, TtlCache } from './nats-request';

const TTL_MS = 5 * 60_000;
const FAILURE_TTL_MS = 30_000;

const FALLBACK_NAME: Record<ParticipantRole, string> = {
    PATIENT: 'Paciente',
    DOCTOR: 'Profesional de salud',
};

@Injectable()
export class ProfileDirectoryService {
    private readonly logger = new Logger(ProfileDirectoryService.name);
    private readonly cache = new TtlCache<ParticipantProfile>();

    constructor(@Inject(NATS_SERVICE) private readonly client: ClientProxy) {}

    async get(id: string, role: ParticipantRole): Promise<ParticipantProfile> {
        const key = `${role}:${id}`;
        const cached = this.cache.get(key);
        if (cached) return cached;

        const cmd = role === 'PATIENT' ? 'find-one-patient' : 'find-one-doctor';
        try {
            const raw = await natsRequest<{ name?: string; lastName?: string; isDeleted?: boolean }>(
                this.client,
                cmd,
                { id },
            );
            const name = [raw?.name, raw?.lastName].filter(Boolean).join(' ').trim();
            const profile: ParticipantProfile = {
                id,
                role,
                name: name || FALLBACK_NAME[role],
                unavailable: !name,
            };
            this.cache.set(key, profile, TTL_MS);
            return profile;
        } catch (err) {
            this.logger.warn(`profile lookup failed (${cmd}): ${err instanceof Error ? err.message : 'error'}`);
            const fallback: ParticipantProfile = { id, role, name: FALLBACK_NAME[role], unavailable: true };
            this.cache.set(key, fallback, FAILURE_TTL_MS);
            return fallback;
        }
    }

    getMany(ids: string[], role: ParticipantRole): Promise<ParticipantProfile[]> {
        return Promise.all(ids.map((id) => this.get(id, role)));
    }
}
