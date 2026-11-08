import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig } from "@os-playground/agents";

import { randomUUID } from "node:crypto";

import { LOCAL_USER, type KernelConfig } from "../config";
import { createAgent, hire } from "../instances";
import { addTeamMember, createTeam } from "../teams";
import { archiveOrgSkill, createOrgSkill, decideOrgSkillVersion, listOrgSkills, PENDING_PROPOSAL_LIMIT } from "../org-skills";
import { sessionInLedger } from "../testing/fixtures";
import { tempRoot, type TempRoot } from "../testing/root";
import { DM_PROPOSAL, PRIVATE_PROPOSAL, skillPropose } from "./skill";

/**
 * 독립 스킬의 새 판 제안(`skill.propose`, 2026-11-06). 에이전트는 제안만 하고 사람이 승인해야 지금 판이 된다.
 */
const body = (name: string, text = "본문"): string => `---\nname: ${name}\ndescription: 한국어 커밋 메시지를 쓴다\n---\n${text}`;
let temp: TempRoot;
let config: KernelConfig;
let deployment = "";
let caller: { readonly sessionId: string; readonly instanceId: string };

beforeAll(async () =>
{
    temp = tempRoot("kernel-skill-propose-");
    config = temp.config;
    deployment = (await hire((await createAgent(blankConfig("비서"), config)).id, { name: "비서" }, config))?.id ?? "";
    caller = { sessionId: await sessionInLedger(config, deployment), instanceId: deployment };
});

afterAll(() => temp.cleanup());

const created = async (name: string): Promise<string> =>
{
    const result = await createOrgSkill(name, body(name), config);

    return result.ok ? result.value.skill.id : "";
};

describe("skill.propose", () =>
{
    it("이미 있는 스킬의 새 판을 제안으로 세우고, 승인 전에는 지금 판이 바뀌지 않는다", async () =>
    {
        const id = await created("korean-commit");
        const outcome = await skillPropose.call({ name: "korean-commit", content: body("korean-commit", "에이전트가 고친 본문") }, caller, config);

        expect(outcome).toMatchObject({ ok: true, data: { skill: "korean-commit", version: 2, status: "proposed" } });
        expect((await listOrgSkills(config)).find((row) => row.skill.id === id)).toMatchObject({ current: 1, pending: 1 });
    });

    it("사람이 승인하면 지금 판이 된다. 에이전트가 승인하는 길은 없다", async () =>
    {
        const id = await created("review-notes");

        await skillPropose.call({ name: "review-notes", content: body("review-notes", "고친 본문") }, caller, config);
        await decideOrgSkillVersion(id, 2, "approved", config);

        expect((await listOrgSkills(config)).find((row) => row.skill.id === id)).toMatchObject({ current: 2, pending: 0 });
    });

    it("없는 스킬은 새로 만들지 못한다. 스킬을 만드는 일은 사람만 한다", async () =>
    {
        expect(await skillPropose.call({ name: "no-such-skill", content: body("no-such-skill") }, caller, config)).toMatchObject({ ok: false });
    });

    it("보관한 스킬에는 제안하지 못하고 SKILL.md 모양이 아닌 글은 받지 않는다", async () =>
    {
        const archivedId = await created("old-skill");

        await created("shape-skill");
        await archiveOrgSkill(archivedId, config);

        expect(await skillPropose.call({ name: "old-skill", content: body("old-skill") }, caller, config)).toMatchObject({ ok: false });
        expect(await skillPropose.call({ name: "shape-skill", content: "그냥 글" }, caller, config)).toMatchObject({ ok: false });
        expect(await skillPropose.call({ name: "shape-skill", content: body("other-name") }, caller, config)).toMatchObject({ ok: false });
    });

    it("기다리는 제안이 한도에 닿으면 더 받지 않고, 사람이 정하면 다시 받는다", async () =>
    {
        const id = await created("flooded");

        for (let index = 0; index < PENDING_PROPOSAL_LIMIT; index += 1)
        {
            expect(await skillPropose.call({ name: "flooded", content: body("flooded", `제안 ${index}`) }, caller, config)).toMatchObject({ ok: true });
        }

        expect(await skillPropose.call({ name: "flooded", content: body("flooded", "넘치는 제안") }, caller, config)).toMatchObject({ ok: false });

        await decideOrgSkillVersion(id, 2, "rejected", config);

        expect(await skillPropose.call({ name: "flooded", content: body("flooded", "다시 낸 제안") }, caller, config)).toMatchObject({ ok: true });
    });

    it("올린 이는 부른 배포이고, 다른 조직의 스킬은 찾지 못한다", async () =>
    {
        const id = await created("authored");

        await skillPropose.call({ name: "authored", content: body("authored", "제안") }, caller, config);

        expect((await config.store.listSkillVersions(config.tenantId, id)).find((each) => each.version === 2)?.authoredBy).toEqual({ type: "instance", instanceId: deployment });
        expect(await skillPropose.call({ name: "authored", content: body("authored") }, caller, { ...config, tenantId: "other-tenant" })).toMatchObject({ ok: false });
    });

    it("곁의 글 파일을 함께 내면 폴더로 서고, 경로가 서지 않거나 SKILL.md 를 files 에 넣으면 받지 않는다", async () =>
    {
        const id = await created("with-files");
        const outcome = await skillPropose.call({ name: "with-files", content: body("with-files"), files: [{ path: "scripts/run.sh", content: "echo 안녕" }] }, caller, config);

        expect(outcome).toMatchObject({ ok: true, data: { version: 2 } });
        expect((await config.store.getSkillVersion(config.tenantId, id, 2))?.files.map((file) => file.path)).toEqual(["SKILL.md", "scripts/run.sh"]);
        expect(await skillPropose.call({ name: "with-files", content: body("with-files"), files: [{ path: "../escape.sh", content: "x" }] }, caller, config)).toMatchObject({ ok: false });
        expect(await skillPropose.call({ name: "with-files", content: body("with-files"), files: [{ path: "SKILL.md", content: "x" }] }, caller, config)).toMatchObject({ ok: false });
    });
});

