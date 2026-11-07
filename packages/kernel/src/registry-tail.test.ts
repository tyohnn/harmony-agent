import { beforeAll, describe, expect, it, vi } from "vitest";

import type { SessionEvent, TimedEvent } from "@os-playground/session";

import { ensureTenant, localConfig } from "./config";
import { loadSession, subscribe, TAIL_MS } from "./registry";
import { sessionInLedger } from "./testing/fixtures";

/**
 * 다른 인스턴스가 장부에 덧붙인 사건을 이어 읽기(2026-11-07). 차례를 돌린 인스턴스와 창의 흐름을 받는 인스턴스가 다를 수 있다.
 * 다른 인스턴스는 장부에 사건을 바로 덧붙이는 것으로 갈음한다.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" });
const said = (text: string): SessionEvent => ({ kind: "assistant.text", text, messageId: "m1", index: 0 });
const elsewhere = (sessionId: string, at: number, text: string): Promise<void> => config.store.appendEvent(sessionId, { kind: "event", at, event: said(text) }, "2026-11-07T00:00:00.000Z");

beforeAll(async () =>
{
    await ensureTenant(config);
});

describe("장부의 사건 이어 읽기", () =>
{
    it("메모리에 선 세션을 다시 찾으면 다른 인스턴스가 덧붙인 사건이 이어 붙고, 같은 사건을 두 번 붙이지 않는다", async () =>
    {
        const id = await sessionInLedger(config);

        expect((await loadSession(id, config))?.events).toEqual([]);
        await elsewhere(id, 10, "하나");
        await elsewhere(id, 20, "둘");

        const [first, second] = await Promise.all([loadSession(id, config), loadSession(id, config)]);

        expect(first?.events.map((timed) => timed.event)).toEqual([said("하나"), said("둘")]);
        expect(second).toBe(first);
    });

    it("구독하는 동안 다른 인스턴스가 덧붙인 사건이 차례 번호와 함께 오고, 끊으면 더 오지 않는다", async () =>
    {
        const id = await sessionInLedger(config);
        const seen: Array<readonly [TimedEvent, number]> = [];
        const stop = await subscribe(id, 0, (timed, index) => seen.push([timed, index]), config);

        await elsewhere(id, 10, "하나");
        await vi.waitFor(() => expect(seen).toEqual([[{ at: 10, event: said("하나") }, 0]]), { timeout: TAIL_MS * 3 });
        stop?.();
        await elsewhere(id, 20, "둘");
        await new Promise((resolve) => setTimeout(resolve, TAIL_MS * 1.5));
        expect(seen).toHaveLength(1);
    });
});
