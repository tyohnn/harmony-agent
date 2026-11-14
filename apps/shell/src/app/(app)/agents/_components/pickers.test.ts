import { describe, expect, it } from "vitest";

import { ANTHROPIC_SKILLS, isServerUrl, serverNameFor } from "./pickers";

describe("구성의 선택기", () =>
{
    it("MCP 서버의 이름은 주소의 호스트에서 흔한 앞뒤 말(mcp · www · com)을 빼고 짓는다", () =>
    {
        expect(serverNameFor("https://mcp.linear.app/mcp")).toBe("linear");
        expect(serverNameFor("https://drivemcp.googleapis.com/mcp/v1")).toBe("drivemcp");
        expect(serverNameFor("https://mcp.ai")).toBe("server");
        expect(serverNameFor("not a url")).toBe("server");
    });

    it("서버 주소는 https 만 받는다", () =>
    {
        expect(isServerUrl(" https://mcp.notion.com/mcp ")).toBe(true);
        expect(isServerUrl("http://localhost:3000/mcp")).toBe(false);
        expect(isServerUrl("linear")).toBe(false);
    });

    it("Anthropic 스킬은 이름만으로 가리키는 문서 스킬 넷이다", () =>
    {
        expect(ANTHROPIC_SKILLS.map((skill) => skill.id)).toEqual(["pdf", "docx", "pptx", "xlsx"]);
    });
});
