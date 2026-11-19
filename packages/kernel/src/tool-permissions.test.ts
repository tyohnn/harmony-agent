import { beforeEach, describe, expect, it } from "vitest";

import { memoryStore } from "@os-playground/agents";
import type { ToolPolicy } from "@os-playground/apps";

import { toolFilterOf } from "./app-tool-filter";
import { appTurn, autoAllowedTools, askedTools, hiddenTools } from "./app-turn";
import { removeApp } from "./app-events";
import { installApp } from "./apps";
import { ensureTenant, kernelFor, localConfig, type KernelConfig } from "./config";
import { hookAnswer } from "./real-answers";
import type { RealTurn } from "./real";
import type { RunContext } from "./run";
import { changeToolPermissions, toolPermissionsOf, toolPermissionsOfTenant } from "./tool-permissions";

/**
 * 커넥터의 도구 권한(2026-11-08). 조직의 소유자가 앱의 도구마다 정책을 정하고, 세션은 그 한계 안에서만 도구를 호출한다.
 *
 * ⚠ 정하지 않은 도구는 지금 동작 그대로다: 읽기는 묻지 않고, 쓰기는 에이전트 정의와 세션의 권한 방식을 따른다.
 */
let owner: KernelConfig;
let member: KernelConfig;
const NOW = new Date("2026-11-08T09:00:00.000Z");
const APP = "notion";

const tools = [
    { name: "search", annotations: { readOnlyHint: true } },
    { name: "create_page", annotations: { readOnlyHint: false } },
    { name: "delete_page", annotations: { destructiveHint: true } },
    { name: "list_users", annotations: { readOnlyHint: true } },
];

beforeEach(async () =>
{
    owner = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }), store: memoryStore() };
    await ensureTenant(owner);
    member = kernelFor(owner.tenantId, { kind: "person", userId: crypto.randomUUID(), role: "member", name: "서연" }, owner);
    await owner.store.ensureMember(owner.tenantId, { userId: member.principal.kind === "person" ? member.principal.userId : "", role: "member", name: "서연" });
    await installApp({ id: APP, name: "노션", server: { url: "http://127.0.0.1:1/mcp" }, permissions: [] }, owner, NOW);
});

