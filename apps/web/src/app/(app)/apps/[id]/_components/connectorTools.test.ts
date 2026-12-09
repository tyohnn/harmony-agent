import { describe, expect, it } from "vitest";

import { toolsOf } from "./connectorTools";

const scan = (listed: boolean, auth: "none" | "oauth" | "unknown" = "none") => ({
    at: "2026-11-17T00:00:00Z",
    reachable: true,
    auth,
    listed,
    tools: [{ name: "list_cards", title: "카드 보기", widget: false }, { name: "add_card", widget: false }],
    events: false,
    issues: [],
});

describe("커넥터 줄의 도구", () =>
{
    it("스캔이 읽은 도구의 수와 이름(제목이 있으면 제목)이고 권한 탭으로 가는 링크다", () =>
    {
        expect(toolsOf({ installed: true, scan: scan(true) }, "/apps/cards/permissions")).toEqual({ names: ["카드 보기", "add_card"], href: "/apps/cards/permissions" });
        expect(toolsOf({ installed: false, scan: scan(true) }, undefined)).toEqual({ names: ["카드 보기", "add_card"] });
    });

    it("도구를 읽지 못했으면 이유의 한 줄이고, 스캔한 적이 없으면 칸이 서지 않는다", () =>
    {
        expect(toolsOf({ installed: true, scan: scan(false, "oauth") }, undefined)).toEqual({ note: "로그인한 뒤에 볼 수 있어요." });
        expect(toolsOf({ installed: true, scan: scan(false) }, undefined)).toEqual({ note: "아직 볼 수 있는 도구가 없어요." });
        expect(toolsOf({ installed: false, scan: scan(false) }, undefined)).toEqual({ note: "추가하면 볼 수 있어요." });
        expect(toolsOf({ installed: true }, undefined)).toBeUndefined();
    });

    it("연결된 연결은 스캔이 아니라 앱 서버가 지금 내는 도구 이름 모두다 — 실물 Claude 의 펼친 줄처럼 연결한 뒤 실제로 쓰는 도구를 보인다", () =>
    {
        expect(toolsOf({ installed: true }, "/apps/linear/permissions", ["list_issues", "create_issue"])).toEqual({ names: ["list_issues", "create_issue"], href: "/apps/linear/permissions" });
        expect(toolsOf({ installed: true, scan: scan(false, "oauth") }, undefined, [])).toEqual({ names: [] });
    });
});
