import { beforeEach, describe, expect, it } from "vitest";

import { memoryStore } from "@os-playground/agents";
import type { AppPermission } from "@os-playground/apps";
import type { SessionEvent } from "@os-playground/session";

import { appConsent, auditWidgetTool, grantedPermissions, grantedPermissionsOf, installWithConsent, setAppGrant } from "./app-consent";
import { appEventChoices, removeApp } from "./app-events";
import { getApp, installApp } from "./apps";
import { COLLEAGUE_USER } from "./auth/seed";
import { ensureTenant, kernelFor, LOCAL_USER, localConfig, type KernelConfig } from "./config";
import { appMessages, grantToken } from "./grants";
import { hireInLedger, sessionInLedger } from "./testing/fixtures";

/**
 * 설치할 때의 동의(9단계). 앱이 가진 권한은 매니페스트가 청한 것 가운데 사람이 켠 것이고, 호출할 때마다 DB 의 동의로 다시 셈한다.
 */
let config: KernelConfig;
const NOW = new Date("2026-11-05T09:00:00.000Z");

const manifest = (permissions: ReadonlyArray<AppPermission>, id = "sample-todo") => ({ id, name: "할 일 카드", server: { url: "http://127.0.0.1:1/mcp" }, permissions });

beforeEach(async () =>
{
    config = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }), store: memoryStore() };
    await ensureTenant(config);
});

/** 그 앱의 도구 하나가 호출된 턴 하나를 세션에 적는다 */
const usedIn = async (sessionId: string, appId = "sample-todo"): Promise<void> =>
{
    const events: ReadonlyArray<SessionEvent> = [
        { kind: "user.said", text: "「우유 사기」 카드를 만들어 줘" },
        { kind: "tool.called", toolUseId: "t1", name: `mcp__${appId}__add_card`, input: { title: "우유 사기" } },
        { kind: "tool.returned", toolUseId: "t1", output: "만들었어요", isError: false },
        { kind: "assistant.text", messageId: "m1", index: 0, text: "카드를 만들었어요." },
    ];

    for (const [at, event] of events.entries())
    {
        await config.store.appendEvent(sessionId, { kind: "event", at, event }, NOW.toISOString());
    }
};

describe("설치할 때의 동의", () =>
{
    it("동의 화면에서 켠 권한만 갖고 설치하며, 청하지 않은 권한은 켜도 버린다", async () =>
    {
        const installed = await installWithConsent(manifest(["memory.read", "memory.write", "notify"]), ["memory.read", "notify", "schedule"], config, NOW);

        expect(installed).toMatchObject({ ok: true, grant: { appId: "sample-todo", permissions: ["memory.read", "notify"], grantedAt: NOW.toISOString() } });
        expect(await grantedPermissions(manifest(["memory.read", "memory.write", "notify"]), config)).toEqual(["memory.read", "notify"]);
        expect((await getApp("sample-todo", config))?.permissions).toEqual(["memory.read", "memory.write", "notify"]);
    });

    it("매니페스트만 보낸 설치(7 · 8단계의 API)는 동의를 적지 않아 그때 허용하던 conversation.read · agent.wake 만 갖는다", async () =>
    {
        await installApp(manifest(["conversation.read", "memory.read", "notify", "agent.wake"]), config);

        expect(await appConsent("sample-todo", config)).toMatchObject({ granted: ["conversation.read", "agent.wake"], recorded: false });
    });

    it("앱 목록의 권한은 동의를 한 번만 읽어 앱마다 셈하고, 동의를 적지 않은 앱은 그때 허용하던 권한만 갖는다", async () =>
    {
        await installWithConsent(manifest(["memory.read", "notify"]), ["notify"], config, NOW);
        await installApp(manifest(["conversation.read", "memory.read"], "legacy"), config);
        let reads = 0;
        const listAppGrants = async (tenantId: string, userId: string): ReturnType<KernelConfig["store"]["listAppGrants"]> =>
        {
            reads += 1;

            return config.store.listAppGrants(tenantId, userId);
        };
        const counted: KernelConfig = { ...config, store: { ...config.store, listAppGrants } };

        const granted = await grantedPermissionsOf([manifest(["memory.read", "notify"]), manifest(["conversation.read", "memory.read"], "legacy")], counted);

        expect(granted).toEqual({ "sample-todo": ["notify"], legacy: ["conversation.read"] });
        expect(reads).toBe(1);
    });

    it("앱 동의는 (조직, 사람, 앱)마다 하나이고 다른 사람의 동의로 내 턴의 앱에 권한을 주지 않는다", async () =>
    {
        const colleague = kernelFor(config.tenantId, { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name }, config);
        const app = manifest(["memory.read", "notify"]);

        await config.store.ensureMember(config.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });

        // 동료는 허용하고 추가하고, 나는 같은 앱을 동의 없이 추가했다
        await installWithConsent(app, ["memory.read", "notify"], colleague, NOW);
        await installApp(app, config);

        expect(await grantedPermissions(app, colleague)).toEqual(["memory.read", "notify"]);
        expect(await grantedPermissions(app, config)).toEqual([]);
        expect((await appConsent("sample-todo", config))?.recorded).toBe(false);

        // 내가 실행 주체인 부름(내 세션의 턴 · 앱의 부름)은 내 동의만 본다. 동료의 동의를 고치거나 거둬도 내 것은 그대로다
        expect(await grantedPermissions(app, { ...colleague, runner: { kind: "person", userId: LOCAL_USER.id } })).toEqual([]);
        expect(await setAppGrant("sample-todo", ["notify"], config, NOW)).toMatchObject({ userId: LOCAL_USER.id, permissions: ["notify"] });
        expect(await removeApp("sample-todo", colleague)).toBe(true);
        expect(await grantedPermissions(app, config)).toEqual(["notify"]);
        expect(await grantedPermissions(app, colleague)).toEqual([]);
    });

    it("동의를 고치면 처음 동의한 때는 남고, 동의 화면은 지금 가진 권한만 켜며, 설치하지 않은 앱의 동의는 고치지 못한다", async () =>
    {
        await installWithConsent(manifest(["memory.read", "notify"]), ["memory.read", "notify"], config, NOW);

        expect(await setAppGrant("sample-todo", ["notify"], config, new Date("2026-11-05T10:00:00.000Z"))).toMatchObject({ permissions: ["notify"], grantedAt: NOW.toISOString(), updatedAt: "2026-11-05T10:00:00.000Z" });
        expect((await appConsent("sample-todo", config))?.items.map((item) => [item.permission, item.granted])).toEqual([["memory.read", false], ["notify", true]]);
        expect(await setAppGrant("nobody", ["notify"], config, NOW)).toBeUndefined();
    });

    it("앱을 삭제하면 그 앱의 동의도 삭제해, 같은 번호로 다시 설치하면 처음부터 동의받는다", async () =>
    {
        await installWithConsent(manifest(["memory.write"]), ["memory.write"], config, NOW);

        expect(await removeApp("sample-todo", config)).toBe(true);
        expect(await config.store.getAppGrant(config.tenantId, LOCAL_USER.id, "sample-todo")).toBeUndefined();

        await installApp(manifest(["memory.write"]), config);

        expect(await grantedPermissions(manifest(["memory.write"]), config)).toEqual([]);
    });
});

