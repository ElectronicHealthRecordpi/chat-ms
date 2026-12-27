import { IsIn, IsUUID } from 'class-validator';

import type { ParticipantRole } from '../../domain/messaging.types';

/** Set by the gateway from the verified JWT — never from client input. */
export class ActorDto {
    @IsUUID()
    profileId!: string;

    @IsIn(['PATIENT', 'DOCTOR'])
    role!: ParticipantRole;
}
