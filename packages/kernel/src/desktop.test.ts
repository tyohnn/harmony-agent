import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Principal } from "@os-playground/agents";

import { COLLEAGUE_USER } from "./auth/seed";
import { kernelFor, type KernelConfig } from "./config";
import { desktopAvailable, openSessionDesktop } from "./desktop";
import { viewerHash } from "./runner/browser-gate";
import type { DesktopHost, DesktopViewer, RunnerHost, RunnerSeat } from "./runner/host";
import { inlineHost } from "./runner/host";
import { hireInLedger, projectMadeBy, sessionInLedger } from "./testing/fixtures";
import { tempRoot, type TempRoot } from "./testing/root";
import { startSession } from "./turns";

/**
 * 자리의 데스크톱 화면 열기(2026-11-23). 보는 사람은 세션의 판정 그대로이고, 누르는 사람은 세션을 다루는 사람이며, 샌드박스에는 키의 해시만 간다.
 */
const COLLEAGUE: Principal = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name };

let temp: TempRoot;
let me: KernelConfig;
let colleague: KernelConfig;

const fakeDesktop = (): { readonly host: RunnerHost; readonly opened: Array<{ readonly seat: RunnerSeat; readonly viewer: DesktopViewer; readonly now: number }> } =>
{
    const opened: Array<{ readonly seat: RunnerSeat; readonly viewer: DesktopViewer; readonly now: number }> = [];
    const desktop: DesktopHost = {
        open: async (seat, request) =>
        {
            opened.push({ seat, ...request });

            return { kind: "ready", url: "wss://gate.example.vercel.run" };
        },
    };

    return { host: { ...inlineHost(), desktop }, opened };
};

beforeAll(async () =>
{
    temp = tempRoot("kernel-desktop-", [{ prompt: "할 일", result: "했어요." }]);
    me = temp.config;
    colleague = kernelFor(me.tenantId, COLLEAGUE, temp.config);
    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
});

afterAll(() => temp.cleanup());

describe("자리의 데스크톱 화면 열기", () =>
{
    it("세션을 볼 수 있는 사람에게만 그 자리의 데스크톱 주소와 보기 키(15분)를 내고, 샌드박스에는 키의 해시와 만료만 간다", async () =>
    {
        const fake = fakeDesktop();
        const session = (await startSession({ text: "나만 보는 일" }, me)).id;
        const now = new Date("2026-11-23T09:00:00.000Z");
        const opened = await openSessionDesktop(session, me, { host: fake.host, now });

        expect(opened.kind).toBe("ready");

        if (opened.kind !== "ready")
        {
            return;
        }

        expect(opened.expiresAt).toBe(now.getTime() + 15 * 60 * 1000);
        expect(fake.opened).toHaveLength(1);
        expect(fake.opened[0]?.viewer).toEqual({ hash: viewerHash(opened.token), expiresAt: opened.expiresAt, control: true });
        expect(JSON.stringify(fake.opened)).not.toContain(opened.token);
    });

    it("볼 수 없는 세션은 없는 것으로 답한다", async () =>
    {
        const fake = fakeDesktop();
        const mine = (await startSession({ text: "나만 보는 일" }, me)).id;

        expect(await openSessionDesktop(mine, colleague, { host: fake.host })).toEqual({ kind: "missing" });
        expect(await openSessionDesktop("없는-세션", me, { host: fake.host })).toEqual({ kind: "missing" });
        expect(await openSessionDesktop(mine, { ...me, tenantId: "다른-조직" }, { host: fake.host })).toEqual({ kind: "missing" });
        expect(fake.opened).toHaveLength(0);
    });

    it("그 세션의 실행 주체(프로젝트를 만든 사람)의 키만 누를 수 있고, 다른 조직원의 키는 보기만 한다 — 다른 사람이 만든 프로젝트의 세션", async () =>
    {
        const fake = fakeDesktop();
        const coordinator = await hireInLedger(me, "코디네이터");
        const maker = me.principal.kind === "person" ? me.principal.userId : "";

        // 사람 없이 연 그 프로젝트의 코디네이터의 세션은 그 프로젝트의 것이다(만든 사람이 다룬다)
        await projectMadeBy(maker, { name: "가을 캠페인", coordinator }, me);

        const session = await sessionInLedger(me, coordinator);
        const mine = await openSessionDesktop(session, me, { host: fake.host });
        const theirs = await openSessionDesktop(session, colleague, { host: fake.host });

        expect(mine).toMatchObject({ kind: "ready", control: true });
        expect(theirs).toMatchObject({ kind: "ready", control: false });
        expect(fake.opened.map((each) => each.viewer.control)).toEqual([true, false]);
    });

    it("실행 주체가 없는 세션(사람도 프로젝트도 없는 고용한 에이전트의 세션)은 아무도 누르지 못한다 — 화면의 터미널로 남의 자리의 셸을 얻지 않게", async () =>
    {
        const fake = fakeDesktop();
        const agent = await hireInLedger(me, "비서");
        const session = await sessionInLedger(me, agent);

        expect(await openSessionDesktop(session, me, { host: fake.host })).toMatchObject({ kind: "ready", control: false });
    });

    it("데스크톱이 없는 어댑터(로컬)에서는 unavailable 이다", async () =>
    {
        const session = (await startSession({ text: "나만 보는 일" }, me)).id;

        expect((await openSessionDesktop(session, me, { host: inlineHost() })).kind).toBe("unavailable");
        expect(desktopAvailable(me, inlineHost())).toBe(false);
        expect(desktopAvailable(me, fakeDesktop().host)).toBe(true);
    });
});
