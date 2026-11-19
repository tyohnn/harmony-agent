import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

import { ensureTenant, LOCAL_USER, localConfig } from "../config";
import { readDriveFile, writeDriveFile } from "../drive";
import { inviteToProject } from "../projects";
import { addTeamMember, createTeam } from "../teams";
import { hireInLedger, projectInLedger } from "../testing/fixtures";
// ⚠ 묶음 모두(`./index`)를 먼저 읽는다. 채널 묶음을 먼저 읽으면 덜 읽힌 묶음을 호출한다
import { SYSTEM_TOOLS } from "./index";
import { MEMORY_TOOLS } from "./memory";
import { AGENT_MEMORY_READONLY, NO_AGENT_PLACE, NO_FRONTMATTER, NO_PLACE, NOT_COORDINATOR } from "./memory-access";
import { autoAllowed, type ToolCaller, type ToolOutcome } from "./registry";

/**
 * 메모리 도구 묶음(2026-11-06). Anthropic API 의 memory tool(`memory_20250818`)의 명령(view · create · str_replace · insert · delete · rename)을
 * 도구 하나씩으로 연다. 경로는 자리(`/memories/project` · `/memories/agent`, 2026-11-17 에 팀 · DM 자리를 걷었다)로 호출하고, 커널이 그 자리의
 * 드라이브 공간 `memory/` 로 옮긴다. 판정은 드라이브 API 그대로이고 도구가 더 지키는 것은 frontmatter · MEMORY.md 의 쓰는 이 · 크기다.
 *
 * 캠페인 · 기밀(비공개) 프로젝트는 이 조직의 사람이 열었고 코디네이터는 하모니다. 카피는 두 프로젝트에 참여한 배포된 에이전트이고, 마케팅 팀(옛 팀 채널)의
 * 팀원이다. 민지는 조직의 구성원이다.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });

const cast = { harmony: "", copy: "", campaign: "", secret: "", marketing: "", minji: "00000000-0000-4000-8000-0000000000c1" };

const call = async (name: string, input: Readonly<Record<string, unknown>>, caller: ToolCaller): Promise<ToolOutcome> =>
{
    const tool = SYSTEM_TOOLS.find((candidate) => candidate.name === name);

    if (tool === undefined)
    {
        throw new Error(`도구가 없다: ${name}`);
    }

    return tool.call(input, caller, config);
};

const data = (outcome: ToolOutcome): Readonly<Record<string, unknown>> => (outcome.ok ? outcome.data : { message: outcome.message });

const NOTE = "---\nname: 말투\ndescription: 보고서의 말투\n---\n보고서는 해요체로 쓴다.";

const me = { type: "user_actor", userId: LOCAL_USER.id } as const;

/** 그 배포된 에이전트가 연 세션 하나. 스레드를 주면 그 채널에, 연 사람만 주면 그 사람의 옛 DM 자리에 선다 */
const sessionOf = async (instanceId: string, seat: { readonly threadId?: string; readonly openedBy?: string } = {}): Promise<ToolCaller> =>
{
    const id = randomUUID();

    await config.store.createSession({
        id,
        tenantId: config.tenantId,
        header: { kind: "header", version: 1, prompt: "기억해 줘", model: "m", recordedAt: "2026-11-06T05:00:00.000Z", sdkVersion: "0" },
        createdAt: "2026-11-06T05:00:00.000Z",
        instanceId,
        ...seat,
    });

    return { sessionId: id, instanceId };
};

const threadIn = async (channel: { readonly kind: "team"; readonly teamId: string } | { readonly kind: "project"; readonly projectId: string }): Promise<string> =>
    (await config.store.addChannelMessage(config.tenantId, { id: randomUUID(), channel, author: { type: "user", userId: LOCAL_USER.id }, text: "부탁해요", at: "2026-11-06T05:00:00.000Z" }))?.id ?? "";

/** 그 프로젝트의 스레드에 선 세션 */
const inProject = async (instanceId: string, projectId: string = cast.campaign): Promise<ToolCaller> =>
    sessionOf(instanceId, { threadId: await threadIn({ kind: "project", projectId }), openedBy: LOCAL_USER.id });

