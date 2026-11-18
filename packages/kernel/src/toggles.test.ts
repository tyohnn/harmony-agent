import { createServer, type Server } from "node:http";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { HookInput, Options, SDKControlGetContextUsageResponse, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { strToU8, zipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { blankConfig, systemPrincipal, toggleSeatKey, type Principal } from "@os-playground/agents";
import { personHolder } from "@os-playground/apps";
import { decodeRecording, type SpeakerRef } from "@os-playground/session";

import { installOwnVersion, uploadBundle } from "./app-bundles";
import { removeApp } from "./app-events";
import { COLLEAGUE_USER } from "./auth/seed";
import { kernelFor, localConfig, LOCAL_USER, type KernelConfig } from "./config";
import { savePublisherProfile } from "./connectors";
import { createAgent, hire } from "./instances";
import { mentionCandidates } from "./mention-context";
import { addOrgApp } from "./org-apps";
import { archiveOrgSkill, createOrgSkill } from "./org-skills";
import { contextOf, loadSession, type PreparedMessage } from "./registry";
import { inlineHost, type RunnerHost } from "./runner/host";
import type { TurnSpec } from "./runner/spec";
import { addTeamMember, createTeam } from "./teams";
import { fakeSdk, type FakeStep } from "./testing/fake-sdk";
import { sealLogin } from "./testing/sealed-login";
import { tempRoot, type TempRoot } from "./testing/root";
import { changeToolPermissions } from "./tool-permissions";
import { channelToggles, dmToggles, setChannelToggle, setDmToggle, type DmToggles } from "./toggles";
import { realTurn } from "./turn-real";
import { openInstanceSession } from "./turns";

/**
 * DM 의 「+」 메뉴에서 사람이 커넥터(앱)와 스킬을 켜고 끈다(2026-11-11,
 * `docs/decisions/2026-11-11-앱과-스킬은-설치-연결-켜기의-세-층이고-자리마다-끈-것만-적는다.md`).
 *
 * 실물 턴의 몸통(`realTurn`)을 가짜 SDK 로 돌려 SDK 에 넘어간 앱 서버와 스킬 필터를 본다. 나는 조직의 소유자이고 동료는 구성원이다.
 * 작가 · 팀장 · 서기는 배포이고, 조직은 노션 · 슬랙 · 보드 · 금고(지켜지는 앱)를 설치했다. 팀장은 팀 채널의 코디네이터라 채널의 턴을 재는 데 쓴다.
 * 붙이기는 걷었다. DM 과 채널은 설치한 것을 모두 싣고 그 자리에서 끈 것만 뺀다.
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

/** 녹화에서 꺼낸 SDK 의 결과 메시지. 서버는 이것을 받아 턴을 끝낸다 */
const recordedResult = (): SDKMessage =>
{
    const decoded = decodeRecording(readFileSync(join(repo, "recordings", "20261105-042952.jsonl"), "utf8"), { cwd: temp.root, root: repo });
    const raw = decoded.ok ? decoded.recording.entries.find((entry) => entry.event.kind === "session.finished")?.raw : undefined;

    if (typeof raw !== "object" || raw === null || !("type" in raw) || raw.type !== "result")
    {
        throw new Error("녹화에 결과가 없어요.");
    }

    return JSON.parse(JSON.stringify(raw));
};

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

interface Ran
{
    readonly spec: TurnSpec | undefined;
    readonly options: Options | undefined;
    readonly hooks: ReadonlyArray<{ readonly name: string; readonly output: unknown }>;
}

/** 실물 턴 하나를 실행한다. `starter` 는 그 말을 한 사람이고, 없으면 사람이 시작하지 않은 턴(실행한 턴)다 */
const run = async (sessionId: string, starter: Pick<PreparedMessage, "by" | "inbound"> = {}, steps: ReadonlyArray<FakeStep> = []): Promise<Ran> =>
{
    const session = await loadSession(sessionId, system);

    if (session === undefined)
    {
        throw new Error("세션이 없어요.");
    }

    const fake = fakeSdk([...steps, { kind: "message", message: result }], usage);
    const specs: Array<TurnSpec> = [];
    const abort = new AbortController();
    const context = contextOf(session, "정리해 줘", abort.signal);
    const message: PreparedMessage = { text: "정리해 줘", attachments: [], excerpts: [], ...starter };

    context.emit({ kind: "user.said", text: message.text, ...starter });
    await realTurn(session, system, context, { message, handle: { abort, interrupt: async () => abort.abort() }, appContext: [], host: capturing(inlineHost(fake.sdk), specs) });

    return { spec: specs[0], options: fake.options[0], hooks: fake.hookOutputs };
};

const serversOf = (ran: Ran): ReadonlyArray<string> => Object.keys(ran.options?.mcpServers ?? {}).sort();

/** 그 턴의 플러그인 폴더에 실린 스킬의 이름(`SKILL.md` 가 든 폴더) */
const pluginSkillsOf = (ran: Ran): ReadonlyArray<string> =>
    (ran.spec?.plugins ?? []).flatMap((plugin) => readdirSync(plugin.path, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith("SKILL.md")).map((file) => file.split(/[\\/]/).at(-2) ?? "")).sort();

const hired = async (name: string): Promise<string> => (await hire((await createAgent(blankConfig(name), me)).id, { name }, me))?.id ?? "";

/** 나와 동료가 함께 추가한 앱. 앱은 사람마다 추가하고 턴은 실행 주체의 앱으로 돈다(2026-11-18) */
const install = (id: string, name: string, url: string = CLOSED): Promise<unknown> =>
    Promise.all([LOCAL_USER.id, COLLEAGUE_USER.id].map((userId) => me.store.saveAppInstallation(me.tenantId, userId, { manifest: { id, name, server: { url }, permissions: [] }, now: "2026-11-11T00:00:00.000Z" })));

const dmOf = async (instanceId: string, as: KernelConfig = me): Promise<string> => (await openInstanceSession(instanceId, as, { dm: true }))?.id ?? "";

beforeAll(async () =>
{
    // ⚠ 대리 창구 · 드라이브 맞추기 · 녹화는 이 장면이 재는 것이 아니라 끈다. 모델도 호출하지 않는다(가짜 SDK)
    vi.stubEnv("KERNEL_TURN_PROXY", "off");
    vi.stubEnv("KERNEL_SEAT_DRIVE", "off");
    vi.stubEnv("KERNEL_RECORD", "off");
    temp = tempRoot("kernel-toggles-");
    me = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "real", CLAUDE_API_KEY: "키" }, temp.root);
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
});

