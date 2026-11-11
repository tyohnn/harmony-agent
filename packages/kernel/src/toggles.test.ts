import { createServer, type Server } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { Options, SDKControlGetContextUsageResponse, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { blankConfig, systemPrincipal, toggleSeatKey, type Principal } from "@os-playground/agents";
import { personHolder } from "@os-playground/apps";
import { decodeRecording, type SpeakerRef } from "@os-playground/session";

import { attach } from "./attach";
import { COLLEAGUE_USER } from "./auth/seed";
import { kernelFor, localConfig, LOCAL_USER, type KernelConfig } from "./config";
import { createAgent, hire } from "./instances";
import { mentionCandidates } from "./mention-context";
import { createOrgSkill } from "./org-skills";
import { contextOf, loadSession, type PreparedMessage } from "./registry";
import { inlineHost, type RunnerHost } from "./runner/host";
import type { TurnSpec } from "./runner/spec";
import { addTeamMember, createTeam } from "./teams";
import { fakeSdk } from "./testing/fake-sdk";
import { tempRoot, type TempRoot } from "./testing/root";
import { dmToggles, setDmToggle } from "./toggles";
import { realTurn } from "./turn-real";
import { openInstanceSession } from "./turns";

/**
 * DM 의 「+」 메뉴에서 사람이 커넥터(앱)와 스킬을 켜고 끈다(2026-11-11,
 * `docs/decisions/2026-11-11-DM-의-커넥터와-스킬은-사람이-끈-것만-장부에-적고-그-사람의-DM-차례에서-뺀다.md`).
 *
 * 실물 차례의 몸통(`realTurn`)을 가짜 SDK 로 돌려 SDK 에 넘어간 앱 서버와 스킬 필터를 본다. 나는 조직의 소유자이고 동료는 구성원이다.
 * 작가 · 팀장 · 서기는 배포이고, 작가와 팀장에게 노션 · 슬랙이 붙어 있다. 보드는 설치했지만 어디에도 붙지 않았다.
 */
const repo = fileURLToPath(new URL("../../..", import.meta.url));

const ME: SpeakerRef = { userId: LOCAL_USER.id, name: LOCAL_USER.name };
const COLLEAGUE_PRINCIPAL: Principal = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name };
const CLOSED = "http://127.0.0.1:1/mcp";

let temp: TempRoot;
let me: KernelConfig;
let colleague: KernelConfig;
let system: KernelConfig;
let result: SDKMessage;
let guarded: Server;
let guardedUrl = "";
const cast = { writer: "", lead: "", clerk: "", team: "" };

const usage: SDKControlGetContextUsageResponse = JSON.parse("{\"categories\":[],\"totalTokens\":10,\"maxTokens\":100,\"rawMaxTokens\":100,\"percentage\":10,\"gridRows\":[],\"model\":\"m\",\"memoryFiles\":[],\"mcpTools\":[],\"agents\":[],\"isAutoCompactEnabled\":false,\"apiUsage\":null}");

/** 녹취에서 꺼낸 SDK 의 결과 메시지. 서버는 이것을 받아 차례를 끝낸다 */
const recordedResult = (): SDKMessage =>
{
    const decoded = decodeRecording(readFileSync(join(repo, "recordings", "20261105-042952.jsonl"), "utf8"), { cwd: temp.root, root: repo });
    const raw = decoded.ok ? decoded.recording.entries.find((entry) => entry.event.kind === "session.finished")?.raw : undefined;

    if (typeof raw !== "object" || raw === null || !("type" in raw) || raw.type !== "result")
    {
        throw new Error("녹취에 결과가 없어요.");
    }

    return JSON.parse(JSON.stringify(raw));
};

/** 실행기에 넘어간 차례 명세를 모은다 */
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

interface Ran
{
    readonly spec: TurnSpec | undefined;
    readonly options: Options | undefined;
}

