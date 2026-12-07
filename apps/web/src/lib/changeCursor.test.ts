import { describe, expect, it } from "vitest";

import type { TenantEvent } from "@os-playground/agents";

import { LOG_PAGE, resumedCursor, resumeStep, stepOf, streamLine } from "./changeCursor";

/**
 * 신호 흐름이 조직의 로그를 커서로 따라가는 판정(2026-11-19). 채널 하나(`channel:team:mine`)를 지켜보는 흐름이다.
 */
const MINE = new Set(["channel:team:mine"]);

const event = (seq: number, topic: string): TenantEvent => ({ seq, at: "2026-11-19T00:00:00.000Z", kind: "message.posted", topics: [topic] });

describe("신호 흐름의 커서", () =>
{
    it("다시 붙은 흐름은 Last-Event-ID 뒤에 자기 토픽이 있으면 곧바로 지문을 다시 짓는다 — 다시 붙는 사이의 쓰기를 놓치지 않는다", () =>
    {
        const cursor = resumedCursor("5");

        expect(cursor).toBe(5);
        expect(stepOf(cursor ?? 0, { events: [event(6, "channel:team:other"), event(7, "channel:team:mine")], head: 7, reset: false, through: 7 }, MINE)).toEqual({ cursor: 7, rebuild: true, more: false });
        expect(stepOf(cursor ?? 0, { events: [event(6, "channel:team:other")], head: 6, reset: false, through: 6 }, MINE)).toEqual({ cursor: 6, rebuild: false, more: false });
        expect(resumedCursor(null)).toBeUndefined();
        expect(resumedCursor("abc")).toBeUndefined();
        expect(streamLine(7, "지문")).toBe("id: 7\ndata: 지문\n\n");
    });

    it("버스 알림을 잃어도 ping 때의 커서 확인이 다음 이벤트를 잡고, 지문은 겹치는 이벤트가 있을 때만 다시 짓는다", () =>
    {
        // ⚠ 알림 없이 ping 이 두 번 온다. 처음은 다른 채널의 글, 다음은 이 채널의 글이다
        const first = stepOf(10, { events: [event(11, "channel:team:other")], head: 11, reset: false, through: 11 }, MINE);
        const second = stepOf(first.cursor, { events: [event(12, "channel:team:mine")], head: 12, reset: false, through: 12 }, MINE);
        const idle = stepOf(second.cursor, { events: [], head: 12, reset: false, through: 12 }, MINE);

        expect(first).toEqual({ cursor: 11, rebuild: false, more: false });
        expect(second).toEqual({ cursor: 12, rebuild: true, more: false });
        expect(idle).toEqual({ cursor: 12, rebuild: false, more: false });
        expect(streamLine(12)).toBe(": ping\nid: 12\n\n");
        expect(stepOf(0, { events: [event(1, "shell"), event(2, "shell")], head: 9, reset: false, through: 2 }, MINE, 2)).toEqual({ cursor: 2, rebuild: false, more: true });
        // ⚠ 이 코드가 모르는 종류만 있는 쪽도 읽은 끝까지 지나간다
        expect(stepOf(12, { events: [], head: 20, reset: false, through: 14 }, MINE, 2)).toEqual({ cursor: 14, rebuild: false, more: true });
    });

    it("다시 붙은 커서가 머리보다 한 쪽보다 더 뒤처졌으면 로그를 끝까지 읽지 않고 다시 맞춘다 — 일부러 옛 번호를 보내 로그 전체를 읽히지 못하게", () =>
    {
        const head = 50_000;

        expect(resumeStep(0, head)).toEqual({ cursor: head, rebuild: true, more: false });
        expect(resumeStep(head - LOG_PAGE - 1, head)).toEqual({ cursor: head, rebuild: true, more: false });
        expect(resumeStep(head + 9, head)).toEqual({ cursor: head, rebuild: true, more: false });
        expect(resumeStep(head - LOG_PAGE, head)).toBeUndefined();
        expect(resumeStep(head, head)).toBeUndefined();
    });

    it("「다시 맞추기」를 받으면 지문을 다시 짓고 커서를 머리로 옮긴다", () =>
    {
        expect(stepOf(3, { events: [], head: 40, reset: true, through: 3 }, MINE)).toEqual({ cursor: 40, rebuild: true, more: false });
    });
});