afterAll(async () =>
{
    temp.cleanup();
    vi.unstubAllEnvs();
    await new Promise((resolve) => guarded.close(resolve));
});

const off = async (instanceId: string, appId: string, as: KernelConfig = me): Promise<void> => void (await setDmToggle(instanceId, { kind: "app", id: appId }, false, as));

const on = async (instanceId: string, appId: string, as: KernelConfig = me): Promise<void> => void (await setDmToggle(instanceId, { kind: "app", id: appId }, true, as));

const appsOn = (toggles: DmToggles | undefined): ReadonlyArray<string> => (toggles?.apps ?? []).filter((row) => row.on).map((row) => row.id);

/** 앱 도구를 호출하기 직전의 훅. 커널이 「승인 필요」면 묻는다고 답한다 */
const preToolUse = (tool: string): FakeStep => ({ kind: "hook", input: { hook_event_name: "PreToolUse", session_id: "s", transcript_path: "", cwd: "", tool_name: tool, tool_input: {}, tool_use_id: "t-ask" } as HookInput });

describe("DM 의 켜기", () =>
{
    it("아무것도 끄지 않으면 조직이 설치한 앱이 모두 그 사람의 DM 턴에 도구 검색 뒤로 실린다", async () =>
    {
        // 서기에게는 아무것도 붙지 않았다
        const ran = await run(await dmOf(cast.clerk), { by: ME });

        expect(serversOf(ran)).toEqual(expect.arrayContaining(["board", "notion", "slack"]));

        for (const app of ["board", "notion", "slack"])
        {
            expect(ran.spec?.mcpServers[app]).toMatchObject({ alwaysLoad: false });
        }

        expect(appsOn(await dmToggles(cast.clerk, me))).toEqual(["vault", "notion", "board", "slack"]);
        // 금고는 켜져 있지만 연결이 없어 턴에 실리지 않는다
        expect(serversOf(ran)).not.toContain("vault");
    });

    it("끈 앱은 그 사람의 그 배포 DM 턴에 실리지 않는다. 같은 사람의 다른 배포 DM 과 다른 사람의 DM 에는 실린다", async () =>
    {
        await off(cast.writer, "notion");

        expect(serversOf(await run(await dmOf(cast.writer), { by: ME }))).not.toContain("notion");
        expect(serversOf(await run(await dmOf(cast.clerk), { by: ME }))).toContain("notion");
        expect(serversOf(await run(await dmOf(cast.writer, colleague), { by: { userId: COLLEAGUE_USER.id, name: COLLEAGUE_USER.name } }))).toContain("notion");
        expect((await dmToggles(cast.writer, me))?.apps.find((row) => row.id === "notion")?.on).toBe(false);

        // 다시 켜면 다음 턴부터 싣는다
        await on(cast.writer, "notion");
        expect(serversOf(await run(await dmOf(cast.writer), { by: ME }))).toContain("notion");
    });

    it("DM 스레드의 턴과 실행한 턴도 DM 을 연 사람이 그 배포에서 끈 것을 따른다", async () =>
    {
        const dm = await dmOf(cast.writer);
        const thread = (await openInstanceSession(cast.writer, me, { dmThread: { parent: dm, title: "정리" } }))?.id ?? "";

        await off(cast.writer, "slack");
        // 동료가 끈 것은 내 DM 에 걸리지 않는다
        await off(cast.writer, "board", colleague);

        for (const ran of [await run(thread, { by: ME }), await run(dm)])
        {
            expect(serversOf(ran)).toContain("board");
            expect(serversOf(ran)).not.toContain("slack");
        }

        await on(cast.writer, "slack");
        await on(cast.writer, "board", colleague);
    });

    it("정의가 적은 MCP 서버와 스킬은 끈 목록과 상관없이 실린다", async () =>
    {
        const config = { ...blankConfig("문서"), mcp_servers: [{ type: "url" as const, name: "docs", url: CLOSED }], skills: [{ type: "anthropic" as const, skill_id: "pdf" }] };
        const docs = (await hire((await createAgent(config, me)).id, { name: "문서" }, me))?.id ?? "";

        await off(docs, "notion");

        const ran = await run(await dmOf(docs), { by: ME });

        expect(serversOf(ran)).toContain("docs");
        expect(serversOf(ran)).not.toContain("notion");
        expect(ran.options?.skills).toEqual(["pdf"]);
    });

    it("끈 앱은 @ 후보에 서지 않는다", async () =>
    {
        const appsOf = async (as: KernelConfig, instanceId?: string): Promise<ReadonlyArray<string>> =>
            (await mentionCandidates(as, instanceId)).flatMap((candidate) => (candidate.kind === "app" ? [candidate.appId] : []));

        await off(cast.writer, "board");

        expect(await appsOf(me, cast.writer)).not.toContain("board");
        expect(await appsOf(me, cast.clerk)).toContain("board");
        expect(await appsOf(colleague, cast.writer)).toContain("board");
        // 배포를 주지 않으면 하모니와의 DM 이다
        expect(await appsOf(me)).toContain("board");

        await on(cast.writer, "board");
    });

    it("사람이 DM 에서 끈 것은 채널의 턴에 걸리지 않는다", async () =>
    {
        const channel = (await openInstanceSession(cast.lead, system, { channel: { key: `team:${cast.team}` } }))?.id ?? "";

        await off(cast.lead, "notion");

        expect(serversOf(await run(channel, { inbound: { person: ME } }))).toContain("notion");

        await on(cast.lead, "notion");
    });
});

