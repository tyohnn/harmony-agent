import { type Networking } from "./environment";

/**
 * 자리 샌드박스의 네트워크 정책(실행 구조 C-6). 배포된 에이전트가 가리키는 환경의 `networking` 을 Vercel Sandbox 의 정책 모양으로 옮긴다.
 * Vercel 의 SDK 타입을 호출하지 않으려고 쓰는 모양만 다시 적었다(`"allow-all"` 이나 `{ allow: [...] }`).
 *
 * ⚠ **실행기가 꼭 닿아야 하는 호스트(`required`)는 Limited 에서도 늘 연다.** 서버의 대리 창구(모델 · 앱 서버)와 드라이브 바이트의 서명한 주소가 그 자리다.
 *    빠지면 턴이 모델을 호출하지 못하거나 드라이브를 받지 못한다. 어댑터가 정해 넘긴다.
 * ⚠ 패키지 관리자 허용은 `PACKAGE_MANAGER_HOSTS` 를 더한다. MCP 서버 허용은 턴 명세에 실린 MCP 서버의 호스트를 더한다(`mcpHosts`). 앱 서버는 대리 창구
 *    뒤라서 서버 호스트 하나로 닿고, 머리 없는 에이전트 정의의 공개 서버만 제 호스트로 간다.
 * ⚠ 같은 호스트는 한 번만 싣고 소문자로 맞춘다. 순서는 적은 호스트 → 꼭 닿을 호스트 → 패키지 관리자 → MCP 서버 → 네트워크 시크릿의 호스트다.
 * ⚠ **네트워크 시크릿은 프록시가 그 호스트로 가는 요청의 헤더에 붙인다(`inject`).** 시크릿을 적은 호스트는 Limited 에서도 연다(토큰을 묶은 것이
 *    그 호스트에 닿으려는 뜻이다). 실행기의 환경 · 명세에는 값이 가지 않는다.
 */
export type SandboxNetworkPolicy = "allow-all" | { readonly allow: ReadonlyArray<string>; readonly inject?: ReadonlyArray<HeaderInjection> };

/**
 * 호스트 하나로 가는 요청에 샌드박스의 네트워크 프록시가 붙이는 헤더(환경의 네트워크 시크릿, 2026-11-08). 실행기 안에서는 보이지 않는다.
 *
 * ⚠ 값이 든 모양이다. 로그 · 오류 · 이벤트에 싣지 않는다.
 */
export interface HeaderInjection
{
    readonly host: string;
    readonly headers: Readonly<Record<string, string>>;
}

/**
 * 패키지 관리자가 닿는 호스트. 환경의 `allow_package_managers` 가 켜면 연다. Managed Agents 가 문서로 정한 목록이 없어 apt(샌드박스 이미지는
 * Ubuntu, 2026-11-19) · npm · pip · cargo · gem · go 의 공개 저장소를 적었다.
 * ⚠ 호스트 목록의 정책은 평문 http 를 막는다. 이미지의 apt 목록은 http 라 https 로 바꿔야 닿는다(커널의 `runner/sandbox-browser.ts` 의 `APT_SOURCES`).
 */
export const PACKAGE_MANAGER_HOSTS: ReadonlyArray<string> = [
    "archive.ubuntu.com",
    "security.ubuntu.com",
    "registry.npmjs.org",
    "pypi.org",
    "files.pythonhosted.org",
    "crates.io",
    "static.crates.io",
    "index.crates.io",
    "rubygems.org",
    "proxy.golang.org",
    "sum.golang.org",
];

export interface SandboxNetworkInput
{
    readonly networking: Networking;
    /** 실행기가 꼭 닿아야 하는 호스트(서버의 대리 창구 · 바이트 저장소) */
    readonly required: ReadonlyArray<string>;
    /** 턴 명세에 실린 MCP 서버의 호스트. `allow_mcp_servers` 가 켜야 연다 */
    readonly mcpHosts?: ReadonlyArray<string>;
    /** 환경의 네트워크 시크릿(푼 값). 그 호스트는 Limited 에서도 연다 */
    readonly secrets?: ReadonlyArray<{ readonly host: string; readonly header: string; readonly value: string }>;
}

/** 같은 호스트의 헤더는 한 줄로 모은다. 호스트는 소문자다 */
const injectionsOf = (secrets: SandboxNetworkInput["secrets"]): ReadonlyArray<HeaderInjection> =>
{
    const byHost = new Map<string, Record<string, string>>();

    for (const secret of secrets ?? [])
    {
        const host = secret.host.toLowerCase();

        byHost.set(host, { ...(byHost.get(host) ?? {}), [secret.header]: secret.value });
    }

    return [...byHost].map(([host, headers]) => ({ host, headers }));
};

export const sandboxNetworkPolicy = ({ networking, required, mcpHosts = [], secrets }: SandboxNetworkInput): SandboxNetworkPolicy =>
{
    const inject = injectionsOf(secrets);

    // ⚠ 헤더를 붙이려면 호스트마다 규칙을 적어야 해서, 제한 없음도 모든 호스트(`*`) + 시크릿의 호스트로 적는다
    if (networking.type === "unrestricted")
    {
        return inject.length === 0 ? "allow-all" : { allow: ["*", ...inject.map((entry) => entry.host)], inject };
    }

    const hosts = [
        ...(networking.allowed_hosts ?? []),
        ...required,
        ...(networking.allow_package_managers === true ? PACKAGE_MANAGER_HOSTS : []),
        ...(networking.allow_mcp_servers === true ? mcpHosts : []),
        ...inject.map((entry) => entry.host),
    ].map((host) => host.toLowerCase());

    return { allow: [...new Set(hosts)], ...(inject.length === 0 ? {} : { inject }) };
};

/** 주소의 호스트. 주소가 아니면 `undefined` 다 */
export const hostOfUrl = (url: string): string | undefined =>
{
    try
    {
        const host = new URL(url).hostname.toLowerCase();

        return host === "" ? undefined : host;
    }
    catch
    {
        return undefined;
    }
};
