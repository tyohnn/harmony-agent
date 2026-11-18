import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { TimedEvent } from "@os-playground/session";

import type { Post } from "@/lib/channelApi";

// 액션은 서버 모듈이라 이 시험에서는 호출하지 않는다(처음 그린 모습만 잰다)
vi.mock("@/app/(app)/_lib/sessionActions", () => ({ answerPermissionAction: vi.fn(), answerQuestionAction: vi.fn(), removeQueuedAction: vi.fn(), sendQueuedNowAction: vi.fn() }));

// 세션의 이벤트는 서버가 SSE 로 흘리는 바깥 경계라 승인을 기다리는 대화로 바꿔 둔다
const EVENTS: ReadonlyArray<TimedEvent> = [
    { at: 1, event: { kind: "user.said", text: "README 의 오타를 고쳐 줘" } },
    { at: 2, event: { kind: "tool.called", toolUseId: "t1", name: "Edit", input: { file_path: "README.md" } } },
    { at: 3, event: { kind: "permission.asked", requestId: "p1", toolUseId: "t1", toolName: "Edit", input: {} } },
];

vi.mock("@/lib/useSessionEvents", () => ({ useSessionEvents: () => ({ events: EVENTS, lost: false }) }));

const { ThreadPane } = await import("./ThreadPane");

const POST: Post = {
    id: "root",
    at: "2026-11-18T00:00:00.000Z",
    text: "@리서처 README 의 오타를 고쳐 줘",
    author: { type: "user", name: "김지수" },
    threads: [{ sessionId: "s1", name: "리서처", status: "waiting", summary: "", said: 1, startedAt: "2026-11-18T00:00:00.000Z", updatedAt: "2026-11-18T00:00:01.000Z" }],
    legacy: false,
};

const render = (viewOnly: boolean): string =>
    renderToStaticMarkup(<ThreadPane post={POST} names={["리서처"]} composer={{ candidates: [] }} viewOnly={viewOnly} onReply={async () => true} onComplete={async () => undefined} />);

/**
 * 프로젝트를 다루는 사람(2026-11-18). 다른 조직원은 프로젝트의 대화를 보기만 한다. 서버가 막는 것은 커널 시험(`project-control.test.ts`)이 잰다.
 */
describe("프로젝트의 스레드 칸", () =>
{
    it("다른 조직원의 프로젝트 화면에는 입력칸과 승인 단추가 서지 않고 「보기만 할 수 있어요」가 선다", () =>
    {
        const viewer = render(true);

        // 대화와 승인을 기다리는 카드는 보인다
        expect(viewer).toContain("data-slot=\"approval\"");
        expect(viewer).toContain("보기만 할 수 있어요");
        expect(viewer).not.toMatch(/<button[^>]*>허용<\/button>/);
        expect(viewer).not.toMatch(/<button[^>]*>거부<\/button>/);
        expect(viewer).not.toContain("aria-label=\"답글\"");
        expect(viewer).not.toMatch(/<button[^>]*>완료하기<\/button>/);

        // 만든 사람에게는 입력칸과 승인 단추가 선다
        const maker = render(false);

        expect(maker).toMatch(/<button[^>]*>허용<\/button>/);
        expect(maker).toContain("aria-label=\"답글\"");
        expect(maker).not.toContain("보기만 할 수 있어요");
    });
});
