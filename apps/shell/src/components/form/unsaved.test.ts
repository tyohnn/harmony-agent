import { describe, expect, it } from "vitest";

import { GUARD_IDLE, guardReducer, interceptedDestination, type ClickFacts } from "./unsaved";

const HERE = new URL("https://app.test/agents/abc?tab=config");

const click = (patch: Partial<ClickFacts>): ClickFacts => ({
    dirty: true,
    href: "/agents",
    target: null,
    download: false,
    button: 0,
    modified: false,
    defaultPrevented: false,
    current: HERE,
    ...patch,
});

describe("저장하지 않은 변경 사항의 문", () =>
{
    it("바꾼 것이 있을 때 다른 화면으로 가는 안쪽 링크는 목적지를 들고 가로챈다", () =>
    {
        expect(interceptedDestination(click({}))).toBe("/agents");
        expect(interceptedDestination(click({ href: "https://app.test/agents/environments?x=1#a" }))).toBe("/agents/environments?x=1#a");
    });

    it("바꾼 것이 없으면 가로채지 않는다", () =>
    {
        expect(interceptedDestination(click({ dirty: false }))).toBeUndefined();
    });

    it("새 탭 · 수정 키 · 가운데 클릭 · 다운로드 · 이미 막은 클릭은 보내 준다", () =>
    {
        expect(interceptedDestination(click({ target: "_blank" }))).toBeUndefined();
        expect(interceptedDestination(click({ modified: true }))).toBeUndefined();
        expect(interceptedDestination(click({ button: 1 }))).toBeUndefined();
        expect(interceptedDestination(click({ download: true }))).toBeUndefined();
        expect(interceptedDestination(click({ defaultPrevented: true }))).toBeUndefined();
    });

    it("다른 출처와 같은 화면의 해시 이동은 보내 준다", () =>
    {
        expect(interceptedDestination(click({ href: "https://other.test/agents" }))).toBeUndefined();
        expect(interceptedDestination(click({ href: "/agents/abc?tab=config#section" }))).toBeUndefined();
        expect(interceptedDestination(click({ href: "#section" }))).toBeUndefined();
    });

    it("같은 경로여도 질의가 다르면 다른 화면이다", () =>
    {
        expect(interceptedDestination(click({ href: "/agents/abc?tab=sessions" }))).toBe("/agents/abc?tab=sessions");
    });

    it("확인 다이얼로그는 묻는 동안 처음 목적지를 지키고, 머무르거나 나가면 닫힌다", () =>
    {
        const asked = guardReducer(GUARD_IDLE, { kind: "ask", href: "/a" });

        expect(asked.pending).toBe("/a");
        expect(guardReducer(asked, { kind: "ask", href: "/b" }).pending).toBe("/a");
        expect(guardReducer(asked, { kind: "stay" })).toEqual(GUARD_IDLE);
        expect(guardReducer(asked, { kind: "leave" })).toEqual(GUARD_IDLE);
    });
});
