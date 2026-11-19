import { randomUUID } from "node:crypto";

import type { HookInput } from "@anthropic-ai/claude-agent-sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { removeApp } from "./app-events";
import { installApp } from "./apps";
import type { KernelConfig } from "./config";
import { changeToolPermissions } from "./tool-permissions";
import type { FakeStep } from "./testing/fake-sdk";
import { ME, realTurnBench, type Ran } from "./testing/real-turn-bench";

/**
 * 사람이 없는 턴의 도구 권한(2026-11-18, 2026-11-19 에 넓혔다, 사람의 결정). 말한 사람이 없는 말로 시작한 턴은 배포된 에이전트 · 조직의
 * 「늘 묻기」를 묻지 않고 허용으로 싣고, 어느 겹의 끄기 · 막기든 그대로 막는다(`turn-real.ts`, 도메인의 `unattendedTurn`).
 *
 * 실물 턴의 몸통을 가짜 SDK 로 실행한다(`testing/real-turn-bench.ts`). 어느 길이 사람이 없는 턴이 되는지는 `unattended-turns.test.ts` 가 잰다.
 */
const bench = realTurnBench("kernel-unattended-tools-");
const { asking, quiet, run, hired, dmWith } = bench;

let me: KernelConfig;

beforeAll(async () =>
{
    await bench.setup();
    me = bench.me();
});

afterAll(() => bench.cleanup());

