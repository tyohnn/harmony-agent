import type { RecordingHeader } from "@os-playground/session";
import { expect, it } from "vitest";

import type { Store } from "./store";
import type { TranscriptEntry } from "./store-transcripts";

/**
 * DB 계약 가운데 SDK 의 대화 기록(2026-11-06). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ DB 는 기록이 그 조직의 세션 아래에 서는지 · 같은 `uuid` 를 한 번만 쌓는지 · 쌓은 차례대로 돌려주는지만 지킨다. 어느 SDK 세션을 이어 갈지는 커널이 정한다.
 */
const id = (): string => crypto.randomUUID();

const header: RecordingHeader = { kind: "header", version: 1, prompt: "README 고쳐 줘", model: "claude-sonnet-5-5", recordedAt: "2026-11-06T22:00:00.000Z", sdkVersion: "0.3.318" };

const opened = async (store: Store, tenantId: string): Promise<string> =>
    (await store.createSession({ id: id(), tenantId, header, createdAt: "2026-11-06T22:00:00.000Z" })).id;

const line = (type: string, uuid?: string, extra: Record<string, unknown> = {}): TranscriptEntry => ({ type, ...(uuid === undefined ? {} : { uuid }), ...extra });

export const transcriptContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    it("대화 기록은 쌓은 차례대로 돌려주고, 같은 uuid 는 다시 쌓지 않으며, uuid 가 없는 줄은 그대로 쌓는다", async () =>
    {
        const store = await ready();
        const sessionId = await opened(store, A);
        const key = { sdkSessionId: id() };
        const [first, second] = [id(), id()];

        expect(await store.appendTranscript(A, sessionId, key, [line("user", first, { message: { role: "user", content: "안녕" } }), line("custom-title")])).toBe(true);
        expect(await store.appendTranscript(A, sessionId, key, [line("user", first), line("assistant", second, { nested: { a: [1, 2] } }), line("assistant", second), line("custom-title")])).toBe(true);

        expect(await store.loadTranscript(A, sessionId, key)).toEqual([
            line("user", first, { message: { role: "user", content: "안녕" } }),
            line("custom-title"),
            line("assistant", second, { nested: { a: [1, 2] } }),
            line("custom-title"),
        ]);
    });

    it("기록은 SDK 세션과 하위 경로마다 따로이고, 적은 적 없는 키는 없는 것으로 답한다", async () =>
    {
        const store = await ready();
        const sessionId = await opened(store, A);
        const sdkSessionId = id();
        const uuid = id();

        await store.appendTranscript(A, sessionId, { sdkSessionId }, [line("user", uuid)]);
        await store.appendTranscript(A, sessionId, { sdkSessionId, subpath: "subagents/agent-a1" }, [line("user", uuid)]);

        expect(await store.loadTranscript(A, sessionId, { sdkSessionId })).toEqual([line("user", uuid)]);
        expect(await store.loadTranscript(A, sessionId, { sdkSessionId, subpath: "subagents/agent-a1" })).toEqual([line("user", uuid)]);
        expect(await store.loadTranscript(A, sessionId, { sdkSessionId: id() })).toBeUndefined();
        expect(await store.loadTranscript(A, await opened(store, A), { sdkSessionId })).toBeUndefined();
    });

    it("두 조직: TranscriptStore.appendTranscript · TranscriptStore.loadTranscript · TranscriptStore.hasTranscript 는 남의 조직의 세션 · 없는 세션에는 쓰지도 읽지도 못하고, 기록이 있는지도 그 조직의 세션에만 답하며, 세션을 삭제하면 기록도 삭제된다", async () =>
    {
        const store = await ready();
        const sessionId = await opened(store, A);
        const key = { sdkSessionId: id() };

        await store.appendTranscript(A, sessionId, key, [line("user", id())]);

        expect(await store.appendTranscript(B, sessionId, key, [line("user", id())])).toBe(false);
        expect(await store.loadTranscript(B, sessionId, key)).toBeUndefined();
        expect(await store.appendTranscript(A, id(), key, [line("user", id())])).toBe(false);
        expect(await store.appendTranscript(A, "세션이-아닌-번호", key, [line("user", id())])).toBe(false);
        expect(await store.loadTranscript(A, "세션이-아닌-번호", key)).toBeUndefined();
        expect(await store.loadTranscript(A, sessionId, key)).toHaveLength(1);

        expect(await store.hasTranscript(A, sessionId)).toBe(true);
        expect(await store.hasTranscript(B, sessionId)).toBe(false);
        expect(await store.hasTranscript(A, await opened(store, A))).toBe(false);
        expect(await store.hasTranscript(A, "세션이-아닌-번호")).toBe(false);

        expect(await store.deleteSession(A, sessionId)).toBe(true);
        expect(await store.loadTranscript(A, sessionId, key)).toBeUndefined();
        expect(await store.hasTranscript(A, sessionId)).toBe(false);
    });
};
