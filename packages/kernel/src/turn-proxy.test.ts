import { randomUUID } from "node:crypto";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { ensureTenant, localConfig } from "./config";
import type { FetchLike } from "./egress";
import { signedToken } from "./grants";
import { sessionInLedger } from "./testing/fixtures";

import { answerProxy, directModelEnv, modelUpstream, openProxy, PROXY_TOKEN_ENV, proxyForTurn, proxyTurnOf, type OpenedProxy } from "./turn-proxy";

/**
 * 대리 창구(실행 구조 C-5). 실행기에는 짧은 키만 가고, 비밀은 서버가 붙여 위로 보낸다. 위 서버는 가짜 `fetch` 로 갈음하고 모델은 호출하지 않는다.
 * 턴은 DB 에 봉인한 글로 적는다(2026-11-07). 창구는 DB 에서 턴을 읽어 풀므로, 연 프로세스가 아니어도 답한다.
 */
// ⚠ 서버 밖으로 나가는 길(`egress.ts`)은 DNS 를 풀므로 갈음한다. 어떤 옵션으로 호출했는지는 가짜 `fetch` 의 호출에 남는다
vi.mock("./egress", () => ({ guardedFetch: ((url, init) => globalThis.fetch(url, init)) satisfies FetchLike }));

const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" });
const desk = { env: config };
const sessions = { s1: "", s2: "" };
const sdkEnv = { ANTHROPIC_API_KEY: "sk-real-key" };
const appServer = { type: "http" as const, url: "http://app.example/mcp", headers: { "x-os-playground-token": "app-key", Authorization: "Bearer vault-token" }, alwaysLoad: true };
const open = (sessionId = sessions.s1): Promise<OpenedProxy> => openProxy({ sessionId, sdkEnv, servers: { 노트: appServer, docs: { type: "http", url: "http://docs.example/mcp" } } }, config);
const tokenOf = (opened: OpenedProxy): string => opened.env[PROXY_TOKEN_ENV] ?? "";
const bearer = (opened: OpenedProxy): Record<string, string> => ({ authorization: `Bearer ${tokenOf(opened)}` });
const ask = (sessionId: string, path: ReadonlyArray<string>, request: Request): Promise<Response> => answerProxy(sessionId, path, request, desk);

beforeAll(async () =>
{
    await ensureTenant(config);
    sessions.s1 = await sessionInLedger(config);
    sessions.s2 = await sessionInLedger(config);
});

const upstream = (): { readonly calls: Array<{ readonly url: string; readonly init: RequestInit }> } =>
{
    const calls: Array<{ readonly url: string; readonly init: RequestInit }> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) =>
    {
        calls.push({ url: String(input), init: init ?? {} });

        return new Response("data: 안녕\n\n", { status: 200, headers: { "content-type": "text/event-stream", "content-encoding": "gzip" } });
    });

    return { calls };
};

const sent = (call: { readonly init: RequestInit } | undefined): Headers => new Headers(call?.init.headers);

afterEach(() =>
{
    vi.restoreAllMocks();
});

