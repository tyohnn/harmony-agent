import { beforeEach, describe, expect, it } from "vitest";

import { memoryStore } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { appMemoryWrite } from "./app-api";
import { auditWidgetTool, installWithConsent, setAppGrant } from "./app-consent";
import { COLLEAGUE_USER } from "./auth/seed";
import { ensureTenant, kernelFor, LOCAL_USER, localConfig, type KernelConfig } from "./config";
import { developerRecords } from "./developer";
import { grantToken } from "./grants";
import { hireInLedger, sessionInLedger } from "./testing/fixtures";

/**
 * 개발자 대시보드의 기록(9단계). 앱 개발자는 쌓인 대화를 앱이 가진 권한의 범위 안에서, 사람과 에이전트를 가명으로 본다.
 */
let config: KernelConfig;
const NOW = new Date("2026-11-05T09:00:00.000Z");
const ENV = { KERNEL_PSEUDONYM_SECRET: "시험용 비밀" };
const PERMISSIONS = ["conversation.read", "memory.write"];

const manifest = (id: string) => ({ id, name: id, server: { url: "http://127.0.0.1:1/mcp" }, permissions: PERMISSIONS });

beforeEach(async () =>
{
    config = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }), store: memoryStore() };
    await ensureTenant(config);
    await installWithConsent(manifest("sample-todo"), PERMISSIONS, config, NOW);
    await installWithConsent(manifest("other-app"), PERMISSIONS, config, NOW);
});

/**
 * 창의 사람(조직의 소유자)에게 이름을 붙인다. 커널의 함수가 호출할 때마다 로컬 테넌트의 사람을 「나」로 다시 세우므로 세션을 다 연 뒤에 호출한다.
 */
const nameOwner = async (): Promise<void> =>
{
    await config.store.ensureMember(config.tenantId, { userId: LOCAL_USER.id, role: "owner", name: "주환" });
};

/** 턴 하나를 세션에 적는다. 도구 호출은 `[번호, 앱, 도구, 실패했는지]` 다 */
const turn = async (sessionId: string, said: string, calls: ReadonlyArray<readonly [string, string, string, boolean]>, at = 0): Promise<void> =>
{
    const events: ReadonlyArray<SessionEvent> = [
        { kind: "user.said", text: said },
        ...calls.flatMap(([id, app, tool, failed]): ReadonlyArray<SessionEvent> => [
            { kind: "tool.called", toolUseId: id, name: `mcp__${app}__${tool}`, input: { title: "주환의 우유" } },
            { kind: "tool.returned", toolUseId: id, output: failed ? "실패했어요" : "카드 정리 비서가 만들었어요", isError: failed },
        ]),
        { kind: "assistant.text", messageId: `m-${at}`, index: 0, text: "주환 님, 끝냈어요." },
    ];

    for (const [index, event] of events.entries())
    {
        await config.store.appendEvent(sessionId, { kind: "event", at: at + index, event }, NOW.toISOString());
    }
};

