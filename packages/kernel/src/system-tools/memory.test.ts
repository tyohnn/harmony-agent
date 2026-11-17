import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

import { teamSlug } from "@os-playground/agents";

import { ensureTenant, LOCAL_USER, localConfig } from "../config";
import { readDriveFile } from "../drive";
import { addTeamMember, createTeam, setTeamLead } from "../teams";
import { hireInLedger } from "../testing/fixtures";
// ⚠ 그룹 모두(`./index`)를 먼저 읽는다. 채널 그룹을 먼저 읽으면 덜 읽힌 그룹을 호출한다
import { SYSTEM_TOOLS } from "./index";
import { MEMORY_TOOLS } from "./memory";
import { AGENT_MEMORY_READONLY, NO_FRONTMATTER, NO_PLACE, NOT_COORDINATOR } from "./memory-access";
import type { ToolCaller, ToolOutcome } from "./registry";

/**
 * 메모리 도구 그룹(2026-11-06). Anthropic API 의 memory tool(`memory_20250818`)의 명령(view · create · str_replace · insert · delete · rename)을
 * 도구 하나씩으로 연다. 경로는 자리(`/memories/project` · `/memories/team/<팀 슬러그>` · `/memories/agent` · `/memories/dm`)로 호출하고, 커널이 그 자리의
 * 드라이브 공간 `memory/` 로 옮긴다. 판정은 드라이브 API 그대로이고 도구가 더 지키는 것은 frontmatter · MEMORY.md 의 쓰는 이 · 크기다.
 *
 * 배포 팀장은 마케팅(공개) · 기밀(비공개) 팀의 팀장이고 카피는 두 팀의 팀원이다. 민지는 두 팀의 사람 팀원이다.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });

const cast = { lead: "", copy: "", marketing: "", secret: "", minji: "00000000-0000-4000-8000-0000000000c1" };

/** 팀의 메모리 자리 */
const root = (name: string, teamId: string): string => `/memories/team/${teamSlug(name, teamId)}`;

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

/** 그 배포가 연 세션 하나. 스레드를 주면 그 채널에, 연 사람을 주면 그 사람의 DM 에 선다 */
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

const threadIn = async (teamId: string): Promise<string> =>
    (await config.store.addChannelMessage(config.tenantId, { id: randomUUID(), channel: { kind: "team", teamId }, author: { type: "user", userId: LOCAL_USER.id }, text: "부탁해요", at: "2026-11-06T05:00:00.000Z" }))?.id ?? "";

beforeAll(async () =>
{
    await ensureTenant(config);
    cast.lead = await hireInLedger(config, "팀장");
    cast.copy = await hireInLedger(config, "카피");
    cast.marketing = (await createTeam("마케팅", config))?.id ?? "";
    cast.secret = (await createTeam("기밀", config, new Date(), { visibility: "private" }))?.id ?? "";
    await config.store.ensureMember(config.tenantId, { userId: cast.minji, role: "member", name: "민지" });

    for (const team of [cast.marketing, cast.secret])
    {
        for (const member of [{ type: "instance", instanceId: cast.lead } as const, { type: "instance", instanceId: cast.copy } as const, { type: "user", userId: cast.minji } as const])
        {
            await addTeamMember(team, member, config);
        }

        await setTeamLead(team, cast.lead, config);
    }
});

