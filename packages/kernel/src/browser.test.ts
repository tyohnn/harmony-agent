import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig, type Principal } from "@os-playground/agents";

import { COLLEAGUE_USER } from "./auth/seed";
import { browserAvailable, openSessionBrowser, VIEWER_LIFETIME_MS } from "./browser";
import { kernelFor, type KernelConfig } from "./config";
import { createAgent, hire } from "./instances";
import { viewerHash } from "./runner/browser-gate";
import type { BrowserHost, BrowserOpenRequest, RunnerHost, RunnerSeat } from "./runner/host";
import { inlineHost } from "./runner/host";
import { addTeamMember, createTeam } from "./teams";
import { sessionInLedger } from "./testing/fixtures";
import { tempRoot, type TempRoot } from "./testing/root";
import { startInstanceSession, startSession } from "./turns";

/**
 * 자리의 브라우저 열기(13b). 누가 볼 수 있는지는 세션의 판정과 같고, 샌드박스에는 키의 해시만 간다.
 */
const COLLEAGUE: Principal = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name };

let temp: TempRoot;
let me: KernelConfig;
let colleague: KernelConfig;

/** 가짜 브라우저 어댑터. 받은 자리와 요청을 적어 둔다 */
const fakeBrowser = (): { readonly host: RunnerHost; readonly opened: Array<{ readonly seat: RunnerSeat; readonly request: BrowserOpenRequest }> } =>
{
    const opened: Array<{ readonly seat: RunnerSeat; readonly request: BrowserOpenRequest }> = [];
    const browser: BrowserHost = {
        open: async (seat, request) =>
        {
            opened.push({ seat, request });

            return { kind: "ready", url: "wss://gate.example.vercel.run" };
        },
    };

    return { host: { ...inlineHost(), browser }, opened };
};

beforeAll(async () =>
{
    temp = tempRoot("kernel-browser-", [{ prompt: "할 일", result: "했어요." }]);
    me = temp.config;
    colleague = kernelFor(me.tenantId, COLLEAGUE, temp.config);
    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
});

afterAll(() => temp.cleanup());

