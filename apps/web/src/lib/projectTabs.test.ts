import { describe, expect, it } from "vitest";

import { driveViewFor, initialTab, serverTabFrom, tabChange } from "./projectTabs";

const params = (query: string) =>
{
    const search = new URLSearchParams(query);

    return { get: (name: string) => search.get(name) };
};

describe("프로젝트 화면의 탭", () =>
{
    it("처음 연 탭은 주소의 서버 탭(컨텍스트 · 예정됨 · 앱)이고, 없으면 연 파일이 있을 때 컨텍스트, 그 밖에는 세션이다", () =>
    {
        expect(initialTab(params("tab=apps"))).toBe("apps");
        expect(initialTab(params("tab=scheduled"))).toBe("scheduled");
        expect(initialTab(params("tab=context&file=a.md"))).toBe("context");
        expect(initialTab(params("file=a.md"))).toBe("context");
        expect(initialTab(params("session=s1"))).toBe("sessions");
        expect(initialTab(params(""))).toBe("sessions");
    });

    it("주소가 보드 탭(`?tab=board`)이나 작업(`?task=`)을 가리키면 보드 탭으로 연다 — 연 작업 스레드를 링크로 되살리게", () =>
    {
        expect(initialTab(params("tab=board"))).toBe("board");
        expect(initialTab(params("task=k1"))).toBe("board");
        expect(initialTab(params("tab=board&task=k1&file=a.md"))).toBe("board");
    });

    it("주소의 탭은 서버가 읽는 탭만 받고, 모르는 값 · 화면의 상태인 탭은 없는 것으로 읽는다", () =>
    {
        expect(serverTabFrom(params("tab=context"))).toBe("context");
        expect(serverTabFrom(params("tab=agents"))).toBeUndefined();
        expect(serverTabFrom(params("tab=nope"))).toBeUndefined();
    });

    it("옛 주소의 「설정」(`?tab=settings`)은 목적 · 규칙이 옮겨 간 컨텍스트로 열고, 옛 「드라이브」는 따로 서버 탭이 아니어서 주소의 파일로만 컨텍스트를 연다", () =>
    {
        expect(serverTabFrom(params("tab=settings"))).toBe("context");
        expect(initialTab(params("tab=settings"))).toBe("context");
        expect(serverTabFrom(params("tab=drive"))).toBeUndefined();
    });

    it("서버 탭으로 옮기면 주소에 적고 서버가 읽으며, 다른 탭으로 옮기거나 닫으면 서버에 묻지 않고 주소에서 걷는다", () =>
    {
        expect(tabChange("apps")).toEqual({ changes: { tab: "apps", task: undefined }, load: true });
        expect(tabChange("context")).toEqual({ changes: { tab: "context", task: undefined }, load: true });
        expect(tabChange("scheduled")).toEqual({ changes: { tab: "scheduled", task: undefined }, load: true });
        expect(tabChange("agents")).toEqual({ changes: { tab: undefined, task: undefined }, load: false });
        expect(tabChange(undefined)).toEqual({ changes: { tab: undefined, task: undefined }, load: false });
    });

    it("보드 탭은 주소에 적되 서버에 묻지 않는다(값은 채널과 함께 읽었다). 보드 밖으로 옮기면 연 작업도 주소에서 걷는다", () =>
    {
        expect(tabChange("board")).toEqual({ changes: { tab: "board" }, load: false });
        expect(tabChange("sessions")).toEqual({ changes: { tab: undefined, task: undefined }, load: false });
    });

    it("컨텍스트 탭의 드라이브는 주소가 이 공간의 메모리 파일을 가리킬 때만 「메모리」로 열고, 다른 파일 · 공유받은 파일 · 없음이면 「파일」이다", () =>
    {
        expect(driveViewFor({ path: "memory/MEMORY.md" })).toBe("memory");
        expect(driveViewFor({ path: "브리프.md" })).toBe("files");
        expect(driveViewFor({ path: "memory/MEMORY.md", from: "team:t1" })).toBe("files");
        expect(driveViewFor(undefined)).toBe("files");
    });
});
