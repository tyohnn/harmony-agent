import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig, withMcpChoice, withMcpServer, withoutAgentToolset, withSkill, withToolChoice } from "@os-playground/agents";
import { encodeLine, type RecordingEntry, type SessionEvent } from "@os-playground/session";

import { LOCAL_USER, localConfig, type KernelConfig } from "./config";
import { createAgent, definitionOptions, hire, instanceMemory, memoryDirOf, mustAsk, scopeDirOf, updateAgent } from "./instances";
import { answer, flushSession, forgetSessions, runDeployment, startInstanceSession, subscribe } from "./sessions";

/**
 * 정의와 인스턴스(5단계). 녹취 재생으로 차례를 돌리고, 차례 동안 홈의 메모리 폴더에 적는 것으로 에이전트의 기록을 흉내 낸다.
 *
 * ⚠ 5단계의 완료 조건 「같은 정의로 둘을 고용하면 기억이 따로 쌓인다」는 셋째 테스트가 잰다. 실물 모델이 스스로 적는지는
 *    실물 녹취로 다시 잰다(`docs/findings.md`).
 */
let root = "";
let config: KernelConfig;
const previous = { workspaces: process.env.KERNEL_WORKSPACES, homes: process.env.KERNEL_HOMES };

const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };
const entry = (event: SessionEvent): RecordingEntry => ({ kind: "event", at: 0, event });

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-instances-"));
    process.env.KERNEL_WORKSPACES = join(root, "workspaces");
    process.env.KERNEL_HOMES = join(root, "homes");
    writeFileSync(join(root, "turbo.json"), "{}");
    mkdirSync(join(root, "examples", "sample-project"), { recursive: true });
    writeFileSync(join(root, "examples", "sample-project", "README.md"), "# 본보기\n");
    mkdirSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk"), { recursive: true });
    writeFileSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk", "package.json"), JSON.stringify({ version: "0.0.0" }));
    mkdirSync(join(root, "recordings"));

    const places = { cwd: "/recorded/cwd", root: "/recorded/root" };
    const lines = [
        encodeLine({ kind: "header", version: 1, prompt: "기억해 줘", model: "m", recordedAt: "2026-11-04T00:00:00.000Z", sdkVersion: "0.0.0" }, places),
        ...[
            entry({ kind: "user.said", text: "기억해 줘" }),
            entry({ kind: "tool.called", toolUseId: "t1", name: "Write", input: { file_path: "/recorded/cwd/.memory/x/user.md" } }),
            entry({ kind: "permission.asked", requestId: "p1", toolUseId: "t1", toolName: "Write", input: {} }),
            entry({ kind: "permission.answered", requestId: "p1", decision: "allow" }),
            entry({ kind: "tool.returned", toolUseId: "t1", output: "ok", isError: false }),
            entry({ kind: "session.finished", subtype: "success", isError: false, costUsd: 0.01, durationMs: 10, turns: 2, usage }),
        ].map((line) => encodeLine(line, places)),
    ];

    writeFileSync(join(root, "recordings", "20261104-000000.jsonl"), `${lines.join("\n")}\n`);
    config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }, root);
});

afterAll(() =>
{
    forgetSessions();
    rmSync(root, { recursive: true, force: true });

    for (const [name, value] of [["KERNEL_WORKSPACES", previous.workspaces], ["KERNEL_HOMES", previous.homes]] as const)
    {
        if (value === undefined)
        {
            delete process.env[name];
        }
        else
        {
            process.env[name] = value;
        }
    }
});

const until = async (events: Array<SessionEvent>, match: (event: SessionEvent) => boolean): Promise<void> =>
{
    for (let tries = 0; tries < 200; tries += 1)
    {
        if (events.some(match))
        {
            return;
        }

        await new Promise((resolve) => setTimeout(resolve, 10));
    }

    throw new Error(`기다린 사건이 오지 않았다. 받은 것: ${events.map((event) => event.kind).join(", ")}`);
};

const run = async (instanceId: string, during: (home: string) => void = () => undefined): Promise<{ readonly id: string; readonly events: Array<SessionEvent> }> =>
{
    const started = await startInstanceSession(instanceId, { text: "기억해 줘" }, config);
    const events: Array<SessionEvent> = [];

    if (started === undefined)
    {
        throw new Error("인스턴스가 없다");
    }

    await subscribe(started.id, 0, (timed) => events.push(timed.event), config);
    await until(events, (event) => event.kind === "permission.asked");

    const asked = events.find((event) => event.kind === "permission.asked");
    const instance = await config.store.getInstance(config.tenantId, instanceId);

    during(instance?.home ?? "");
    await answer(started.id, asked?.kind === "permission.asked" ? asked.requestId : "", "allow", config);
    await until(events, (event) => event.kind === "session.finished");
    await new Promise((resolve) => setTimeout(resolve, 30));
    await flushSession(started.id);

    return { id: started.id, events };
};

