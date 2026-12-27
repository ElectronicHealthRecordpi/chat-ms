// ─────────────────────────────────────────────────────────────────────────────
// chat-ms  |  Application — send-message DTO
// Shape of what the gateway forwards to chat-ms for each new assistant turn.
// `chatKind` selects which specialisation (patient-assistant vs
// clinical-assistant) builds the system prompt.
// ─────────────────────────────────────────────────────────────────────────────

import {
    IsIn,
    IsOptional,
    IsString,
    MaxLength,
    MinLength,
} from 'class-validator';

export type ChatKind = 'PATIENT_ASSISTANT' | 'CLINICAL_ASSISTANT';

export const CHAT_KINDS: readonly ChatKind[] = ['PATIENT_ASSISTANT', 'CLINICAL_ASSISTANT'] as const;

export class SendMessageDto {
    @IsOptional()
    @IsString()
    conversationId?: string;

    /**
     * Selects the specialisation. Defaults to CLINICAL_ASSISTANT (the
     * previous behavior, before two kinds existed). The gateway should
     * always set this explicitly per role.
     */
    @IsOptional()
    @IsIn(['PATIENT_ASSISTANT', 'CLINICAL_ASSISTANT'])
    chatKind?: ChatKind;

    @IsString()
    @MinLength(1)
    @MaxLength(8000)
    content: string;

    /**
     * Optional medical-history context injected into the system prompt.
     * Should be a pre-serialised, human-readable string the model can reason
     * about (the gateway is responsible for serialising it before calling).
     */
    @IsOptional()
    @IsString()
    @MaxLength(32000)
    patientContext?: string;

    /**
     * One-line demographics for the clinical prompt (age, gender, etc.).
     * Only used by CLINICAL_ASSISTANT. For PATIENT_ASSISTANT, the
     * patientName/personalisation comes from `patientName`.
     */
    @IsOptional()
    @IsString()
    @MaxLength(600)
    patientSummary?: string;

    @IsOptional()
    @IsString()
    @MaxLength(120)
    patientName?: string;

    @IsOptional()
    @IsString()
    @MaxLength(120)
    doctorName?: string;

    @IsOptional()
    @IsString()
    @MaxLength(120)
    specialty?: string;

    /** Pre-serialised upcoming appointments (PATIENT_ASSISTANT only). */
    @IsOptional()
    @IsString()
    @MaxLength(8000)
    upcomingAppointments?: string;

    /** Pre-serialised disease recommendations (PATIENT_ASSISTANT only). */
    @IsOptional()
    @IsString()
    @MaxLength(8000)
    diseaseRecommendations?: string;

    @IsOptional()
    @IsString()
    @MaxLength(120)
    title?: string;

    @IsOptional()
    @IsString()
    patientId?: string;

    /** Optional user id — used to attribute the conversation. */
    @IsOptional()
    @IsString()
    ownerId?: string;

    /** Tags the source view, e.g. 'doctor.medical-history'. */
    @IsOptional()
    @IsString()
    @MaxLength(60)
    source?: string;
}
