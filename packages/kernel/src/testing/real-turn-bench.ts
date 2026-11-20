import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { Options, PermissionResult, PermissionUpdate, SDKControlGetContextUsageResponse, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { expect, vi } from "vitest";

import { blankConfig, systemPrincipal, type Principal } from "@os-playground/agents";
import { decodeRecording, type Decision, type SessionEvent, type SpeakerRef } from "@os-playground/session";

import { COLLEAGUE_USER } from "../auth/seed";
import { kernelFor, localConfig, LOCAL_USER, type KernelConfig } from "../config";
import { createAgent, hire } from "../instances";
import { answer, contextOf, loadSession, type PreparedMessage } from "../registry";
import { inlineHost, type RunnerHost } from "../runner/host";
import type { TurnSpec } from "../runner/spec";
import { realTurn } from "../turn-real";
import { openInstanceSession } from "../turns";
import { fakeSdk, type FakeStep } from "./fake-sdk";
import { tempRoot, type TempRoot } from "./root";

/**
 * 실물 턴의 몸통(`realTurn`)을 가짜 SDK 로 실행하는 받침. 「항상 허용」의 규칙과 사람이 없는 턴의 도구 권한을 재는 시험이 함께 쓴다.
 *
 * 승인은 창이 호출하는 `answer` 로 답하고, 실행기에 넘어간 턴 명세와 SDK 가 받은 옵션 · 승인의 답을 본다.
 * 나는 조직의 소유자이고 동료는 구성원이다. 대리 창구 · 드라이브 맞추기 · 녹화는 이 받침이 재는 것이 아니라 끄고, 모델도 호출하지 않는다.
 */
const repo = fileURLToPath(new URL("../../../..", import.meta.url));

export const ME: SpeakerRef = { userId: LOCAL_USER.id, name: LOCAL_USER.name };
export const COLLEAGUE: SpeakerRef = { userId: COLLEAGUE_USER.id, name: COLLEAGUE_USER.name };

const COLLEAGUE_PRINCIPAL: Principal = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name };

export const NODE_RULE: PermissionUpdate = { type: "addRules", rules: [{ toolName: "Bash", ruleContent: "node src/index.js" }], behavior: "allow", destination: "localSettings" };

const usage: SDKControlGetContextUsageResponse = JSON.parse("{\"categories\":[],\"totalTokens\":10,\"maxTokens\":100,\"rawMaxTokens\":100,\"percentage\":10,\"gridRows\":[],\"model\":\"m\",\"memoryFiles\":[],\"mcpTools\":[],\"agents\":[],\"isAutoCompactEnabled\":false,\"apiUsage\":null}");

export interface Ran
{
    readonly spec: TurnSpec | undefined;
    readonly options: Options | undefined;
    readonly permissions: ReadonlyArray<PermissionResult>;
    readonly events: ReadonlyArray<SessionEvent>;
    readonly hooks: ReadonlyArray<{ readonly name: string; readonly output: unknown }>;
}

/** 그 턴을 시작한 말의 칸. 말한 사람(창에서 보낸 이 `by`, 채널에 남긴 사람 `inbound`)이 없으면 시스템이 실행한 턴이다 */
export type Starter = Pick<PreparedMessage, "by" | "inbound" | "trigger" | "relay" | "wake">;

export interface RealTurnBench
{
    readonly setup: () => Promise<void>;
    readonly cleanup: () => void;
    readonly me: () => KernelConfig;
    readonly colleague: () => KernelConfig;
    readonly system: () => KernelConfig;
    /** 녹화에서 꺼낸 SDK 의 결과 메시지. 서버는 이것을 받아 턴을 끝낸다 */
    readonly result: () => SDKMessage;
    /** 명령 하나를 묻고 끝나는 턴. SDK 가 그 명령의 허용 규칙을 「항상 허용」으로 제안한다 */
    readonly asking: (suggestion?: PermissionUpdate) => ReadonlyArray<FakeStep>;
    /** 묻지 않고 끝나는 턴 */
    readonly quiet: () => ReadonlyArray<FakeStep>;
    /**
     * 실물 턴 하나를 실행한다. `decide` 를 주면 승인 질문이 설 때마다 그 사람의 이름으로 차례대로 답한다.
     */
    readonly run: (sessionId: string, starter: Starter, steps: ReadonlyArray<FakeStep>, decide?: { readonly decision: Decision | ReadonlyArray<Decision>; readonly as: KernelConfig }) => Promise<Ran>;
    readonly rulesOf: (seat: string, person: SpeakerRef) => Promise<ReadonlyArray<unknown>>;
    readonly hired: (name: string) => Promise<string>;
    /** 사람이 연 고용한 에이전트의 세션. 채널에 서지 않아 자리는 (고용한 에이전트, 연 사람)이다(`<고용한 에이전트>/dm:<사람>`, DM 을 걷은 뒤에도 자리의 이름은 그대로다) */
    readonly dmWith: (instanceId: string) => Promise<string>;
}