describe("도구 권한: 고치기", () =>
{
    it("소유자는 도구마다 정책을 적고 읽는다", async () =>
    {
        const changed = await changeToolPermissions(APP, [{ tool: "delete_page", policy: "block" }, { tool: "create_page", policy: "ask" }], owner, NOW);

        expect(changed).toEqual({ ok: true, policies: { create_page: "ask", delete_page: "block" } });
        expect(await toolPermissionsOf(APP, owner)).toEqual({ create_page: "ask", delete_page: "block" });
    });

    it("정책 없이 바꾸면 정하지 않은 도구로 돌아간다", async () =>
    {
        await changeToolPermissions(APP, [{ tool: "delete_page", policy: "block" }], owner, NOW);

        expect(await changeToolPermissions(APP, [{ tool: "delete_page" }], owner, NOW)).toEqual({ ok: true, policies: {} });
    });

    it("소유자가 아니면 고치지 못하고, 읽기는 구성원도 한다", async () =>
    {
        await changeToolPermissions(APP, [{ tool: "search", policy: "ask" }], owner, NOW);

        expect(await changeToolPermissions(APP, [{ tool: "search", policy: "allow" }], member, NOW)).toEqual({ ok: false, reason: "forbidden" });
        expect(await toolPermissionsOf(APP, member)).toEqual({ search: "ask" });
    });

    it("설치하지 않은 앱이면 고치지 못한다", async () =>
    {
        expect(await changeToolPermissions("gone", [{ tool: "search", policy: "ask" }], owner, NOW)).toEqual({ ok: false, reason: "missing" });
    });

    it("도구 이름이 비었거나 200자를 넘거나 요청이 500줄을 넘으면 받지 않는다", async () =>
    {
        expect(await changeToolPermissions(APP, [{ tool: "", policy: "ask" }], owner, NOW)).toEqual({ ok: false, reason: "invalid" });
        expect(await changeToolPermissions(APP, [{ tool: "x".repeat(201), policy: "ask" }], owner, NOW)).toEqual({ ok: false, reason: "invalid" });
        expect(await changeToolPermissions(APP, Array.from({ length: 501 }, (_, index) => ({ tool: `t${index}`, policy: "ask" as const })), owner, NOW)).toEqual({ ok: false, reason: "invalid" });
    });

    it("조직의 모든 앱의 정책을 앱마다 묶어 읽는다", async () =>
    {
        await changeToolPermissions(APP, [{ tool: "search", policy: "ask" }], owner, NOW);

        expect(await toolPermissionsOfTenant(owner)).toEqual({ [APP]: { search: "ask" } });
    });

    it("구성원이 앱을 삭제하고 다시 설치해도 소유자가 막은 도구는 막혀 있다", async () =>
    {
        await changeToolPermissions(APP, [{ tool: "delete_page", policy: "block" }, { tool: "search", policy: "ask" }], owner, NOW);

        // ⚠ 앱은 사람마다 추가한다(2026-11-18). 구성원도 제 목록에 추가한 앱을 뺀다
        await installApp({ id: APP, name: "노션", server: { url: "http://127.0.0.1:1/mcp" }, permissions: [] }, member, NOW);
        expect(await removeApp(APP, member)).toBe(true);
        expect(await toolPermissionsOf(APP, owner)).toEqual({ delete_page: "block", search: "ask" });

        await installApp({ id: APP, name: "노션", server: { url: "http://127.0.0.1:1/mcp" }, permissions: [] }, member, NOW);

        expect((await toolFilterOf({ id: APP }, member))?.("delete_page")).toBe(false);
    });

    it("정책을 삭제하는 길은 소유자가 정하지 않음으로 되돌리는 것뿐이다", async () =>
    {
        await changeToolPermissions(APP, [{ tool: "delete_page", policy: "block" }], owner, NOW);
        await removeApp(APP, owner);
        await installApp({ id: APP, name: "노션", server: { url: "http://127.0.0.1:1/mcp" }, permissions: [] }, owner, NOW);

        expect(await changeToolPermissions(APP, [{ tool: "delete_page" }], owner, NOW)).toEqual({ ok: true, policies: {} });
        expect(await toolPermissionsOf(APP, owner)).toEqual({});
    });

    it("다른 조직의 소유자는 이 조직의 앱 정책을 읽지 못한다", async () =>
    {
        await changeToolPermissions(APP, [{ tool: "search", policy: "block" }], owner, NOW);

        const other = kernelFor(crypto.randomUUID(), { kind: "person", userId: crypto.randomUUID(), role: "owner", name: "민준" }, owner);

        expect(await toolPermissionsOf(APP, other)).toEqual({});
    });
});

describe("도구 권한: 세션에 싣기", () =>
{
    it("정한 것이 없으면 지금처럼 읽기 도구만 묻지 않는다", () =>
    {
        expect(autoAllowedTools(APP, tools)).toEqual(["mcp__notion__search", "mcp__notion__list_users"]);
        expect(askedTools(APP, tools)).toEqual([]);
    });

    it("쓰기를 허용하면 묻지 않고, 읽기를 승인 필요로 하면 묻는다", () =>
    {
        const policies: Record<string, ToolPolicy> = { create_page: "allow", search: "ask" };

        expect(autoAllowedTools(APP, tools, { connected: true }, policies)).toEqual(["mcp__notion__create_page", "mcp__notion__list_users"]);
        expect(askedTools(APP, tools, { connected: true }, policies)).toEqual(["mcp__notion__search"]);
    });

    it("정하지 않은 쓰기를 승인 필요로 정하면 세션의 권한 방식과 상관없이 묻는다", () =>
    {
        expect(askedTools(APP, tools, { connected: true }, { delete_page: "ask" })).toEqual(["mcp__notion__delete_page"]);
    });

    it("화면만 호출하는 도구는 정책이 허용이어도 모델이 호출할 수 없다", () =>
    {
        const hidden = [{ name: "panel", annotations: { readOnlyHint: true }, meta: { ui: { visibility: ["app"] } } }];

        expect(autoAllowedTools(APP, hidden, { connected: true }, { panel: "allow" })).toEqual([]);
        expect(hiddenTools(APP, hidden)).toEqual(["mcp__notion__panel"]);
    });

    it("막은 도구는 도구 목록과 화면의 도구 호출하기가 쓰는 걸러내기에서 빠진다", async () =>
    {
        expect(await toolFilterOf({ id: APP }, owner)).toBeUndefined();

        await changeToolPermissions(APP, [{ tool: "delete_page", policy: "block" }, { tool: "search", policy: "ask" }], owner, NOW);

        const shown = await toolFilterOf({ id: APP }, owner);

        expect(shown?.("delete_page")).toBe(false);
        expect(shown?.("search")).toBe(true);
        expect(shown?.("create_page")).toBe(true);
    });
});

