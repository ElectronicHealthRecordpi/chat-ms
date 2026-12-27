import 'dotenv/config';
import * as joi from 'joi';

interface EnvVars {
  PORT: number;
  NATS_SERVERS: string[];
  OLLAMA_BASE_URL: string;
  OLLAMA_MODEL: string;
  OLLAMA_TIMEOUT_MS: number;
  DATABASE_URL: string;
  MESSAGING_MAX_MESSAGES_PER_MINUTE: number;
  MESSAGING_MAX_BODY_LENGTH: number;
}

const schema = joi
  .object({
    PORT: joi.number().default(3010),
    NATS_SERVERS: joi.array().items(joi.string()).required(),
    OLLAMA_BASE_URL: joi
      .string()
      .uri()
      .default('http://host.docker.internal:11434'),
    OLLAMA_MODEL: joi.string().default('qwen2.5:7b'),
    OLLAMA_TIMEOUT_MS: joi.number().default(120000),
    // Patient ↔ doctor messaging (persistent)
    DATABASE_URL: joi.string().uri().required(),
    MESSAGING_MAX_MESSAGES_PER_MINUTE: joi.number().integer().min(1).default(30),
    MESSAGING_MAX_BODY_LENGTH: joi.number().integer().min(1).max(4000).default(2000),
  })
  .unknown(true);

const { error, value } = schema.validate({
  ...process.env,
  NATS_SERVERS: process.env.NATS_SERVERS?.split(','),
});

if (error) {
  throw new Error(`Config validation error: ${error.message}`);
}

const envVars: EnvVars = value;

export const envs = {
  port: envVars.PORT,
  natsServers: envVars.NATS_SERVERS,
  ollamaBaseUrl: envVars.OLLAMA_BASE_URL,
  ollamaModel: envVars.OLLAMA_MODEL,
  ollamaTimeoutMs: envVars.OLLAMA_TIMEOUT_MS,
  databaseUrl: envVars.DATABASE_URL,
  messagingMaxMessagesPerMinute: envVars.MESSAGING_MAX_MESSAGES_PER_MINUTE,
  messagingMaxBodyLength: envVars.MESSAGING_MAX_BODY_LENGTH,
};