describe("대리 열고 닫기", () =>
{
    it("실행기의 환경에는 짧은 키와 창구의 주소만 가고 모델의 진짜 키는 가지 않는다", async () =>
    {
        const opened = await open();

        expect(opened.env.ANTHROPIC_API_KEY).toBe("");
        expect(opened.env.ANTHROPIC_AUTH_TOKEN).toBe(tokenOf(opened));
        expect(opened.env.ANTHROPIC_BASE_URL).toMatch(new RegExp(`/api/sessions/${sessions.s1}/proxy/model$`));
        expect(JSON.stringify(opened.env)).not.toContain("sk-real-key");
        await opened.release();
    });

    it("머리가 있던 앱 서버만 창구 뒤로 옮기고, 머리에는 키 자리만 적는다. 머리가 없던 서버는 그대로다", async () =>
    {
        const opened = await open();

        expect(Object.keys(opened.servers)).toEqual(["노트"]);
        expect(opened.servers.노트?.url).toMatch(new RegExp(`/api/sessions/${sessions.s1}/proxy/apps/%EB%85%B8%ED%8A%B8$`));
        expect(opened.servers.노트?.headers).toEqual({ authorization: `Bearer \${${PROXY_TOKEN_ENV}}` });
        expect(opened.servers.노트?.alwaysLoad).toBe(true);
        expect(JSON.stringify(opened.servers)).not.toContain("app-key");
        expect(JSON.stringify(opened.servers)).not.toContain("vault-token");
        await opened.release();
    });

    it("모델의 키가 하나도 없으면 모델의 길은 싣지 않는다", async () =>
    {
        const opened = await openProxy({ sessionId: sessions.s1, sdkEnv: {}, servers: {} }, config);

        expect(opened.env.ANTHROPIC_BASE_URL).toBeUndefined();
        expect(opened.env[PROXY_TOKEN_ENV]).toBeDefined();
        await opened.release();
    });

    it("게이트웨이 길의 키는 Authorization 으로, Console 키는 x-api-key 로 붙는다", () =>
    {
        expect(modelUpstream({ ANTHROPIC_BASE_URL: "https://gw.example/claude-code/", ANTHROPIC_AUTH_TOKEN: "gw", ANTHROPIC_API_KEY: "" })).toEqual({ url: "https://gw.example/claude-code", headers: { authorization: "Bearer gw" } });
        expect(modelUpstream(sdkEnv)).toEqual({ url: "https://api.anthropic.com", headers: { "x-api-key": "sk-real-key" } });
        expect(modelUpstream({})).toBeUndefined();
        expect(directModelEnv({ ...sdkEnv, DATABASE_URL: "x" })).toEqual(sdkEnv);
    });
});

describe("키 확인", () =>
{
    it("그 세션의 실행되는 턴의 키만 듣는다. 다른 세션 · 끝난 턴 · 서명이 틀린 키는 듣지 않는다", async () =>
    {
        const opened = await open();

        expect((await proxyTurnOf(sessions.s1, `Bearer ${tokenOf(opened)}`, desk))?.sessionId).toBe(sessions.s1);
        expect(await proxyTurnOf(sessions.s2, `Bearer ${tokenOf(opened)}`, desk)).toBeUndefined();
        expect(await proxyTurnOf(sessions.s1, `Bearer ${tokenOf(opened)}x`, desk)).toBeUndefined();
        expect(await proxyTurnOf(sessions.s1, null, desk)).toBeUndefined();
        expect(await proxyTurnOf(sessions.s1, `Bearer ${tokenOf(opened)}`, { ...desk, now: new Date(Date.now() + 7 * 60 * 60 * 1000) })).toBeUndefined();
        await opened.release();
        expect(await proxyTurnOf(sessions.s1, `Bearer ${tokenOf(opened)}`, desk)).toBeUndefined();
    });
});

describe("DB 의 턴", () =>
{
    it("DB 에는 위 서버의 비밀이 봉인한 글로만 남는다", async () =>
    {
        const opened = await open();
        const turnId = (await proxyTurnOf(sessions.s1, `Bearer ${tokenOf(opened)}`, desk))?.turnId ?? "";
        const record = await config.store.getProxyTurn(config.tenantId, sessions.s1, turnId, new Date());

        expect(record?.sealed).toMatch(/^v1\./);
        expect(record?.sealed).not.toContain("sk-real-key");
        expect(record?.sealed).not.toContain("app-key");
        expect(record?.sealed).not.toContain("vault-token");
        await opened.release();
    });

    it("봉인한 글을 다른 턴의 줄로 옮겨 적어도 그 턴의 키로는 풀리지 않는다", async () =>
    {
        const opened = await open();
        const turnId = (await proxyTurnOf(sessions.s1, `Bearer ${tokenOf(opened)}`, desk))?.turnId ?? "";
        const record = await config.store.getProxyTurn(config.tenantId, sessions.s1, turnId, new Date());
        const moved = randomUUID();
        const expiresAt = Date.now() + 60 * 60 * 1000;

        await config.store.openProxyTurn(config.tenantId, { turnId: moved, sessionId: sessions.s1, sealed: record?.sealed ?? "", expiresAt: new Date(expiresAt).toISOString() });

        const forged = signedToken({ k: "proxy", s: sessions.s1, t: config.tenantId, u: moved, e: expiresAt });

        expect(await proxyTurnOf(sessions.s1, `Bearer ${forged}`, desk)).toBeUndefined();
        await config.store.closeProxyTurn(config.tenantId, moved);
        await opened.release();
    });

    it("그 조직의 세션이 아니거나 금고의 키가 없으면 턴을 열지 않고 던진다", async () =>
    {
        await expect(openProxy({ sessionId: randomUUID(), sdkEnv, servers: {} }, config)).rejects.toThrow("DB 에 적지 못했어요");
        await expect(openProxy({ sessionId: sessions.s1, sdkEnv, servers: {} }, config, new Date(), { NODE_ENV: "production" })).rejects.toThrow("금고의 키가 없어");
    });

    it("턴의 대리를 열지 못하면 앞서 연 것을 먼저 치우고 던진다", async () =>
    {
        const cleanup = vi.fn(async () => undefined);

        await expect(proxyForTurn({ sessionId: randomUUID(), sdkEnv, servers: {} }, config, cleanup)).rejects.toThrow("DB 에 적지 못했어요");
        expect(cleanup).toHaveBeenCalledTimes(1);
    });
});

