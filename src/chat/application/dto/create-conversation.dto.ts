// ─────────────────────────────────────────────────────────────────────────────
// chat-ms  |  Application — create-conversation DTO
// ─────────────────────────────────────────────────────────────────────────────

import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class CreateConversationDto {
    @IsString()
    @MinLength(1)
    @MaxLength(120)
    title: string;

    @IsOptional()
    @IsString()
    @MaxLength(60)
    kind?: 'LLM_ASSISTANT' | 'DIRECT';

    @IsOptional()
    @IsString()
    patientId?: string;

    @IsOptional()
    @IsString()
    ownerId?: string;
}
