import type { AppManifest } from "@os-playground/apps";
import { expect, it } from "vitest";

import type { AttachItem, AttachTarget } from "./attachment";
import { coordinatorIn } from "./contract-fixtures";
import type { SkillReview } from "./skill-review";
import type { Store } from "./store";

/**
 * 장부 계약 가운데 붙이기와 독립 스킬(2026-11-06). `storeContract` 가 같은 묶음 안에서 부른다.
 *
 * ⚠ 장부는 참조가 맞는지만 지킨다. 누가 붙일 수 있는지(`attachVerdict`)와 스킬의 글이 서는지(`skillIssue`)는 도메인이 판정한다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => `2026-11-06T01:${String(minute).padStart(2, "0")}:00.000Z`;

const manifest = (appId: string): AppManifest => ({ id: appId, name: appId, server: { url: `http://127.0.0.1:3820/${appId}/mcp` }, permissions: [] });

const app = (appId: string): AttachItem => ({ kind: "app", appId });

const skillItem = (skillId: string): AttachItem => ({ kind: "skill", skillId });

const content = (name: string): string => `---\nname: ${name}\ndescription: 설명\n---\n본문`;

/** 조직에 사람 하나를 세우고 그 번호를 돌려준다 */
const person = async (store: Store, tenantId: string): Promise<string> => (await store.ensureMember(tenantId, { userId: id(), role: "member", name: "지수" })).userId;

interface Setting
{
    readonly team: AttachTarget;
    readonly project: AttachTarget;
    readonly agent: AttachTarget;
    readonly appId: string;
    readonly userId: string;
}

/** 조직에 팀 · 프로젝트 · 배포 · 앱 · 사람을 하나씩 세운다 */
const setting = async (store: Store, tenantId: string): Promise<Setting> =>
{
    const team = await store.createTeam(tenantId, { id: id(), name: "마케팅", createdAt: at(0) });
    const coordinator = await coordinatorIn(store, tenantId);
    const project = await store.createProject(tenantId, { id: id(), name: "캠페인", createdAt: at(0), pinned: false, teamIds: [team.id], originTeamId: team.id, coordinator });
    const appId = `app-${id().slice(0, 8)}`;

    await store.saveAppInstallation(tenantId, { manifest: manifest(appId), now: at(0) });

    return {
        team: { kind: "team", teamId: team.id },
        project: { kind: "project", projectId: project?.id ?? "" },
        agent: { kind: "agent", instanceId: coordinator.instanceId },
        appId,
        userId: await person(store, tenantId),
    };
};