/** 실물 차례 하나를 돌린다. `starter` 는 그 말을 한 사람이고, 없으면 사람이 시작하지 않은 차례(깨운 차례)다 */
const run = async (sessionId: string, starter: Pick<PreparedMessage, "by" | "inbound"> = {}): Promise<Ran> =>
{
    const session = await loadSession(sessionId, system);

    if (session === undefined)
    {
        throw new Error("세션이 없어요.");
    }

    const fake = fakeSdk([{ kind: "message", message: result }], usage);
    const specs: Array<TurnSpec> = [];
    const abort = new AbortController();
    const context = contextOf(session, "정리해 줘", abort.signal);
    const message: PreparedMessage = { text: "정리해 줘", attachments: [], excerpts: [], ...starter };

    context.emit({ kind: "user.said", text: message.text, ...starter });
    await realTurn(session, system, context, { message, handle: { abort, interrupt: async () => abort.abort() }, appContext: [], host: capturing(inlineHost(fake.sdk), specs) });

    return { spec: specs[0], options: fake.options[0] };
};

const serversOf = (ran: Ran): ReadonlyArray<string> => Object.keys(ran.options?.mcpServers ?? {}).sort();

const hired = async (name: string): Promise<string> => (await hire((await createAgent(blankConfig(name), me)).id, { name }, me))?.id ?? "";

const install = (id: string, name: string, url: string = CLOSED): Promise<unknown> =>
    me.store.saveAppInstallation(me.tenantId, { manifest: { id, name, server: { url }, permissions: [] }, now: "2026-11-11T00:00:00.000Z" });

const dmOf = async (instanceId: string, as: KernelConfig = me): Promise<string> => (await openInstanceSession(instanceId, as, { dm: true }))?.id ?? "";

beforeAll(async () =>
{
    // ⚠ 대리 창구 · 드라이브 맞추기 · 녹취는 이 장면이 재는 것이 아니라 끈다. 모델도 부르지 않는다(가짜 SDK)
    vi.stubEnv("KERNEL_TURN_PROXY", "off");
    vi.stubEnv("KERNEL_SEAT_DRIVE", "off");
    vi.stubEnv("KERNEL_RECORD", "off");
    temp = tempRoot("kernel-toggles-");
    me = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "real", CLAUDE_API_KEY: "열쇠" }, temp.root);
    colleague = kernelFor(me.tenantId, COLLEAGUE_PRINCIPAL, me);
    system = { ...me, principal: systemPrincipal("channel") };
    result = recordedResult();
    // ⚠ 지켜지는 앱 서버의 흉내. 무엇을 물어도 401 이라 연결하지 않은 사람에게는 「연결 필요」로 선다(시스템 경계의 가짜 수신기)
    guarded = createServer((_request, response) => response.writeHead(401, { "content-type": "application/json" }).end("{}"));
    await new Promise<void>((resolve) => guarded.listen(0, "127.0.0.1", resolve));
    const address = guarded.address();
    guardedUrl = `http://127.0.0.1:${typeof address === "object" && address !== null ? address.port : 0}/mcp`;

    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
    cast.writer = await hired("작가");
    cast.lead = await hired("팀장");
    cast.clerk = await hired("서기");
    cast.team = (await createTeam("콘텐츠", me))?.id ?? "";
    await addTeamMember(cast.team, { type: "instance", instanceId: cast.lead }, me);
    await install("notion", "노션");
    await install("slack", "슬랙");
    await install("board", "보드");
    await install("vault", "금고", guardedUrl);

    for (const instanceId of [cast.writer, cast.lead])
    {
        for (const appId of ["notion", "slack", "vault"])
        {
            await attach({ kind: "agent", instanceId }, { kind: "app", appId }, me);
        }
    }
});

afterAll(async () =>
{
    temp.cleanup();
    vi.unstubAllEnvs();
    await new Promise((resolve) => guarded.close(resolve));
});

