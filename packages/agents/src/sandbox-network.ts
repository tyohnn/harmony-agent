import { type Networking } from "./environment";

/**
 * 자리 샌드박스의 네트워크 정책(실행 구조 C-6). 배포가 가리키는 환경의 `networking` 을 Vercel Sandbox 의 정책 모양으로 옮긴다.
 * Vercel 의 SDK 타입을 부르지 않으려고 쓰는 모양만 다시 적었다(`"allow-all"` 이나 `{ allow: [...] }`).
 *
 * ⚠ **실행기가 꼭 닿아야 하는 호스트(`required`)는 Limited 에서도 늘 연다.** 서버의 대리 창구(모델 · 앱 서버)와 드라이브 바이트의 서명한 주소가 그 자리다.
 *    빠지면 차례가 모델을 부르지 못하거나 드라이브를 받지 못한다. 어댑터가 정해 넘긴다.
 * ⚠ 패키지 관리자 허용은 `PACKAGE_MANAGER_HOSTS` 를 더한다. MCP 서버 허용은 차례 명세에 실린 MCP 서버의 호스트를 더한다(`mcpHosts`). 앱 서버는 대리 창구
 *    뒤라서 서버 호스트 하나로 닿고, 머리 없는 정의의 공개 서버만 제 호스트로 간다.
 * ⚠ 같은 호스트는 한 번만 싣고 소문자로 맞춘다. 순서는 적은 호스트 → 꼭 닿을 호스트 → 패키지 관리자 → MCP 서버다.
 */
export type SandboxNetworkPolicy = "allow-all" | { readonly allow: ReadonlyArray<string> };

/**
 * 패키지 관리자가 닿는 호스트. 환경의 `allow_package_managers` 가 켜면 연다. Managed Agents 가 문서로 정한 목록이 없어 apt(샌드박스 이미지는
 * Amazon Linux 의 dnf) · npm · pip · cargo · gem · go 의 공개 저장소를 적었다.
 */
export const PACKAGE_MANAGER_HOSTS: ReadonlyArray<string> = [
    "*.amazonlinux.com",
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
    /** 차례 명세에 실린 MCP 서버의 호스트. `allow_mcp_servers` 가 켜야 연다 */
    readonly mcpHosts?: ReadonlyArray<string>;
}

export const sandboxNetworkPolicy = ({ networking, required, mcpHosts = [] }: SandboxNetworkInput): SandboxNetworkPolicy =>
{
    if (networking.type === "unrestricted")
    {
        return "allow-all";
    }

    const hosts = [
        ...(networking.allowed_hosts ?? []),
        ...required,
        ...(networking.allow_package_managers === true ? PACKAGE_MANAGER_HOSTS : []),
        ...(networking.allow_mcp_servers === true ? mcpHosts : []),
    ].map((host) => host.toLowerCase());

    return { allow: [...new Set(hosts)] };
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
