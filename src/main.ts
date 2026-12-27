import { NestFactory } from '@nestjs/core';
import { HttpStatus, Logger, ValidationPipe } from '@nestjs/common';
import { MicroserviceOptions, RpcException, Transport } from '@nestjs/microservices';

import { AppModule } from './app.module';
import { envs } from './config';

async function bootstrap() {
    const logger = new Logger('Chat-Microservice');

    const app = await NestFactory.createMicroservice<MicroserviceOptions>(
        AppModule,
        {
            transport: Transport.NATS,
            options: {
                servers: envs.natsServers,
            },
        },
    );

    app.useGlobalPipes(
        new ValidationPipe({
            whitelist: true,
            forbidNonWhitelisted: true,
            transform: true,
            // Surface validation failures as 400 to the gateway instead of a generic 500.
            exceptionFactory: (errors) =>
                new RpcException({
                    status: HttpStatus.BAD_REQUEST,
                    message: errors
                        .flatMap((e) => Object.values(e.constraints ?? {}))
                        .join('; ') || 'Solicitud inválida',
                }),
        }),
    );

    await app.listen();
    logger.log(
        `Chat Microservice running on NATS: ${envs.natsServers.join(', ')}`,
    );
    logger.log(
        `LLM backend: ${envs.ollamaBaseUrl}  model=${envs.ollamaModel}`,
    );
}

void bootstrap();
