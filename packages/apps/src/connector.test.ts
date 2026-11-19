import { describe, expect, it } from "vitest";

import {
    authOfStatus,
    challengeMatches,
    challengeUrl,
    readChallengeBase,
    connectMethods,
    readConnectorAuth,
    connectorKey,
    connectorManifest,
    fillUrl,
    ownsConnector,
    platformSecretEnv,
    readConnectorRegistration,
    scannedTool,
    toolIssues,
    validLogoPath,
    type Connector,
} from "./connector";
import { catalogConnector, CONNECTOR_CATALOG } from "./connector-catalog";
import { validAppId } from "./manifest";

/**
 * 커넥터 등록부(7c-1)의 규칙. 테스트 이름이 정본이다
 * (`docs/decisions/2026-11-05-앱-스토어는-커넥터-등록부와-ZIP-묶음과-개발자-프로필로-선다.md`).
 */
const base: Connector = {
    id: "conn_todo",
    slug: "todo-cards",
    name: "할 일 카드",
    url: "https://todo.example.com/mcp",
    owner: { kind: "publisher", publisherId: "p1" },
    auth: { type: "none" },
    status: "registered",
    createdAt: "2026-11-05T00:00:00.000Z",
    updatedAt: "2026-11-05T00:00:00.000Z",
};

describe("정준 주소", () =>
{
    it("같은 서버의 주소는 끝의 슬래시와 호스트의 대소문자가 달라도 같은 커넥터다", () =>
    {
        expect(connectorKey("https://MCP.Example.com/mcp/")).toBe(connectorKey("https://mcp.example.com/mcp"));
        expect(connectorKey("https://mcp.example.com")).not.toBe(connectorKey("https://mcp.example.com/mcp"));
    });

    it("프레임의 주소도 키가 되고, 변수 자리는 그대로 남는다", () =>
    {
        expect(connectorKey("https://MCP.supabase.com/mcp/?project_ref={project_ref}")).toBe("https://mcp.supabase.com/mcp?project_ref={project_ref}");
    });

    it("읽지 못하거나 http(s) 가 아닌 주소는 키가 없다", () =>
    {
        expect(connectorKey("mcp.example.com")).toBeUndefined();
        expect(connectorKey("ftp://mcp.example.com/mcp")).toBeUndefined();
    });
});

describe("주소 프레임", () =>
{
    const supabase = catalogConnector(CONNECTOR_CATALOG.find((entry) => entry.slug === "supabase") ?? CONNECTOR_CATALOG[0]!, "2026-11-05T00:00:00.000Z");

    it("선택 변수를 비우면 그 쿼리 쌍을 통째로 빼고, 채우면 한 마디로 넣는다", () =>
    {
        expect(fillUrl(supabase, {})).toEqual({ ok: true, url: "https://mcp.supabase.com/mcp" });
        expect(fillUrl(supabase, { project_ref: "abc123", read_only: "true" })).toEqual({ ok: true, url: "https://mcp.supabase.com/mcp?project_ref=abc123&read_only=true" });
        expect(fillUrl(supabase, { read_only: "true" })).toEqual({ ok: true, url: "https://mcp.supabase.com/mcp?read_only=true" });
    });

    it("필수 변수를 다 채워야 설치 주소가 된다", () =>
    {
        const sentry = { url: "https://mcp.sentry.dev/mcp/{org}/{project}", variables: [{ name: "org", label: "조직", required: true }, { name: "project", label: "프로젝트", required: true }] };

        expect(fillUrl(sentry, { org: "acme" })).toEqual({ ok: false, reason: "missing", variable: "project" });
        expect(fillUrl(sentry, { org: "acme", project: "web" })).toEqual({ ok: true, url: "https://mcp.sentry.dev/mcp/acme/web" });
    });

    it("채운 주소는 프레임의 origin 을 벗어나지 못한다. 값은 한 마디로 들어가 경로나 호스트를 바꾸지 못한다", () =>
    {
        const tricky = { url: "https://mcp.example.com/{tenant}/mcp", variables: [{ name: "tenant", label: "테넌트", required: true }] };
        const hosted = { url: "https://{host}/mcp", variables: [{ name: "host", label: "호스트", required: true }] };

        expect(fillUrl(tricky, { tenant: "../../evil.com" })).toEqual({ ok: true, url: "https://mcp.example.com/..%2F..%2Fevil.com/mcp" });
        expect(fillUrl(hosted, { host: "evil.com" })).toEqual({ ok: false, reason: "escaped" });
    });

    it("변수가 없는 주소는 그대로다", () =>
    {
        expect(fillUrl(base, {})).toEqual({ ok: true, url: "https://todo.example.com/mcp" });
    });
});

