import type { Connector, ConnectorAuth, UrlVariable } from "./connector";

/**
 * 기본 커넥터 카탈로그(7c-1). 이미 공개 MCP 서버를 둔 서비스를 운영이 미리 등록한다. 커널이 처음 등록부를 읽을 때 운영 소유로 넣는다
 * (`catalogConnectors`).
 *
 * ⚠ **줄마다 그 서비스의 문서에서 확인한 것만 적는다(2026-11-05).** 주소 · 인증 · 클라이언트 등록 방식은
 *    `docs/decisions/2026-11-05-앱-스토어는-커넥터-등록부와-ZIP-묶음과-개발자-프로필로-선다.md` 와 앱 스토어 계획의 카탈로그 표가 근거다. 확인하지
 *    못한 서비스(피그마 · 허브스팟 · 아틀라시안 · 세일즈포스)는 넣지 않는다.
 * ⚠ 깃허브는 동적 등록이 없다. 운영이 만든 OAuth 앱의 번호를 `GITHUB_OAUTH_CLIENT_ID` 로 넣은 서버에서만 연결하기가 선다. 번호가 없으면 키 넣기만 된다.
 * ⚠ 줄의 번호는 `conn_<슬러그>` 로 늘 같다. 슬러그는 설치한 앱의 번호라 바꾸지 않는다.
 * ⚠ **로고는 [svgl](https://svgl.app) 에서 받은 그대로다**(`https://api.svgl.app?search=<이름>`, 2026-11-06). 파일은 창의
 *    `apps/shell/public/connector-logos/` 에 두고 손대지 않는다. svgl 의 원본은 `library/<이름>.svg` 이고, 밝은 버전과 어두운 버전이 나뉜
 *    서비스는 밝은 버전(`github_light`)을 받는다. 화면은 로고를 늘 흰 타일에 올린다. 센트리처럼 svgl 에 어두운 색 한 버전만 있는 로고도 어두운
 *    화면에서 보이게 하려는 것이다. 로고는 각 회사의 상표다. 새 서비스를 더하면 같은 방법으로 받아 `logo` 를 적고, svgl 에 없으면 로고 없이
 *    둔다(화면은 이름의 첫 글자를 보인다).
 */
export interface CatalogEntry
{
    readonly slug: string;
    readonly name: string;
    readonly description: string;
    readonly url: string;
    readonly variables?: ReadonlyArray<UrlVariable>;
    readonly auth: ConnectorAuth;
    readonly category: string;
    readonly docsUrl: string;
    readonly logo: string;
}

const logo = (name: string): string => `/connector-logos/${name}.svg`;

export const CONNECTOR_CATALOG: ReadonlyArray<CatalogEntry> = [
    {
        slug: "notion",
        name: "노션",
        description: "노션 페이지와 데이터베이스를 찾고 읽고 씁니다.",
        url: "https://mcp.notion.com/mcp",
        auth: { type: "oauth", apiKey: true },
        category: "문서",
        docsUrl: "https://developers.notion.com/guides/mcp/get-started-with-mcp",
        logo: logo("notion"),
    },
    {
        slug: "vercel",
        name: "버셀",
        description: "프로젝트 · 배포 · 로그를 보고 문서를 찾습니다.",
        url: "https://mcp.vercel.com",
        auth: { type: "oauth" },
        category: "개발",
        docsUrl: "https://vercel.com/docs/agent-resources/vercel-mcp",
        logo: logo("vercel"),
    },
    {
        slug: "supabase",
        name: "수파베이스",
        description: "프로젝트의 표 · 마이그레이션 · 로그를 다룹니다.",
        url: "https://mcp.supabase.com/mcp?project_ref={project_ref}&read_only={read_only}",
        variables: [
            { name: "project_ref", label: "프로젝트 ref", description: "비우면 조직의 모든 프로젝트를 다룹니다.", required: false },
            { name: "read_only", label: "읽기 전용", description: "true 면 읽기만 하는 Postgres 사용자로 실행돼요.", required: false },
        ],
        auth: { type: "oauth", apiKey: true },
        category: "개발",
        docsUrl: "https://supabase.com/docs/guides/getting-started/mcp",
        logo: logo("supabase"),
    },
    {
        slug: "linear",
        name: "리니어",
        description: "이슈 · 프로젝트 · 댓글을 찾고 만듭니다.",
        url: "https://mcp.linear.app/mcp",
        auth: { type: "oauth", apiKey: true },
        category: "업무 관리",
        docsUrl: "https://linear.app/docs/mcp",
        logo: logo("linear"),
    },
    {
        slug: "stripe",
        name: "스트라이프",
        description: "결제 · 고객 · 구독을 보고 문서를 찾습니다.",
        url: "https://mcp.stripe.com",
        auth: { type: "oauth", apiKey: true },
        category: "결제",
        docsUrl: "https://docs.stripe.com/mcp",
        logo: logo("stripe"),
    },
    {
        slug: "sentry",
        name: "센트리",
        description: "오류 · 이슈 · 릴리스를 살펴봅니다.",
        url: "https://mcp.sentry.dev/mcp",
        auth: { type: "oauth" },
        category: "개발",
        docsUrl: "https://mcp.sentry.dev/",
        logo: logo("sentry"),
    },
    {
        slug: "cloudflare",
        name: "클라우드플레어",
        description: "계정의 API 와 개발자 문서를 다룹니다.",
        url: "https://mcp.cloudflare.com/mcp",
        auth: { type: "oauth", apiKey: true },
        category: "개발",
        docsUrl: "https://developers.cloudflare.com/agents/model-context-protocol/mcp-servers-for-cloudflare/",
        logo: logo("cloudflare"),
    },
    {
        slug: "github",
        name: "깃허브",
        description: "저장소 · 이슈 · 풀 리퀘스트를 다룹니다.",
        url: "https://api.githubcopilot.com/mcp/",
        auth: { type: "api_key" },
        category: "개발",
        docsUrl: "https://github.com/github/github-mcp-server",
        logo: logo("github"),
    },
];

/** 카탈로그의 줄을 등록부의 커넥터로 옮긴다. 깃허브처럼 운영의 클라이언트 번호가 있으면 OAuth 를 연다 */
export const catalogConnector = (entry: CatalogEntry, now: string, clientIds: Readonly<Record<string, string>> = {}): Omit<Connector, "createdAt" | "updatedAt"> & { readonly now: string } =>
{
    const clientId = clientIds[entry.slug];
    const auth: ConnectorAuth = clientId === undefined
        ? entry.auth
        : { type: "oauth", clientId, ...(entry.auth.type !== "none" ? { apiKey: true } : {}) };

    return {
        id: `conn_${entry.slug}`,
        slug: entry.slug,
        name: entry.name,
        description: entry.description,
        url: entry.url,
        ...(entry.variables === undefined ? {} : { variables: entry.variables }),
        owner: { kind: "platform" },
        auth,
        category: entry.category,
        docsUrl: entry.docsUrl,
        logo: entry.logo,
        status: "verified",
        now,
    };
};