/** 실행기에 넘어간 턴 명세를 모은다 */
const capturing = (host: RunnerHost, specs: Array<TurnSpec>): RunnerHost => ({
    ...host,
    open: (seat, env) =>
    {
        const link = host.open(seat, env);

        return {
            ...link,
            send: (message) =>
            {
                if (message.type === "start")
                {
                    specs.push(message.spec);
                }

                link.send(message);
            },
        };
    },
});

/** 그 턴의 `nth` 번째 승인 질문이 설 때까지 기다린다 */
const askedIn = async (events: () => ReadonlyArray<SessionEvent>, nth: number): Promise<string> =>
{
    for (let tries = 0; tries < 500; tries += 1)
    {
        const asked = events().filter((event) => event.kind === "permission.asked")[nth];

        if (asked?.kind === "permission.asked")
        {
            return asked.requestId;
        }

        await new Promise((resolve) => setTimeout(resolve, 10));
    }

    throw new Error("승인 질문이 서지 않았어요.");
};

export const realTurnBench = (prefix: string): RealTurnBench =>
{
    const state: { temp?: TempRoot; me?: KernelConfig; colleague?: KernelConfig; system?: KernelConfig; result?: SDKMessage } = {};

    const need = <T>(value: T | undefined): T =>
    {
        if (value === undefined)
        {
            throw new Error("받침을 먼저 세워 주세요(setup).");
        }

        return value;
    };

    const me = (): KernelConfig => need(state.me);
    const system = (): KernelConfig => need(state.system);
    const result = (): SDKMessage => need(state.result);

    const recordedResult = (root: string): SDKMessage =>
    {
        const decoded = decodeRecording(readFileSync(join(repo, "recordings", "20261105-042952.jsonl"), "utf8"), { cwd: root, root: repo });
        const raw = decoded.ok ? decoded.recording.entries.find((entry) => entry.event.kind === "session.finished")?.raw : undefined;

        if (typeof raw !== "object" || raw === null || !("type" in raw) || raw.type !== "result")
        {
            throw new Error("녹화에 결과가 없어요.");
        }

        return JSON.parse(JSON.stringify(raw));
    };

    const run: RealTurnBench["run"] = async (sessionId, starter, steps, decide) =>
    {
        const session = await loadSession(sessionId, system());

        if (session === undefined)
        {
            throw new Error("세션이 없어요.");
        }

        const fake = fakeSdk(steps, usage);
        const specs: Array<TurnSpec> = [];
        const abort = new AbortController();
        const context = contextOf(session, "node 를 실행해 줘", abort.signal);
        const message: PreparedMessage = { text: "node 를 실행해 줘", options: { mode: "default" }, attachments: [], excerpts: [], ...starter };
        const from = session.events.length;

        context.emit({ kind: "user.said", text: message.text, options: { mode: "default" }, ...starter });

        const done = realTurn(session, system(), context, { message, handle: { abort, interrupt: async () => abort.abort() }, appContext: [], host: capturing(inlineHost(fake.sdk), specs) });
        const events = (): ReadonlyArray<SessionEvent> => session.events.slice(from).map((timed) => timed.event);

        for (const [nth, decision] of (decide === undefined ? [] : typeof decide.decision === "string" ? [decide.decision] : decide.decision).entries())
        {
            expect(await answer(sessionId, await askedIn(events, nth), decision, decide?.as ?? me())).toBe("answered");
        }

        await done;

        return { spec: specs[0], options: fake.options[0], permissions: fake.permissions, events: events(), hooks: fake.hookOutputs };
    };

    return {
        setup: async () =>
        {
            vi.stubEnv("KERNEL_TURN_PROXY", "off");
            vi.stubEnv("KERNEL_SEAT_DRIVE", "off");
            vi.stubEnv("KERNEL_RECORD", "off");

            const temp = tempRoot(prefix);
            const owner = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "real", CLAUDE_API_KEY: "키" }, temp.root);

            state.temp = temp;
            state.me = owner;
            state.colleague = kernelFor(owner.tenantId, COLLEAGUE_PRINCIPAL, owner);
            state.system = { ...owner, principal: systemPrincipal("channel") };
            state.result = recordedResult(temp.root);
            await owner.store.ensureMember(owner.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
        },
        cleanup: () =>
        {
            state.temp?.cleanup();
            vi.unstubAllEnvs();
        },
        me,
        colleague: () => need(state.colleague),
        system,
        result,
        asking: (suggestion = NODE_RULE) => [
            { kind: "permission", toolName: "Bash", toolUseId: randomUUID(), input: { command: "node src/index.js" }, suggestions: [suggestion] },
            { kind: "message", message: result() },
        ],
        quiet: () => [{ kind: "message", message: result() }],
        run,
        rulesOf: (seat, person) => me().store.listPermissionRules(me().tenantId, seat, person.userId),
        hired: async (name) => (await hire((await createAgent(blankConfig(name), me())).id, { name }, me()))?.id ?? "",
        dmWith: async (instanceId) => (await openInstanceSession(instanceId, me()))?.id ?? "",
    };
};
