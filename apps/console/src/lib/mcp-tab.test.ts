import { describe, expect, it } from "vitest";

import { authName, availabilityOf, challengePreview, checkedLabel, connectionLine, connectNote, connectorFor, domainBadge, mcpJsonFile, serverFindings, toolAvailability, toolRows, toolsBadge } from "./mcp-tab";
import type { DevConnectorRow, ScanView } from "./store";

const row = (id: string, url: string, status: DevConnectorRow["connector"]["status"] = "registered"): DevConnectorRow => ({
    connector: { id, slug: id, name: "카드", url, owner: { kind: "publisher" }, auth: { type: "oauth" }, status },
    installed: false,
    mine: true,
    methods: ["oauth"],
    challenge: { url: "https://cards.example.com/.well-known/os-playground-challenge", token: "t" },
});

const scan = (extra: Partial<ScanView> = {}): ScanView => ({ at: "2026-11-08T00:00:00.000Z", reachable: true, auth: "none", listed: true, tools: [], events: false, issues: [], ...extra });

describe("MCP 탭", () =>
{
    it("버전이 이은 커넥터 번호가 먼저이고, 없으면 끝의 슬래시 · 호스트의 대소문자를 견주지 않은 주소로 찾는다", () =>
    {
        const rows = [row("a", "https://Cards.example.com/mcp/"), row("b", "https://other.example.com/mcp")];

        expect(connectorFor(rows, { connectorId: "b", read: { server: { url: "https://cards.example.com/mcp" } } })?.connector.id).toBe("b");
        expect(connectorFor(rows, { read: { server: { url: "https://cards.example.com/mcp" } } })?.connector.id).toBe("a");
        expect(connectorFor(rows, { read: { server: { url: "https://none.example.com/mcp" } } })).toBeUndefined();
    });

    it("도구 상태는 마지막 스캔이 정하고, 로그인해야 읽는 서버는 로그인 필요다", () =>
    {
        expect(toolsBadge(undefined).label).toBe("스캔 전");
        expect(toolsBadge(scan()).label).toBe("도구 읽음");
        expect(toolsBadge(scan({ listed: false, auth: "oauth" })).label).toBe("로그인 필요");
        expect(toolsBadge(scan({ listed: false, reachable: false })).label).toBe("도구를 읽지 못함");
    });

    it("도메인 상태는 등록 필요 · 확인 필요 · 확인됨이다", () =>
    {
        expect(domainBadge(undefined).label).toBe("확인 전");
        expect(domainBadge(row("a", "https://x")).label).toBe("도메인 확인 필요");
        expect(domainBadge(row("a", "https://x", "verified")).label).toBe("도메인 확인됨");
        // 한 번 확인했는데 다시 확인하다 토큰을 찾지 못했으면 다시 확인할 것이다
        expect(domainBadge({ ...row("a", "https://x"), connector: { ...row("a", "https://x").connector, verifiedAt: "2026-11-01T00:00:00.000Z" } }).label).toBe("도메인 다시 확인 필요");
    });

    it("도구 줄은 주석을 읽기 · 쓰기 · 지움 · 화면으로 붙이고, 스캔이 든 것은 그 도구에 단다", () =>
    {
        const found = scan({
            tools: [
                { name: "list_cards", annotations: { readOnlyHint: true }, widget: true },
                { name: "drop_card", annotations: { readOnlyHint: false, destructiveHint: true }, widget: false },
            ],
            issues: [{ kind: "missing-title", tool: "drop_card" }, { kind: "unreachable" }],
        });

        expect(toolRows(found).map((tool) => [tool.name, tool.badges.map((badge) => badge.label), tool.findings])).toEqual([
            ["list_cards", ["읽기", "화면"], []],
            ["drop_card", ["쓰기", "지움"], ["drop_card에 제목이 없어요."]],
        ]);
        expect(serverFindings(found)).toEqual(["커넥터 주소에 연결할 수 없어요."]);
        expect(toolRows(undefined)).toEqual([]);
    });

    it("다운로드하는 mcp.json 은 서버 하나의 streamable-http 다", () =>
    {
        expect(JSON.parse(mcpJsonFile("todo", "https://cards.example.com/mcp"))).toEqual({ mcpServers: { todo: { type: "streamable-http", url: "https://cards.example.com/mcp" } } });
    });

    it("게시하지 않은 버전의 도구는 모두 게시 전이고, 게시한 버전에서는 보일 도구만 게시됨이며 나머지는 스토어에 안 보인다", () =>
    {
        expect(toolAvailability("list_cards", { published: false, approvedTools: ["list_cards"] }).label).toBe("게시 전");
        expect(toolAvailability("list_cards", { published: true, approvedTools: ["list_cards"] }).label).toBe("게시됨");
        expect(toolAvailability("drop_card", { published: true, approvedTools: ["list_cards"] }).label).toBe("스토어에 안 보여요");
        expect(toolAvailability("drop_card", { published: true }).label).toBe("게시됨");
        expect(availabilityOf("v1", { versionId: "v1", approvedTools: ["list_cards"] })).toEqual({ published: true, approvedTools: ["list_cards"] });
        expect(availabilityOf("v2", { versionId: "v1" })).toEqual({ published: false });
        expect(availabilityOf("v1", undefined)).toEqual({ published: false });
    });

    it("마지막 확인은 지금과 견주지 않고 그 시각을 적고, 읽지 못하는 시각은 알 수 없음이다", () =>
    {
        expect(checkedLabel("2026-11-09T00:48:16.000Z", "Asia/Seoul")).toBe("11월 9일 09:48");
        expect(checkedLabel("x")).toBe("알 수 없음");
    });
});

