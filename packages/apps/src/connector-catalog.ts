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
    /**
     * 상세 화면 본문의 소개와 주요 기능. 줄마다 그 서비스의 문서에서 확인한 것만 적고, 확인하지 못했으면 비운다(상세는 한 줄 설명으로 대신한다).
     * ⚠ DB 의 표에는 이 칸이 없다(`catalogConnector` 가 옮기지 않는다). 화면은 슬러그로 카탈로그를 찾아 읽는다(`catalogDetails`). 칸을 늘리면 마이그레이션이 필요해
     *    그러지 않았다. 카탈로그가 코드라 배포와 함께 바뀌고, 운영 소유 커넥터는 슬러그가 늘 같다.
     */
    readonly details?: ConnectorDetails;
}

/** 상세 본문의 소개 문단과 주요 기능(굵은 앞말 `title` 과 설명 `text`) */
export interface ConnectorDetails
{
    readonly intro: string;
    readonly features: ReadonlyArray<{ readonly title: string; readonly text: string }>;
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
        details: {
            intro: "Notion 을 에이전트에 연결하면 에이전트가 팀과 같은 맥락에서 일해요. 워크스페이스를 검색하고, 페이지를 만들고 고치고, 작업한 결과를 다시 Notion 에 저장해요.",
            features: [
                { title: "워크스페이스에서 답 찾기", text: "페이지와 데이터베이스를 검색해 팀의 지식에 근거한 답을 찾아요." },
                { title: "대화를 문서로 바꾸기", text: "조사 · 계획 · 명세 · 메모를 팀이 검토하고 고칠 수 있는 페이지로 저장해요." },
                { title: "프로젝트 계속 굴리기", text: "대화에서 바로 작업을 만들고, 상태를 바꾸고, 데이터베이스에 메모를 더해요." },
                { title: "에이전트끼리 하나의 두뇌 쓰기", text: "메모리와 스킬을 Notion 에 저장해 에이전트가 내 선호와 일하는 방식을 따르게 해요." },
            ],
        },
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
        details: {
            intro: "Vercel MCP 는 Vercel 의 공식 MCP 서버예요. OAuth 로 연결하는 원격 서버로, AI 도구가 내 Vercel 프로젝트에 안전하게 닿게 해요.",
            features: [
                { title: "문서 찾기", text: "Vercel 문서를 검색하고 찾아가요." },
                { title: "프로젝트와 배포 관리", text: "프로젝트와 배포를 관리해요." },
                { title: "배포 로그 분석", text: "배포 로그를 살펴봐요." },
                { title: "방문 지표 조회", text: "방문자 · 페이지뷰 · 사용자 지정 이벤트를 조회해요." },
            ],
        },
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
        details: {
            intro: "연결하면 AI 어시스턴트가 내 Supabase 프로젝트를 대신 조회하고 다룰 수 있어요.",
            features: [
                { title: "데이터베이스", text: "표와 확장을 보고, 마이그레이션을 관리하고, SQL 을 실행해요." },
                { title: "디버깅", text: "프로젝트 로그를 조회하고 보안 · 성능 어드바이저를 확인해요." },
                { title: "엣지 함수", text: "함수의 목록을 보고, 코드를 읽고, 배포해요." },
                { title: "문서 검색", text: "Supabase 문서를 검색해요." },
            ],
        },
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
        details: {
            intro: "Linear MCP 서버는 호환되는 AI 모델이나 에이전트가 Linear 데이터에 닿는 표준 인터페이스를 줘요.",
            features: [
                { title: "이슈 · 프로젝트 · 댓글 다루기", text: "Linear 의 이슈, 프로젝트, 댓글을 찾고, 만들고, 고쳐요." },
                { title: "읽기 전용 연결", text: "읽기 전용 주소로 연결하거나 읽기 범위만 요청할 수 있어요." },
                { title: "연결 방식 고르기", text: "OAuth 2.1 로 연결하거나 Bearer 토큰 또는 Linear API 키를 넘겨요." },
            ],
        },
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
        details: {
            intro: "Stripe MCP 서버는 AI 에이전트가 Stripe API 를 쓰고 문서와 지원 글 같은 Stripe 지식 베이스를 검색하는 도구를 줘요.",
            features: [
                { title: "API 검색과 호출", text: "Stripe API 메서드를 검색하고, 읽는 메서드와 쓰는 메서드를 호출해요." },
                { title: "계정 정보", text: "내 Stripe 계정 정보를 가져와요." },
                { title: "문서 검색", text: "Stripe 문서를 검색해요." },
                { title: "사람 확인이 필요한 작업", text: "환불처럼 사람의 확인이 필요한 작업은 대시보드에서 승인해야 실행돼요." },
            ],
        },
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
        details: {
            intro: "Sentry MCP 서버는 AI 어시스턴트를 Sentry 에 연결해요.",
            features: [
                { title: "오류 찾기", text: "오류 이벤트를 검색해요." },
                { title: "성능 분석", text: "애플리케이션의 성능을 살펴봐요." },
                { title: "이슈 분류", text: "이슈를 분류하고 처리해요." },
                { title: "문서 검색", text: "Sentry 문서를 찾아봐요." },
            ],
        },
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
        details: {
            intro: "Cloudflare 는 OAuth 로 연결하는 관리형 원격 MCP 서버를 여러 개 운영해요.",
            features: [
                { title: "설정 읽기", text: "내 계정의 설정을 읽어요." },
                { title: "정보 처리", text: "읽은 정보를 처리해요." },
                { title: "제안하기", text: "데이터에 근거해 제안해요." },
                { title: "변경하기", text: "제안한 변경을 대신 적용해요." },
            ],
        },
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
        details: {
            intro: "GitHub MCP 서버는 AI 도구를 GitHub 플랫폼에 직접 연결해요.",
            features: [
                { title: "저장소 관리", text: "접근할 수 있는 저장소의 코드 · 파일 · 커밋 · 구조를 살펴봐요." },
                { title: "이슈와 풀 리퀘스트 자동화", text: "이슈와 풀 리퀘스트를 다루고, 버그 분류 · 변경 검토 · 보드 정리를 도와요." },
                { title: "CI/CD 와 워크플로우", text: "GitHub Actions 실행을 추적하고, 빌드 실패를 진단하고, 릴리스를 관리해요." },
                { title: "코드 분석", text: "보안 결과와 Dependabot 경고를 검토하고 코드 패턴을 살펴봐요." },
            ],
        },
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

/** 슬러그의 카탈로그 줄이 가진 상세 본문. 카탈로그에 없거나 확인된 것이 없으면 `undefined` 다(커넥터 상세는 한 줄 설명으로 대신한다) */
export const catalogDetails = (slug: string): ConnectorDetails | undefined => CONNECTOR_CATALOG.find((entry) => entry.slug === slug)?.details;