describe("도구 권한: 막기와 승인 필요는 실패 시 열리지 않는다", () =>
{
    it("도구 목록 읽기가 실패해도 조직이 막은 도구는 disallowedTools 에 있다", async () =>
    {
        await changeToolPermissions(APP, [{ tool: "delete_page", policy: "block" }, { tool: "search", policy: "ask" }], owner, NOW);

        const context: RunContext = { prompt: "p", cwd: "/", emit: () => undefined, ask: async () => "deny" as const, askQuestion: async () => undefined, signal: new AbortController().signal };
        const turn = await appTurn([{ id: APP, name: "노션", server: { url: "http://127.0.0.1:1/mcp" }, permissions: [] }], "s1", context, owner);

        expect(turn.disallowedTools).toContain("mcp__notion__delete_page");
        expect(turn.disallowedTools).not.toContain("mcp__notion__search");
    });

    it("도구 목록 읽기가 실패해도 조직이 승인 필요로 정한 도구는 alwaysAsk 에 있어, 나중에 SDK 가 그 도구를 찾아도 정의의 늘 허용으로 묻지 않고 지나가지 못한다", async () =>
    {
        await changeToolPermissions(APP, [{ tool: "create_page", policy: "ask" }, { tool: "search", policy: "allow" }], owner, NOW);

        const context: RunContext = { prompt: "p", cwd: "/", emit: () => undefined, ask: async () => "deny" as const, askQuestion: async () => undefined, signal: new AbortController().signal };
        const turn = await appTurn([{ id: APP, name: "노션", server: { url: "http://127.0.0.1:1/mcp" }, permissions: [] }], "s1", context, owner);

        expect(turn.alwaysAsk).toEqual(["mcp__notion__create_page"]);
        expect(turn.allowedTools).toEqual([]);

        const answer = await hookAnswer(context, { attachments: [], excerpts: [], onInterrupt: () => undefined, apps: { servers: turn.servers, allowedTools: turn.allowedTools, alwaysAsk: turn.alwaysAsk, context: [] }, definition: { appendSystemPrompt: "", autoMemory: false, allowedTools: ["mcp__notion__"], disallowedTools: [], alwaysAsk: [], mcpServers: {}, hooks: {} } }, "PreToolUse", { tool_use_id: "t1", tool_name: "mcp__notion__create_page", tool_input: {} });

        expect(answer.output).toMatchObject({ hookSpecificOutput: { permissionDecision: "ask", permissionDecisionReason: "조직의 도구 권한이 승인 필요예요." } });
    });
});

describe("도구 권한: 훅", () =>
{
    const context = { prompt: "", cwd: "/", emit: () => undefined, ask: async () => "allow", askQuestion: async () => undefined, signal: new AbortController().signal } satisfies RunContext;
    const turnWith = (apps: Partial<NonNullable<RealTurn["apps"]>>, alwaysAsk: ReadonlyArray<string> = []): RealTurn => ({
        attachments: [],
        excerpts: [],
        onInterrupt: () => undefined,
        apps: { servers: {}, allowedTools: [], context: [], ...apps },
        definition: { appendSystemPrompt: "", autoMemory: false, allowedTools: [], disallowedTools: [], alwaysAsk, mcpServers: {}, hooks: {} },
    });
    const use = (name: string) => ({ tool_use_id: "t1", tool_name: name, tool_input: {} });

    it("조직이 승인 필요로 정한 앱 도구는 정의가 묻지 않아도 훅이 묻기로 돌려보낸다", async () =>
    {
        const answer = await hookAnswer(context, turnWith({ alwaysAsk: ["mcp__notion__create_page"] }), "PreToolUse", use("mcp__notion__create_page"));

        expect(answer.output).toMatchObject({ hookSpecificOutput: { permissionDecision: "ask", permissionDecisionReason: "조직의 도구 권한이 승인 필요예요." } });
    });

    it("조직이 정하지 않은 도구는 정의가 정한 대로 가고, 정의가 늘 묻기면 묻는다", async () =>
    {
        expect((await hookAnswer(context, turnWith({ alwaysAsk: ["mcp__notion__create_page"] }), "PreToolUse", use("mcp__notion__search"))).output).toEqual({});
        expect((await hookAnswer(context, turnWith({}, ["mcp__notion__"]), "PreToolUse", use("mcp__notion__search"))).output).toMatchObject({ hookSpecificOutput: { permissionDecision: "ask" } });
    });
});