describe("자리의 켜기에 그대로 걸리는 것", () =>
{
    it("조직이 막기로 정한 도구는 켜진 앱이어도 모델에게 서지 않고, 승인 필요로 정한 도구는 묻는다", async () =>
    {
        expect((await changeToolPermissions("board", [{ tool: "delete_card", policy: "block" }, { tool: "add_card", policy: "ask" }], me)).ok).toBe(true);

        const ran = await run(await dmOf(cast.clerk), { by: ME }, [preToolUse("mcp__board__add_card")]);

        expect(serversOf(ran)).toContain("board");
        expect(ran.options?.disallowedTools).toContain("mcp__board__delete_card");
        expect(JSON.stringify(ran.hooks.find((hook) => hook.name === "PreToolUse")?.output)).toContain("\"permissionDecision\":\"ask\"");

        await changeToolPermissions("board", [{ tool: "delete_card" }, { tool: "add_card" }], me);
    });

    it("지켜지는 앱은 그 자리의 연결이 있을 때만 실린다. 없으면 실리지 않고 연결 필요로 선다", async () =>
    {
        const dm = await dmOf(cast.clerk);

        await install("safe", "금고 둘", guardedUrl);
        // 남의 연결은 내 연결로 세지 않는다
        await sealLogin("safe", "남의-토큰", guardedUrl, me, personHolder(COLLEAGUE_USER.id));

        expect((await dmToggles(cast.clerk, me))?.apps.find((row) => row.id === "safe")).toEqual({ kind: "app", id: "safe", name: "금고 둘", on: true, needsConnect: true });
        expect((await dmToggles(cast.clerk, colleague))?.apps.find((row) => row.id === "safe")?.needsConnect).toBeUndefined();
        expect(serversOf(await run(dm, { by: ME }))).not.toContain("safe");

        // 조직 전체 연결이 서면 내 DM 에도 실린다
        await sealLogin("safe", "조직-토큰", guardedUrl, me);
        expect((await dmToggles(cast.clerk, me))?.apps.find((row) => row.id === "safe")?.needsConnect).toBeUndefined();
        expect(serversOf(await run(dm, { by: ME }))).toContain("safe");

        await removeApp("safe", me);
    });

    it("설치를 삭제한 앱 · 보관한 스킬은 끈 줄이 남아 있어도 후보에 서지 않는다", async () =>
    {
        await install("gone", "삭제할 앱");
        await off(cast.clerk, "gone");
        const skill = await createOrgSkill("old-notes", "---\nname: old-notes\ndescription: 지난 회의\n---\n본문", me);
        const skillId = skill.ok ? skill.value.skill.id : "";

        expect(await setDmToggle(cast.clerk, { kind: "skill", id: "old-notes:old-notes" }, false, me)).toBe("saved");

        await removeApp("gone", me);
        await archiveOrgSkill(skillId, me);

        expect(await me.store.listTurnedOff(me.tenantId, toggleSeatKey({ kind: "dm", instanceId: cast.clerk, userId: LOCAL_USER.id }))).toEqual(expect.arrayContaining([{ kind: "app", id: "gone" }, { kind: "skill", id: "old-notes:old-notes" }]));

        const after = await dmToggles(cast.clerk, me);

        expect(after?.apps.map((row) => row.id)).not.toContain("gone");
        expect(after?.skills.map((row) => row.id)).not.toContain("old-notes:old-notes");
    });

    it("끈 스킬은 그 턴의 스킬에서 빠진다 — 정의에 스킬 필터가 없는 배포도", async () =>
    {
        const SKILL = (name: string): string => `---\nname: ${name}\ndescription: 회의를 정리한다\n---\n본문`;
        const editor = await hired("편집");
        const dm = await dmOf(editor);

        // 붙이지 않아도 조직 앱의 스킬은 모두 켜진 채로 실린다
        await createOrgSkill("meeting-notes", SKILL("meeting-notes"), me);
        await createOrgSkill("korean-commit", SKILL("korean-commit"), me);

        const first = await run(dm, { by: ME });

        expect(first.spec?.skills).toBeUndefined();
        expect(pluginSkillsOf(first)).toEqual(expect.arrayContaining(["korean-commit", "meeting-notes"]));
        expect((await dmToggles(editor, me))?.skills.filter((row) => ["korean-commit", "meeting-notes"].includes(row.name)).map((row) => [row.id, row.appId, row.on])).toEqual([
            ["korean-commit:korean-commit", "korean-commit", true],
            ["meeting-notes:meeting-notes", "meeting-notes", true],
        ]);

        expect(await setDmToggle(editor, { kind: "skill", id: "korean-commit:korean-commit" }, false, me)).toBe("saved");

        const narrowed = await run(dm, { by: ME });

        expect(pluginSkillsOf(narrowed)).not.toContain("korean-commit");
        expect(pluginSkillsOf(narrowed)).toContain("meeting-notes");
        // 다른 사람의 DM 에는 걸리지 않는다. 조직 앱도 사람마다라 동료는 제 목록에 추가한 뒤에 싣는다(2026-11-18)
        await addOrgApp("korean-commit", colleague);
        expect(pluginSkillsOf(await run(await dmOf(editor, colleague), { by: { userId: COLLEAGUE_USER.id, name: COLLEAGUE_USER.name } }))).toContain("korean-commit");
    });

    it("조직 앱을 끄면 그 안의 스킬이 모두 빠지고 후보에서도 사라진다. 스킬 하나만 끄면 그 스킬만 빠진다", async () =>
    {
        const SKILL = (name: string): string => `---\nname: ${name}\ndescription: 브리핑을 짓는다\n---\n본문`;
        const editor = await hired("브리핑");
        const dm = await dmOf(editor);
        const first = await createOrgSkill("brief-daily", SKILL("brief-daily"), me);
        const appId = first.ok ? first.value.skill.appId : "";

        await createOrgSkill("brief-weekly", SKILL("brief-weekly"), me, new Date(), appId);

        expect((await dmToggles(editor, me))?.apps.find((row) => row.id === appId)).toEqual({ kind: "app", id: appId, name: "brief-daily", on: true });

        expect(await setDmToggle(editor, { kind: "skill", id: `${appId}:brief-weekly` }, false, me)).toBe("saved");
        expect(pluginSkillsOf(await run(dm, { by: ME }))).toEqual(expect.arrayContaining(["brief-daily"]));
        expect(pluginSkillsOf(await run(dm, { by: ME }))).not.toContain("brief-weekly");

        expect(await setDmToggle(editor, { kind: "app", id: appId }, false, me)).toBe("saved");

        const narrowed = await run(dm, { by: ME });

        expect(pluginSkillsOf(narrowed)).not.toContain("brief-daily");
        expect((await dmToggles(editor, me))?.skills.filter((row) => row.appId === appId)).toEqual([]);
    });

    it("없는 배포 · 설치하지 않은 앱 · 없는 스킬을 끄려 하면 없는 것으로 답한다", async () =>
    {
        expect(await setDmToggle("없는-배포", { kind: "app", id: "notion" }, false, me)).toBe("missing");
        expect(await setDmToggle(cast.writer, { kind: "app", id: "nowhere" }, false, me)).toBe("missing");
        expect(await setDmToggle(cast.writer, { kind: "skill", id: "없는-앱:없는-스킬" }, false, me)).toBe("missing");
        expect(await setDmToggle(cast.writer, { kind: "skill", id: "notion" }, false, me)).toBe("missing");
        expect(await setDmToggle(cast.writer, { kind: "app", id: "notion" }, false, system)).toBe("missing");
        expect(await dmToggles("없는-배포", me)).toBeUndefined();
        expect(await dmToggles(cast.writer, system)).toBeUndefined();
    });
});