export const attachmentContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    it("붙인 줄은 자리와 붙인 것마다 하나이고, 다시 붙이면 처음 붙인 줄을 그대로 돌려준다", async () =>
    {
        const store = await ready();
        const set = await setting(store, A);
        const first = await store.attach(A, { target: set.team, item: app(set.appId), attachedBy: set.userId, attachedAt: at(1) });

        expect(first).toEqual({ tenantId: A, target: set.team, item: app(set.appId), attachedBy: set.userId, attachedAt: at(1) });

        const again = await store.attach(A, { target: set.team, item: app(set.appId), attachedBy: set.userId, attachedAt: at(2) });

        expect(again).toEqual(first);
        expect(await store.listAttachments(A, { target: set.team })).toEqual([first]);
    });

    it("팀 · 프로젝트 · 배포 어디에든 앱과 스킬을 붙이고, 자리나 붙인 것으로 좁혀 읽는다", async () =>
    {
        const store = await ready();
        const set = await setting(store, A);
        const skill = await store.createSkill(A, { id: id(), name: `s-${id().slice(0, 8)}`, createdBy: set.userId, createdAt: at(1) });
        const skillId = typeof skill === "object" ? skill.id : "";

        await store.addSkillVersion(A, skillId, { files: [], content: content("x"), description: "설명", authoredBy: { type: "user", userId: set.userId }, now: at(1) });
        await store.attach(A, { target: set.team, item: app(set.appId), attachedAt: at(1) });
        await store.attach(A, { target: set.project, item: app(set.appId), attachedAt: at(2) });
        await store.attach(A, { target: set.agent, item: skillItem(skillId), attachedAt: at(3) });

        expect((await store.listAttachments(A)).map((row) => row.target.kind)).toEqual(["team", "project", "agent"]);
        expect((await store.listAttachments(A, { target: set.project })).map((row) => row.item)).toEqual([app(set.appId)]);
        expect((await store.listAttachments(A, { item: app(set.appId) })).map((row) => row.target.kind)).toEqual(["team", "project"]);
        expect((await store.listAttachments(A, { item: skillItem(skillId) })).map((row) => row.target.kind)).toEqual(["agent"]);
    });

    it("이 조직의 자리와 이 조직이 설치한 앱 · 보관하지 않은 스킬에만 붙이고, 붙인 사람은 이 조직의 사람이어야 한다", async () =>
    {
        const store = await ready();
        const set = await setting(store, A);
        const other = await setting(store, B);

        expect(await store.attach(A, { target: { kind: "team", teamId: id() }, item: app(set.appId), attachedAt: at(1) })).toBeUndefined();
        expect(await store.attach(A, { target: other.team, item: app(set.appId), attachedAt: at(1) })).toBeUndefined();
        expect(await store.attach(A, { target: other.agent, item: app(set.appId), attachedAt: at(1) })).toBeUndefined();
        expect(await store.attach(A, { target: set.team, item: app("설치하지-않음"), attachedAt: at(1) })).toBeUndefined();
        expect(await store.attach(A, { target: set.team, item: app(other.appId), attachedAt: at(1) })).toBeUndefined();
        expect(await store.attach(A, { target: set.team, item: skillItem(id()), attachedAt: at(1) })).toBeUndefined();
        expect(await store.attach(A, { target: set.team, item: app(set.appId), attachedBy: other.userId, attachedAt: at(1) })).toBeUndefined();
        expect(await store.listAttachments(A)).toEqual([]);
    });

    it("뗀 줄은 다시 읽히지 않고, 다시 떼면 거짓이며, 다른 조직의 줄은 읽거나 떼지 못한다", async () =>
    {
        const store = await ready();
        const set = await setting(store, A);

        await store.attach(A, { target: set.team, item: app(set.appId), attachedAt: at(1) });

        expect(await store.listAttachments(B)).toEqual([]);
        expect(await store.detach(B, set.team, app(set.appId))).toBe(false);
        expect(await store.detach(A, set.team, app(set.appId))).toBe(true);
        expect(await store.detach(A, set.team, app(set.appId))).toBe(false);
        expect(await store.listAttachments(A, { target: set.team })).toEqual([]);
    });

    it("앱의 설치를 지우면 그 앱에 붙인 줄도 사라지고, 다시 설치해도 돌아오지 않는다", async () =>
    {
        const store = await ready();
        const set = await setting(store, A);

        await store.attach(A, { target: set.team, item: app(set.appId), attachedAt: at(1) });
        await store.attach(A, { target: set.agent, item: app(set.appId), attachedAt: at(2) });
        await store.deleteAppInstallation(A, set.appId);

        expect(await store.listAttachments(A)).toEqual([]);

        await store.saveAppInstallation(A, { manifest: manifest(set.appId), now: at(3) });

        expect(await store.listAttachments(A)).toEqual([]);
    });

    it("스킬은 조직 안에서 이름 하나에 하나이고, 이름은 보관한 뒤에도 쓰인 것으로 본다", async () =>
    {
        const store = await ready();
        const userId = await person(store, A);
        const name = `s-${id().slice(0, 8)}`;
        const first = await store.createSkill(A, { id: id(), name, createdBy: userId, createdAt: at(1) });

        expect(first).toEqual({ id: typeof first === "object" ? first.id : "", tenantId: A, name, createdBy: userId, createdAt: at(1), archived: false });
        expect(await store.createSkill(A, { id: id(), name, createdBy: userId, createdAt: at(2) })).toBe("name-taken");

        if (typeof first === "object")
        {
            await store.archiveSkill(A, first.id);
        }

        expect(await store.createSkill(A, { id: id(), name, createdBy: userId, createdAt: at(3) })).toBe("name-taken");
        expect(typeof (await store.createSkill(B, { id: id(), name, createdBy: await person(store, B), createdAt: at(4) }))).toBe("object");
    });

    it("스킬을 만든 사람은 이 조직의 사람이어야 하고, 다른 조직의 스킬은 없는 것으로 답한다", async () =>
    {
        const store = await ready();
        const userId = await person(store, A);
        const created = await store.createSkill(A, { id: id(), name: `s-${id().slice(0, 8)}`, createdBy: userId, createdAt: at(1) });
        const skillId = typeof created === "object" ? created.id : "";

        expect(await store.createSkill(A, { id: id(), name: `s-${id().slice(0, 8)}`, createdBy: id(), createdAt: at(1) })).toBeUndefined();
        expect(await store.getSkill(A, skillId)).toEqual(created);
        expect(await store.getSkill(B, skillId)).toBeUndefined();
        expect((await store.listSkills(B)).map((row) => row.id)).not.toContain(skillId);
        expect(await store.archiveSkill(B, skillId)).toBeUndefined();
        expect(await store.addSkillVersion(B, skillId, { files: [], content: content("x"), description: "설명", authoredBy: { type: "user", userId }, now: at(2) })).toBeUndefined();
    });

    it("사람이 올린 판은 승인한 판이고 에이전트가 올린 판은 제안이며, 번호는 제안도 받아 1 부터 차례로 붙는다", async () =>
    {
        const store = await ready();
        const userId = await person(store, A);
        const coordinator = await coordinatorIn(store, A);
        const created = await store.createSkill(A, { id: id(), name: `s-${id().slice(0, 8)}`, createdBy: userId, createdAt: at(1) });
        const skillId = typeof created === "object" ? created.id : "";
        const human = await store.addSkillVersion(A, skillId, { files: [], content: content("a"), description: "첫 설명", authoredBy: { type: "user", userId }, now: at(2) });
        const proposed = await store.addSkillVersion(A, skillId, { files: [], content: content("a"), description: "고친 설명", authoredBy: coordinator, now: at(3) });

        expect(human).toEqual({ skillId, version: 1, content: content("a"), files: [], description: "첫 설명", status: "approved", authoredBy: { type: "user", userId }, authoredAt: at(2), decidedBy: userId, decidedAt: at(2) });
        expect(proposed).toEqual({ skillId, version: 2, content: content("a"), files: [], description: "고친 설명", status: "proposed", authoredBy: coordinator, authoredAt: at(3) });
        expect((await store.listSkillVersions(A, skillId)).map((row) => [row.version, row.status])).toEqual([[1, "approved"], [2, "proposed"]]);
        expect(await store.getSkillVersion(A, skillId, 2)).toEqual(proposed);
        expect(await store.getSkillVersion(A, skillId, 3)).toBeUndefined();
    });

    it("판은 폴더의 파일 목록을 경로의 바이트 차례로 들고, 판마다 따로 읽는다", async () =>
    {
        const store = await ready();
        const userId = await person(store, A);
        const created = await store.createSkill(A, { id: id(), name: `s-${id().slice(0, 8)}`, createdBy: userId, createdAt: at(1) });
        const skillId = typeof created === "object" ? created.id : "";
        const file = (path: string, digit: string) => ({ path, size: 3, sha256: digit.repeat(64), mediaType: "text/markdown" });
        const first = await store.addSkillVersion(A, skillId, { files: [file("scripts/run.sh", "b"), file("SKILL.md", "a"), file("Z.md", "c")], content: content("a"), description: "설명", authoredBy: { type: "user", userId }, now: at(2) });

        await store.addSkillVersion(A, skillId, { files: [file("SKILL.md", "d")], content: content("a"), description: "설명", authoredBy: { type: "user", userId }, now: at(3) });

        expect(first?.files.map((each) => each.path)).toEqual(["SKILL.md", "Z.md", "scripts/run.sh"]);
        expect((await store.getSkillVersion(A, skillId, 1))?.files).toEqual(first?.files);
        expect((await store.listSkillVersions(A, skillId)).map((row) => row.files.map((each) => each.sha256[0]))).toEqual([["a", "c", "b"], ["d"]]);
        expect((await store.getSkillVersion(B, skillId, 1))).toBeUndefined();
    });

    it("두 조직: AttachmentStore.listUnreviewedSkillVersions · AttachmentStore.recordSkillReview 는 점검을 판마다 한 번 적고, 지난 제안은 승인한 판이 되며 사람이 먼저 정한 제안 · 사람이 올린 판은 상태를 바꾸지 않는다. 거절한 판과 다른 조직의 판은 꺼내지도 적지도 않는다", async () =>
    {
        const store = await ready();
        const userId = await person(store, A);
        const agent = await coordinatorIn(store, A);
        const created = await store.createSkill(A, { id: id(), name: `s-${id().slice(0, 8)}`, createdBy: userId, createdAt: at(1) });
        const skillId = typeof created === "object" ? created.id : "";
        const review = (status: SkillReview["status"], minute: number): SkillReview => ({ status, summary: "요약이에요.", findings: status === "passed" ? [] : [{ path: "SKILL.md", severity: "high", reason: "까닭이에요." }], reviewer: "리뷰어", reviewedAt: at(minute) });
        const ofSkill = async (): Promise<ReadonlyArray<number>> => (await store.listUnreviewedSkillVersions(A, 1000)).filter((row) => row.skillId === skillId).map((row) => row.version);
        const otherUser = await person(store, B);
        const other = await store.createSkill(B, { id: id(), name: `s-${id().slice(0, 8)}`, createdBy: otherUser, createdAt: at(1) });
        const otherId = typeof other === "object" ? other.id : "";

        await store.addSkillVersion(B, otherId, { files: [], content: content("a"), description: "설명", authoredBy: { type: "user", userId: otherUser }, now: at(2) });

        await store.addSkillVersion(A, skillId, { files: [], content: content("a"), description: "설명", authoredBy: { type: "user", userId }, now: at(2) });
        await store.addSkillVersion(A, skillId, { files: [], content: content("a"), description: "설명", authoredBy: agent, now: at(3) });
        await store.addSkillVersion(A, skillId, { files: [], content: content("a"), description: "설명", authoredBy: agent, now: at(4) });

        expect(await ofSkill()).toEqual([1, 2, 3]);
        expect((await store.listUnreviewedSkillVersions(A, 1000)).some((row) => row.skillId === otherId)).toBe(false);
        expect((await store.listUnreviewedSkillVersions(B, 1000)).some((row) => row.skillId === otherId)).toBe(true);

        expect(await store.recordSkillReview(A, skillId, 1, review("flagged", 5), false)).toMatchObject({ status: "approved", decidedBy: userId, review: { status: "flagged", findings: [{ path: "SKILL.md", severity: "high" }] } });
        expect(await store.recordSkillReview(A, skillId, 2, review("passed", 6), true)).toMatchObject({ status: "approved", decidedAt: at(6), review: { status: "passed" } });
        expect((await store.getSkillVersion(A, skillId, 2))?.decidedBy).toBeUndefined();

        await store.decideSkillVersion(A, skillId, 3, { status: "rejected", decidedBy: userId, now: at(7) });

        expect(await ofSkill()).toEqual([]);

        expect(await store.recordSkillReview(A, skillId, 3, review("passed", 8), true)).toMatchObject({ status: "rejected", decidedBy: userId, review: { status: "passed" } });
        expect(await store.recordSkillReview(A, skillId, 3, review("flagged", 9), false)).toBe("reviewed");
        expect(await store.recordSkillReview(B, skillId, 1, review("passed", 9), true)).toBeUndefined();
        expect(await store.recordSkillReview(A, otherId, 1, review("flagged", 9), false)).toBeUndefined();
        expect((await store.getSkillVersion(B, otherId, 1))?.review).toBeUndefined();
    });

    it("보관한 스킬의 판은 점검을 기다리지 않는다", async () =>
    {
        const store = await ready();
        const userId = await person(store, A);
        const created = await store.createSkill(A, { id: id(), name: `s-${id().slice(0, 8)}`, createdBy: userId, createdAt: at(1) });
        const skillId = typeof created === "object" ? created.id : "";

        await store.addSkillVersion(A, skillId, { files: [], content: content("a"), description: "설명", authoredBy: { type: "user", userId }, now: at(2) });
        await store.archiveSkill(A, skillId);

        expect((await store.listUnreviewedSkillVersions(A, 1000)).filter((row) => row.skillId === skillId)).toEqual([]);
    });

    it("이 조직의 사람도 배포도 아닌 이는 판을 올리지 못한다", async () =>
    {
        const store = await ready();
        const userId = await person(store, A);
        const outsider = await coordinatorIn(store, B);
        const created = await store.createSkill(A, { id: id(), name: `s-${id().slice(0, 8)}`, createdBy: userId, createdAt: at(1) });
        const skillId = typeof created === "object" ? created.id : "";

        expect(await store.addSkillVersion(A, skillId, { files: [], content: content("a"), description: "설명", authoredBy: outsider, now: at(2) })).toBeUndefined();
        expect(await store.addSkillVersion(A, skillId, { files: [], content: content("a"), description: "설명", authoredBy: { type: "user", userId: id() }, now: at(2) })).toBeUndefined();
        expect(await store.listSkillVersions(A, skillId)).toEqual([]);
    });

    it("제안은 한 번만 승인하거나 거절하고, 정한 사람과 때를 적는다", async () =>
    {
        const store = await ready();
        const userId = await person(store, A);
        const coordinator = await coordinatorIn(store, A);
        const created = await store.createSkill(A, { id: id(), name: `s-${id().slice(0, 8)}`, createdBy: userId, createdAt: at(1) });
        const skillId = typeof created === "object" ? created.id : "";

        await store.addSkillVersion(A, skillId, { files: [], content: content("a"), description: "설명", authoredBy: coordinator, now: at(2) });
        await store.addSkillVersion(A, skillId, { files: [], content: content("a"), description: "설명", authoredBy: coordinator, now: at(3) });

        const approved = await store.decideSkillVersion(A, skillId, 1, { status: "approved", decidedBy: userId, now: at(4) });
        const rejected = await store.decideSkillVersion(A, skillId, 2, { status: "rejected", decidedBy: userId, now: at(5) });

        expect(approved).toMatchObject({ version: 1, status: "approved", decidedBy: userId, decidedAt: at(4) });
        expect(rejected).toMatchObject({ version: 2, status: "rejected", decidedBy: userId, decidedAt: at(5) });
        expect(await store.decideSkillVersion(A, skillId, 1, { status: "rejected", decidedBy: userId, now: at(6) })).toBe("not-proposed");
        expect(await store.decideSkillVersion(A, skillId, 3, { status: "approved", decidedBy: userId, now: at(6) })).toBeUndefined();
        expect(await store.decideSkillVersion(B, skillId, 1, { status: "approved", decidedBy: userId, now: at(6) })).toBeUndefined();
        expect((await store.getSkillVersion(A, skillId, 1))?.status).toBe("approved");
    });

    it("스킬을 보관하면 그 스킬에 붙인 줄이 사라지고, 새 판도 새 붙이기도 받지 않으며, 목록은 보관한 것을 빼고 준다", async () =>
    {
        const store = await ready();
        const set = await setting(store, A);
        const created = await store.createSkill(A, { id: id(), name: `s-${id().slice(0, 8)}`, createdBy: set.userId, createdAt: at(1) });
        const skillId = typeof created === "object" ? created.id : "";

        await store.addSkillVersion(A, skillId, { files: [], content: content("a"), description: "설명", authoredBy: { type: "user", userId: set.userId }, now: at(2) });
        await store.attach(A, { target: set.team, item: skillItem(skillId), attachedAt: at(3) });

        const archived = await store.archiveSkill(A, skillId);

        expect(archived?.archived).toBe(true);
        expect(await store.archiveSkill(A, skillId)).toEqual(archived);
        expect(await store.listAttachments(A)).toEqual([]);
        expect(await store.attach(A, { target: set.team, item: skillItem(skillId), attachedAt: at(4) })).toBeUndefined();
        expect(await store.addSkillVersion(A, skillId, { files: [], content: content("a"), description: "설명", authoredBy: { type: "user", userId: set.userId }, now: at(5) })).toBeUndefined();
        expect((await store.listSkills(A)).map((row) => row.id)).not.toContain(skillId);
        expect((await store.listSkills(A, { archived: true })).map((row) => row.id)).toContain(skillId);
    });
};