describe("모델 호출", () =>
{
    it("실행기의 키를 떼고 서버의 진짜 키를 붙여 위로 보내고, 답을 스트림 그대로 돌려준다", async () =>
    {
        const { calls } = upstream();
        const opened = await open();
        const response = await ask(sessions.s1, ["model", "v1", "messages"], new Request("http://x/api/sessions/s1/proxy/model/v1/messages?beta=true", { method: "POST", headers: { ...bearer(opened), "x-api-key": "runner-value", "anthropic-version": "2023-06-01", "content-type": "application/json", cookie: "a=b" }, body: "{\"model\":\"m\"}" }));

        expect(calls[0]?.url).toBe("https://api.anthropic.com/v1/messages?beta=true");
        expect(sent(calls[0]).get("x-api-key")).toBe("sk-real-key");
        expect(sent(calls[0]).get("authorization")).toBeNull();
        expect(sent(calls[0]).get("cookie")).toBeNull();
        expect(sent(calls[0]).get("anthropic-version")).toBe("2023-06-01");
        expect(response.status).toBe(200);
        expect(response.headers.get("content-encoding")).toBeNull();
        expect(await response.text()).toBe("data: 안녕\n\n");
        await opened.release();
    });

    it("키가 없거나 끝났으면 위로 아무것도 보내지 않고 401 이다", async () =>
    {
        const { calls } = upstream();
        const opened = await open();

        expect((await ask(sessions.s1, ["model", "v1", "messages"], new Request("http://x", { method: "POST" }))).status).toBe(401);
        await opened.release();
        expect((await ask(sessions.s1, ["model", "v1", "messages"], new Request("http://x", { method: "POST", headers: bearer(opened) }))).status).toBe(401);
        expect(calls).toHaveLength(0);
    });

    it("허용한 끝점 밖의 길과 메서드는 위로 보내지 않는다", async () =>
    {
        const { calls } = upstream();
        const opened = await open();
        const status = async (method: string, path: Array<string>): Promise<number> => (await ask(sessions.s1, path, new Request("http://x", { method, headers: bearer(opened), ...(method === "GET" ? {} : { body: "{}" }) }))).status;

        expect(await status("POST", ["model", "v1", "files"])).toBe(404);
        expect(await status("POST", ["model", "v1", "messages", "batches"])).toBe(404);
        expect(await status("GET", ["model", "v1", "messages"])).toBe(404);
        expect(await status("DELETE", ["model", "v1", "messages"])).toBe(404);
        expect(calls).toHaveLength(0);
        expect(await status("POST", ["model", "v1", "messages", "count_tokens"])).toBe(200);
        expect(await status("GET", ["model", "v1", "models"])).toBe(200);
        await opened.release();
    });

    it("허용한 머리만 위로 보내고 넘겨주기는 따라가지 않는다", async () =>
    {
        const { calls } = upstream();
        const opened = await open();

        await ask(sessions.s1, ["model", "v1", "messages"], new Request("http://x", { method: "POST", headers: { ...bearer(opened), "proxy-authorization": "Basic x", "x-forwarded-for": "1.2.3.4", "x-vercel-id": "v", "x-real-ip": "1.2.3.4", origin: "http://x", "anthropic-beta": "b", "x-stainless-os": "linux" }, body: "{}" }));

        const headers = sent(calls[0]);

        for (const name of ["proxy-authorization", "x-forwarded-for", "x-vercel-id", "x-real-ip", "origin"])
        {
            expect(headers.get(name)).toBeNull();
        }

        expect(headers.get("anthropic-beta")).toBe("b");
        expect(headers.get("x-stainless-os")).toBe("linux");
        expect(calls[0]?.init.redirect).toBe("error");
        await opened.release();
    });

    it("위 서버의 다른 자리를 호출하는 길 조각은 거절한다", async () =>
    {
        const { calls } = upstream();
        const opened = await open();

        expect((await ask(sessions.s1, ["model", "..", "admin"], new Request("http://x", { method: "GET", headers: bearer(opened) }))).status).toBe(404);
        expect((await ask(sessions.s1, ["model"], new Request("http://x", { method: "GET", headers: bearer(opened) }))).status).toBe(404);
        expect(calls).toHaveLength(0);
        await opened.release();
    });

    it("위 모델이 서버의 키를 거절하면 답은 그대로 돌려주고, 클로드 코드의 「Not logged in」 대신 키가 거절됐다고 서버 기록에 남긴다(키의 값은 남기지 않는다)", async () =>
    {
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

        vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }, { status: 401 }));

        const opened = await open();
        const response = await ask(sessions.s1, ["model", "v1", "messages"], new Request("http://x", { method: "POST", headers: bearer(opened), body: "{}" }));
        const lines = logged.mock.calls.map((call) => call.map(String).join(" "));

        expect(response.status).toBe(401);
        expect(lines).toHaveLength(1);
        expect(lines[0]).toContain(`모델이 서버의 키를 거절했어요(401, api.anthropic.com, 세션 ${sessions.s1})`);
        expect(lines[0]).toContain("Not logged in");
        expect(lines[0]).toContain("CLAUDE_API_KEY");
        expect(lines[0]).not.toContain("sk-real-key");
        await opened.release();
    });

    it("위 서버에 닿지 못하면 502 로 답하고 비밀은 싣지 않는다", async () =>
    {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("sk-real-key 로 연결 실패"));

        const opened = await open();
        const response = await ask(sessions.s1, ["model", "v1", "messages"], new Request("http://x", { method: "POST", headers: bearer(opened), body: "{}" }));

        expect(response.status).toBe(502);
        expect(await response.text()).not.toContain("sk-real-key");
        await opened.release();
    });
});

