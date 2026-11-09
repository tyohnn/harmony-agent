import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { answerBrowserCommand, createBrowserLink, issueBrowserCommand, listBrowserLinks, nextBrowserCommand, revokeBrowserLink, tokenHash, type Clock } from "./browser-links";
import type { KernelConfig } from "./config";
import { tempRoot, type TempRoot } from "./testing/root";
import { startSession } from "./turns";

/**
 * 사람의 브라우저를 잇는 열쇠와 확장에 나르는 명령(2026-11-09). 시계는 넣어 받아 진짜로 기다리지 않는다.
 */
let temp: TempRoot;
let me: KernelConfig;

const ME = "00000000-0000-4000-8000-000000000101";
const OTHER = "00000000-0000-4000-8000-000000000102";

/** 잠들면 그만큼 시계가 가는 시험 시계. 잠들 때 `onSleep` 을 부른다 */
const testClock = (start: number, onSleep: () => Promise<void> = async () => undefined): Clock & { at: number } =>
{
    const clock = {
        at: start,
        now: () => clock.at,
        sleep: async (ms: number) =>
        {
            clock.at += ms;
            await onSleep();
        },
    };

    return clock;
};

const START = Date.parse("2026-11-09T09:00:00.000Z");

beforeAll(() =>
{
    temp = tempRoot("kernel-browser-links-", [{ prompt: "할 일", result: "했어요." }]);
    me = temp.config;
});

afterAll(() => temp.cleanup());

const linked = async (userId: string): Promise<{ readonly token: string; readonly id: string }> =>
{
    const created = await createBrowserLink(userId, "회사 노트북", me.store, testClock(START));

    if (created.kind !== "created")
    {
        throw new Error(created.reason);
    }

    return { token: created.token, id: created.link.id };
};

