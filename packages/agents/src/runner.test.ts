import { describe, expect, it } from "vitest";

import { runnerHolder, runnerOf } from "./runner";

/**
 * 실행 주체(2026-11-18). 턴은 실행 주체가 추가한 앱과 그 사람의 연결로만 실행된다.
 */
describe("실행 주체", () =>
{
    it("프로젝트와 그 배포의 턴(사람이 보낸 말 · 일정 · 웹훅 · 앱 이벤트)의 실행 주체는 프로젝트를 만든 사람이다", () =>
    {
        const project = { createdBy: "u-maker" };

        // 구성원이 보낸 말도 만든 사람의 것이다
        expect(runnerOf({ project, starter: "u-member" })).toEqual({ kind: "person", userId: "u-maker" });
        // 일정 · 웹훅 · 앱 이벤트처럼 사람 없이 실행된 턴도 같다
        expect(runnerOf({ project })).toEqual({ kind: "person", userId: "u-maker" });
    });

    it("만든 사람을 모르는 옛 프로젝트의 턴은 아무도 아니다. 보낸 사람의 앱으로 바꿔 싣지 않는다", () =>
    {
        expect(runnerOf({ project: {}, starter: "u-member" })).toEqual({ kind: "nobody" });
    });

    it("프로젝트 밖의 사람이 시작한 턴은 그 사람이다", () =>
    {
        expect(runnerOf({ starter: "u-sender" })).toEqual({ kind: "person", userId: "u-sender" });
    });

    it("DM 의 턴은 사람이 시작하지 않았어도 DM 을 연 사람이고, 남의 DM 을 보는 사람이 호출해도 연 사람의 것이다", () =>
    {
        expect(runnerOf({ dmOwner: "u-owner" })).toEqual({ kind: "person", userId: "u-owner" });
        expect(runnerOf({ starter: "u-viewer", dmOwner: "u-owner" })).toEqual({ kind: "person", userId: "u-owner" });
    });

    it("사람도 프로젝트도 없는 턴은 앱을 싣지 않는다. 어느 금고의 줄도 쓰지 않는다", () =>
    {
        const runner = runnerOf({});

        expect(runner).toEqual({ kind: "nobody" });
        expect(runnerHolder(runner)).toBeUndefined();
    });

    it("실행 주체의 연결은 그 사람의 줄 하나다. 조직 · 채널 · 에이전트 계정의 줄로 내려가지 않는다", () =>
    {
        expect(runnerHolder({ kind: "person", userId: "u-1" })).toBe("person:u-1");
    });
});