describe("채널의 켜기", () =>
{
    /** 팀 채널 본문에 뿌리 메시지를 남기고 그 아래 배포의 스레드 세션을 연다(턴은 실행하지 않는다) */
    const threadOf = async (teamId: string, instanceId: string): Promise<string> =>
    {
        const root = await me.store.addChannelMessage(me.tenantId, { id: crypto.randomUUID(), channel: { kind: "team", teamId }, author: { type: "user", userId: LOCAL_USER.id }, text: "정리해 줘", at: "2026-11-11T00:00:00.000Z" });

        return (await openInstanceSession(instanceId, system, { threadId: root?.id ?? "" }))?.id ?? "";
    };

    const channelOf = async (teamId: string, instanceId: string): Promise<string> => (await openInstanceSession(instanceId, system, { channel: { key: `team:${teamId}` } }))?.id ?? "";

    it("채널에서 아무것도 끄지 않으면 조직이 설치한 앱이 코디네이터의 채널 세션과 팀원의 스레드 세션 턴에 모두 실린다 — 붙이지 않아도", async () =>
    {
        // 보드는 어디에도 붙지 않았다
        for (const sessionId of [await channelOf(cast.team, cast.lead), await threadOf(cast.team, cast.lead)])
        {
            const ran = await run(sessionId, { inbound: { person: ME } });

            expect(serversOf(ran)).toEqual(expect.arrayContaining(["board", "notion", "slack"]));
            expect(ran.spec?.mcpServers.board).toMatchObject({ alwaysLoad: false });
        }
    });

    it("채널에서 끈 앱은 그 채널의 모든 턴에 실리지 않고, 다른 채널에는 실린다", async () =>
    {
        const other = (await createTeam("기획", me))?.id ?? "";

        await addTeamMember(other, { type: "instance", instanceId: cast.lead }, me);
        expect(await setChannelToggle({ kind: "team", teamId: cast.team }, { kind: "app", id: "board" }, false, me)).toBe("saved");

        for (const sessionId of [await channelOf(cast.team, cast.lead), await threadOf(cast.team, cast.lead)])
        {
            expect(serversOf(await run(sessionId, { inbound: { person: ME } }))).not.toContain("board");
        }

        expect(serversOf(await run(await channelOf(other, cast.lead), { inbound: { person: ME } }))).toContain("board");
        expect((await channelToggles({ kind: "team", teamId: cast.team }, me))?.apps.find((row) => row.id === "board")?.on).toBe(false);

        await setChannelToggle({ kind: "team", teamId: cast.team }, { kind: "app", id: "board" }, true, me);
    });

    it("채널의 켜기 설정은 채널의 목적을 고칠 수 있는 사람만 바꾼다. 구성원이 아니면 거절한다", async () =>
    {
        const scope = { kind: "team" as const, teamId: cast.team };

        // 동료는 공개 팀 채널을 보지만 팀원이 아니다
        expect((await channelToggles(scope, colleague))?.editable).toBe(false);
        expect(await setChannelToggle(scope, { kind: "app", id: "notion" }, false, colleague)).toBe("not-member");
        expect((await channelToggles(scope, me))?.editable).toBe(true);

        await addTeamMember(cast.team, { type: "user", userId: COLLEAGUE_USER.id }, me);

        expect(await setChannelToggle(scope, { kind: "app", id: "notion" }, false, colleague)).toBe("saved");
        expect((await channelToggles(scope, me))?.apps.find((row) => row.id === "notion")?.on).toBe(false);

        await setChannelToggle(scope, { kind: "app", id: "notion" }, true, colleague);
    });

    it("볼 수 없는 채널 · 설치하지 않은 앱을 끄려 하면 없는 것으로 답한다", async () =>
    {
        const hidden = (await createTeam("비밀", me, new Date(), { visibility: "private" }))?.id ?? "";

        expect(await channelToggles({ kind: "team", teamId: hidden }, colleague)).toBeUndefined();
        expect(await setChannelToggle({ kind: "team", teamId: hidden }, { kind: "app", id: "notion" }, false, colleague)).toBe("missing");
        expect(await setChannelToggle({ kind: "team", teamId: cast.team }, { kind: "app", id: "nowhere" }, false, me)).toBe("missing");
    });
});

