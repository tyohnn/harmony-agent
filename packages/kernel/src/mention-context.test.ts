import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig, type Principal } from "@os-playground/agents";

import { alwaysLoadOf } from "./app-turn";
import { kernelFor, localConfig, type KernelConfig } from "./config";
import { sendToDm } from "./dm";
import { writeDriveFile } from "./drive";
import { whenIdle } from "./idle";
import { createAgent, hire } from "./instances";
import { mentionCandidates, mentionContext } from "./mention-context";
import { flushSession, forgetSessions, startInstanceSession } from "./sessions";
import { createTeam } from "./teams";

/**
 * 멘션의 문맥(2026-11-08). 사람이 `@` 로 선택한 파일 · 채널 · 앱을 DM 에서만 그 사람의 범위로 넣는다.
 * DM 을 연 사람은 구성원 이서연이고, 비공개 팀은 소유자 김지수만 구성원이다.
 */
let root = "";
let jisu: KernelConfig;
let seoyeon: KernelConfig;
let deploymentId = "";
let open = { id: "", key: "" };
let secret = { id: "", key: "" };
const previous = { workspaces: process.env.KERNEL_WORKSPACES, homes: process.env.KERNEL_HOMES, seats: process.env.KERNEL_SEATS };

const NOW = new Date("2026-11-08T09:00:00.000Z");
const SEOYEON = "00000000-0000-4000-8000-0000000005b2";

beforeAll(async () =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-mentions-"));
    process.env.KERNEL_WORKSPACES = join(root, "workspaces");
    process.env.KERNEL_HOMES = join(root, "homes");
    process.env.KERNEL_SEATS = join(root, "seats");
    writeFileSync(join(root, "turbo.json"), "{}");
    mkdirSync(join(root, "examples", "sample-project"), { recursive: true });
    writeFileSync(join(root, "examples", "sample-project", "README.md"), "# 본보기\n");
    mkdirSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk"), { recursive: true });
    writeFileSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk", "package.json"), JSON.stringify({ version: "0.0.0" }));
    mkdirSync(join(root, "recordings"));

    jisu = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }, root);

    const person: Principal = { kind: "person", userId: SEOYEON, name: "이서연", role: "member" };

    seoyeon = kernelFor(jisu.tenantId, person, jisu);
    await jisu.store.ensureMember(jisu.tenantId, { userId: SEOYEON, role: "member", name: "이서연" }, NOW.toISOString());

    const agent = await createAgent(blankConfig("하모니"), jisu, NOW);

    deploymentId = (await hire(agent.id, { name: "하모니" }, jisu, NOW))?.id ?? "";

    const opened = await createTeam("마케팅", jisu, NOW, { purpose: "캠페인을 만든다" });
    const closed = await createTeam("경영", jisu, NOW, { visibility: "private", purpose: "비밀" });

    open = { id: opened?.id ?? "", key: `team:${opened?.id ?? ""}` };
    secret = { id: closed?.id ?? "", key: `team:${closed?.id ?? ""}` };
    await writeDriveFile({ kind: "team", teamId: open.id }, { path: "brief.md", content: "가을 캠페인 초안" }, { type: "user_actor", userId: jisu.principal.kind === "person" ? jisu.principal.userId : "" }, jisu, NOW);
    await writeDriveFile({ kind: "team", teamId: secret.id }, { path: "money.md", content: "비밀 숫자" }, { type: "user_actor", userId: jisu.principal.kind === "person" ? jisu.principal.userId : "" }, jisu, NOW);
    await jisu.store.addChannelMessage(jisu.tenantId, { id: randomUUID(), channel: { kind: "team", teamId: open.id }, author: { type: "user", userId: SEOYEON }, text: "이번 주 안에 초안을 내요", at: NOW.toISOString() });
    await jisu.store.addChannelMessage(jisu.tenantId, { id: randomUUID(), channel: { kind: "team", teamId: secret.id }, author: { type: "user", userId: SEOYEON }, text: "비밀 회의", at: NOW.toISOString() });
});