describe("DM 에서 끈 앱", () =>
{
    it("DM 의 차례는 그 DM 을 연 사람이 끈 앱을 싣지 않고, 켠 앱은 도구 검색 뒤로 미뤄 싣는다", async () =>
    {
        const dm = await dmOf(cast.writer);

        expect(await setDmToggle(cast.writer, { kind: "app", id: "notion" }, false, me)).toBe("saved");

        const ran = await run(dm, { by: ME });

        expect(serversOf(ran)).toContain("slack");
        expect(serversOf(ran)).not.toContain("notion");
        expect(ran.spec?.mcpServers.slack).toMatchObject({ alwaysLoad: false });

        // 다시 켜면 다음 차례부터 싣는다
        expect(await setDmToggle(cast.writer, { kind: "app", id: "notion" }, true, me)).toBe("saved");
        expect(serversOf(await run(dm, { by: ME }))).toContain("notion");
    });

    it("DM 스레드의 차례도 DM 을 연 사람의 끈 목록을 따른다", async () =>
    {
        const dm = await dmOf(cast.writer);
        const thread = (await openInstanceSession(cast.writer, me, { dmThread: { parent: dm, title: "정리" } }))?.id ?? "";

        await setDmToggle(cast.writer, { kind: "app", id: "slack" }, false, me);

        // 동료가 끈 것은 내 DM 스레드에 걸리지 않는다
        await setDmToggle(cast.writer, { kind: "app", id: "notion" }, false, colleague);

        const ran = await run(thread, { by: ME });

        expect(serversOf(ran)).toContain("notion");
        expect(serversOf(ran)).not.toContain("slack");

        await setDmToggle(cast.writer, { kind: "app", id: "slack" }, true, me);
        await setDmToggle(cast.writer, { kind: "app", id: "notion" }, true, colleague);
    });

    it("사람이 시작하지 않은 차례(깨운 차례)도 DM 을 연 사람의 끈 목록을 따른다", async () =>
    {
        const dm = await dmOf(cast.writer);

        await setDmToggle(cast.writer, { kind: "app", id: "notion" }, false, me);

        expect(serversOf(await run(dm))).not.toContain("notion");

        await setDmToggle(cast.writer, { kind: "app", id: "notion" }, true, me);
    });

    it("채널의 차례는 누가 무엇을 껐든 그대로 싣는다", async () =>
    {
        const channel = (await openInstanceSession(cast.lead, system, { channel: { key: `team:${cast.team}` } }))?.id ?? "";

        await setDmToggle(cast.writer, { kind: "app", id: "notion" }, false, me);

        expect(serversOf(await run(channel, { inbound: { person: ME } }))).toContain("notion");

        await setDmToggle(cast.writer, { kind: "app", id: "notion" }, true, me);
    });

    it("끈 앱은 `@` 후보에 서지 않는다", async () =>
    {
        await setDmToggle(cast.writer, { kind: "app", id: "board" }, false, me);

        const mine = (await mentionCandidates(me, cast.writer)).flatMap((candidate) => (candidate.kind === "app" ? [candidate.appId] : []));
        const theirs = (await mentionCandidates(colleague, cast.writer)).flatMap((candidate) => (candidate.kind === "app" ? [candidate.appId] : []));

        expect(mine).not.toContain("board");
        expect(theirs).toContain("board");

        await setDmToggle(cast.writer, { kind: "app", id: "board" }, true, me);
    });

    it("설치하지 않은 앱 · 없는 스킬을 끄려 하면 없는 것으로 답한다", async () =>
    {
        expect(await setDmToggle(cast.writer, { kind: "app", id: "nowhere" }, false, me)).toBe("missing");
        expect(await setDmToggle(cast.writer, { kind: "skill", id: "org:없는-스킬" }, false, me)).toBe("missing");
        expect(await setDmToggle(cast.writer, { kind: "skill", id: "notion" }, false, me)).toBe("missing");
        expect(await setDmToggle(cast.writer, { kind: "app", id: "notion" }, false, system)).toBe("missing");
        expect(await me.store.listTurnedOff(me.tenantId, toggleSeatKey({ kind: "dm", instanceId: cast.writer, userId: LOCAL_USER.id }))).toEqual([]);
    });

    it("후보는 그 사람의 DM 이 싣는 것뿐이다 — 붙지 않은 앱은 서지 않고, 남의 연결은 내 연결로 세지 않는다", async () =>
    {
        await me.store.saveAppCredential(me.tenantId, { appId: "vault", holder: personHolder(COLLEAGUE_USER.id), kind: "token", status: "connected", sealed: "봉인한 글", resource: guardedUrl, now: "2026-11-11T00:00:00.000Z" });
        await setDmToggle(cast.writer, { kind: "app", id: "slack" }, false, me);

        const mine = await dmToggles(cast.writer, me);
        const theirs = await dmToggles(cast.writer, colleague);

        expect(mine?.apps).toEqual([
            { kind: "app", id: "vault", name: "금고", on: true, needsConnect: true },
            { kind: "app", id: "notion", name: "노션", on: true },
            { kind: "app", id: "slack", name: "슬랙", on: false },
        ]);
        expect(theirs?.apps.find((row) => row.id === "vault")).toEqual({ kind: "app", id: "vault", name: "금고", on: true });
        expect(theirs?.apps.find((row) => row.id === "slack")?.on).toBe(true);
        // 아무것도 붙지 않은 배포의 DM 은 후보가 없다
        expect((await dmToggles(cast.clerk, me))?.apps).toEqual([]);
        expect(await dmToggles("없는-배포", me)).toBeUndefined();
        expect(await dmToggles(cast.writer, system)).toBeUndefined();

        await setDmToggle(cast.writer, { kind: "app", id: "slack" }, true, me);
    });
});