describe("커넥터로 지은 매니페스트", () =>
{
    it("커넥터만으로 지은 매니페스트는 권한이 비어 있고, 서버에 이벤트가 있으면 agent.wake 만 청한다", () =>
    {
        expect(connectorManifest(base, base.url)).toEqual({ id: "todo-cards", name: "할 일 카드", server: { url: "https://todo.example.com/mcp" }, permissions: [] });
        expect(connectorManifest(base, base.url, { events: true }).permissions).toEqual(["agent.wake"]);
    });

    it("앱 번호는 커넥터의 슬러그이고, 미리 받은 클라이언트 번호는 oauth.clientId 로 가며 비밀은 싣지 않는다", () =>
    {
        const manifest = connectorManifest({ ...base, auth: { type: "oauth", clientId: "gh-1" } }, "https://api.example.com/mcp");

        expect(manifest.id).toBe("todo-cards");
        expect(manifest.oauth).toEqual({ clientId: "gh-1" });
        expect(JSON.stringify(manifest)).not.toContain("secret");
    });

    it("연결 방식은 로그인 하나이거나 없다. 연결이 필요 없는 커넥터는 빈 목록이다", () =>
    {
        expect(connectMethods({ type: "none" })).toEqual([]);
        expect(connectMethods({ type: "oauth" })).toEqual(["oauth"]);
        expect(connectMethods({ type: "oauth", clientId: "gh-1" })).toEqual(["oauth"]);
    });

    it("개발자가 등록한 커넥터(인증 none)도 마지막 스캔이 로그인을 읽었으면 추가하자마자 로그인으로 가고, 스캔이 답했거나 닿지 않았으면 가지 않는다", () =>
    {
        expect(connectMethods({ type: "none" }, "oauth")).toEqual(["oauth"]);
        expect(connectMethods({ type: "none" }, "none")).toEqual([]);
        expect(connectMethods({ type: "none" }, "unknown")).toEqual([]);
        expect(connectMethods({ type: "oauth" }, "unknown")).toEqual(["oauth"]);
    });

    it("DB 에 적힌 옛 인증은 로그인으로 읽는다: api_key 는 oauth 이고 oauth 의 apiKey 칸은 버린다", () =>
    {
        expect(readConnectorAuth({ type: "api_key" })).toEqual({ type: "oauth" });
        expect(readConnectorAuth({ type: "oauth", apiKey: true })).toEqual({ type: "oauth" });
        expect(readConnectorAuth({ type: "oauth", clientId: "gh-1", apiKey: true })).toEqual({ type: "oauth", clientId: "gh-1" });
        expect(readConnectorAuth({ type: "none" })).toEqual({ type: "none" });
    });

    it("읽지 못하는 인증은 로그인으로 본다. 연결이 필요 없다고 잘못 읽어 지켜지는 서버를 열린 것으로 세우지 않는다", () =>
    {
        expect(readConnectorAuth(undefined)).toEqual({ type: "oauth" });
        expect(readConnectorAuth({ type: "basic" })).toEqual({ type: "oauth" });
        expect(readConnectorAuth("oauth")).toEqual({ type: "oauth" });
    });

    it("운영 커넥터의 비밀은 슬러그로 지은 환경 변수에서 읽는다", () =>
    {
        expect(platformSecretEnv("github")).toBe("KERNEL_OAUTH_SECRET_GITHUB");
        expect(platformSecretEnv("todo-cards")).toBe("KERNEL_OAUTH_SECRET_TODO_CARDS");
    });
});