describe("사람의 브라우저를 잇는 열쇠", () =>
{
    it("잇기 열쇠의 원문은 만든 답에만 있고 장부에는 해시만 남는다", async () =>
    {
        const { token, id } = await linked(ME);
        const stored = await me.store.browserLinkByHash(tokenHash(token));

        expect(token).toMatch(/^osb_[A-Za-z0-9_-]{43}$/u);
        expect(stored?.id).toBe(id);
        expect(JSON.stringify(stored)).not.toContain(token);
        expect(JSON.stringify(await listBrowserLinks(ME, me.store))).not.toContain(stored?.tokenHash);
        expect((await createBrowserLink(ME, "   ", me.store)).kind).toBe("invalid");
        expect((await createBrowserLink(ME, "가".repeat(61), me.store)).kind).toBe("invalid");
    });

    it("거둔 열쇠로 온 확장의 요청은 다음 요청부터 401 이다", async () =>
    {
        const { token, id } = await linked(ME);

        expect(await nextBrowserCommand(token, 0, me.store, testClock(START))).toBeUndefined();
        expect(await revokeBrowserLink(OTHER, id, me.store)).toBe("missing");
        expect(await revokeBrowserLink(ME, id, me.store)).toBe("revoked");
        expect(await nextBrowserCommand(token, 0, me.store, testClock(START))).toBe("unauthorized");
        expect(await answerBrowserCommand(token, "아무 명령", { ok: true }, me.store)).toBe("unauthorized");
        expect(await nextBrowserCommand("osb_없는열쇠", 0, me.store)).toBe("unauthorized");
        expect(await nextBrowserCommand("다른꼴", 0, me.store)).toBe("unauthorized");
    });

    it("도구가 낸 명령은 그 사람의 확장만 꺼낸다 — 다른 사람의 열쇠로는 기다리는 명령이 비어 보인다", async () =>
    {
        const mine = await linked(ME);
        const theirs = await linked(OTHER);
        const sessionId = (await startSession({ text: "할 일" }, me)).id;
        const link = await me.store.browserLinkByHash(tokenHash(mine.token));

        if (link === undefined)
        {
            throw new Error("열쇠가 없다");
        }

        let handed: unknown;
        const extension = testClock(START, async () =>
        {
            // 도구가 기다리는 동안 확장이 꺼내 답한다. 남의 열쇠로는 비어 보인다
            if (handed === undefined)
            {
                expect(await nextBrowserCommand(theirs.token, 0, me.store, testClock(START))).toBeUndefined();

                const next = await nextBrowserCommand(mine.token, 0, me.store, testClock(START));

                handed = next;

                if (typeof next === "object")
                {
                    expect(await answerBrowserCommand(theirs.token, next.id, { ok: true }, me.store)).toBe("ignored");
                    expect(await answerBrowserCommand(mine.token, next.id, { ok: true, title: "받은편지함" }, me.store)).toBe("accepted");
                }
            }
        });

        const issued = await issueBrowserCommand({ tenantId: me.tenantId, sessionId, link, kind: "open", input: { url: "https://mail.example.com/" } }, me.store, { clock: extension });

        expect(handed).toMatchObject({ kind: "open", input: { url: "https://mail.example.com/" } });
        expect(JSON.stringify(handed)).not.toContain(me.tenantId);
        expect(issued).toEqual({ kind: "done", result: { ok: true, title: "받은편지함" } });
    });

    it("확장의 답은 그 명령을 꺼낸 열쇠로 그 명령의 번호에만 받고, 두 번째 답은 버린다", async () =>
    {
        const mine = await linked(ME);
        const sessionId = (await startSession({ text: "할 일" }, me)).id;
        const link = await me.store.browserLinkByHash(tokenHash(mine.token));

        if (link === undefined)
        {
            throw new Error("열쇠가 없다");
        }

        const answers: Array<string> = [];
        const extension = testClock(START, async () =>
        {
            const next = await nextBrowserCommand(mine.token, 0, me.store, testClock(START));

            if (typeof next === "object")
            {
                answers.push(await answerBrowserCommand(mine.token, next.id, { n: 1 }, me.store));
                answers.push(await answerBrowserCommand(mine.token, next.id, { n: 2 }, me.store));
            }
        });

        expect(await issueBrowserCommand({ tenantId: me.tenantId, sessionId, link, kind: "snapshot", input: {} }, me.store, { clock: extension })).toEqual({ kind: "done", result: { n: 1 } });
        expect(answers).toEqual(["accepted", "ignored"]);
    });

    it("확장이 30초 안에 답하지 않으면 도구는 해요체로 실패를 알리고 그 명령을 끝난 것으로 적는다", async () =>
    {
        const mine = await linked(ME);
        const sessionId = (await startSession({ text: "할 일" }, me)).id;
        const link = await me.store.browserLinkByHash(tokenHash(mine.token));

        if (link === undefined)
        {
            throw new Error("열쇠가 없다");
        }

        const clock = testClock(START);

        expect(await issueBrowserCommand({ tenantId: me.tenantId, sessionId, link, kind: "open", input: {} }, me.store, { clock })).toEqual({ kind: "timeout" });
        expect(clock.at - START).toBeGreaterThanOrEqual(30_000);
        expect(await nextBrowserCommand(mine.token, 0, me.store, testClock(START))).toBeUndefined();
    });

    it("다른 조직의 이름으로는 그 세션에 명령을 낼 수 없다", async () =>
    {
        const mine = await linked(ME);
        const sessionId = (await startSession({ text: "할 일" }, me)).id;
        const link = await me.store.browserLinkByHash(tokenHash(mine.token));

        if (link === undefined)
        {
            throw new Error("열쇠가 없다");
        }

        expect(await issueBrowserCommand({ tenantId: "00000000-0000-4000-8000-00000000ffff", sessionId, link, kind: "open", input: {} }, me.store, { clock: testClock(START) })).toEqual({ kind: "missing" });
    });
});
