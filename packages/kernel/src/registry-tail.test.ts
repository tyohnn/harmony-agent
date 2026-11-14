import { beforeAll, describe, expect, it, vi } from "vitest";

import type { SessionEvent, TimedEvent } from "@os-playground/session";

import { ensureTenant, localConfig } from "./config";
import { emitter, flushSession, loadSession, subscribe } from "./registry";
import { TAIL_MS } from "./session-tail";
import { sessionInLedger } from "./testing/fixtures";

/**
 * 다른 인스턴스가 DB 에 덧붙인 이벤트를 이어 읽기(2026-11-07). 턴을 실행한 인스턴스와 창의 흐름을 받는 인스턴스가 다를 수 있다.
 * 다른 인스턴스는 DB 에 이벤트를 바로 덧붙이는 것으로 갈음한다.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" });
const said = (text: string): SessionEvent => ({ kind: "assistant.text", text, messageId: "m1", index: 0 });
const elsewhere = (sessionId: string, at: number, text: string): Promise<void> => config.store.appendEvent(sessionId, { kind: "event", at, event: said(text) }, "2026-11-07T00:00:00.000Z");

beforeAll(async () =>
{
    await ensureTenant(config);
});

describe("DB 의 이벤트 이어 읽기", () =>
{
    it("메모리에 선 세션을 다시 찾으면 다른 인스턴스가 덧붙인 이벤트가 이어 붙고, 같은 이벤트를 두 번 붙이지 않는다", async () =>
    {
        const id = await sessionInLedger(config);

        expect((await loadSession(id, config))?.events).toEqual([]);
        await elsewhere(id, 10, "하나");
        await elsewhere(id, 20, "둘");

        const [first, second] = await Promise.all([loadSession(id, config), loadSession(id, config)]);

        expect(first?.events.map((timed) => timed.event)).toEqual([said("하나"), said("둘")]);
        expect(second).toBe(first);
    });

    it("구독하는 동안 다른 인스턴스가 덧붙인 이벤트가 턴 번호와 함께 오고, 끊으면 더 오지 않는다", async () =>
    {
        const id = await sessionInLedger(config);
        const seen: Array<readonly [TimedEvent, number]> = [];
        const stop = await subscribe(id, 0, (timed, index) => seen.push([timed, index]), config);

        await elsewhere(id, 10, "하나");
        await vi.waitFor(() => expect(seen).toEqual([[{ at: 10, event: said("하나") }, 0]]), { timeout: TAIL_MS * 3 });
        stop?.();
        await elsewhere(id, 20, "둘");
        await new Promise((resolve) => setTimeout(resolve, TAIL_MS * 2.5));
        expect(seen).toHaveLength(1);
    });

    it("DB 에 쓰지 못한 이벤트가 있으면 다음에 다시 찾을 때 DB 의 이벤트로 다시 맞추고, 그 뒤로는 다른 인스턴스의 이벤트가 이어 붙는다", async () =>
    {
        vi.spyOn(console, "error").mockImplementation(() => undefined);

        const id = await sessionInLedger(config);
        const session = await loadSession(id, config);

        if (session === undefined)
        {
            throw new Error("세션이 없어요");
        }

        vi.spyOn(config.store, "appendEvent").mockRejectedValueOnce(new Error("DB 에 닿지 못했어요"));
        emitter(session)(said("잃은 것"));
        await flushSession(id);
        await elsewhere(id, 10, "하나");

        expect((await loadSession(id, config))?.events.map((timed) => timed.event)).toEqual([said("하나")]);
        await elsewhere(id, 20, "둘");
        expect((await loadSession(id, config))?.events.map((timed) => timed.event)).toEqual([said("하나"), said("둘")]);
        vi.restoreAllMocks();
    });
});