describe("DM 에서 끈 스킬", () =>
{
    const SKILL = (name: string): string => `---\nname: ${name}\ndescription: 회의를 정리한다\n---\n본문`;

    const skillOn = async (instanceId: string, name: string): Promise<void> =>
    {
        const created = await createOrgSkill(name, SKILL(name), me);

        await attach({ kind: "agent", instanceId }, { kind: "skill", skillId: created.ok ? created.value.skill.id : "" }, me);
    };

    it("끈 스킬은 그 차례의 스킬에 실리지 않는다 — 정의에 스킬 필터가 없는 배포도", async () =>
    {
        const editor = await hired("편집");

        await skillOn(editor, "meeting-notes");
        await skillOn(editor, "korean-commit");

        const dm = await dmOf(editor);

        // 정의에 스킬이 없으니 끈 것이 없으면 필터를 두지 않는다
        expect((await run(dm, { by: ME })).spec?.skills).toBeUndefined();
        expect((await dmToggles(editor, me))?.skills).toEqual([
            { kind: "skill", id: "org:korean-commit", name: "korean-commit", on: true },
            { kind: "skill", id: "org:meeting-notes", name: "meeting-notes", on: true },
        ]);

        expect(await setDmToggle(editor, { kind: "skill", id: "org:korean-commit" }, false, me)).toBe("saved");

        const narrowed = await run(dm, { by: ME });

        expect(narrowed.spec?.skills).toEqual(["org:meeting-notes"]);
        expect(narrowed.options?.skills).toEqual(["org:meeting-notes"]);
        expect((await dmToggles(editor, me))?.skills.find((row) => row.id === "org:korean-commit")?.on).toBe(false);
        // 다른 사람의 DM 에는 걸리지 않는다
        expect((await run(await dmOf(editor, colleague), { by: { userId: COLLEAGUE_USER.id, name: COLLEAGUE_USER.name } })).spec?.skills).toBeUndefined();

        await setDmToggle(editor, { kind: "skill", id: "org:korean-commit" }, true, me);
    });
});
