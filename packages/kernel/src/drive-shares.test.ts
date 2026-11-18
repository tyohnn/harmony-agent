import { beforeAll, describe, expect, it } from "vitest";

import type { SpaceScope } from "@os-playground/agents";

import { ensureTenant, localConfig } from "./config";
import { driveFileHistory, listSpace, readDriveFile, writeDriveFile, type DriveCaller } from "./drive";
import { driveShares, shareDriveFile, unshareDriveFile } from "./drive-shares";
import { addTeamMember, createTeam, removeTeamMember, setTeamLead } from "./teams";
import { hireInLedger, projectMadeBy, sessionInLedger } from "./testing/fixtures";

/**
 * 드라이브 파일의 공유(`docs/decisions/2026-11-05-드라이브의-파일은-공간-하나가-소유하고-다른-공간에-공유한다.md`). 판정은 도메인의
 * `canReadFile` · `canEditFile` · `shareVerdict` 가 하고, 이 테스트는 그 판정이 드라이브 API 와 공유 창구의 문에 서는지를 잰다.
 *
 * 디자인팀(비공개)은 서준과 그림, 기획팀(비공개)은 민지와 기획봇이다. 기획팀이 연 비공개 프로젝트 「캠페인」을 두 팀이 함께 한다.
 * 하린은 어느 팀에도 들지 않은 조직의 사람이다. 서준이 디자인팀 공간에 시안 D 와 비밀 메모를 쓴다.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });

const people = { seojun: "00000000-0000-4000-8000-0000000000b1", minji: "00000000-0000-4000-8000-0000000000b2", harin: "00000000-0000-4000-8000-0000000000b3" };
const cast = { picture: "", planner: "" };
const spaces: { design: SpaceScope; planning: SpaceScope; campaign: SpaceScope } = { design: { kind: "org" }, planning: { kind: "org" }, campaign: { kind: "org" } };

const as = (userId: string): DriveCaller => ({ type: "user_actor", userId });
const seojun = as(people.seojun);
const minji = as(people.minji);
const harin = as(people.harin);
const DRAFT = "시안/D.md";

beforeAll(async () =>
{
    await ensureTenant(config);

    for (const [userId, name] of [[people.seojun, "서준"], [people.minji, "민지"], [people.harin, "하린"]] as const)
    {
        await config.store.ensureMember(config.tenantId, { userId, role: "member", name });
    }

    cast.picture = await hireInLedger(config, "그림");
    cast.planner = await hireInLedger(config, "기획봇");

    const design = (await createTeam("디자인", config, new Date(), { visibility: "private" }))?.id ?? "";
    const planning = (await createTeam("기획", config, new Date(), { visibility: "private" }))?.id ?? "";

    await addTeamMember(design, { type: "user", userId: people.seojun }, config);
    await addTeamMember(design, { type: "instance", instanceId: cast.picture }, config);
    await addTeamMember(planning, { type: "user", userId: people.minji }, config);
    await addTeamMember(planning, { type: "instance", instanceId: cast.planner }, config);
    await setTeamLead(planning, cast.planner, config);

    // ⚠ 민지가 캠페인을 만든다. 프로젝트 공간과 그 공간에 고치기로 공유받은 파일에 쓰는 사람은 만든 사람 하나다(2026-11-18)
    const campaign = await projectMadeBy(people.minji, { name: "캠페인", teamIds: [planning, design], coordinator: cast.planner, visibility: "private" }, config);

    spaces.design = { kind: "team", teamId: design };
    spaces.planning = { kind: "team", teamId: planning };
    spaces.campaign = { kind: "project", projectId: campaign };

    await writeDriveFile(spaces.design, { path: DRAFT, content: "첫 시안", baseVersion: 0 }, seojun, config);
    await writeDriveFile(spaces.design, { path: "비밀.md", content: "디자인팀만", baseVersion: 0 }, seojun, config);
});

describe("드라이브 파일의 공유", () =>
{
    it("팀 B 가 D 를 프로젝트 P 에 보기로 공유하면 P 를 보는 팀 A 사람이 P 의 목록에서 D 를 보고 읽지만 고치지 못하고, 팀 B 의 다른 파일과 공간은 읽지 못한다", async () =>
    {
        expect(await readDriveFile(spaces.design, DRAFT, minji, config)).toBeUndefined();
        expect(await shareDriveFile(spaces.design, DRAFT, spaces.campaign, "view", seojun, config)).toMatchObject({ kind: "shared", share: { access: "view", path: DRAFT, owner: spaces.design, target: spaces.campaign } });

        expect((await listSpace(spaces.campaign, minji, config))?.find((entry) => entry.path === DRAFT)).toMatchObject({ version: 1, shared: { owner: spaces.design, name: "디자인", access: "view" } });
        expect(await readDriveFile(spaces.design, DRAFT, minji, config)).toMatchObject({ content: "첫 시안", writable: false });
        expect((await driveFileHistory(spaces.design, DRAFT, minji, config))?.map((version) => version.version)).toEqual([1]);
        expect(await writeDriveFile(spaces.design, { path: DRAFT, content: "몰래 고친 시안", baseVersion: 1 }, minji, config)).toEqual({ kind: "denied" });
        expect(await readDriveFile(spaces.design, "비밀.md", minji, config)).toBeUndefined();
        expect(await listSpace(spaces.design, minji, config)).toBeUndefined();
        expect(await readDriveFile(spaces.design, DRAFT, harin, config)).toBeUndefined();
    });

    it("고치기로 바꾸면 공유받은 프로젝트의 사람이 고친 버전이 그 파일 하나에 쌓여 주인 공간에서도 보이고, 공유받은 쪽은 그 파일을 삭제하거나 주인 공간에 새 파일을 만들지 못한다", async () =>
    {
        await shareDriveFile(spaces.design, DRAFT, spaces.campaign, "edit", seojun, config);

        const current = await readDriveFile(spaces.design, DRAFT, minji, config);

        expect(current?.writable).toBe(true);
        expect(await writeDriveFile(spaces.design, { path: DRAFT, content: "기획팀이 고친 시안", baseVersion: current?.version ?? 0 }, minji, config)).toMatchObject({ kind: "written", version: { version: (current?.version ?? 0) + 1, author: { type: "user_actor", userId: people.minji } } });
        expect(await readDriveFile(spaces.design, DRAFT, seojun, config)).toMatchObject({ content: "기획팀이 고친 시안" });
        expect((await driveShares(spaces.design, DRAFT, seojun, config))?.shares.map((share) => [share.visible ? share.name : "", share.access])).toEqual([["캠페인", "edit"]]);
        expect(await writeDriveFile(spaces.design, { path: DRAFT, content: null }, minji, config)).toEqual({ kind: "denied" });
        expect(await writeDriveFile(spaces.design, { path: "기획팀의 새 파일.md", content: "끼워 넣기" }, minji, config)).toBeUndefined();
    });

    it("공유받은 공간은 다시 공유하지 못하고, 주인 공간을 읽지 못하는 사람에게는 그 파일의 공유 목록이 비어 있다", async () =>
    {
        expect(await shareDriveFile(spaces.design, DRAFT, spaces.planning, "view", minji, config)).toEqual({ kind: "denied", reason: "not-writer" });
        expect(await unshareDriveFile(spaces.design, DRAFT, spaces.campaign, minji, config)).toEqual({ kind: "denied", reason: "not-writer" });
        expect(await driveShares(spaces.design, DRAFT, minji, config)).toEqual({ canShare: false, shares: [], targets: [] });
        expect(await driveShares(spaces.design, DRAFT, harin, config)).toBeUndefined();
    });

    it("에이전트는 공유를 만들거나 거두지 못한다. 주인 공간에 쓸 수 있는 팀원 에이전트의 세션과 그 세션에서 호출된 앱도 같다", async () =>
    {
        const session = await sessionInLedger(config, cast.picture);

        expect(await shareDriveFile(spaces.design, DRAFT, spaces.planning, "view", { type: "session_actor", sessionId: session }, config)).toEqual({ kind: "denied", reason: "agent" });
        expect(await shareDriveFile(spaces.design, DRAFT, spaces.planning, "view", { type: "app_actor", appId: "sample-todo", sessionId: session }, config)).toEqual({ kind: "denied", reason: "agent" });
        expect(await unshareDriveFile(spaces.design, DRAFT, spaces.campaign, { type: "session_actor", sessionId: session }, config)).toEqual({ kind: "denied", reason: "agent" });
    });

    it("공유하는 사람이 선택할 수 있는 공간은 볼 수 있는 공간 가운데 주인 공간이 아닌 것이고, 그 밖에 공유하면 거절한다", async () =>
    {
        const view = await driveShares(spaces.design, DRAFT, seojun, config);

        expect(view?.canShare).toBe(true);
        // 「전체」 팀은 조직의 사람이 모두 팀원이라 서준에게도 보인다
        expect(view?.targets.map((target) => target.name)).toEqual(["공용", "전체", "캠페인"]);
        expect(await shareDriveFile(spaces.design, DRAFT, spaces.design, "view", seojun, config)).toEqual({ kind: "invalid", reason: "same-space" });
        expect(await shareDriveFile(spaces.design, DRAFT, spaces.planning, "view", seojun, config)).toEqual({ kind: "invalid", reason: "missing-target" });
        expect(await shareDriveFile(spaces.design, "없는 파일.md", spaces.campaign, "view", seojun, config)).toEqual({ kind: "missing" });
    });

    it("공유를 거두면 공유받은 공간의 목록에서 사라지고 그 파일을 읽지 못한다. 다시 거두면 없는 공유다", async () =>
    {
        expect(await unshareDriveFile(spaces.design, DRAFT, spaces.campaign, seojun, config)).toEqual({ kind: "removed" });
        expect((await listSpace(spaces.campaign, minji, config))?.some((entry) => entry.path === DRAFT)).toBe(false);
        expect(await readDriveFile(spaces.design, DRAFT, minji, config)).toBeUndefined();
        expect(await unshareDriveFile(spaces.design, DRAFT, spaces.campaign, seojun, config)).toEqual({ kind: "missing" });
    });
});

describe("공유의 관리는 파일을 가진 쪽을 기준으로 한다(2026-11-06)", () =>
{
    /** 서준이 팀원이던 비공개 영업팀에 D 를 공유한 뒤 영업팀에서 빠진다. 영업팀의 이름이 새는지 보려고 이름을 따로 둔다 */
    const SALES = "영업 비밀 작전";
    const sales: { scope: SpaceScope } = { scope: { kind: "org" } };

    beforeAll(async () =>
    {
        const team = (await createTeam(SALES, config, new Date(), { visibility: "private" }))?.id ?? "";

        sales.scope = { kind: "team", teamId: team };
        await addTeamMember(team, { type: "user", userId: people.seojun }, config);
        await shareDriveFile(spaces.design, DRAFT, sales.scope, "view", seojun, config);
        await removeTeamMember(team, { type: "user", userId: people.seojun }, config);
    });

    it("볼 수 없는 대상 공간의 이름은 목록에 서지 않는다. 그 줄은 권한과 공유의 번호만 싣고, 새로 공유할 수 있는 공간에도 서지 않는다", async () =>
    {
        const view = await driveShares(spaces.design, DRAFT, seojun, config);
        const hidden = view?.shares.find((share) => !share.visible);

        expect(hidden).toEqual({ id: expect.any(String), visible: false, access: "view", sharedBy: people.seojun, updatedAt: expect.any(String) });
        expect(JSON.stringify(view)).not.toContain(SALES);
        expect(JSON.stringify(view)).not.toContain(sales.scope.kind === "team" ? sales.scope.teamId : "");
    });

    it("파일을 관리하는 사람은 자기가 볼 수 없게 된 대상 공간의 공유도 목록에서 보고 거둔다", async () =>
    {
        const hidden = (await driveShares(spaces.design, DRAFT, seojun, config))?.shares.find((share) => !share.visible);

        expect(await unshareDriveFile(spaces.design, DRAFT, { share: "없는 공유" }, seojun, config)).toEqual({ kind: "missing" });
        expect(await unshareDriveFile(spaces.design, DRAFT, { share: hidden?.id ?? "" }, seojun, config)).toEqual({ kind: "removed" });
        expect((await driveShares(spaces.design, DRAFT, seojun, config))?.shares.some((share) => !share.visible)).toBe(false);
    });
});
