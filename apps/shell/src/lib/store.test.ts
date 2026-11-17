import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { authLabel, ConnectorView, issueText } from "./store";

describe("스토어의 문구", () =>
{
    it("연결 방식을 한 줄로 적는다", () =>
    {
        expect(authLabel([])).toBe("연결 없이 써요");
        expect(authLabel(["oauth"])).toBe("로그인");
        expect(authLabel(["api_key"])).toBe("API 키");
        expect(authLabel(["oauth", "api_key"])).toBe("로그인 · API 키");
    });

    it("스캔이 든 것을 도구 이름과 함께 해요체로 적는다", () =>
    {
        expect(issueText({ kind: "missing-title", tool: "add_card" })).toBe("add_card에 제목이 없어요.");
        expect(issueText({ kind: "missing-hint", tool: "add_card", hint: "openWorldHint" })).toBe("add_card에 openWorldHint 주석이 없어요.");
        expect(issueText({ kind: "unreachable" })).toBe("연결 주소에 연결할 수 없어요.");
    });
});

describe("커넥터 상세가 읽는 값", () =>
{
    const wire = { id: "conn_notion", slug: "notion", name: "노션", url: "https://mcp.notion.com/mcp", owner: { kind: "platform" }, auth: { type: "oauth" }, status: "verified" };

    it("커넥터를 추가한 날을 버리지 않고 읽는다", () =>
    {
        expect(Schema.decodeUnknownSync(ConnectorView)({ ...wire, createdAt: "2025-11-05T00:00:00.000Z" }).createdAt).toBe("2025-11-05T00:00:00.000Z");
    });

    it("추가한 날이 없는 줄도 읽는다", () =>
    {
        expect(Schema.decodeUnknownSync(ConnectorView)(wire).createdAt).toBeUndefined();
    });
});