describe("앱 서버 호출", () =>
{
    it("앱의 키와 금고의 토큰을 서버가 붙여 그 서버로 보낸다", async () =>
    {
        const { calls } = upstream();
        const opened = await open();

        await ask(sessions.s1, ["apps", "노트"], new Request("http://x", { method: "POST", headers: { ...bearer(opened), "content-type": "application/json", "mcp-session-id": "m1" }, body: "{}" }));

        expect(calls[0]?.url).toBe("http://app.example/mcp");
        expect(sent(calls[0]).get("x-os-playground-token")).toBe("app-key");
        expect(sent(calls[0]).get("authorization")).toBe("Bearer vault-token");
        expect(sent(calls[0]).get("mcp-session-id")).toBe("m1");
        await opened.release();
    });

    it("이 턴에 없는 앱이나 모델의 길이 없는 턴은 404 다", async () =>
    {
        const { calls } = upstream();
        const opened = await open();
        const bare = await openProxy({ sessionId: sessions.s2, sdkEnv: {}, servers: {} }, config);

        expect((await ask(sessions.s1, ["apps", "없는앱"], new Request("http://x", { method: "POST", headers: bearer(opened) }))).status).toBe(404);
        expect((await ask(sessions.s1, ["apps", "docs"], new Request("http://x", { method: "POST", headers: bearer(opened) }))).status).toBe(404);
        expect((await ask(sessions.s2, ["model", "v1", "messages"], new Request("http://x", { method: "POST", headers: bearer(bare) }))).status).toBe(404);
        expect(calls).toHaveLength(0);
        await opened.release();
        await bare.release();
    });
});
