import { describe, expect, it } from "vitest";

import { callLabel, noticeFrom, noticeLink, outcomeLabel, wallTimeOf } from "./appAccess";

describe("앱에게 더 준 것의 말", () =>
{
    it("앱이 한 일은 사람이 읽는 이름으로 적고, 화면의 도구는 도구 이름을 함께 적는다", () =>
    {
        expect(callLabel("memory.write")).toBe("메모리 쓰기");
        expect(callLabel("widget.tool", { tool: "complete_card" })).toBe("화면에서 도구 호출 · complete_card");
    });

    it("결과는 허용 · 거절 · 실패 셋이다. 키가 틀렸거나 권한이 없으면 거절이고, 오류로 답한 화면의 도구는 실패다", () =>
    {
        expect([200, 201, 401, 403, 404, 409].map((status) => outcomeLabel(status))).toEqual(["허용", "허용", "거절", "거절", "실패", "실패"]);
        expect(outcomeLabel(200, { tool: "schedule_reminder", outcome: "error" })).toBe("실패");
    });

    it("알림을 보낸 이는 앱의 이름이거나 고용한 에이전트의 이름이고, 삭제한 에이전트는 「에이전트」다", () =>
    {
        expect(noticeFrom({ type: "app_actor", appId: "sample-todo", appName: "할 일 카드" }, {})).toBe("할 일 카드");
        expect(noticeFrom({ type: "session_actor", sessionId: "s", instanceId: "d1" }, { d1: "팀장" })).toBe("팀장");
        expect(noticeFrom({ type: "session_actor", sessionId: "s", instanceId: "gone" }, {})).toBe("에이전트");
    });

    it("에이전트의 보고는 그 세션이 선 채널로 이어지고, 스레드에서 보고했으면 보고한 세션을 「세션」 탭에 연 채로 연다. 앱의 알림과 채널이 없는 보고에는 링크가 없다", () =>
    {
        const agent = { type: "session_actor", sessionId: "s", instanceId: "d1" } as const;

        expect(noticeLink({ ...agent, channel: { kind: "project", projectId: "p1" } as const, threadId: "m1" })).toEqual({ href: "/projects/p1?session=s", label: "스레드 보기" });
        expect(noticeLink({ ...agent, channel: { kind: "project", projectId: "p 1" } as const })).toEqual({ href: "/projects/p%201", label: "채널 보기" });
        expect(noticeLink(agent)).toBeUndefined();
        expect(noticeLink({ type: "app_actor", appId: "sample-todo", appName: "할 일 카드" })).toBeUndefined();
    });

    it("채널의 멘션 알림은 제목이 호출한 사람을 말하므로 줄 아래의 보낸 이를 비우고, 그 메시지의 스레드 칸으로 잇는다", () =>
    {
        const mention = { type: "channel_mention", channel: { kind: "project", projectId: "p1" }, messageId: "m1", by: { userId: "u1", name: "민지" } } as const;

        expect(noticeFrom(mention, {})).toBeUndefined();
        expect(noticeLink(mention)).toEqual({ href: "/projects/p1?thread=m1", label: "스레드 보기" });
    });

    it("워크플로의 승인 알림은 워크플로의 이름이 보내고, 그 프로젝트로 잇는다", () =>
    {
        const approval = { type: "workflow_approval", channel: { kind: "project", projectId: "p1" }, runId: "r1", index: 2, workflowName: "주간 보고" } as const;

        expect(noticeFrom(approval, {})).toBe("주간 보고");
        expect(noticeLink(approval)).toEqual({ href: "/projects/p1", label: "프로젝트 보기" });
    });

    it("메모리 정리기의 충돌 알림은 「메모리 정리」가 보내고, 프로젝트 공간이면 그 채널로 잇는다. 에이전트 공간이면 링크가 없다", () =>
    {
        expect(noticeFrom({ type: "memory_compiler", space: { kind: "project", projectId: "p1" }, path: "memory/배포.md" }, {})).toBe("메모리 정리");
        expect(noticeLink({ type: "memory_compiler", space: { kind: "project", projectId: "p1" }, path: "memory/배포.md" })).toEqual({ href: "/projects/p1", label: "채널 보기" });
        expect(noticeLink({ type: "memory_compiler", space: { kind: "agent", instanceId: "d1" }, path: "memory/배포.md" })).toBeUndefined();
    });

    it("때는 월 · 일 · 오전/오후 시각으로 적는다", () =>
    {
        expect(wallTimeOf("2026-11-05T09:05:00")).toBe("11월 5일 오전 9:05");
    });
});