describe("도전 주소", () =>
{
    const current = "https://api.cards.example.com/.well-known/os-playground-challenge";

    it("비우면 MCP 서버의 origin 이고, 상위 호스트의 https 주소를 적으면 그 origin 의 잘 알려진 주소다", () =>
    {
        expect(challengePreview("https://api.cards.example.com/mcp", "", current)).toEqual({ url: current });
        expect(challengePreview("https://api.cards.example.com/mcp", " https://cards.example.com/docs ", current)).toEqual({ url: "https://cards.example.com/.well-known/os-playground-challenge" });
    });

    it("받지 않는 도전 주소는 지금 주소를 두고 이유를 든다", () =>
    {
        expect(challengePreview("https://api.cards.example.com/mcp", "https://other.example.com", current)).toMatchObject({ url: current, problem: expect.any(String) });
    });
});

describe("OAuth 연결", () =>
{
    const oauth = row("a", "https://x");

    it("지켜지는 서버에만 서고, 맺지 않았으면 「연결하기」 · 맺었으면 「다시 연결」 · 끊겼으면 다시 연결하라고 한다", () =>
    {
        const open = { ...oauth, connector: { ...oauth.connector, auth: { type: "none" as const } } };
        const redirectUri = "https://console.example.com/cb";

        expect(connectionLine(undefined)).toBeUndefined();
        expect(connectionLine(open)).toBeUndefined();
        expect(connectionLine(oauth)).toMatchObject({ action: "연결하기", ok: false });
        expect(connectionLine({ ...oauth, connection: { status: "connected", redirectUri } })).toMatchObject({ action: "다시 연결", ok: true });
        expect(connectionLine({ ...oauth, connection: { status: "needs-reconnect", redirectUri } })).toMatchObject({ text: "연결이 끊겼어요. 다시 연결해 주세요.", ok: false });
    });

    it("콜백에서 돌아온 이유를 한 줄로 알린다", () =>
    {
        expect(connectNote(null)).toBeUndefined();
        expect(connectNote("connected")).toBe("연결하고 다시 스캔했어요.");
        expect(connectNote("state")).toBe("연결하지 못했어요. 다시 연결해 주세요.");
    });
});

describe("인증 방식", () =>
{
    it("커넥터의 인증은 OAuth 와 인증 없음 둘이다(2026-11-18 에 API 키를 걷었다)", () =>
    {
        expect(authName("oauth")).toBe("OAuth");
        expect(authName("none")).toBe("인증 없음");
        expect(authName(undefined)).toBe("인증 없음");
    });
});