describe("스캔 읽기", () =>
{
    it("401 의 서버는 인증이 oauth 이고, 답하면 none 이며, 연결할 수 없으면 모른다", () =>
    {
        expect(authOfStatus(401)).toBe("oauth");
        expect(authOfStatus(200)).toBe("none");
        expect(authOfStatus(405)).toBe("none");
        expect(authOfStatus(0)).toBe("unknown");
        expect(authOfStatus(502)).toBe("unknown");
    });

    it("서버의 도구 한 줄에서 제목 · 세 힌트 · 화면 프레임을 읽는다", () =>
    {
        expect(scannedTool({ name: "list_cards", title: "카드 목록", annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, _meta: { ui: { resourceUri: "ui://cards" } } }))
            .toEqual({ name: "list_cards", title: "카드 목록", annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, widget: true });
        expect(scannedTool({ name: "x", _meta: { "openai/outputTemplate": "ui://x" } }).widget).toBe(true);
        expect(scannedTool({ name: "y", annotations: "버림" })).toEqual({ name: "y", widget: false });
    });

    it("title 이나 세 힌트가 빠진 도구와 겹친 이름을 든다", () =>
    {
        const issues = toolIssues([
            { name: "ok", title: "좋음", annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, widget: false },
            { name: "bare", widget: false },
            { name: "ok", annotations: { title: "주석 제목", readOnlyHint: true, destructiveHint: false, openWorldHint: false }, widget: false },
        ]);

        expect(issues).toEqual([
            { kind: "missing-title", tool: "bare" },
            { kind: "missing-hint", tool: "bare", hint: "readOnlyHint" },
            { kind: "missing-hint", tool: "bare", hint: "destructiveHint" },
            { kind: "missing-hint", tool: "bare", hint: "openWorldHint" },
            { kind: "duplicate-tool", tool: "ok" },
        ]);
    });
});

describe("도메인 소유 확인", () =>
{
    it("도전 토큰의 자리는 커넥터 호스트의 뿌리다", () =>
    {
        expect(challengeUrl("https://todo.example.com/v1/mcp")).toBe("https://todo.example.com/.well-known/os-playground-challenge");
    });

    it("도전 주소는 MCP 호스트이거나 점 경계로 끝이 맞는 상위 호스트의 https origin 이고, 경로는 버린다", () =>
    {
        expect(readChallengeBase("https://api.todo.example.com/mcp", "https://todo.example.com/any/path")).toEqual({ ok: true, origin: "https://todo.example.com" });
        expect(readChallengeBase("https://api.todo.example.com/mcp", "https://api.todo.example.com")).toEqual({ ok: true, origin: "https://api.todo.example.com" });
        expect(challengeUrl("https://api.todo.example.com/mcp", "https://todo.example.com/x")).toBe("https://todo.example.com/.well-known/os-playground-challenge");
    });

    it("다른 호스트 · 끝만 같은 호스트 · 점 없는 호스트 · http · IP · localhost 는 도전 주소로 받지 않는다", () =>
    {
        const server = "https://api.todo.example.com/mcp";

        for (const base of ["https://other.com", "https://dotodo.example.com", "https://com", "http://todo.example.com", "https://127.0.0.1", "https://localhost", "엉터리"])
        {
            expect(readChallengeBase(server, base).ok).toBe(false);
        }

        expect(readChallengeBase("http://127.0.0.1:3850/mcp", "http://127.0.0.1:3850/x")).toEqual({ ok: true, origin: "http://127.0.0.1:3850" });
        expect(challengeUrl(server, "https://other.com")).toBe("https://api.todo.example.com/.well-known/os-playground-challenge");
    });

    it("도전 주소의 포트는 서버 주소와 같아야 하고, 상위 호스트면 기본 포트여도 된다", () =>
    {
        expect(readChallengeBase("https://mcp.example.com/mcp", "https://mcp.example.com:9443").ok).toBe(false);
        expect(readChallengeBase("https://mcp.example.com/mcp", "https://example.com:9443").ok).toBe(false);
        expect(readChallengeBase("https://mcp.example.com:8443/mcp", "https://example.com")).toEqual({ ok: true, origin: "https://example.com" });
        expect(readChallengeBase("https://mcp.example.com:8443/mcp", "https://mcp.example.com:8443")).toEqual({ ok: true, origin: "https://mcp.example.com:8443" });
    });

    it("여럿이 나눠 쓰는 공용 접미사(co.uk · github.io · vercel.app)로는 올라가지 않고, 그 아래의 내 도메인은 받는다", () =>
    {
        expect(readChallengeBase("https://victim.github.io/mcp", "https://github.io").ok).toBe(false);
        expect(readChallengeBase("https://x.y.co.uk/mcp", "https://co.uk").ok).toBe(false);
        expect(readChallengeBase("https://app.vercel.app/mcp", "https://vercel.app").ok).toBe(false);
        expect(readChallengeBase("https://x.y.co.uk/mcp", "https://y.co.uk")).toEqual({ ok: true, origin: "https://y.co.uk" });
    });

    it("토큰이 다르면 확인되지 않고, 끝의 줄바꿈은 견주지 않는다", () =>
    {
        expect(challengeMatches("abc\n", "abc")).toBe(true);
        expect(challengeMatches("abd", "abc")).toBe(false);
        expect(challengeMatches("", "")).toBe(false);
    });

    it("커넥터는 그 프로필만 고치고, 운영 커넥터는 아무 개발자도 고치지 못한다", () =>
    {
        expect(ownsConnector(base, "p1")).toBe(true);
        expect(ownsConnector(base, "p2")).toBe(false);
        expect(ownsConnector({ owner: { kind: "platform" } }, "p1")).toBe(false);
    });
});

