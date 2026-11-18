/**
 * 구성의 선택기(MCP 서버 · 스킬)가 쓰는 순수 함수와 목록.
 */

/** 주소 한 줄에서 서버 이름을 짓는다(`https://mcp.linear.app/mcp` → `linear`). 짓지 못하면 `server` */
export const serverNameFor = (url: string): string =>
{
    try
    {
        const labels = new URL(url).hostname.split(".").filter((label) => label !== "");
        const generic = new Set(["mcp", "www", "api", "com", "app", "dev", "io", "net", "org", "co", "ai"]);
        const name = labels.find((label) => !generic.has(label))?.toLowerCase().replace(/[^a-z0-9-]/g, "") ?? "";

        return name === "" ? "server" : name;
    }
    catch
    {
        return "server";
    }
};

/** 입력이 그대로 MCP 서버 주소로 쓸 수 있는지(https 만) */
export const isServerUrl = (text: string): boolean =>
{
    try
    {
        return new URL(text.trim()).protocol === "https:";
    }
    catch
    {
        return false;
    }
};

/** SDK 가 이름만으로 아는 Anthropic 의 문서 스킬. 에이전트 정의에는 `type: "anthropic"` 으로 적는다 */
export const ANTHROPIC_SKILLS: ReadonlyArray<{ readonly id: string; readonly label: string; readonly note: string }> = [
    { id: "pdf", label: "PDF", note: "PDF 를 읽고 만들고 합쳐요." },
    { id: "docx", label: "Word 문서", note: "Word 문서를 읽고 만들고 고쳐요." },
    { id: "pptx", label: "발표 자료", note: "발표 자료를 읽고 만들고 고쳐요." },
    { id: "xlsx", label: "스프레드시트", note: "스프레드시트를 읽고 만들고 고쳐요." },
];