describe("정의와 인스턴스", () =>
{
    it("같은 정의로 둘을 고용하면 홈 폴더와 메모리 저장소가 따로 서고, 홈에는 본보기 저장소와 메모리 폴더가 펼쳐진다", async () =>
    {
        const agent = await createAgent(blankConfig("비서"), config);
        const first = await hire(agent.id, { name: "비서 하나" }, config);
        const second = await hire(agent.id, { name: "비서 둘" }, config);
        const memoryOf = async (id: string) => (await instanceMemory(id, config))?.store;

        expect(first?.home).not.toBe(second?.home);
        expect(first?.memoryStoreId).not.toBe(second?.memoryStoreId);
        expect(readFileSync(join(first?.home ?? "", "README.md"), "utf8")).toBe("# 본보기\n");
        expect(existsSync(memoryDirOf(first?.home ?? "", { name: (await memoryOf(first?.id ?? ""))?.name ?? "" }))).toBe(true);
        expect(await hire("00000000-0000-4000-8000-000000000000", { name: "없는 정의" }, config)).toBeUndefined();
    });

    it("인스턴스로 연 세션은 그 홈에서 일하고 그때의 정의 버전을 고정하며, 정의를 고친 뒤에 연 세션만 새 버전을 쓴다", async () =>
    {
        const agent = await createAgent(blankConfig("리뷰어"), config);
        const instance = await hire(agent.id, { name: "리뷰어" }, config);
        const before = await run(instance?.id ?? "");

        await updateAgent(agent.id, { ...blankConfig("리뷰어"), system: "꼼꼼히 봐요." }, undefined, config);

        const after = await run(instance?.id ?? "");
        const called = before.events.find((event) => event.kind === "tool.called");

        expect(called?.kind === "tool.called" && called.input).toEqual({ file_path: join(instance?.home ?? "", ".memory/x/user.md") });
        expect((await config.store.getSession(config.tenantId, before.id))?.agentVersion).toBe(1);
        expect((await config.store.getSession(config.tenantId, after.id))?.agentVersion).toBe(2);
    });

    it("배포가 버전을 고정하면 정의를 고친 뒤에도 그 버전으로 열고, 지금 실행은 초기 메시지로 세션을 연다", async () =>
    {
        const agent = await createAgent(blankConfig("정리"), config);

        await updateAgent(agent.id, { ...blankConfig("정리"), system: "두 번째" }, undefined, config);

        const pinned = await hire(agent.id, { name: "정리 v1", agentVersion: 1, initialMessage: "기억해 줘" }, config);
        const started = await runDeployment(pinned?.id ?? "", config);

        expect((await config.store.getSession(config.tenantId, started?.id ?? ""))).toMatchObject({ agentVersion: 1, header: { prompt: "기억해 줘" } });
        expect(await hire(agent.id, { name: "없는 버전", agentVersion: 9 }, config)).toBeUndefined();
        expect(await runDeployment((await hire(agent.id, { name: "말 없음" }, config))?.id ?? "", config)).toBeUndefined();
    });

    it("차례 동안 홈의 메모리 폴더(지금 대화의 범위)에 적은 것은 그 인스턴스의 저장소에만 그 세션의 판으로 쌓이고, 「메모리에 적었어요」가 선다", async () =>
    {
        const agent = await createAgent(blankConfig("비서"), config);
        const first = await hire(agent.id, { name: "비서 셋" }, config);
        const second = await hire(agent.id, { name: "비서 넷" }, config);
        const store = (await instanceMemory(first?.id ?? "", config))?.store;
        // ⚠ 창의 사람이 연 배포의 세션은 그 사람의 DM 이라 그 사람의 범위에 적는다(12b)
        const session = await run(first?.id ?? "", (home) => writeFileSync(join(scopeDirOf(home, { name: store?.name ?? "" }, `person:${LOCAL_USER.id}`), "user.md"), "사용자는 짧은 답을 좋아한다"));

        const mine = await instanceMemory(first?.id ?? "", config);
        const theirs = await instanceMemory(second?.id ?? "", config);

        expect(mine?.memories.map((memory) => [memory.scope, memory.path, memory.content])).toEqual([[`person:${LOCAL_USER.id}`, "user.md", "사용자는 짧은 답을 좋아한다"]]);
        expect(mine?.versions).toMatchObject([{ path: "user.md", operation: "created", actor: session.id }]);
        expect(theirs?.memories).toEqual([]);
        expect(session.events).toContainEqual({ kind: "memory.written", paths: ["user.md"] });
    });

    it("차례를 시작할 때 저장소의 메모리를 홈에 펼치고, 홈에만 있던 파일은 저장소에 맞춰 지운다. 범위 없이 적은 지난 기억은 조직 공개로 펼친다", async () =>
    {
        const agent = await createAgent(blankConfig("비서"), config);
        const instance = await hire(agent.id, { name: "비서 다섯" }, config);
        const memory = await instanceMemory(instance?.id ?? "", config);
        const dir = memoryDirOf(instance?.home ?? "", { name: memory?.store.name ?? "" });

        await config.store.writeMemory(config.tenantId, instance?.memoryStoreId ?? "", { id: crypto.randomUUID(), path: "notes/plan.md", content: "다음 주에 할 일", actor: { type: "user_actor", userId: "u" }, now: "2026-11-04T00:00:00.000Z" });
        writeFileSync(join(dir, "stale.md"), "저장소에 없는 파일");

        await run(instance?.id ?? "", (home) =>
        {
            expect(readFileSync(join(scopeDirOf(home, { name: memory?.store.name ?? "" }, "org"), "notes", "plan.md"), "utf8")).toBe("다음 주에 할 일");
            expect(existsSync(join(dir, "stale.md"))).toBe(false);
        });
    });

    it("정의의 버전은 SDK 선택으로 옮겨진다: 프롬프트 뒤에 메모리의 자리, 기본 제공 도구와 MCP 의 권한, 훅", () =>
    {
        const base = withMcpServer(withMcpServer({ ...blankConfig("리뷰어"), system: "꼼꼼히 봐요.", hooks: [{ event: "PostToolUse", command: "echo done" }] }, { name: "docs", url: "https://example.com/mcp" }), { name: "linear", url: "https://mcp.linear.app/mcp" });
        const definition = withMcpChoice(withToolChoice(withToolChoice(withToolChoice(base, "read", "always_allow"), "bash", "always_ask"), "edit", "off"), "linear", "always_allow");
        const options = definitionOptions(definition, { name: "리뷰어" });

        expect(options.appendSystemPrompt).toMatch(/^꼼꼼히 봐요\.\n\n메모리 저장소 「리뷰어」가 작업 폴더의 \.memory\/리뷰어\/ 에 있습니다/);
        expect(options.allowedTools).toEqual(["Read", "mcp__linear"]);
        expect(options.disallowedTools).toEqual(["Edit", "WebFetch", "WebSearch"]);
        expect(options.alwaysAsk).toEqual(["Bash", "mcp__docs__"]);
        expect(options.mcpServers).toEqual({ docs: { type: "http", url: "https://example.com/mcp" }, linear: { type: "http", url: "https://mcp.linear.app/mcp" } });
        expect(options.hooks).toEqual({ PostToolUse: [{ hooks: [{ type: "command", command: "echo done" }] }] });
    });

    // 2026-11-05 녹취: 클로드 코드에는 제 자동 메모리(작업 폴더마다 `MEMORY.md` 와 파일들)가 따로 있어서, 그 자리를 넘기지 않으면
    // 세션이 메모리를 두 곳에서 찾는다
    it("배포의 메모리 저장소에서 지금 대화의 범위를 클로드 코드의 자동 메모리 자리로 넘기고, 메모리가 없으면 넘기지 않는다", () =>
    {
        const layout = { root: join("/homes/a", ".memory", "리뷰어"), writable: { scope: "org", dir: join("/homes/a", ".memory", "리뷰어", "org") }, readOnly: [] };

        expect(definitionOptions(blankConfig("가"), { name: "리뷰어" }, { home: "/homes/a", layout }).memoryDirectory).toBe(join("/homes/a", ".memory", "리뷰어", "org"));
        expect(definitionOptions(blankConfig("가"), undefined, { home: "/homes/a", layout }).memoryDirectory).toBeUndefined();
    });

    it("정의에 스킬이 없으면 SDK 의 스킬 필터를 두지 않아 설치한 앱의 스킬이 모두 실린다", () =>
    {
        const options = definitionOptions(blankConfig("가"), undefined, undefined, ["sample-todo:tidy"]);

        expect(options.skills).toBeUndefined();
        expect(options.droppedSkills).toBeUndefined();
    });

    it("정의의 스킬은 이 차례에 실린 설치한 앱의 스킬과 anthropic 스킬만 필터로 넘기고, 실리지 않은 custom 스킬은 버린 것으로 남긴다", () =>
    {
        const definition = withSkill(withSkill(withSkill(blankConfig("가"), { type: "custom", skill_id: "sample-todo:tidy" }), { type: "anthropic", skill_id: "pdf" }), { type: "custom", skill_id: "linear:triage" });
        const options = definitionOptions(definition, undefined, undefined, ["sample-todo:tidy", "sample-todo:triage"]);

        expect(options.skills).toEqual(["sample-todo:tidy", "pdf"]);
        expect(options.droppedSkills).toEqual([{ skill: { type: "custom", skill_id: "linear:triage" }, reason: "not-installed" }]);
    });

    it("늘 묻는 도구는 이름이 같거나, MCP 서버 줄이면 그 서버의 도구 모두다. 기본 제공 도구 묶음을 빼면 여덟을 모두 끈다", () =>
    {
        expect(mustAsk(["Bash", "mcp__docs__"], "Bash")).toBe(true);
        expect(mustAsk(["Bash", "mcp__docs__"], "mcp__docs__search")).toBe(true);
        expect(mustAsk(["Bash", "mcp__docs__"], "mcp__linear__list")).toBe(false);
        expect(definitionOptions(withoutAgentToolset(blankConfig("가")), undefined).disallowedTools).toHaveLength(8);
    });
});
