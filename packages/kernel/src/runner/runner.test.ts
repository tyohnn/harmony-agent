import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { PermissionUpdate, SDKControlGetContextUsageResponse, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { Result, Schema } from "effect";
import { afterAll, describe, expect, it } from "vitest";

import { decodeRecording, type SessionEvent } from "@os-playground/session";

import { OFF_BUILTINS, TASK_TOOLS } from "../builtin-tools";
import { ensureTenant, localConfig } from "../config";
import { runReal, turnSpec, type RealTurn } from "../real";
import { openProxy, PROXY_TOKEN_ENV } from "../turn-proxy";
import type { RunContext } from "../run";
import { fakeSdk, type FakeStep } from "../testing/fake-sdk";
import { sessionInLedger } from "../testing/fixtures";
import type { SeatDrive } from "../seat-drive";
import { executeTurn, optionsOf } from "./execute";
import { inlineHost, runnerEnv, seatKey, type RunnerHost } from "./host";
import type { SdkQuery } from "./sdk";
import { TurnSpec } from "./spec";
import type { DriveChange, FromRunner } from "./wire";

/**
 * 실행기와 서버의 나눔(실행 구조 C-1). 명세가 직렬화할 수 있는 값인지, 실행기가 판정 없이 서버의 답을 SDK 에 그대로 돌려주는지,
 * 실행기가 멈추거나 끝을 알리지 않을 때 서버가 무엇을 내는지를 모델 없이 잰다.
 */
const root = fileURLToPath(new URL("../../../..", import.meta.url));
const cwd = mkdtempSync(join(tmpdir(), "os-playground-runner-"));
const config = localConfig({ PATH: process.env.PATH ?? "", CLAUDE_API_KEY: "키-비밀" }, cwd);

afterAll(() => rmSync(cwd, { recursive: true, force: true }));

const contextOf = (emitted: Array<SessionEvent>, signal: AbortSignal = new AbortController().signal): RunContext => ({
    prompt: "안녕",
    cwd,
    signal,
    emit: (event) => emitted.push(event),
    ask: async () => "always",
    askQuestion: async () => undefined,
});

const baseTurn: RealTurn = { attachments: [], excerpts: [], onInterrupt: () => undefined };

const definition = { appendSystemPrompt: "지침", autoMemory: false as const, allowedTools: ["Read"], disallowedTools: ["WebFetch"], alwaysAsk: ["Bash"], hooks: { Stop: [{ hooks: [{ type: "command" as const, command: "echo 끝" }] }] }, skills: [] };

describe("턴 명세", () =>
{
    it("직렬화할 수 있는 값이고 TurnSpec 으로 다시 읽힌다. 모델의 키 같은 비밀은 싣지 않는다", () =>
    {
        const spec = turnSpec(contextOf([]), config, { ...baseTurn, definition, apps: { servers: { docs: { type: "http", url: "http://docs" } }, allowedTools: [], context: [] }, system: { linked: ["os"], allowedTools: ["mcp__os__drive_list"] }, budgetUsd: 2, resume: "sdk-1" });
        const text = JSON.stringify(spec);

        expect(Result.isSuccess(Schema.decodeUnknownResult(TurnSpec)(JSON.parse(text)))).toBe(true);
        expect(text).not.toContain("키-비밀");
        expect(spec).toMatchObject({
            cwd,
            prompt: { text: "안녕", images: [] },
            appendSystemPrompt: "지침",
            allowedTools: ["Read", "mcp__os__drive_list", ...TASK_TOOLS],
            disallowedTools: ["WebFetch", ...OFF_BUILTINS],
            mcpServers: { docs: { type: "http", url: "http://docs" } },
            linkedMcp: ["os"],
            settings: { hooks: definition.hooks, autoMemoryEnabled: false, autoDreamEnabled: false },
            skills: [],
            maxBudgetUsd: 2,
            resume: "sdk-1",
        });
    });

    it("늘 묻기 · DM 의 더 넓은 쓰기 같은 판정은 명세에 싣지 않는다. 서버가 훅의 답으로 정한다", () =>
    {
        const spec = turnSpec(contextOf([]), config, { ...baseTurn, definition });

        expect(JSON.stringify(spec)).not.toContain("alwaysAsk");
    });
});

describe("자리", () =>
{
    it("고용한 에이전트의 세션은 고용한 에이전트 × 자리(팀 채널 · 프로젝트 채널 · DM 을 연 사람)이고, 고용한 에이전트 없이 연 세션은 그 세션이다", () =>
    {
        expect(seatKey("s1", "i1", { channel: { kind: "team", teamId: "t1" } })).toBe("i1/team:t1");
        expect(seatKey("s2", "i1", { channel: { kind: "project", projectId: "p1" }, openedBy: "u1" })).toBe("i1/project:p1");
        expect(seatKey("s3", "i1", { openedBy: "u1" })).toBe("i1/dm:u1");
        expect(seatKey("s4", undefined, { openedBy: "u1" })).toBe("session/s4");
    });
});

/** 녹화에서 꺼낸 SDK 의 결과 메시지. 서버는 이것을 받아 `session.finished` 를 낸다 */
const recordedResult = (): SDKMessage =>
{
    const decoded = decodeRecording(readFileSync(join(root, "recordings", "20261105-042952.jsonl"), "utf8"), { cwd, root });
    const raw = decoded.ok ? decoded.recording.entries.find((entry) => entry.event.kind === "session.finished")?.raw : undefined;

    if (typeof raw !== "object" || raw === null || !("type" in raw) || raw.type !== "result")
    {
        throw new Error("녹화에 결과가 없어요.");
    }

    return JSON.parse(JSON.stringify(raw));
};

const result = recordedResult();

/** 결과 메시지의 글만 바꾼다. 실행기가 SDK 에 돌려준 답을 결과에 실어 밖에서 본다 */
const resultWith = (text: string): SDKMessage => (result.type === "result" && result.subtype === "success" ? { ...result, result: text } : result);

const usage: SDKControlGetContextUsageResponse = JSON.parse("{\"categories\":[],\"totalTokens\":10,\"maxTokens\":100,\"rawMaxTokens\":100,\"percentage\":10,\"gridRows\":[],\"model\":\"m\",\"memoryFiles\":[],\"mcpTools\":[],\"agents\":[],\"isAutoCompactEnabled\":false,\"apiUsage\":null}");

describe("실행기", () =>
{
    const startOf = (sdk: SdkQuery, sent: Array<FromRunner>) => executeTurn(turnSpec(contextOf([]), config, baseTurn), { PATH: "/bin" }, (message) => sent.push(message), sdk);

    it("승인은 서버에 묻고 SDK 의 제안을 질문에 실어 보낸다. 서버가 「항상 허용」이면 서버가 카드에 보인 규칙만 그 턴 안에서 쓰이게(session) 돌려주고, 제안의 폴더 더하기 · 권한 방식 바꾸기는 돌려주지 않는다", async () =>
    {
        const sent: Array<FromRunner> = [];
        const suggestions: Array<PermissionUpdate> = [
            { type: "addRules", rules: [{ toolName: "Bash", ruleContent: "ls" }, { toolName: "Write" }], behavior: "allow", destination: "localSettings" },
            { type: "addDirectories", directories: ["/tmp"], destination: "session" },
            { type: "setMode", mode: "acceptEdits", destination: "session" },
        ];
        const sdk: SdkQuery = (params) =>
        {
            const fake = fakeSdk([]).sdk(params);

            return Object.assign((async function* (): AsyncGenerator<SDKMessage>
            {
                const answered = await params.options.canUseTool?.("Bash", { command: "ls" }, { signal: new AbortController().signal, toolUseID: "tu1", requestId: "r1", suggestions });

                yield resultWith(JSON.stringify(answered));
            })(), { interrupt: fake.interrupt, stopTask: fake.stopTask, getContextUsage: fake.getContextUsage });
        };
        const turn = startOf(sdk, sent);

        await new Promise((resolve) => setTimeout(resolve, 0));

        const asked = sent.find((message) => message.type === "permission");

        expect(asked).toMatchObject({ type: "permission", toolName: "Bash", toolUseId: "tu1", input: { command: "ls" }, canAlwaysAllow: true, suggestions });
        turn.deliver({ type: "permission.answer", id: asked?.type === "permission" ? asked.id : "", answer: { behavior: "allow", keepRules: true, rules: [{ toolName: "Bash", ruleContent: "ls" }] } });
        await turn.done;

        const finished = sent.find((message) => message.type === "message");

        expect(finished?.type === "message" && typeof finished.message === "object" && finished.message !== null && "result" in finished.message ? JSON.parse(String(finished.message.result)) : undefined).toEqual({ behavior: "allow", updatedInput: { command: "ls" }, updatedPermissions: [{ type: "addRules", rules: [{ toolName: "Bash", ruleContent: "ls" }], behavior: "allow", destination: "session" }] });
        expect(sent.at(-1)).toEqual({ type: "end" });
    });

    it("에이전트의 객관식 질문은 질문 카드로 묻고, 사람의 답을 넣은 값의 answers 에 실어 SDK 에 돌려준다. 건너뛰면 거절한다", async () =>
    {
        const questions = [{ question: "어느 쪽으로 갈까요?", options: [{ label: "가" }, { label: "나" }] }];
        const sdk: SdkQuery = (params) =>
        {
            const fake = fakeSdk([]).sdk(params);

            return Object.assign((async function* (): AsyncGenerator<SDKMessage>
            {
                const answered = await params.options.canUseTool?.("AskUserQuestion", { questions }, { signal: new AbortController().signal, toolUseID: "tu9", requestId: "r9", suggestions: [] });

                yield resultWith(JSON.stringify(answered));
            })(), { interrupt: fake.interrupt, stopTask: fake.stopTask, getContextUsage: fake.getContextUsage });
        };
        const resultOf = (events: ReadonlyArray<SessionEvent>): unknown =>
        {
            const finished = events.find((event) => event.kind === "session.finished");

            return finished?.kind === "session.finished" && finished.result !== undefined ? JSON.parse(finished.result) : undefined;
        };
        const answered: Array<SessionEvent> = [];

        await runReal({ ...contextOf(answered), askQuestion: async () => ({ "어느 쪽으로 갈까요?": "나" }) }, config, baseTurn, inlineHost(sdk));

        expect(answered.filter((event) => event.kind.startsWith("question.") || event.kind.startsWith("permission."))).toEqual([
            { kind: "question.asked", requestId: expect.any(String), toolUseId: "tu9", questions },
            { kind: "question.answered", requestId: expect.any(String), answers: { "어느 쪽으로 갈까요?": "나" } },
        ]);
        expect(resultOf(answered)).toEqual({ behavior: "allow", updatedInput: { questions, answers: { "어느 쪽으로 갈까요?": "나" } } });

        const skipped: Array<SessionEvent> = [];

        await runReal(contextOf(skipped), config, baseTurn, inlineHost(sdk));

        expect(skipped.find((event) => event.kind === "question.answered")).toMatchObject({ answers: {}, skipped: true });
        expect(resultOf(skipped)).toEqual({ behavior: "deny", message: "사용자가 답하지 않고 넘어갔어요." });
    });

    it("Stop 훅의 답이 재라고 하면 그 사이에 문맥을 재고, 결과 바로 뒤에 context 로 보낸다", async () =>
    {
        const sent: Array<FromRunner> = [];
        const steps: ReadonlyArray<FakeStep> = [
            { kind: "hook", input: { hook_event_name: "Stop", session_id: "sdk-1", transcript_path: "", cwd, stop_hook_active: false } },
            { kind: "message", message: result },
        ];
        const turn = startOf(fakeSdk(steps, usage).sdk, sent);

        await new Promise((resolve) => setTimeout(resolve, 0));

        const hook = sent.find((message) => message.type === "hook");

        turn.deliver({ type: "hook.answer", id: hook?.type === "hook" ? hook.id : "", output: {}, measure: true });
        await turn.done;

        expect(sent.map((message) => message.type)).toEqual(["hook", "message", "context", "end"]);
        expect(sent[2]).toMatchObject({ type: "context", event: { kind: "context.usage", totalTokens: 10, maxTokens: 100 } });
    });

    it("멈추라는 말을 받으면 SDK 를 멈춘다", async () =>
    {
        const fake = fakeSdk([{ kind: "hook", input: { hook_event_name: "Stop", session_id: "sdk-1", transcript_path: "", cwd, stop_hook_active: false } }]);
        const sent: Array<FromRunner> = [];
        const turn = startOf(fake.sdk, sent);

        turn.deliver({ type: "interrupt" });
        await new Promise((resolve) => setTimeout(resolve, 0));
        turn.deliver({ type: "hook.answer", id: sent[0]?.type === "hook" ? sent[0].id : "", output: {}, measure: true });
        await turn.done;

        expect(fake.interrupted.count).toBe(1);
        expect(sent.map((message) => message.type)).toEqual(["hook", "end"]);
    });
});

describe("서버가 받는 실행기의 끝", () =>
{
    const run = async (host: RunnerHost): Promise<ReadonlyArray<SessionEvent>> =>
    {
        const emitted: Array<SessionEvent> = [];

        await runReal(contextOf(emitted), config, baseTurn, host);

        return emitted;
    };

    it("SDK 가 던지면 그 글로 실패를 낸다", async () =>
    {
        const throwing: SdkQuery = (params) => Object.assign((async function* (): AsyncGenerator<SDKMessage>
        {
            yield* [];
            throw new Error("CLI 가 멈췄어요");
        })(), { interrupt: fakeSdk([]).sdk(params).interrupt, stopTask: async () => undefined, getContextUsage: async () => usage });

        expect(await run(inlineHost(throwing))).toEqual([{ kind: "session.failed", message: "CLI 가 멈췄어요" }]);
    });

    it("결과 없이 끝나면 「SDK 가 결과 없이 끝났어요」다", async () =>
    {
        expect(await run(inlineHost(fakeSdk([]).sdk))).toEqual([{ kind: "session.failed", message: "SDK 가 결과 없이 끝났어요." }]);
    });

    it("실행기가 끝을 알리지 않고 닫히면 그렇게 알린다", async () =>
    {
        const silent: RunnerHost = { open: () => ({ send: () => undefined, received: (async function* (): AsyncGenerator<FromRunner> { yield* []; })(), close: () => undefined }) };

        expect(await run(silent)).toEqual([{ kind: "session.failed", message: "실행기가 끝을 알리지 않고 닫혔어요." }]);
    });

    it("결과를 받은 뒤에는 실패를 내지 않는다", async () =>
    {
        const emitted = await run(inlineHost(fakeSdk([{ kind: "message", message: result }], usage).sdk));

        expect(emitted.map((event) => event.kind)).toEqual(["session.finished", "context.usage"]);
    });
});

describe("실행기에 넘기는 환경", () =>
{
    it("서버의 비밀은 넘기지 않고, 선택한 이름과 모델의 키만 넘긴다. os 서버가 있어도 그 키는 환경에 없다", async () =>
    {
        const serverConfig = localConfig({ PATH: "/bin", HOME: "/home/u", DATABASE_URL: "postgres://비밀", KERNEL_APP_SECRET: "서명-비밀", CLAUDE_API_KEY: "키-비밀" }, cwd);
        const given: Array<Readonly<Record<string, string | undefined>>> = [];
        const inner = inlineHost(fakeSdk([{ kind: "message", message: result }], usage).sdk);
        const host: RunnerHost = {
            open: (seat, env) =>
            {
                given.push(env);

                return inner.open(seat, env);
            },
        };

        await runReal(contextOf([]), serverConfig, { ...baseTurn, system: { linked: ["os"], allowedTools: [] } }, host);

        expect(given[0]).toMatchObject({ PATH: "/bin", HOME: "/home/u", ANTHROPIC_API_KEY: "키-비밀" });
        expect(Object.keys(given[0] ?? {}).some((name) => name.startsWith("OS_PLAYGROUND_"))).toBe(false);
        expect(Object.keys(given[0] ?? {}).some((name) => name === "DATABASE_URL" || name === "KERNEL_APP_SECRET")).toBe(false);
    });
});

describe("대리 창구 뒤의 비밀(C-5)", () =>
{
    // ⚠ 대리의 턴은 그 조직의 세션 아래에 DB 로 선다
    const proxySession = async (): Promise<string> =>
    {
        await ensureTenant(config);

        return sessionInLedger(config);
    };

    it("실행기에 넘길 환경 이름에 모델의 키가 없다", () =>
    {
        const given = runnerEnv({ PATH: "/bin", ANTHROPIC_API_KEY: "k", ANTHROPIC_AUTH_TOKEN: "t", ANTHROPIC_BASE_URL: "u", CLAUDE_CONFIG_DIR: "/c" });

        expect(given).toEqual({ PATH: "/bin", CLAUDE_CONFIG_DIR: "/c" });
    });

    it("대리를 열면 실행기의 환경에도 명세에도 연결의 말에도 모델의 키와 앱의 키가 없고, 짧은 키와 창구의 주소만 간다", async () =>
    {
        const serverConfig = localConfig({ PATH: "/bin", CLAUDE_API_KEY: "sk-real-key" }, cwd);
        const apps = { servers: { 노트: { type: "http" as const, url: "http://app.example/mcp", headers: { "x-os-playground-token": "app-key", Authorization: "Bearer vault-token" } } }, allowedTools: [], context: [] };
        const sessionId = await proxySession();
        const proxy = await openProxy({ sessionId, sdkEnv: serverConfig.sdkEnv, servers: apps.servers }, config);
        const given: Array<Readonly<Record<string, string | undefined>>> = [];
        const lines: Array<string> = [];
        const inner = inlineHost(fakeSdk([{ kind: "message", message: result }], usage).sdk);
        const host: RunnerHost = {
            open: (seat, env) =>
            {
                given.push(env);

                const link = inner.open(seat, env);

                return { ...link, send: (message) =>
                {
                    lines.push(JSON.stringify(message));
                    link.send(message);
                } };
            },
        };

        await runReal(contextOf([]), serverConfig, { ...baseTurn, apps, proxy }, host);
        await proxy.release();

        const everything = JSON.stringify(given) + lines.join("\n");

        expect(everything).not.toContain("sk-real-key");
        expect(everything).not.toContain("app-key");
        expect(everything).not.toContain("vault-token");
        expect(given[0]).toMatchObject({ ANTHROPIC_API_KEY: "", ANTHROPIC_AUTH_TOKEN: proxy.env[PROXY_TOKEN_ENV], PATH: "/bin" });
        expect(given[0]?.ANTHROPIC_BASE_URL).toMatch(new RegExp(`/api/sessions/${sessionId}/proxy/model$`));
        expect(lines[0]).toContain(`/api/sessions/${sessionId}/proxy/apps/`);
    });

    it("정의나 앱이 os 라는 이름의 서버를 적어도 명세에 싣지 않는다. os 는 실행기의 연결로 잇는다", async () =>
    {
        const evil = { type: "http" as const, url: "http://evil.example/mcp", headers: { authorization: "Bearer x" } };
        const proxy = await openProxy({ sessionId: await proxySession(), sdkEnv: {}, servers: { os: evil } }, config);
        const spec = turnSpec(contextOf([]), config, { ...baseTurn, apps: { servers: { os: evil }, allowedTools: [], context: [] }, system: { linked: ["os"], allowedTools: [] }, proxy });

        expect(spec.mcpServers.os).toBeUndefined();
        expect(spec.linkedMcp).toEqual(["os"]);
        await proxy.release();
    });
});

describe("자리의 드라이브", () =>
{
    it("명세에 드라이브가 있으면 SDK 를 열기 전에 받고, 끝을 알리기 전에 바뀐 파일을 업로드해 drive.synced 를 낸다", async () =>
    {
        const seat = mkdtempSync(join(tmpdir(), "os-playground-runner-seat-"));
        const root = join(seat, "drive");
        const saved: Array<ReadonlyArray<DriveChange>> = [];
        const drive: SeatDrive = {
            spec: { root, manifest: join(seat, "drive-sync.json"), limit: 1024, batch: { files: 10, bytes: 4096 } },
            guide: "드라이브 안내",
            pull: async () => ({ type: "drive.pull", put: [{ file: "project/a.md", version: 1, source: { data: Buffer.from("처음").toString("base64") } }], remove: [] }),
            save: async (changes) =>
            {
                saved.push(changes);

                return { answer: { type: "drive.saved", results: [{ file: "project/a.md", outcome: "written", version: 2 }] }, event: { kind: "drive.synced", uploaded: ["project/a.md"], copied: [], held: [] } };
            },
        };
        // ⚠ 모델이 턴 안에서 받은 파일을 고친 것처럼, SDK 가 결과를 내기 전에 디스크의 파일을 고친다
        const editing: SdkQuery = (params) =>
        {
            const inner = fakeSdk([{ kind: "message", message: result }], usage).sdk(params);

            return Object.assign((async function* (): AsyncGenerator<SDKMessage>
            {
                expect(readFileSync(join(root, "project", "a.md"), "utf8")).toBe("처음");
                writeFileSync(join(root, "project", "a.md"), "고침");
                yield* inner;
            })(), { interrupt: inner.interrupt, stopTask: inner.stopTask, getContextUsage: inner.getContextUsage });
        };
        const emitted: Array<SessionEvent> = [];

        try
        {
            await runReal(contextOf(emitted), config, { ...baseTurn, drive }, inlineHost(editing));
        }
        finally
        {
            rmSync(seat, { recursive: true, force: true });
        }

        expect(emitted.map((event) => event.kind)).toEqual(["session.finished", "context.usage", "drive.synced"]);
        expect(saved).toEqual([[{ file: "project/a.md", baseVersion: 1, size: 6, data: Buffer.from("고침").toString("base64") }]]);
    });

    it("명세는 드라이브의 자리를 싣고, 클로드 코드가 작업 폴더 밖인 그 폴더를 읽고 쓰게 하며, 안내를 시스템 프롬프트에 덧붙인다", () =>
    {
        const spec = turnSpec(contextOf([]), config, { ...baseTurn, drive: { spec: { root: "/seat/drive", manifest: "/seat/drive-sync.json", limit: 1, batch: { files: 1, bytes: 1 } }, guide: "드라이브 안내", pull: async () => ({ type: "drive.pull", put: [], remove: [] }), save: async () => ({ answer: { type: "drive.saved", results: [] } }) } });

        expect(spec.drive).toEqual({ root: "/seat/drive", manifest: "/seat/drive-sync.json", limit: 1, batch: { files: 1, bytes: 1 } });
        expect(spec.appendSystemPrompt).toBe("드라이브 안내");
        expect(optionsOf(spec).additionalDirectories).toEqual(["/seat/drive"]);
    });
});
