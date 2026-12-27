// ─────────────────────────────────────────────────────────────────────────────
// chat-ms  |  Domain — messaging types shared by the application layer
// ─────────────────────────────────────────────────────────────────────────────

export type ParticipantRole = 'PATIENT' | 'DOCTOR';

/** Authenticated caller. Always resolved by the gateway from the JWT, never by the browser. */
export interface Actor {
    profileId: string;
    role: ParticipantRole;
}

export interface ParticipantProfile {
    id: string;
    role: ParticipantRole;
    name: string;
    /** True when the owning service could not be reached and `name` is a fallback. */
    unavailable: boolean;
}

export interface MessageView {
    id: string;
    conversationId: string;
    senderId: string;
    senderRole: ParticipantRole;
    body: string;
    clientMessageId: string;
    createdAt: string;
    readAt: string | null;
}

export interface ConversationView {
    id: string;
    counterpart: ParticipantProfile;
    lastMessage: MessageView | null;
    lastMessageAt: string | null;
    unreadCount: number;
    canSend: boolean;
    createdAt: string;
}

/** NATS events published by chat-ms (consumed by the gateway and notifications-ms). */
export const MESSAGING_EVENTS = {
    messageCreated: 'messaging.message.created',
    conversationRead: 'messaging.conversation.read',
} as const;

export interface MessageCreatedEvent {
    message: MessageView;
    senderName: string;
    recipientId: string;
    recipientRole: ParticipantRole;
    /** True when this is the recipient's only unread message in the conversation. */
    firstUnread: boolean;
}

export interface ConversationReadEvent {
    conversationId: string;
    readerId: string;
    counterpartId: string;
    readAt: string;
    messageIds: string[];
}