describe("정의는 켜기의 대상이 아니다", () =>
{
    it("정의가 스킬을 적은 앱을 사람이 DM 에서 꺼도 그 스킬은 실린다. 앱 서버는 싣지 않는다", async () =>
    {
        const appId = `tidy-${crypto.randomUUID().slice(0, 8)}`;
        const bundle = zipSync({
            [`${appId}/plugin.json`]: strToU8(JSON.stringify({ name: appId, version: "1.0.0", extensions: { "os-playground": { displayName: "정리", permissions: [], supportEmail: "help@example.com" } } })),
            [`${appId}/mcp.json`]: strToU8(JSON.stringify({ mcpServers: { tidy: { type: "streamable-http", url: CLOSED } } })),
            [`${appId}/skills/tidy/SKILL.md`]: strToU8("---\nname: tidy\ndescription: 카드를 정리해요.\n---\n\n끝낸 카드를 삭제해요.\n"),
        });

        await savePublisherProfile({ displayName: "개발자" }, me);

        const uploaded = await uploadBundle(bundle, me);

        expect(uploaded.ok && (await installOwnVersion(uploaded.version.id, undefined, me)).ok).toBe(true);

        const config = { ...blankConfig("정리"), skills: [{ type: "custom" as const, skill_id: `${appId}:tidy` }] };
        const tidy = (await hire((await createAgent(config, me)).id, { name: "정리" }, me))?.id ?? "";

        await setDmToggle(tidy, { kind: "app", id: appId }, false, me);

        const ran = await run(await dmOf(tidy), { by: ME });

        expect(serversOf(ran)).not.toContain(appId);
        expect(pluginSkillsOf(ran)).toContain("tidy");
        expect(ran.options?.skills).toEqual([`${appId}:tidy`]);

        await removeApp(appId, me);
    });
});