afterAll(() =>
{
    forgetSessions();
    rmSync(root, { recursive: true, force: true });

    for (const [name, value] of [["KERNEL_WORKSPACES", previous.workspaces], ["KERNEL_HOMES", previous.homes], ["KERNEL_SEATS", previous.seats]] as const)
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

/** 이서연의 DM 을 연다 */
const seoyeonDm = async (): Promise<string> =>
{
    const started = await sendToDm(deploymentId, { text: "안녕" }, seoyeon);
    const id = typeof started === "object" ? started.id : "";

    await whenIdle(id);
    await flushSession(id);

    return id;
};

const jisuId = (): string => (jisu.principal.kind === "person" ? jisu.principal.userId : "");

describe("멘션의 문맥", () =>
{
    it("멘션한 파일은 DM 을 연 사람이 읽을 수 있을 때만 그 턴에 들어간다. 못 읽는 파일은 넣지 않고 그 사실만 알린다", async () =>
    {
        const dm = await seoyeonDm();
        const found = await mentionContext([
            { kind: "file", space: open.key, path: "brief.md", label: "brief.md" },
            { kind: "file", space: secret.key, path: "money.md", label: "money.md" },
        ], dm, SEOYEON, seoyeon);

        expect(found.text).toContain("가을 캠페인 초안");
        expect(found.text).toContain("「money.md」: 읽을 수 없어 싣지 않았다");
        expect(found.text).not.toContain("비밀 숫자");
    });

    it("멘션한 채널은 그 사람이 볼 수 있을 때만 목적과 최근 본문이 들어간다. 비공개 채널은 구성원이 아니면 없는 것이다", async () =>
    {
        const dm = await seoyeonDm();
        const found = await mentionContext([
            { kind: "channel", channel: open.key, label: "마케팅" },
            { kind: "channel", channel: secret.key, label: "경영" },
        ], dm, SEOYEON, seoyeon);

        expect(found.text).toContain("목적: 캠페인을 만든다");
        expect(found.text).toContain("이서연: 이번 주 안에 초안을 내요");
        expect(found.text).toContain("「경영」: 볼 수 없어 싣지 않았다");
        expect(found.text).not.toContain("비밀 회의");
    });

    it("DM 을 연 사람이 아닌 이(남의 DM 을 보는 소유자)가 보낸 메시지의 멘션은 넣지 않는다", async () =>
    {
        const dm = await seoyeonDm();
        const found = await mentionContext([{ kind: "file", space: open.key, path: "brief.md", label: "brief.md" }], dm, jisuId(), seoyeon);

        expect(found).toEqual({ dm: true, apps: new Set() });
    });

    it("에이전트 · DM 공간의 파일은 멘션해도 넣지 않는다. 선택할 수 있는 공간은 팀 · 프로젝트 · 공용이다", async () =>
    {
        const dm = await seoyeonDm();
        const found = await mentionContext([{ kind: "file", space: `dm:${deploymentId}:${SEOYEON}`, path: "memory/MEMORY.md", label: "MEMORY.md" }], dm, SEOYEON, seoyeon);

        expect(found.text).toContain("「MEMORY.md」: 읽을 수 없어 싣지 않았다");
    });

    it("DM 이 아닌 세션의 멘션은 넣지 않는다. 청중이 넓어 사람의 자격으로 읽으면 다른 사람에게 샌다", async () =>
    {
        const run = await startInstanceSession(deploymentId, { text: "안녕" }, jisu, { run: true });
        const id = run?.id ?? "";

        await whenIdle(id);

        const found = await mentionContext([{ kind: "file", space: open.key, path: "brief.md", label: "brief.md" }], id, jisuId(), jisu);

        expect(found).toEqual({ dm: false, apps: new Set() });
    });

    it("멘션은 사람의 메시지에 담겨 녹화와 재생에서 같은 말로 남는다. 읽은 텍스트는 이벤트에 적지 않는다", async () =>
    {
        const dm = await seoyeonDm();
        const mention = { kind: "file" as const, space: open.key, path: "brief.md", label: "brief.md" };

        await sendToDm(deploymentId, { text: "이거 봐 줘", mentions: [mention] }, seoyeon);
        await whenIdle(dm);
        await flushSession(dm);

        const said = (await jisu.store.readEvents(dm)).map((entry) => entry.event).filter((event) => event.kind === "user.said").at(-1);

        expect(said).toMatchObject({ text: "이거 봐 줘", mentions: [mention] });
        expect(JSON.stringify(said)).not.toContain("가을 캠페인 초안");
    });
});

describe("멘션의 후보", () =>
{
    it("「@」 목록에는 그 사람이 읽을 수 있는 파일과 볼 수 있는 채널만 선다. 비공개 팀의 파일과 채널은 구성원이 아니면 없다", async () =>
    {
        const found = await mentionCandidates(seoyeon);

        expect(found).toContainEqual(expect.objectContaining({ kind: "file", space: open.key, path: "brief.md" }));
        expect(found).toContainEqual(expect.objectContaining({ kind: "channel", channel: open.key, label: "마케팅" }));
        expect(found.some((item) => item.kind === "file" && item.space === secret.key)).toBe(false);
        expect(found.some((item) => item.kind === "channel" && item.channel === secret.key)).toBe(false);
    });

    it("사람이 아니면 후보가 없다", async () =>
    {
        expect(await mentionCandidates(kernelFor(jisu.tenantId, { kind: "system", via: "schedule" }, jisu))).toEqual([]);
    });
});

describe("DM 의 앱 로드하기", () =>
{
    it("DM 에서 설치한 앱은 도구 검색 뒤로 미루고, 멘션한 앱만 그 턴에 곧바로 로드한다", () =>
    {
        const none = new Set<string>();

        expect(alwaysLoadOf("todo", { eager: none })).toBe(false);
        expect(alwaysLoadOf("todo", { eager: new Set(["todo"]) })).toBe(true);
    });

    it("채널 세션의 앱도 모두 도구 검색 뒤로 미룬다. 곧바로 로드하는 것은 @ 로 선택한 앱뿐이다", () =>
    {
        const none = new Set<string>();

        expect(alwaysLoadOf("todo", { eager: none })).toBe(false);
        expect(alwaysLoadOf("notion", { eager: none })).toBe(false);
    });
});