describe("skill.propose 는 제안을 조직의 누구나 읽으므로 지금 대화의 청중을 본다(Vercel 보안 리뷰 #30)", () =>
{
    /** 그 배포가 연 세션 하나. 스레드를 주면 그 채널에, 연 사람을 주면 그 사람의 DM 에 선다 */
    const seated = async (seat: { readonly threadId?: string; readonly openedBy?: string }): Promise<{ readonly sessionId: string; readonly instanceId: string }> =>
    {
        const id = randomUUID();

        await config.store.createSession({
            id,
            tenantId: config.tenantId,
            header: { kind: "header", version: 1, prompt: "스킬을 고쳐 줘", model: "m", recordedAt: "2026-11-08T00:00:00.000Z", sdkVersion: "0" },
            createdAt: "2026-11-08T00:00:00.000Z",
            instanceId: deployment,
            ...seat,
        });

        return { sessionId: id, instanceId: deployment };
    };

    const threadIn = async (visibility: "public" | "private"): Promise<string> =>
    {
        const team = (await createTeam(`${visibility}-${randomUUID().slice(0, 6)}`, config, new Date(), { visibility }))?.id ?? "";

        await addTeamMember(team, { type: "instance", instanceId: deployment }, config);

        return (await config.store.addChannelMessage(config.tenantId, { id: randomUUID(), channel: { kind: "team", teamId: team }, author: { type: "user", userId: LOCAL_USER.id }, text: "스킬 이야기", at: "2026-11-08T00:00:00.000Z" }))?.id ?? "";
    };

    it("비공개 채널의 차례는 묻지 않고 거절하고 제안을 세우지 않는다", async () =>
    {
        const id = await created("private-reach");
        const secret = await seated({ threadId: await threadIn("private") });

        expect(await skillPropose.widens({ name: "private-reach", content: body("private-reach") }, secret, config)).toBeUndefined();
        expect(await skillPropose.call({ name: "private-reach", content: body("private-reach", "기밀 회의의 내용") }, secret, config)).toEqual({ ok: false, message: PRIVATE_PROPOSAL });
        expect((await listOrgSkills(config)).find((row) => row.skill.id === id)).toMatchObject({ pending: 0 });
    });

    it("공개 채널의 차례는 묻지 않고 제안한다", async () =>
    {
        await created("public-reach");
        const open = await seated({ threadId: await threadIn("public") });

        expect(await skillPropose.widens({ name: "public-reach", content: body("public-reach") }, open, config)).toBeUndefined();
        expect(await skillPropose.call({ name: "public-reach", content: body("public-reach", "고친 본문") }, open, config)).toMatchObject({ ok: true });
    });

    it("DM 의 차례는 그 사람에게 묻고, 허락받은 호출만 제안한다", async () =>
    {
        const id = await created("dm-reach");
        const dm = await seated({ openedBy: LOCAL_USER.id });

        expect(await skillPropose.widens({ name: "dm-reach", content: body("dm-reach") }, dm, config)).toEqual({ widening: { place: "org-skill", name: "dm-reach" }, refusal: DM_PROPOSAL });
        expect(await skillPropose.call({ name: "dm-reach", content: body("dm-reach", "DM 에서 들은 것") }, dm, config)).toEqual({ ok: false, message: DM_PROPOSAL });
        expect((await listOrgSkills(config)).find((row) => row.skill.id === id)).toMatchObject({ pending: 0 });
        expect(await skillPropose.call({ name: "dm-reach", content: body("dm-reach", "허락받은 본문") }, { ...dm, approved: true }, config)).toMatchObject({ ok: true });
    });
});