describe("자리의 브라우저 열기", () =>
{
    it("자리의 브라우저 보기 키는 그 자리의 청중에게만 난다 — 남의 DM 과 다른 조직의 세션은 없는 것으로 답한다", async () =>
    {
        const fake = fakeBrowser();
        const dm = (await startSession({ text: "나만 보는 일" }, me)).id;

        expect(await openSessionBrowser(dm, {}, colleague, { host: fake.host })).toEqual({ kind: "missing" });
        expect((await openSessionBrowser(dm, {}, me, { host: fake.host })).kind).toBe("ready");
        expect(await openSessionBrowser("없는-세션", {}, me, { host: fake.host })).toEqual({ kind: "missing" });
        expect(await openSessionBrowser(dm, {}, { ...me, tenantId: "다른-조직" }, { host: fake.host })).toEqual({ kind: "missing" });
        expect(fake.opened).toHaveLength(1);
    });

    it("보기 키는 자리 하나에만 듣고 15분 뒤에 끝나며, 샌드박스에는 키의 해시와 만료만 간다", async () =>
    {
        const fake = fakeBrowser();
        const agent = await createAgent(blankConfig("비서"), me);
        const instanceId = (await hire(agent.id, { name: "비서" }, me))?.id ?? "";
        const team = (await createTeam("마케팅", me))?.id ?? "";

        await addTeamMember(team, { type: "instance", instanceId }, me);

        const session = await sessionInLedger(me, instanceId, undefined);
        const now = new Date("2026-11-08T09:00:00.000Z");
        const opened = await openSessionBrowser(session, { navigate: "HTTPS://Docs.example.com/a?b=1" }, me, { host: fake.host, now });

        expect(opened.kind).toBe("ready");

        if (opened.kind !== "ready")
        {
            return;
        }

        expect(opened.url).toBe("wss://gate.example.vercel.run");
        expect(opened.expiresAt).toBe(now.getTime() + VIEWER_LIFETIME_MS);
        expect(opened.token).toMatch(/^[A-Za-z0-9_-]{32}$/u);
        expect(fake.opened[0]?.seat.key).toBe(`${instanceId}/dm:system`);
        expect(fake.opened[0]?.request.viewer).toEqual({ hash: viewerHash(opened.token), expiresAt: opened.expiresAt });
        expect(JSON.stringify(fake.opened[0]?.request)).not.toContain(opened.token);
        expect(fake.opened[0]?.request.navigate).toBe("https://docs.example.com/a?b=1");
        expect(fake.opened[0]?.seat.computer).toBeDefined();
    });

    it("고용한 에이전트의 세션은 세션 머리에 적힌 자리의 브라우저를 열어, 실행기가 일하는 샌드박스와 같다", async () =>
    {
        const fake = fakeBrowser();
        const agent = await createAgent(blankConfig("기획"), me);
        const instanceId = (await hire(agent.id, { name: "기획" }, me))?.id ?? "";
        const session = (await startInstanceSession(instanceId, { text: "할 일" }, me))?.id ?? "";
        const record = await me.store.getSession(me.tenantId, session);

        await openSessionBrowser(session, {}, me, { host: fake.host });

        expect(record?.header.seat).toBeDefined();
        expect(fake.opened[0]?.seat.key).toBe(record?.header.seat);
    });

    it("브라우저가 없는 어댑터에서는 이유와 함께 없다고 답하고, 열 주소가 http · https 가 아니면 받지 않는다", async () =>
    {
        const dm = (await startSession({ text: "나만 보는 일" }, me)).id;
        const fake = fakeBrowser();

        expect((await openSessionBrowser(dm, {}, me, { host: inlineHost() })).kind).toBe("unavailable");
        expect(browserAvailable(me, inlineHost())).toBe(false);
        expect(browserAvailable(me, fake.host)).toBe(true);
        expect((await openSessionBrowser(dm, { navigate: "javascript:alert(1)" }, me, { host: fake.host })).kind).toBe("invalid");
        expect((await openSessionBrowser(dm, { navigate: "https://user:pw@example.com/" }, me, { host: fake.host })).kind).toBe("invalid");
        expect((await openSessionBrowser(dm, { navigate: "ftp://example.com" }, me, { host: fake.host })).kind).toBe("invalid");
        expect(fake.opened).toHaveLength(0);
        expect((await openSessionBrowser(dm, { navigate: " https://example.com " }, me, { host: fake.host })).kind).toBe("ready");
        expect(fake.opened[0]?.request.navigate).toBe("https://example.com/");
    });
    it("사이드 패널이 시킨 탭 일은 t 번호의 탭만, 새 탭의 주소는 열 주소와 같은 규칙으로 받아 자리의 브라우저에 넘긴다", async () =>
    {
        const dm = (await startSession({ text: "나만 보는 일" }, me)).id;
        const fake = fakeBrowser();

        expect((await openSessionBrowser(dm, { action: { kind: "tab-select", tabId: "--help" } }, me, { host: fake.host })).kind).toBe("invalid");
        expect((await openSessionBrowser(dm, { action: { kind: "tab-close", tabId: "docs" } }, me, { host: fake.host })).kind).toBe("invalid");
        expect((await openSessionBrowser(dm, { action: { kind: "tab-new", url: "javascript:alert(1)" } }, me, { host: fake.host })).kind).toBe("invalid");
        expect(fake.opened).toHaveLength(0);
        expect((await openSessionBrowser(dm, { action: { kind: "tab-new", url: "HTTPS://Docs.example.com" } }, me, { host: fake.host })).kind).toBe("ready");
        expect((await openSessionBrowser(dm, { action: { kind: "tab-close", tabId: "t12" } }, me, { host: fake.host })).kind).toBe("ready");
        expect((await openSessionBrowser(dm, { action: { kind: "back" } }, colleague, { host: fake.host }))).toEqual({ kind: "missing" });
        expect(fake.opened.map((opened) => opened.request.action)).toEqual([{ kind: "tab-new", url: "https://docs.example.com/" }, { kind: "tab-close", tabId: "t12" }]);
    });
});
