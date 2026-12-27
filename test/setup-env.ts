// Jest setup: config validation runs at import time, so unit tests need values.
process.env.NATS_SERVERS ??= 'nats://localhost:4222';
process.env.DATABASE_URL ??=
    process.env.MESSAGING_TEST_DATABASE_URL ?? 'postgresql://test:test@localhost:5432/test';
process.env.MESSAGING_MAX_MESSAGES_PER_MINUTE ??= '5';
process.env.MESSAGING_MAX_BODY_LENGTH ??= '200';
