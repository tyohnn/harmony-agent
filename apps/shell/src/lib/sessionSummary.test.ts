import { describe, expect, it } from "vitest";

import { EMPTY_SUMMARY, instanceNote, sessionSummaryOf } from "./sessionSummary";

/**
 * 세션 화면이 서버에서 읽은 요약에서 꺼내는 것(2026-11-12). 읽지 못한 요약은 빈 칸이고, 화면은 그 위에서도 선다.
 */
describe("세션 요약 읽기", () =>
{
    it("제목 · 연 때 · 인스턴스 · 정의의 버전 · DM 의 갈래를 꺼낸다", () =>
    {
        const summary = sessionSummaryOf({ id: "s-1", title: "README 고치기", startedAt: "2026-11-12T09:00:00.000Z", instanceId: "i-1", agentVersion: 3, dm: true });

        expect(summary.title).toBe("README 고치기");
        expect(summary.startedAt).toBe(Date.parse("2026-11-12T09:00:00.000Z"));
        expect(summary.instanceId).toBe("i-1");
        expect(summary.agentVersion).toBe(3);
        expect(summary.dmKind).toEqual({ kind: "dm" });
    });

    it("DM 스레드는 부모 세션과 함께 읽는다", () =>
    {
        expect(sessionSummaryOf({ title: "스레드", dmThread: { parent: "s-dm", title: "스레드" } }).dmKind).toEqual({ kind: "thread", parent: "s-dm", title: "스레드" });
    });

    it("읽지 못한 요약(없음 · 모양이 다름)은 빈 칸이다", () =>
    {
        expect(sessionSummaryOf(undefined)).toEqual(EMPTY_SUMMARY);
        expect(sessionSummaryOf({ title: 3, startedAt: "어제" })).toEqual(EMPTY_SUMMARY);
    });

    it("연 때가 날짜로 읽히지 않으면 비운다", () =>
    {
        expect(sessionSummaryOf({ title: "t", startedAt: "어제" }).startedAt).toBeUndefined();
    });
});

describe("머리의 둘째 글", () =>
{
    it("배포의 이름과 정의의 버전을 잇고, 이름을 모르면 「에이전트」다", () =>
    {
        expect(instanceNote("카피라이터", 2)).toBe("카피라이터 · v2");
        expect(instanceNote("카피라이터", undefined)).toBe("카피라이터");
        expect(instanceNote(undefined, 2)).toBe("에이전트 · v2");
    });
});
