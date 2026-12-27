import { Type } from 'class-transformer';
import {
    IsInt,
    IsNotEmpty,
    IsOptional,
    IsString,
    IsUUID,
    Matches,
    Max,
    MaxLength,
    Min,
    ValidateNested,
} from 'class-validator';

import { ActorDto } from './actor.dto';

class WithActor {
    @ValidateNested()
    @Type(() => ActorDto)
    actor!: ActorDto;
}

export class ListContactsDto extends WithActor {
    @IsOptional()
    @IsString()
    @MaxLength(80)
    search?: string;
}

export class ListConversationsDto extends WithActor {
    @IsOptional()
    @IsString()
    @MaxLength(80)
    search?: string;
}

export class OpenConversationDto extends WithActor {
    @IsUUID()
    counterpartId!: string;
}

export class ConversationRefDto extends WithActor {
    @IsUUID()
    conversationId!: string;
}

export class ListMessagesDto extends ConversationRefDto {
    /** Older page: messages strictly before this message id. */
    @IsOptional()
    @IsUUID()
    before?: string;

    /** Sync after reconnect: messages strictly after this message id. */
    @IsOptional()
    @IsUUID()
    after?: string;

    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(100)
    limit?: number;
}

export class SendMessageDto extends ConversationRefDto {
    @IsString()
    @IsNotEmpty()
    @MaxLength(4000)
    body!: string;

    @IsString()
    @Matches(/^[A-Za-z0-9_-]{8,64}$/, { message: 'clientMessageId inválido' })
    clientMessageId!: string;
}

export class MarkReadDto extends ConversationRefDto {}

export class UnreadCountDto extends WithActor {}
