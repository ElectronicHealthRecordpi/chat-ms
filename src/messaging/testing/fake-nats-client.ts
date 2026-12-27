import { ClientProxy } from '@nestjs/microservices';
import { Observable, of, throwError } from 'rxjs';

type Handler = (payload: any) => unknown;

/** Fields of published events that tests inspect. */
export interface EmittedPayload {
    firstUnread?: boolean;
    recipientId?: string;
    readerId?: string;
    counterpartId?: string;
    [key: string]: unknown;
}

/** Test double for the NATS ClientProxy: scripted request replies + recorded events. */
export class FakeNatsClient {
    readonly handlers = new Map<string, Handler>();
    readonly emitted: { pattern: string; payload: EmittedPayload }[] = [];

    on(cmd: string, handler: Handler): this {
        this.handlers.set(cmd, handler);
        return this;
    }

    send(pattern: { cmd: string }, payload: unknown): Observable<unknown> {
        const handler = this.handlers.get(pattern.cmd);
        if (!handler) return throwError(() => new Error(`no handler for ${pattern.cmd}`));
        try {
            return of(handler(payload));
        } catch (err: unknown) {
            return throwError(() => err);
        }
    }

    emit(pattern: string, payload: unknown): Observable<undefined> {
        this.emitted.push({ pattern, payload: payload as EmittedPayload });
        return of(undefined);
    }

    asClientProxy(): ClientProxy {
        return this as unknown as ClientProxy;
    }
}
