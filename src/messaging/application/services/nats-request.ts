import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom, timeout } from 'rxjs';

const DEFAULT_TIMEOUT_MS = 5000;

/** Request/response over NATS with a bounded wait (a slow service must not hang messaging). */
export function natsRequest<T>(
    client: ClientProxy,
    cmd: string,
    payload: unknown,
    timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<T> {
    return firstValueFrom(client.send<T>({ cmd }, payload).pipe(timeout(timeoutMs)));
}

/** Small TTL cache for cross-service lookups. */
export class TtlCache<V> {
    private readonly store = new Map<string, { value: V; expiresAt: number }>();

    constructor(private readonly maxEntries = 5000) {}

    get(key: string): V | undefined {
        const hit = this.store.get(key);
        if (!hit) return undefined;
        if (hit.expiresAt < Date.now()) {
            this.store.delete(key);
            return undefined;
        }
        return hit.value;
    }

    set(key: string, value: V, ttlMs: number): void {
        if (this.store.size >= this.maxEntries) {
            const oldest = this.store.keys().next().value as string | undefined;
            if (oldest !== undefined) this.store.delete(oldest);
        }
        this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
    }
}
