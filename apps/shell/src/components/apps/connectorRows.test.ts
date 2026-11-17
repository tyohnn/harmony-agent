import { describe, expect, it } from "vitest";

import type { ConnectionInfo } from "./connection";
import { idleTitle, panelStateOf, usersOf } from "./connectorRows";

const on: ConnectionInfo = { state: "connected", protected: true };
const off: ConnectionInfo = { state: "not-connected", protected: true };
const broken: ConnectionInfo = { state: "needs-reconnect", protected: true, reason: "expired" };
const open: ConnectionInfo = { state: "not-connected", protected: false };

describe("커넥터 상세의 가운데 버전", () =>
{
    it("안 붙었거나 끊겼을 때만 버전을 세운다", () =>
    {
        expect(panelStateOf(off)).toBe("not-connected");
        expect(panelStateOf(broken)).toBe("needs-reconnect");
        expect(panelStateOf(on)).toBeUndefined();
        expect(panelStateOf(open)).toBeUndefined();
        expect(panelStateOf(undefined)).toBeUndefined();
    });

    it("안 붙은 버전의 제목은 커넥터 이름을 넣는다", () =>
    {
        expect(idleTitle("노션")).toBe("아직 노션에 연결하지 않았어요");
    });
});

describe("커넥터를 쓰는 에이전트", () =>
{
    const agent = (id: string, name: string, urls: ReadonlyArray<string>) =>
        ({ id, config: { name, mcp_servers: urls.map((url) => ({ url })) } });

    it("MCP 서버 주소가 커넥터의 주소와 같은 에이전트만 이름과 상세 주소로 선택한다", () =>
    {
        const found = usersOf([agent("a1", "리서처", ["https://mcp.example.com/mcp"]), agent("a2", "작가", ["https://other.example.com/mcp"]), agent("a3", "비서", [])], "https://mcp.example.com/mcp");

        expect(found).toEqual([{ id: "a1", name: "리서처", href: "/agents/a1" }]);
    });
});
