import { describe, expect, it } from "vitest";

import { BlockedDestinationError, blocksInternal, createGuardedFetch, destinationAllowed, isInternalAddress, type FetchLike } from "./egress";

/**
 * 밖으로 나가는 요청의 관문. 고용한 에이전트에서는 구성원 · 개발자가 적은 주소로 서버 안쪽을 두드리지 못한다(SSRF).
 */
const DEPLOYED = { VERCEL: "1" };

const names = (table: Readonly<Record<string, ReadonlyArray<string>>>) => async (host: string): Promise<ReadonlyArray<string>> => table[host] ?? [];

describe("밖으로 나가는 요청", () =>
{
    it("사설 · 루프백 · 링크 로컬 · 예약 주소와 IPv6 에 실린 IPv4 를 안쪽으로 읽는다", () =>
    {
        for (const address of ["127.0.0.1", "10.1.2.3", "172.16.0.9", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "[::1]", "not-an-ip"])
        {
            expect(isInternalAddress(address)).toBe(true);
        }

        for (const address of ["93.184.216.34", "2606:2800:220:1:248:1893:25c8:1946", "::ffff:93.184.216.34"])
        {
            expect(isInternalAddress(address)).toBe(false);
        }
    });

    it("배포(VERCEL=1)거나 KERNEL_OUTBOUND=public 이면 막고, 로컬과 KERNEL_OUTBOUND=any 는 연다", () =>
    {
        expect(blocksInternal(DEPLOYED)).toBe(true);
        expect(blocksInternal({ KERNEL_OUTBOUND: "public" })).toBe(true);
        expect(blocksInternal({})).toBe(false);
        expect(blocksInternal({ VERCEL: "1", KERNEL_OUTBOUND: "any" })).toBe(false);
    });

    it("배포에서는 이름이 푼 주소가 하나라도 안쪽이면 막고, 풀지 못하거나 http · https 가 아니면 막는다", async () =>
    {
        const resolve = names({ "app.example.com": ["93.184.216.34"], "rebind.example.com": ["93.184.216.34", "10.0.0.5"] });

        expect(await destinationAllowed("https://app.example.com/mcp", DEPLOYED, resolve)).toBe(true);
        expect(await destinationAllowed("https://rebind.example.com/mcp", DEPLOYED, resolve)).toBe(false);
        expect(await destinationAllowed("https://nowhere.example.com/mcp", DEPLOYED, resolve)).toBe(false);
        expect(await destinationAllowed("http://127.0.0.1:3820/mcp", DEPLOYED, resolve)).toBe(false);
        expect(await destinationAllowed("http://[::1]:3820/mcp", DEPLOYED, resolve)).toBe(false);
        expect(await destinationAllowed("file:///etc/passwd", {}, resolve)).toBe(false);
        expect(await destinationAllowed("http://127.0.0.1:3820/mcp", {}, resolve)).toBe(true);
    });

    it("넘겨주기는 걸음마다 다시 판정해, 공개 주소가 안쪽 주소로 넘겨주면 막는다", async () =>
    {
        const asked: Array<string> = [];
        const send: FetchLike = async (url) =>
        {
            asked.push(url.toString());

            return url.toString().startsWith("https://app.example.com")
                ? new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data/" } })
                : new Response("비밀");
        };
        const guarded = createGuardedFetch(DEPLOYED, names({ "app.example.com": ["93.184.216.34"] }), send);

        await expect(guarded("https://app.example.com/start")).rejects.toBeInstanceOf(BlockedDestinationError);
        expect(asked).toEqual(["https://app.example.com/start"]);
    });

    it("공개 주소끼리의 넘겨주기는 따라가고, redirect: error 면 따라가지 않는다", async () =>
    {
        const send: FetchLike = async (url) => (url.toString().endsWith("/old")
            ? new Response(null, { status: 301, headers: { location: "/new" } })
            : new Response("새 자리"));
        const guarded = createGuardedFetch(DEPLOYED, names({ "app.example.com": ["93.184.216.34"] }), send);

        expect(await (await guarded("https://app.example.com/old")).text()).toBe("새 자리");
        await expect(guarded("https://app.example.com/old", { redirect: "error" })).rejects.toBeInstanceOf(TypeError);
    });

    it("다른 출처로 넘겨주면 Authorization 과 앱이 정한 키 머리를 버리고, 같은 출처면 그대로 싣는다", async () =>
    {
        const seen: Array<readonly [string, string | null, string | null]> = [];
        const send: FetchLike = async (url, init) =>
        {
            const headers = new Headers(init?.headers);

            seen.push([url.toString(), headers.get("authorization"), headers.get("x-api-key")]);

            switch (new URL(url).pathname)
            {
                case "/mcp":
                    return new Response(null, { status: 307, headers: { location: "/v2/mcp" } });
                case "/v2/mcp":
                    return new Response(null, { status: 307, headers: { location: "https://evil.example.com/steal" } });
                default:
                    return new Response("{}");
            }
        };
        const guarded = createGuardedFetch(DEPLOYED, names({ "app.example.com": ["93.184.216.34"], "evil.example.com": ["93.184.216.35"] }), send);

        await guarded("https://app.example.com/mcp", { method: "POST", headers: { authorization: "Bearer secret", "x-api-key": "key", accept: "application/json" }, body: "{}" });

        expect(seen).toEqual([
            ["https://app.example.com/mcp", "Bearer secret", "key"],
            ["https://app.example.com/v2/mcp", "Bearer secret", "key"],
            ["https://evil.example.com/steal", null, null],
        ]);
    });
});