describe("이미 있던 권한도 동의를 따른다", () =>
{
    it("읽기 API 의 범위는 지금의 동의가 정한다. conversation.read 를 거두면 그 자리에서 앱의 도구 호출만 돌려준다", async () =>
    {
        await installWithConsent(manifest(["conversation.read"]), ["conversation.read"], config, NOW);

        const sessionId = await sessionInLedger(config);
        const token = grantToken("sample-todo", sessionId, config.tenantId, NOW);

        await usedIn(sessionId);

        expect(await appMessages("sample-todo", sessionId, token, config, NOW)).toMatchObject({ ok: true, conversation: { scope: "turns" } });
        await setAppGrant("sample-todo", [], config, NOW);
        expect(await appMessages("sample-todo", sessionId, token, config, NOW)).toMatchObject({ ok: true, conversation: { scope: "own_calls", messages: [{ role: "tool", tool: "add_card" }] } });
    });

    it("읽기 API 로 읽을 때마다 앱이 한 일(conversation.read)로 남고, 틀린 키도 거절로 남는다", async () =>
    {
        await installWithConsent(manifest(["conversation.read"]), ["conversation.read"], config, NOW);

        const sessionId = await sessionInLedger(config);

        await appMessages("sample-todo", sessionId, grantToken("sample-todo", sessionId, config.tenantId, NOW), config, NOW);
        await appMessages("sample-todo", sessionId, "틀린 키", config, NOW);

        expect((await config.store.listAppCalls(config.tenantId, { api: "conversation.read" })).map((call) => [call.status, call.sessionId, call.detail?.scope])).toEqual([[401, undefined, undefined], [200, sessionId, "turns"]]);
    });

    it("agent.wake 를 거두면 그 앱은 배포를 실행하는 이벤트를 선택할 수 없다", async () =>
    {
        await installWithConsent(manifest(["agent.wake"]), [], config, NOW);

        const deploymentId = await hireInLedger(config, "카드 정리");

        expect(await appEventChoices(deploymentId, config)).toMatchObject([{ appId: "sample-todo", events: [], unavailable: "permission" }]);
    });

    it("화면이 호출한 도구는 앱이 한 일(widget.tool)로 남고, 도구가 오류로 답했으면 그것도 남으며, DB 에 없는 세션 번호는 적지 않는다", async () =>
    {
        await installApp(manifest([]), config);

        const sessionId = await sessionInLedger(config);

        await auditWidgetTool("sample-todo", sessionId, "complete_card", { ok: true, value: { content: [], isError: true } }, config, NOW);
        await auditWidgetTool("sample-todo", "남의 세션", "list_cards", { ok: false, reason: "forbidden" }, config, NOW);
        await auditWidgetTool("nobody", sessionId, "list_cards", { ok: false, reason: "missing-app" }, config, NOW);

        expect((await config.store.listAppCalls(config.tenantId)).map((call) => [call.appId, call.status, call.sessionId, call.detail])).toEqual([
            ["sample-todo", 403, undefined, { tool: "list_cards" }],
            ["sample-todo", 200, sessionId, { tool: "complete_card", outcome: "error" }],
        ]);
    });
});