beforeAll(async () =>
{
    await ensureTenant(config);
    cast.copy = await hireInLedger(config, "카피");

    const campaign = await projectInLedger("캠페인", config);
    const secret = await projectInLedger("기밀", config, { visibility: "private" });

    cast.campaign = campaign.id;
    cast.secret = secret.id;
    cast.harmony = campaign.coordinator.type === "instance" ? campaign.coordinator.instanceId : "";
    await inviteToProject(campaign.id, { type: "instance", instanceId: cast.copy }, config);
    await inviteToProject(secret.id, { type: "instance", instanceId: cast.copy }, config);
    cast.marketing = (await createTeam("마케팅", config))?.id ?? "";
    await addTeamMember(cast.marketing, { type: "instance", instanceId: cast.copy }, config);
    await config.store.ensureMember(config.tenantId, { userId: cast.minji, role: "member", name: "민지" });
});

describe("메모리 도구 묶음", () =>
{
    it("명령마다 도구가 하나이고 묻지 않는 것은 view · list · search 뿐이다", () =>
    {
        expect(MEMORY_TOOLS.map((tool) => [tool.name, tool.readOnly, tool.access])).toEqual([
            ["memory.view", true, "deployment"],
            ["memory.list", true, "deployment"],
            ["memory.search", true, "deployment"],
            ["memory.create", false, "deployment"],
            ["memory.str_replace", false, "deployment"],
            ["memory.insert", false, "deployment"],
            ["memory.delete", false, "deployment"],
            ["memory.rename", false, "deployment"],
        ]);
    });

    it("/memories 를 보면 이 세션의 자리를 받는다. 프로젝트의 스레드는 그 프로젝트와 에이전트 자신이고, team · dm 경로는 이 세션에 없는 자리다", async () =>
    {
        const copy = await inProject(cast.copy);

        expect(data(await call("memory.view", { path: "/memories" }, copy)).places).toEqual([
            { path: "/memories/project", kind: "project" },
            { path: "/memories/agent", kind: "agent" },
        ]);
        expect(await call("memory.view", { path: "/memories/dm" }, copy)).toEqual({ ok: false, message: NO_PLACE });
        expect(await call("memory.create", { path: "/memories/team/마케팅/tone.md", file_text: NOTE }, copy)).toEqual({ ok: false, message: NO_PLACE });
    });

    it("memory.list 는 두 자리의 파일을 이름 · 설명과 함께 돌려주고 묻지 않는다", async () =>
    {
        const project = await projectInLedger("목록", config);
        const harmony = project.coordinator.type === "instance" ? project.coordinator.instanceId : "";

        await inviteToProject(project.id, { type: "instance", instanceId: cast.copy }, config);

        const coordinator = await inProject(harmony, project.id);
        const copy = await inProject(cast.copy, project.id);

        await call("memory.create", { path: "/memories/project/MEMORY.md", file_text: "- 마감은 금요일" }, coordinator);
        await call("memory.create", { path: "/memories/project/tone.md", file_text: NOTE }, copy);
        await writeDriveFile({ kind: "project", projectId: project.id }, { path: "memory/.contested/tone.md", content: NOTE }, me, config);
        await writeDriveFile({ kind: "project", projectId: project.id }, { path: "메모.md", content: "메모리 밖" }, me, config);
        await writeDriveFile({ kind: "agent", instanceId: cast.copy }, { path: "memory/style.md", content: "---\nname: 문체\ndescription: 짧게 쓴다\n---\n짧게" }, me, config);

        expect(await call("memory.list", {}, copy)).toEqual({
            ok: true,
            data: {
                places: [
                    { path: "/memories/project", kind: "project", files: [{ path: "/memories/project/MEMORY.md" }, { path: "/memories/project/tone.md", name: "말투", description: "보고서의 말투" }] },
                    { path: "/memories/agent", kind: "agent", files: [{ path: "/memories/agent/style.md", name: "문체", description: "짧게 쓴다" }] },
                ],
            },
        });
        expect(data(await call("memory.list", { place: "agent" }, copy)).places).toEqual([{ path: "/memories/agent", kind: "agent", files: [{ path: "/memories/agent/style.md", name: "문체", description: "짧게 쓴다" }] }]);
        expect(autoAllowed(MEMORY_TOOLS)).toContain("mcp__os__memory_list");
    });

    it("다른 메모리 파일은 frontmatter 의 name · description 이 있어야 만든다. 만든 파일은 자리의 목록에 그 이름 · 설명과 함께 서고 본문은 view 로 연다", async () =>
    {
        const copy = await inProject(cast.copy);

        expect(await call("memory.create", { path: "/memories/project/tone.md", file_text: "frontmatter 없이" }, copy)).toEqual({ ok: false, message: NO_FRONTMATTER });
        expect(await call("memory.create", { path: "/memories/project/tone.md", file_text: NOTE }, copy)).toMatchObject({ ok: true, data: { path: "/memories/project/tone.md", version: 1 } });
        expect(data(await call("memory.view", { path: "/memories/project" }, copy)).files).toContainEqual(expect.objectContaining({ path: "/memories/project/tone.md", name: "말투", description: "보고서의 말투" }));
        expect(data(await call("memory.view", { path: "/memories/project/tone.md" }, copy))).toMatchObject({ path: "/memories/project/tone.md", content: NOTE });
        expect(data(await call("memory.view", { path: "/memories/project/tone.md", view_range: [5, 5] }, copy))).toMatchObject({ content: "보고서는 해요체로 쓴다." });
        expect((await readDriveFile({ kind: "project", projectId: cast.campaign }, "memory/tone.md", me, config))?.content).toBe(NOTE);
    });

    it("str_replace 는 한 번만 나오는 글을 바꾸고, insert 는 그 줄 뒤에 넣고, rename 은 옮기고, delete 는 삭제한다. 버전은 남는다", async () =>
    {
        const copy = await inProject(cast.copy);

        await call("memory.create", { path: "/memories/project/plan.md", file_text: "---\nname: 계획\ndescription: 이번 주 할 일\n---\n- 초안" }, copy);

        expect(await call("memory.str_replace", { path: "/memories/project/plan.md", old_str: "- 초안", new_str: "- 초안 쓰기" }, copy)).toMatchObject({ ok: true, data: { version: 2 } });
        expect(await call("memory.str_replace", { path: "/memories/project/plan.md", old_str: "없는 글", new_str: "x" }, copy)).toMatchObject({ ok: false });
        expect(await call("memory.insert", { path: "/memories/project/plan.md", insert_line: 5, insert_text: "- 검토 받기" }, copy)).toMatchObject({ ok: true, data: { version: 3 } });
        expect(data(await call("memory.view", { path: "/memories/project/plan.md" }, copy)).content).toBe("---\nname: 계획\ndescription: 이번 주 할 일\n---\n- 초안 쓰기\n- 검토 받기");
        expect(await call("memory.rename", { old_path: "/memories/project/plan.md", new_path: "/memories/project/week.md" }, copy)).toMatchObject({ ok: true, data: { path: "/memories/project/week.md" } });
        expect(await call("memory.view", { path: "/memories/project/plan.md" }, copy)).toMatchObject({ ok: false });
        expect(await call("memory.delete", { path: "/memories/project/week.md" }, copy)).toMatchObject({ ok: true });
        expect(await call("memory.view", { path: "/memories/project/week.md" }, copy)).toMatchObject({ ok: false });
    });

    it("프로젝트의 MEMORY.md 는 그 프로젝트의 코디네이터(하모니)만 고치고, 어림 2천 토큰을 넘으면 거절한다. 다른 에이전트는 그 프로젝트의 다른 메모리 파일에 쓴다", async () =>
    {
        const thread = await threadIn({ kind: "project", projectId: cast.campaign });
        const copy = await sessionOf(cast.copy, { threadId: thread, openedBy: LOCAL_USER.id });
        const harmony = await sessionOf(cast.harmony, { threadId: thread, openedBy: LOCAL_USER.id });

        expect(await call("memory.create", { path: "/memories/project/MEMORY.md", file_text: "- 카피가 적음" }, copy)).toEqual({ ok: false, message: NOT_COORDINATOR });
        expect(await call("memory.create", { path: "/memories/project/MEMORY.md", file_text: "- 마감은 금요일" }, harmony)).toMatchObject({ ok: true });
        expect(await call("memory.create", { path: "/memories/project/MEMORY.md", file_text: "가".repeat(1_500) }, harmony)).toMatchObject({ ok: false });
        expect(await call("memory.create", { path: "/memories/project/copy.md", file_text: NOTE }, copy)).toMatchObject({ ok: true });
    });

    it("에이전트 메모리는 어느 대화에서도 쓰지 못하고 읽기만 한다. 프로젝트 · 비공개 프로젝트 · 옛 팀 채널 · 사람이 연 세션 모두 거절한다(보안 리뷰 2026-11-06)", async () =>
    {
        const sessions = [
            await sessionOf(cast.copy),
            await inProject(cast.copy),
            await inProject(cast.copy, cast.secret),
            await sessionOf(cast.copy, { threadId: await threadIn({ kind: "team", teamId: cast.marketing }) }),
            await sessionOf(cast.copy, { openedBy: cast.minji }),
        ];
        for (const session of sessions)
        {
            expect(await call("memory.create", { path: "/memories/agent/tone.md", file_text: NOTE }, session)).toEqual({ ok: false, message: AGENT_MEMORY_READONLY });
        }

        expect(data(await call("memory.view", { path: "/memories/agent" }, sessions[0]!)).files).not.toContainEqual(expect.objectContaining({ path: "/memories/agent/tone.md" }));
    });

    it("하모니의 세션은 프로젝트 메모리만 갖는다. /memories 와 memory.list 는 프로젝트 자리만 싣고, /memories/agent 를 보거나 쓰면 에이전트 메모리가 없다고 거절한다(2026-11-19)", async () =>
    {
        const harmony = await inProject(cast.harmony);

        expect(data(await call("memory.view", { path: "/memories" }, harmony)).places).toEqual([{ path: "/memories/project", kind: "project" }]);
        expect((data(await call("memory.list", {}, harmony)).places as ReadonlyArray<{ readonly kind: string }>).map((place) => place.kind)).toEqual(["project"]);
        expect(data(await call("memory.list", { place: "agent" }, harmony)).places).toEqual([]);
        expect(await call("memory.view", { path: "/memories/agent" }, harmony)).toEqual({ ok: false, message: NO_AGENT_PLACE });
        expect(await call("memory.create", { path: "/memories/agent/tone.md", file_text: NOTE }, harmony)).toEqual({ ok: false, message: NO_AGENT_PLACE });
        expect(await call("memory.rename", { old_path: "/memories/project/a.md", new_path: "/memories/agent/a.md" }, harmony)).toMatchObject({ ok: false });
        expect(await call("memory.view", { path: "/memories/dm" }, harmony)).toEqual({ ok: false, message: NO_PLACE });
    });

    it("비공개 프로젝트의 대화는 그 프로젝트의 메모리에 쓴다", async () =>
    {
        const copy = await inProject(cast.copy, cast.secret);

        expect(await call("memory.create", { path: "/memories/project/secret.md", file_text: NOTE }, copy)).toMatchObject({ ok: true });
        expect((await readDriveFile({ kind: "project", projectId: cast.secret }, "memory/secret.md", me, config))?.content).toBe(NOTE);
    });

    it("옛 팀 채널과 사람이 연 세션에는 쓸 메모리 자리가 없다. /memories/team · /memories/dm 에 쓰면 이 세션에 없는 자리라고 거절한다", async () =>
    {
        const team = await sessionOf(cast.copy, { threadId: await threadIn({ kind: "team", teamId: cast.marketing }) });
        const person = await sessionOf(cast.copy, { openedBy: cast.minji });

        expect(data(await call("memory.view", { path: "/memories" }, team)).places).toEqual([{ path: "/memories/agent", kind: "agent" }]);
        expect(await call("memory.create", { path: "/memories/team/마케팅/tone.md", file_text: NOTE }, team)).toEqual({ ok: false, message: NO_PLACE });
        expect(await call("memory.create", { path: "/memories/dm/likes.md", file_text: NOTE }, person)).toEqual({ ok: false, message: NO_PLACE });
    });
});
