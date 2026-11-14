import { describe, expect, it } from "vitest";

import type { SessionEvent } from "@os-playground/session";

import { composeDmBriefing, dmPendingNotes } from "./dm-briefing";

/**
 * DM 과 DM 스레드의 브리핑(2026-11-08). DM 세션은 끝난 스레드의 알림을, 스레드의 첫 턴은 어느 DM 에서 맡은 일인지와 끝내는 법을 받는다.
 */
const note = (id: string, title: string): SessionEvent => ({ kind: "channel.noted", id, at: "2026-11-08T09:00:00.000Z", threadId: `s-${id}`, title, agent: "하모니", line: `「${title}」`, result: "표지를 고쳤어요", reply: "고쳤어요" });

describe("DM 의 끝난 스레드 알림", () =>
{
    it("아직 전하지 않은 알림은 마지막 사람의 메시지 뒤에 쌓인 것이다. 사람의 메시지가 든 턴이 그 앞의 알림을 받는다", () =>
    {
        const events: ReadonlyArray<SessionEvent> = [note("a", "앞"), { kind: "user.said", text: "안녕" }, note("b", "뒤")];

        expect(dmPendingNotes(events).map((each) => each.kind === "channel.noted" && each.title)).toEqual(["뒤"]);
        expect(dmPendingNotes([...events, { kind: "user.said", text: "다음" }])).toEqual([]);
    });

    it("DM 세션의 브리핑은 끝난 스레드마다 제목 · 결과 · 마지막 답을 싣고, 알림이 없으면 서지 않는다", () =>
    {
        const briefing = composeDmBriefing({ notes: [note("a", "표지 고치기")], tools: ["mcp__os__thread_open"] });

        expect(briefing?.mode).toBe("dm");
        expect(briefing?.text).toContain("「표지 고치기」");
        expect(briefing?.text).toContain("표지를 고쳤어요");
        expect(composeDmBriefing({ notes: [], tools: [] })).toBeUndefined();
    });

    it("스레드의 첫 턴은 어느 DM 에서 맡은 일인지와 thread.done 으로 끝내는 법을 받고, 다음 턴은 받지 않는다", () =>
    {
        const first = composeDmBriefing({ thread: { title: "표지 고치기", agent: "하모니", first: true }, notes: [], tools: [] });

        expect(first?.text).toContain("「표지 고치기」");
        expect(first?.text).toContain("mcp__os__thread_done");
        expect(composeDmBriefing({ thread: { title: "표지 고치기", agent: "하모니", first: false }, notes: [], tools: [] })).toBeUndefined();
    });
});
