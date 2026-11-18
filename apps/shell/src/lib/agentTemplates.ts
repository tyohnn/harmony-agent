import { blankConfig, withMcpChoice, withMcpServer, withToolChoice, type AgentConfig, type ToolChoice } from "@os-playground/agents";

/**
 * 만들기 화면의 템플릿. Console 의 만들기 화면의 카드를 따르되, 이 창의 본보기 저장소에서 바로 실행될 만한
 * 코드 일로 선택했다. 카드의 꼬리표는 그 에이전트 정의의 도구 권한과 MCP 서버에서 짓는다.
 */
export interface Template
{
    readonly key: string;
    readonly title: string;
    readonly description: string;
    readonly tags: ReadonlyArray<string>;
    /** 탐색 화면의 갈래(`lib/agentExplore.ts` 의 `TEMPLATE_CATEGORIES`) */
    readonly category: "engineering" | "docs" | "operations" | "research";
    readonly config: AgentConfig;
}

const tools = (config: AgentConfig, choices: Readonly<Record<string, ToolChoice>>): AgentConfig =>
    Object.entries(choices).reduce((current, [name, choice]) => withToolChoice(current, name, choice), config);

const base = (name: string, description: string, system: string): AgentConfig => ({ ...blankConfig(name), description, system });

export const TEMPLATES: ReadonlyArray<Template> = [
    {
        key: "reviewer",
        category: "engineering",
        title: "코드 리뷰어",
        description: "바뀐 코드를 읽고 위험한 곳과 고칠 곳을 근거와 함께 짚어요. 파일은 고치지 않아요.",
        tags: ["읽기 전용"],
        config: tools(base("코드 리뷰어", "바뀐 코드를 읽고 위험한 곳과 고칠 곳을 짚어요.", "당신은 꼼꼼한 코드 리뷰어입니다. `git diff` 로 바뀐 곳을 읽고, 버그 · 보안 · 읽기 어려운 곳을 줄 번호와 이유를 들어 짚습니다. 파일은 고치지 않습니다."), { // ux-writing: 시스템 프롬프트는 모델이 읽는 글이다
            read: "always_allow", glob: "always_allow", grep: "always_allow", bash: "always_ask", write: "off", edit: "off",
        }),
    },
    {
        key: "tester",
        category: "engineering",
        title: "테스트 작성자",
        description: "고칠 코드에 맞는 테스트를 먼저 쓰고, 실패하는 것을 확인한 뒤 고쳐요.",
        tags: ["테스트 먼저"],
        config: base("테스트 작성자", "테스트를 먼저 쓰고 고쳐요.", "고치기 전에 실패하는 테스트를 먼저 씁니다. 테스트가 빨간 것을 확인하고, 가장 작은 고침으로 초록을 만든 뒤 무엇을 바꿨는지 짧게 적습니다."), // ux-writing: 시스템 프롬프트는 모델이 읽는 글이다
    },
    {
        key: "docs",
        category: "docs",
        title: "문서 정리",
        description: "README의 오타와 낡은 명령을 코드와 맞춰 고쳐요.",
        tags: ["편집 허용"],
        config: tools(base("문서 정리", "README를 코드와 맞춰 고쳐요.", "README와 문서의 명령 · 파일 이름 · 옵션이 실제 코드와 같은지 확인하고, 다른 곳만 고칩니다. 고친 줄마다 근거가 된 코드의 자리를 적습니다."), { // ux-writing: 시스템 프롬프트는 모델이 읽는 글이다
            edit: "always_allow", read: "always_allow",
        }),
    },
    {
        key: "bug-hunter",
        category: "engineering",
        title: "버그 사냥꾼",
        description: "코드베이스를 훑고, 재현으로 증명할 수 있는 버그만 알려요.",
        tags: ["증명만", "읽기 전용"],
        config: tools(base("버그 사냥꾼", "증명할 수 있는 버그만 알려요.", "코드를 훑어 버그를 찾되, 명령으로 재현한 것만 알립니다. 재현하지 못한 의심은 따로 적고 버그라고 부르지 않습니다."), { // ux-writing: 시스템 프롬프트는 모델이 읽는 글이다
            write: "off", edit: "off",
        }),
    },
    {
        key: "incident",
        category: "operations",
        title: "인시던트 정리",
        description: "Sentry 알림을 읽고 원인으로 보이는 커밋을 찾아 Linear 티켓을 만들어요.",
        tags: ["Sentry", "Linear"],
        config: withMcpChoice(withMcpChoice(withMcpServer(withMcpServer(
            base("인시던트 정리", "Sentry 알림을 Linear 티켓으로 정리해요.", "Sentry 의 이슈를 읽고 스택의 맨 위 파일과 최근 커밋을 찾습니다. 심각도와 되돌릴 커밋을 담아 Linear 티켓을 만듭니다."), // ux-writing: 시스템 프롬프트는 모델이 읽는 글이다
            { name: "sentry", url: "https://mcp.sentry.dev/mcp" }), { name: "linear", url: "https://mcp.linear.app/mcp" }), "sentry", "auto"), "linear", "auto"),
    },
    {
        key: "researcher",
        category: "research",
        title: "리서처",
        description: "웹을 찾아 읽고, 출처를 붙인 정리 문서를 써요.",
        tags: ["웹"],
        config: tools(base("리서처", "웹을 찾아 출처와 함께 정리해요.", "질문에 답하려고 웹을 찾고 읽습니다. 주장마다 출처 주소를 붙이고, 확인하지 못한 것은 확인하지 못했다고 적습니다. 결과는 report.md 에 씁니다."), { // ux-writing: 시스템 프롬프트는 모델이 읽는 글이다
            web_search: "auto", web_fetch: "auto", write: "always_allow",
        }),
    },
];