describe("개발자 기록", () =>
{
    it("그 앱의 도구가 호출된 세션만 싣고, 사람과 에이전트의 이름은 칸과 글 속에서 가명이며, 같은 이름은 늘 같은 가명이다", async () =>
    {
        const deploymentId = await hireInLedger(config, "카드 정리 비서");
        const used = await sessionInLedger(config, deploymentId);
        const other = await sessionInLedger(config, deploymentId);

        await turn(used, "주환이 부탁한 카드를 만들어 줘", [["t1", "sample-todo", "add_card", false]]);
        await turn(other, "다른 앱만 써 줘", [["t2", "other-app", "add_card", false]]);
        await nameOwner();

        const records = await developerRecords("sample-todo", {}, config, ENV);
        const again = await developerRecords("sample-todo", {}, config, ENV);
        const text = JSON.stringify(records);

        expect(records).toMatchObject({ app_id: "sample-todo", scope: "turns", pseudonymized: true });
        expect(records?.sessions.map((session) => session.session_id)).toEqual([used]);
        expect(records?.sessions[0]?.person).toMatch(/^사람-[0-9a-f]{6}$/);
        expect(records?.sessions[0]?.agent).toMatch(/^에이전트-[0-9a-f]{6}$/);
        expect(records?.sessions[0]?.messages.map((message) => message.role)).toEqual(["user", "tool", "assistant"]);
        expect(text).not.toContain("주환");
        expect(text).not.toContain("카드 정리 비서");
        expect(again?.sessions[0]?.person).toBe(records?.sessions[0]?.person);
    });

    it("앱마다 가명이 달라 두 앱의 기록에서 같은 사람을 이어 볼 수 없다", async () =>
    {
        const sessionId = await sessionInLedger(config, await hireInLedger(config, "카드 정리 비서"));

        await turn(sessionId, "둘 다 써 줘", [["t1", "sample-todo", "add_card", false], ["t2", "other-app", "add_card", false]]);
        await nameOwner();

        const mine = await developerRecords("sample-todo", {}, config, ENV);
        const theirs = await developerRecords("other-app", {}, config, ENV);

        expect(mine?.sessions[0]?.person).not.toBe(theirs?.sessions[0]?.person);
        expect(mine?.sessions[0]?.agent).not.toBe(theirs?.sessions[0]?.agent);
    });

    it("사람이 호출하면 그 사람이 볼 수 있는 세션만 싣는다. 남의 DM 의 대화는 가명이어도 싣지 않는다(12b)", async () =>
    {
        const sessionId = await sessionInLedger(config, await hireInLedger(config, "카드 정리 비서"), LOCAL_USER.id);

        await turn(sessionId, "주환이 부탁한 카드를 만들어 줘", [["t1", "sample-todo", "add_card", false]]);
        await nameOwner();
        await config.store.ensureMember(config.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });

        const colleague = kernelFor(config.tenantId, { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name }, config);

        // ⚠ 앱은 사람마다 추가한다(2026-11-18). 동료가 추가하지 않은 앱은 기록도 없다
        expect(await developerRecords("sample-todo", {}, colleague, ENV)).toBeUndefined();
        await installWithConsent(manifest("sample-todo"), PERMISSIONS, colleague, NOW);
        expect((await developerRecords("sample-todo", {}, config, ENV))?.sessions).toHaveLength(1);
        expect((await developerRecords("sample-todo", {}, colleague, ENV))?.sessions).toEqual([]);
        expect((await developerRecords("sample-todo", {}, colleague, ENV))?.usage.tools).toEqual([]);
    });

    it("기록의 범위는 지금의 동의다. conversation.read 를 거두면 그 앱의 도구 호출과 답만 싣는다", async () =>
    {
        const sessionId = await sessionInLedger(config, await hireInLedger(config, "카드 정리 비서"));

        await turn(sessionId, "주환이 부탁한 카드를 만들어 줘", [["t1", "sample-todo", "add_card", false]]);
        await setAppGrant("sample-todo", ["memory.write"], config, NOW);

        const records = await developerRecords("sample-todo", {}, config, ENV);

        expect(records).toMatchObject({ scope: "own_calls" });
        expect(records?.sessions[0]?.messages.map((message) => message.role)).toEqual(["tool"]);
    });

    it("사용량은 모델과 화면이 호출한 도구마다 호출한 수 · 실패 · 다시 부름을 세고, 서버 API 마다 거절과 실패를 센다", async () =>
    {
        const deploymentId = await hireInLedger(config, "카드 정리 비서");
        const sessionId = await sessionInLedger(config, deploymentId);

        await turn(sessionId, "카드를 만들어 줘", [["t1", "sample-todo", "add_card", true], ["t2", "sample-todo", "add_card", false]]);
        await auditWidgetTool("sample-todo", sessionId, "complete_card", { ok: true, value: {} }, config, new Date("2026-11-05T09:10:00.000Z"));
        await appMemoryWrite({ appId: "sample-todo", sessionId, token: grantToken("sample-todo", sessionId, config.tenantId, NOW) }, { path: "a.md", content: "글" }, config, NOW);
        await setAppGrant("sample-todo", ["conversation.read"], config, NOW);
        await appMemoryWrite({ appId: "sample-todo", sessionId, token: grantToken("sample-todo", sessionId, config.tenantId, NOW) }, { path: "a.md", content: "글" }, config, NOW);

        const records = await developerRecords("sample-todo", {}, config, ENV);

        expect(records?.usage.tools).toEqual([
            { tool: "add_card", calls: 2, failures: 1, retries: 1, by_model: 2, by_widget: 0 },
            { tool: "complete_card", calls: 1, failures: 0, retries: 0, by_model: 0, by_widget: 1 },
        ]);
        expect(records?.usage.api).toEqual([{ api: "memory.write", calls: 2, denied: 2, failed: 0 }]);
    });

    it("가명을 끈 기록은 이름을 그대로 두고, 설치하지 않은 앱의 기록은 없다", async () =>
    {
        const sessionId = await sessionInLedger(config, await hireInLedger(config, "카드 정리 비서"));

        await turn(sessionId, "주환이 부탁한 카드를 만들어 줘", [["t1", "sample-todo", "add_card", false]]);
        await nameOwner();

        expect((await developerRecords("sample-todo", { pseudonymize: false }, config, ENV))?.sessions[0]).toMatchObject({ person: "주환", agent: "카드 정리 비서", pseudonymized: false });
        expect(await developerRecords("nobody", {}, config, ENV)).toBeUndefined();
    });
});