describe("개발자가 등록하는 커넥터", () =>
{
    it("주소 · 이름 · 슬러그를 다듬어 읽는다", () =>
    {
        expect(readConnectorRegistration({ url: " https://todo.example.com/mcp ", name: " 할 일 카드 ", slug: "todo-cards" })).toEqual({ ok: true, value: { url: "https://todo.example.com/mcp", name: "할 일 카드", slug: "todo-cards" } });
    });

    it("개발자의 주소에는 프레임을 받지 않고, https 가 아니면 거절한다(루프백은 받는다)", () =>
    {
        expect(readConnectorRegistration({ url: "https://x.example.com/{a}", name: "a", slug: "aa" })).toMatchObject({ ok: false });
        expect(readConnectorRegistration({ url: "http://x.example.com/mcp", name: "a", slug: "aa" })).toEqual({ ok: false, reason: "서버 주소는 https 로 시작해야 해요." });
        expect(readConnectorRegistration({ url: "http://127.0.0.1:3820/mcp", name: "a", slug: "aa" })).toMatchObject({ ok: true });
    });

    it("슬러그는 앱 번호의 규칙을 지난다", () =>
    {
        expect(readConnectorRegistration({ url: "https://x.example.com/mcp", name: "a", slug: "Todo" })).toMatchObject({ ok: false });
    });
});

describe("기본 카탈로그", () =>
{
    it("카탈로그의 커넥터는 운영 소유이고 확인됨이며 번호는 conn_<슬러그> 로 늘 같다", () =>
    {
        for (const entry of CONNECTOR_CATALOG)
        {
            const connector = catalogConnector(entry, "2026-11-05T00:00:00.000Z");

            expect(connector).toMatchObject({ id: `conn_${entry.slug}`, owner: { kind: "platform" }, status: "verified" });
            expect(validAppId(entry.slug)).toBe(true);
            expect(connectorKey(entry.url)).toBeDefined();
        }
    });

    it("슬러그와 주소는 카탈로그 안에서 겹치지 않는다", () =>
    {
        expect(new Set(CONNECTOR_CATALOG.map((entry) => entry.slug)).size).toBe(CONNECTOR_CATALOG.length);
        expect(new Set(CONNECTOR_CATALOG.map((entry) => connectorKey(entry.url))).size).toBe(CONNECTOR_CATALOG.length);
    });

    it("카탈로그의 커넥터는 모두 로그인으로 잇거나 연결이 필요 없다", () =>
    {
        for (const entry of CONNECTOR_CATALOG)
        {
            expect(["none", "oauth"]).toContain(entry.auth.type);
            expect(JSON.stringify(catalogConnector(entry, "t").auth)).not.toContain("apiKey");
        }
    });

    it("운영의 클라이언트 번호가 있으면 그 번호로 로그인하고, 없으면 카탈로그의 인증 그대로다", () =>
    {
        const github = CONNECTOR_CATALOG.find((entry) => entry.slug === "github");

        expect(github === undefined ? undefined : catalogConnector(github, "t", { github: "Iv1.abc" }).auth).toEqual({ type: "oauth", clientId: "Iv1.abc" });
        expect(github === undefined ? undefined : catalogConnector(github, "t").auth).toEqual({ type: "oauth" });
    });

    it("카탈로그의 로고는 창의 /connector-logos/ 아래 svg 이고, 바깥 주소는 로고로 받지 않는다", () =>
    {
        for (const entry of CONNECTOR_CATALOG)
        {
            expect(validLogoPath(entry.logo)).toBe(true);
            expect(catalogConnector(entry, "t").logo).toEqual(entry.logo);
        }

        expect(validLogoPath("https://svgl.app/library/notion.svg")).toBe(false);
        expect(validLogoPath("/connector-logos/../secret.svg")).toBe(false);
    });
});