describe("메모리 도구 그룹", () =>
{
    it("명령마다 도구가 하나이고 묻지 않는 것은 view 와 search 뿐이다", () =>
    {
        expect(MEMORY_TOOLS.map((tool) => [tool.name, tool.readOnly, tool.access])).toEqual([
            ["memory.view", true, "deployment"],
            ["memory.search", true, "deployment"],
            ["memory.create", false, "deployment"],
            ["memory.str_replace", false, "deployment"],
            ["memory.insert", false, "deployment"],
            ["memory.delete", false, "deployment"],
            ["memory.rename", false, "deployment"],
        ]);
    });

    it("/memories 를 보면 이 세션의 자리를 받는다. 팀 채널의 스레드는 그 팀과 에이전트 자신이다", async () =>
    {
        const copy = await sessionOf(cast.copy, { threadId: await threadIn(cast.marketing) });

        expect(data(await call("memory.view", { path: "/memories" }, copy)).places).toEqual([
            { path: root("마케팅", cast.marketing), kind: "team" },
            { path: "/memories/agent", kind: "agent" },
        ]);
        expect(await call("memory.view", { path: "/memories/project" }, copy)).toEqual({ ok: false, message: NO_PLACE });
    });

    it("이름이 같은 팀이 둘이어도 슬러그(이름 + 팀 번호의 앞 여섯 자)로 따로 호출하고, 그 경로로 쓴 것은 그 팀의 공간에 선다", async () =>
    {
        const twin = (await createTeam("마케팅", config))?.id ?? "";

        await addTeamMember(twin, { type: "instance", instanceId: cast.copy }, config);

        const copy = await sessionOf(cast.copy, { threadId: await threadIn(twin) });

        expect(data(await call("memory.view", { path: "/memories" }, copy)).places).toEqual([
            { path: root("마케팅", twin), kind: "team" },
            { path: "/memories/agent", kind: "agent" },
        ]);
        expect(await call("memory.create", { path: `${root("마케팅", twin)}/twin.md`, file_text: NOTE }, copy)).toMatchObject({ ok: true });
        expect((await readDriveFile({ kind: "team", teamId: twin }, "memory/twin.md", { type: "user_actor", userId: LOCAL_USER.id }, config))?.content).toBe(NOTE);
        expect(await readDriveFile({ kind: "team", teamId: cast.marketing }, "memory/twin.md", { type: "user_actor", userId: LOCAL_USER.id }, config)).toBeUndefined();
    });

    it("다른 메모리 파일은 frontmatter 의 name · description 이 있어야 만든다. 만든 파일은 자리의 목록에 그 이름 · 설명과 함께 서고 본문은 view 로 연다", async () =>
    {
        const dm = await sessionOf(cast.copy, { openedBy: cast.minji });

        expect(await call("memory.create", { path: "/memories/dm/tone.md", file_text: "frontmatter 없이" }, dm)).toEqual({ ok: false, message: NO_FRONTMATTER });
        expect(await call("memory.create", { path: "/memories/dm/tone.md", file_text: NOTE }, dm)).toMatchObject({ ok: true, data: { path: "/memories/dm/tone.md", version: 1 } });
        expect(data(await call("memory.view", { path: "/memories/dm" }, dm)).files).toContainEqual(expect.objectContaining({ path: "/memories/dm/tone.md", name: "말투", description: "보고서의 말투" }));
        expect(data(await call("memory.view", { path: "/memories/dm/tone.md" }, dm))).toMatchObject({ path: "/memories/dm/tone.md", content: NOTE });
        expect(data(await call("memory.view", { path: "/memories/dm/tone.md", view_range: [5, 5] }, dm))).toMatchObject({ content: "보고서는 해요체로 쓴다." });
        expect((await readDriveFile({ kind: "dm", instanceId: cast.copy, userId: cast.minji }, "memory/tone.md", { type: "user_actor", userId: cast.minji }, config))?.content).toBe(NOTE);
    });

    it("str_replace 는 한 번만 나오는 텍스트를 바꾸고, insert 는 그 줄 뒤에 넣고, rename 은 옮기고, delete 는 삭제한다. 버전은 남는다", async () =>
    {
        const dm = await sessionOf(cast.copy, { openedBy: cast.minji });

        await call("memory.create", { path: "/memories/dm/plan.md", file_text: "---\nname: 계획\ndescription: 이번 주 할 일\n---\n- 초안" }, dm);

        expect(await call("memory.str_replace", { path: "/memories/dm/plan.md", old_str: "- 초안", new_str: "- 초안 쓰기" }, dm)).toMatchObject({ ok: true, data: { version: 2 } });
        expect(await call("memory.str_replace", { path: "/memories/dm/plan.md", old_str: "없는 글", new_str: "x" }, dm)).toMatchObject({ ok: false });
        expect(await call("memory.insert", { path: "/memories/dm/plan.md", insert_line: 5, insert_text: "- 검토 받기" }, dm)).toMatchObject({ ok: true, data: { version: 3 } });
        expect(data(await call("memory.view", { path: "/memories/dm/plan.md" }, dm)).content).toBe("---\nname: 계획\ndescription: 이번 주 할 일\n---\n- 초안 쓰기\n- 검토 받기");
        expect(await call("memory.rename", { old_path: "/memories/dm/plan.md", new_path: "/memories/dm/week.md" }, dm)).toMatchObject({ ok: true, data: { path: "/memories/dm/week.md" } });
        expect(await call("memory.view", { path: "/memories/dm/plan.md" }, dm)).toMatchObject({ ok: false });
        expect(await call("memory.delete", { path: "/memories/dm/week.md" }, dm)).toMatchObject({ ok: true });
        expect(await call("memory.view", { path: "/memories/dm/week.md" }, dm)).toMatchObject({ ok: false });
    });

    it("팀의 MEMORY.md 는 그 팀의 코디네이터(팀장)만 고치고, 약 2천 토큰을 넘으면 거절한다. 다른 팀원은 그 팀의 다른 메모리 파일에 쓴다", async () =>
    {
        const thread = await threadIn(cast.marketing);
        const copy = await sessionOf(cast.copy, { threadId: thread });
        const lead = await sessionOf(cast.lead, { threadId: thread });

        expect(await call("memory.create", { path: `${root("마케팅", cast.marketing)}/MEMORY.md`, file_text: "- 카피가 적음" }, copy)).toEqual({ ok: false, message: NOT_COORDINATOR });
        expect(await call("memory.create", { path: `${root("마케팅", cast.marketing)}/MEMORY.md`, file_text: "- 마감은 금요일" }, lead)).toMatchObject({ ok: true });
        expect(await call("memory.create", { path: `${root("마케팅", cast.marketing)}/MEMORY.md`, file_text: "가".repeat(1_500) }, lead)).toMatchObject({ ok: false });
        expect(await call("memory.create", { path: `${root("마케팅", cast.marketing)}/copy.md`, file_text: NOTE }, copy)).toMatchObject({ ok: true });
    });

    it("에이전트 메모리는 어느 대화에서도 쓰지 못하고 읽기만 한다. 공개 채널 · 비공개 채널 · DM 모두 거절하고 묻지도 않는다(보안 리뷰 2026-11-06)", async () =>
    {
        const sessions = [
            await sessionOf(cast.copy),
            await sessionOf(cast.copy, { threadId: await threadIn(cast.marketing) }),
            await sessionOf(cast.copy, { threadId: await threadIn(cast.secret) }),
            await sessionOf(cast.copy, { openedBy: cast.minji }),
        ];
        const tool = MEMORY_TOOLS.find((each) => each.name === "memory.create");

        for (const session of sessions)
        {
            expect(await call("memory.create", { path: "/memories/agent/tone.md", file_text: NOTE }, session)).toEqual({ ok: false, message: AGENT_MEMORY_READONLY });
            expect(await call("memory.create", { path: "/memories/agent/tone.md", file_text: NOTE }, { ...session, approved: true })).toEqual({ ok: false, message: AGENT_MEMORY_READONLY });
            expect(await tool?.widens({ path: "/memories/agent/tone.md", file_text: NOTE }, session, config)).toBeUndefined();
        }

        expect(data(await call("memory.view", { path: "/memories/agent" }, sessions[0]!)).files).toEqual([]);
    });

    it("비공개 채널의 대화는 그 채널의 메모리에 쓴다", async () =>
    {
        const copy = await sessionOf(cast.copy, { threadId: await threadIn(cast.secret) });

        expect(await call("memory.create", { path: `${root("기밀", cast.secret)}/secret.md`, file_text: NOTE }, copy)).toMatchObject({ ok: true });
    });

    it("DM 에서는 그 DM 의 메모리에 묻지 않고 쓴다", async () =>
    {
        const dm = await sessionOf(cast.copy, { openedBy: cast.minji });
        const tool = MEMORY_TOOLS.find((each) => each.name === "memory.create");

        expect(await call("memory.create", { path: "/memories/dm/likes.md", file_text: NOTE }, dm)).toMatchObject({ ok: true });
        expect(await tool?.widens({ path: "/memories/dm/likes2.md", file_text: NOTE }, dm, config)).toBeUndefined();
    });
});
