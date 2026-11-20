import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

import { ensureTenant, localConfig } from "../config";
import { writeDriveFile } from "../drive";
import { shareDriveFile } from "../drive-shares";
import { hireInLedger, projectInLedger, projectMadeBy } from "../testing/fixtures";
import { DRIVE_TOOLS, WIDER_SPACE } from "./drive";
import type { SystemTool, ToolCaller, ToolOutcome } from "./registry";

/**
 * 에이전트의 드라이브 도구와 공유받은 파일. `drive.list` 는 공간의 파일 뒤에 공유받은 파일을 그 표시와 함께 보이고, `drive.read` · `drive.write` 는
 * 그 파일을 주인 공간의 번호로 읽고 고친다. 꺼내는 범위와 쓰는 범위는 그 세션의 청중을 따른다(12b).
 *
 * 비공개 프로젝트 「디자인」은 서준이 만들었고 코디네이터는 그림이다. 비공개 프로젝트 「캠페인」은 민지가 만들었고 코디네이터는 기획봇이며 서준도 초대받았다.
 * 공개 프로젝트 「마당」에는 기획봇이 초대받았다. 하린은 어느 프로젝트에도 들지 않았다. 서준이 디자인 공간의 시안 D 를 캠페인에 고치기로 공유하고,
 * 쓰기를 잴 때 마당에도 공유한다. 팀은 2026-11-20 에 걷어 공유하는 쪽의 공간도 프로젝트 공간이다.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });

const people = { seojun: "00000000-0000-4000-8000-0000000000c1", minji: "00000000-0000-4000-8000-0000000000c2", harin: "00000000-0000-4000-8000-0000000000c3" };
const ids = { planner: "", design: "", campaign: "", square: "" };
const DRAFT = "시안/D.md";

const tool = (name: string): SystemTool =>
{
    const found = DRIVE_TOOLS.find((candidate) => candidate.name === name);

    if (found === undefined)
    {
        throw new Error(`도구가 없다: ${name}`);
    }

    return found;
};

const call = async (name: string, input: Readonly<Record<string, unknown>>, caller: ToolCaller): Promise<ToolOutcome> => tool(name).call(input, caller, config);

const data = (outcome: ToolOutcome): Readonly<Record<string, unknown>> => (outcome.ok ? outcome.data : {});

/** 기획봇이 연 세션 하나. 프로젝트를 주면 그 프로젝트 채널에, 연 사람을 주면 그 사람의 DM 에 선다 */
const session = async (seat: { readonly projectId?: string; readonly openedBy?: string }): Promise<ToolCaller> =>
{
    const id = randomUUID();

    await config.store.createSession({
        id,
        tenantId: config.tenantId,
        header: { kind: "header", version: 1, prompt: "시안을 봐 줘", model: "m", recordedAt: "2026-11-06T00:00:00.000Z", sdkVersion: "0" },
        createdAt: "2026-11-06T00:00:00.000Z",
        instanceId: ids.planner,
        ...seat,
    });

    return { sessionId: id, instanceId: ids.planner };
};

beforeAll(async () =>
{
    await ensureTenant(config);

    for (const [userId, name] of [[people.seojun, "서준"], [people.minji, "민지"], [people.harin, "하린"]] as const)
    {
        await config.store.ensureMember(config.tenantId, { userId, role: "member", name });
    }

    ids.planner = await hireInLedger(config, "기획봇");

    // ⚠ 마당을 먼저 연다. `openProject` 는 하모니를 맞추며 옛 프로젝트의 코디네이터를 하모니로 옮긴다(`ensureHarmony`)
    const square = await projectInLedger("마당", config);
    const at = "2026-11-06T00:00:00.000Z";

    ids.design = await projectMadeBy(people.seojun, { name: "디자인", coordinator: await hireInLedger(config, "그림"), visibility: "private" }, config);
    await config.store.inviteToProject(config.tenantId, ids.design, { type: "user", userId: people.seojun }, at);

    // ⚠ 민지가 캠페인을 만든다. 프로젝트 공간에 쓰는 사람은 만든 사람 하나다(2026-11-18)
    const campaign = await projectMadeBy(people.minji, { name: "캠페인", coordinator: ids.planner, visibility: "private" }, config);

    for (const userId of [people.minji, people.seojun])
    {
        await config.store.inviteToProject(config.tenantId, campaign, { type: "user", userId }, at);
    }

    ids.campaign = campaign;
    ids.square = square.id;
    await config.store.inviteToProject(config.tenantId, ids.square, { type: "instance", instanceId: ids.planner }, "2026-11-06T00:00:00.000Z");

    const seojun = { type: "user_actor", userId: people.seojun } as const;

    await writeDriveFile({ kind: "project", projectId: ids.design }, { path: DRAFT, content: "첫 시안", baseVersion: 0 }, seojun, config);
    await shareDriveFile({ kind: "project", projectId: ids.design }, DRAFT, { kind: "project", projectId: ids.campaign }, "edit", seojun, config);
});