describe("사람이 없는 턴의 도구 권한", () =>
{
    const preToolUse = (tool: string): FakeStep => ({ kind: "hook", input: { hook_event_name: "PreToolUse", session_id: "s", transcript_path: "", cwd: "", tool_name: tool, tool_input: {}, tool_use_id: randomUUID() } as HookInput });
    const asked = (ran: Ran): ReadonlyArray<unknown> => ran.hooks.filter((hook) => JSON.stringify(hook.output).includes("\"permissionDecision\":\"ask\""));
    const TRIGGERED = { trigger: { id: "trigger-1" } } as const;

    it("프로젝트의 트리거가 실행한 턴은 배포된 에이전트가 늘 묻기로 정한 도구를 묻지 않고 허용하고, 끈 도구는 그대로 막는다", async () =>
    {
        const night = await hired("야간");

        await me.store.updateAgentInstance(me.tenantId, night, { toolPermissions: { builtin: { bash: "always_ask", web_fetch: "off" } } }, new Date().toISOString());

        const ran = await run(await dmWith(night), TRIGGERED, [preToolUse("Bash"), ...quiet()]);

        expect(ran.options?.allowedTools).toContain("Bash");
        expect(ran.options?.disallowedTools).toContain("WebFetch");
        expect(asked(ran)).toEqual([]);
    });

    it("사람이 없는 턴에서는 조직이 승인 필요로 정한 앱 도구도 묻지 않고 허용하고, 조직이 막은 앱 도구는 그대로 막는다", async () =>
    {
        const night = await hired("야간 노션");

        await installApp({ id: "notion", name: "노션", server: { url: "http://127.0.0.1:1/mcp" }, permissions: [] }, me);
        await changeToolPermissions("notion", [{ tool: "create_page", policy: "ask" }, { tool: "delete_page", policy: "block" }], me);
        await me.store.updateAgentInstance(me.tenantId, night, { toolPermissions: { apps: { notion: { default: "always_ask" } } } }, new Date().toISOString());

        const ran = await run(await dmWith(night), TRIGGERED, [preToolUse("mcp__notion__create_page"), ...quiet()]);

        expect(ran.options?.allowedTools).toContain("mcp__notion__create_page");
        expect(ran.options?.disallowedTools).toContain("mcp__notion__delete_page");
        expect(asked(ran)).toEqual([]);
        await removeApp("notion", me);
    });

    it("같은 배포된 에이전트 · 조직 정책이라도 사람이 보낸 말로 시작한 턴은 둘의 늘 묻기를 그대로 묻는다", async () =>
    {
        const day = await hired("주간");

        await installApp({ id: "notion", name: "노션", server: { url: "http://127.0.0.1:1/mcp" }, permissions: [] }, me);
        await changeToolPermissions("notion", [{ tool: "create_page", policy: "ask" }], me);
        await me.store.updateAgentInstance(me.tenantId, day, { toolPermissions: { builtin: { bash: "always_ask" } } }, new Date().toISOString());

        const ran = await run(await dmWith(day), { by: ME }, [preToolUse("Bash"), preToolUse("mcp__notion__create_page"), ...quiet()]);

        expect(ran.options?.allowedTools ?? []).not.toContain("Bash");
        expect(ran.options?.allowedTools ?? []).not.toContain("mcp__notion__create_page");
        expect(asked(ran)).toHaveLength(2);
        await removeApp("notion", me);
    });

    it("에이전트가 전한 말 · 스레드 끝 알림으로 시작한 턴도 사람이 없는 턴이라 배포된 에이전트 · 조직의 늘 묻기를 묻지 않는다", async () =>
    {
        const relayed = await hired("전달받는 노션");

        await installApp({ id: "notion", name: "노션", server: { url: "http://127.0.0.1:1/mcp" }, permissions: [] }, me);
        await changeToolPermissions("notion", [{ tool: "create_page", policy: "ask" }], me);
        await me.store.updateAgentInstance(me.tenantId, relayed, { toolPermissions: { builtin: { bash: "always_ask" } } }, new Date().toISOString());

        const session = await dmWith(relayed);
        const relay = { via: "coordinator.send", from: { instanceId: randomUUID(), name: "팀장" }, sessionId: randomUUID(), origin: randomUUID(), hops: 1 } as const;

        for (const starter of [{ relay }, { wake: true as const }])
        {
            const ran = await run(session, starter, [preToolUse("Bash"), preToolUse("mcp__notion__create_page"), ...quiet()]);

            expect(ran.options?.allowedTools).toEqual(expect.arrayContaining(["Bash", "mcp__notion__create_page"]));
            expect(asked(ran)).toEqual([]);
        }

        await removeApp("notion", me);
    });

    describe("코디네이터가 thread.open 으로 맡긴 스레드의 첫 턴(2026-11-19)", () =>
    {
        const delegated = (onBehalfOf?: typeof ME) => ({
            via: "thread.open" as const,
            from: { instanceId: randomUUID(), name: "하모니" },
            sessionId: randomUUID(),
            threadId: randomUUID(),
            origin: randomUUID(),
            hops: 1,
            ...(onBehalfOf === undefined ? {} : { onBehalfOf }),
        });

        it("사람이 시작한 코디네이터의 턴에서 맡긴 스레드는 배포된 에이전트 · 조직의 늘 묻기를 묻고, 맡긴 사람이 답한다", async () =>
        {
            const copy = await hired("맡은 카피");

            await installApp({ id: "notion", name: "노션", server: { url: "http://127.0.0.1:1/mcp" }, permissions: [] }, me);
            await changeToolPermissions("notion", [{ tool: "create_page", policy: "ask" }], me);
            await me.store.updateAgentInstance(me.tenantId, copy, { toolPermissions: { builtin: { bash: "always_ask" } } }, new Date().toISOString());

            const ran = await run(await dmWith(copy), { relay: delegated(ME) }, [preToolUse("Bash"), preToolUse("mcp__notion__create_page"), ...asking()], { decision: "allow", as: me });

            expect(ran.options?.allowedTools ?? []).not.toContain("Bash");
            expect(ran.options?.allowedTools ?? []).not.toContain("mcp__notion__create_page");
            expect(asked(ran)).toHaveLength(2);
            expect(ran.permissions).toEqual([expect.objectContaining({ behavior: "allow" })]);
            await removeApp("notion", me);
        });

        it("트리거로 시작한 코디네이터의 턴에서 맡긴 스레드는 맡긴 사람이 없어 늘 묻기를 묻지 않고 허용한다", async () =>
        {
            const copy = await hired("밤에 맡은 카피");

            await me.store.updateAgentInstance(me.tenantId, copy, { toolPermissions: { builtin: { bash: "always_ask" } } }, new Date().toISOString());

            const ran = await run(await dmWith(copy), { relay: delegated() }, [preToolUse("Bash"), ...quiet()]);

            expect(ran.options?.allowedTools).toContain("Bash");
            expect(asked(ran)).toEqual([]);
        });
    });
});
