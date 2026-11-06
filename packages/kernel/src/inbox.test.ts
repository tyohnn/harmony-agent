import { beforeEach, describe, expect, it } from "vitest";

import { memoryStore } from "@os-playground/ledger";

import { ensureTenant, localConfig, type KernelConfig } from "./config";
import { listInbox, postToInbox, readNotification } from "./inbox";
import { hireInLedger, sessionInLedger } from "./testing/fixtures";

/**
 * 조직의 받은편지함(9단계). 앱의 `notify` 와 시스템 도구(10c)의 `inbox.report` 가 같은 함수로 올린다.
 */
let config: KernelConfig;
const NOW = new Date("2026-11-05T09:00:00.000Z");

beforeEach(async () =>
{
    config = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }), store: memoryStore() };
    await ensureTenant(config);
});

describe("받은편지함", () =>
{
    it("에이전트의 세션도 같은 함수로 보고를 올리고, 보낸 이에는 그 세션과 배포가 남는다", async () =>
    {
        const instanceId = await hireInLedger(config, "팀장");
        const sessionId = await sessionInLedger(config, instanceId);
        const posted = await postToInbox({ title: "  브리프를 다 썼어요  ", body: "프로젝트 공간의 brief.md 를 봐 주세요." }, { type: "session_actor", sessionId, instanceId }, config, NOW);

        expect(posted).toMatchObject({ ok: true, notification: { title: "브리프를 다 썼어요", source: { type: "session_actor", sessionId, instanceId }, createdAt: NOW.toISOString() } });
        expect(await listInbox(config)).toHaveLength(1);
    });

    it("제목이 비었거나 80자를 넘으면 올리지 않고 까닭을 돌려준다", async () =>
    {
        const source = { type: "app_actor", appId: "sample-todo", appName: "할 일 카드" } as const;

        expect(await postToInbox({ title: "가".repeat(81) }, source, config, NOW)).toEqual({ ok: false, reason: "알림의 제목을 80자 안으로 적어 주세요." });
        expect(await listInbox(config)).toEqual([]);
    });

    it("읽음으로 적은 알림은 읽지 않은 목록에서 빠지고, 없는 알림은 읽음으로 적지 못한다", async () =>
    {
        const source = { type: "app_actor", appId: "sample-todo", appName: "할 일 카드" } as const;
        const first = await postToInbox({ title: "하나" }, source, config, NOW);
        const second = await postToInbox({ title: "둘" }, source, config, new Date("2026-11-05T09:01:00.000Z"));

        await readNotification(first.ok ? first.notification.id : "", config, NOW);

        expect((await listInbox(config)).map((notification) => notification.title)).toEqual(["둘", "하나"]);
        expect((await listInbox(config, { unread: true })).map((notification) => notification.title)).toEqual(["둘"]);
        expect(await readNotification(crypto.randomUUID(), config, NOW)).toBeUndefined();
        expect(second.ok).toBe(true);
    });
});