describe("드라이브 도구와 공유받은 파일", () =>
{
    it("drive.list 는 공간의 파일 뒤에 공유받은 파일을 주인 공간 · 권한과 함께 보이고, drive.read 는 주인 공간의 번호로 그 파일을 읽는다. 주인 공간 자체는 읽지 못한다", async () =>
    {
        const inCampaign = await session({ projectId: ids.campaign });
        const listed = data(await call("drive.list", { space: `project:${ids.campaign}` }, inCampaign));

        expect(listed["files"]).toEqual([expect.objectContaining({ path: DRAFT, version: 1, shared: { space: `project:${ids.design}`, name: "디자인", access: "edit" } })]);
        expect(data(await call("drive.read", { space: `project:${ids.design}`, path: DRAFT }, inCampaign))).toMatchObject({ content: "첫 시안", version: 1 });
        expect((await call("drive.list", { space: `project:${ids.design}` }, inCampaign)).ok).toBe(false);
    });

    it("세션을 보는 사람이 공유받은 공간을 볼 수 없으면 그 파일도 꺼내지 않는다", async () =>
    {
        const dm = await session({ openedBy: people.harin });

        expect(await call("drive.read", { space: `project:${ids.design}`, path: DRAFT }, dm)).toMatchObject({ ok: false });
    });

    it("고치기로 공유받은 파일도 그 파일을 보는 공간 모두가 지금 세션보다 넓지 않을 때만 고친다. 비공개 프로젝트의 세션은 다른 비공개 프로젝트의 파일을 고치지 못하고, 공개 프로젝트의 세션은 고친다", async () =>
    {
        const inCampaign = await session({ projectId: ids.campaign });
        const inSquare = await session({ projectId: ids.square });

        await shareDriveFile({ kind: "project", projectId: ids.design }, DRAFT, { kind: "project", projectId: ids.square }, "edit", { type: "user_actor", userId: people.seojun }, config);

        expect(await call("drive.write", { space: `project:${ids.design}`, path: DRAFT, content: "캠페인에서 고친 시안", baseVersion: 1 }, inCampaign)).toEqual({ ok: false, message: WIDER_SPACE });
        expect(data(await call("drive.write", { space: `project:${ids.design}`, path: DRAFT, content: "마당에서 고친 시안", baseVersion: 1 }, inSquare))).toMatchObject({ version: 2, operation: "modified" });
    });

    it("사람 한 명이 연 세션의 에이전트가 그 사람보다 넓게 보는 공유받은 파일을 고치려 하면 묻지 않고 거절한다", async () =>
    {
        const design = { kind: "project", projectId: ids.design } as const;
        const mine = await session({ openedBy: people.minji });
        const current = await call("drive.read", { space: `project:${ids.design}`, path: DRAFT }, mine);
        const version = Number(data(current)["version"]);

        expect(await writeDriveFile(design, { path: DRAFT, content: "DM 에서 고친 시안", baseVersion: version }, { type: "session_actor", sessionId: mine.sessionId }, config)).toEqual({ kind: "denied", wider: true });
    });

    it("드라이브 도구에는 공유하는 도구가 없다. 공유를 넓히는 것은 사람만 한다", () =>
    {
        expect(DRIVE_TOOLS.map((each) => each.name)).toEqual(["drive.list", "drive.read", "drive.write", "drive.history"]);
    });
});
