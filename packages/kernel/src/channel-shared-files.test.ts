import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

import type { SpaceScope } from "@os-playground/agents";

import { briefingFor } from "./channel-briefing";
import { ensureTenant, localConfig } from "./config";
import { writeDriveFile } from "./drive";
import { shareDriveFile } from "./drive-shares";
import { PROJECT_TOOLS } from "./system-tools/channel";
import type { ToolCaller, ToolOutcome } from "./system-tools/registry";
import { hireInLedger, projectInLedger, projectMadeBy } from "./testing/fixtures";

/**
 * 드라이브의 공유받은 파일이 채널의 검색(`project.search`)과 브리핑에 서는지(2026-11-06, 사람의 결정). 판정은 지금의 공유 판정 그대로라, 그 대화의
 * 청중이 읽을 수 있는 파일만 서고 볼 수 없는 것은 없는 것처럼 빠진다. 실물 모델은 호출하지 않는다.
 *
 * 비공개 프로젝트 「디자인」은 서준이 만들었다. 비공개 프로젝트 「캠페인」은 민지가 만들었고 기획봇이 코디네이터이며 서준도 초대받았다. 공개 프로젝트
 * 「마당」에는 기획봇이 초대받았다. 서준이 디자인 공간의 시안 D 를 캠페인에 고치기로 공유한다. 캠페인 공간에는 민지가 쓴 시안 메모도 있다.
 * 팀은 2026-11-20 에 걷어 공유하는 쪽의 공간도 프로젝트 공간이다.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });

const people = { seojun: "00000000-0000-4000-8000-0000000000d1", minji: "00000000-0000-4000-8000-0000000000d2" };
const ids = { planner: "", design: "", campaign: "", square: "" };
const DRAFT = "시안/D.md";
const MEMO = "시안-메모.md";
const TOOLS = ["mcp__os__drive_list", "mcp__os__drive_read", "mcp__os__project_read", "mcp__os__project_search"];

const search = async (input: Readonly<Record<string, unknown>>, caller: ToolCaller): Promise<ReadonlyArray<Readonly<Record<string, unknown>>>> =>
{
    const tool = PROJECT_TOOLS.find((candidate) => candidate.name === "project.search");
    const outcome: ToolOutcome | undefined = await tool?.call(input, caller, config);
    const hits = outcome?.ok === true ? outcome.data["hits"] : undefined;

    return Array.isArray(hits) ? hits : [];
};

/** 그 프로젝트 채널의 본문에 메시지 하나를 남기고, 그 아래 기획봇의 스레드 세션을 연다 */
const threadIn = async (projectId: string): Promise<ToolCaller> =>
{
    const root = await config.store.addChannelMessage(config.tenantId, { id: randomUUID(), channel: { kind: "project", projectId }, author: { type: "user", userId: people.minji }, text: "@기획봇 시안을 봐 줘", at: "2026-11-06T01:00:00.000Z" });
    const id = randomUUID();

    await config.store.createSession({
        id,
        tenantId: config.tenantId,
        header: { kind: "header", version: 1, prompt: "시안을 봐 줘", model: "m", recordedAt: "2026-11-06T01:00:00.000Z", sdkVersion: "0" },
        createdAt: "2026-11-06T01:00:00.000Z",
        instanceId: ids.planner,
        threadId: root?.id ?? "",
        openedBy: people.minji,
    });

    return { sessionId: id, instanceId: ids.planner };
};

const briefed = async (caller: ToolCaller): Promise<string> =>
    (await briefingFor({ id: caller.sessionId, startedAt: Date.parse("2026-11-06T01:00:00.000Z"), events: [{ at: 0, event: { kind: "user.said", text: "시안을 봐 줘" } }] }, TOOLS, config))?.text ?? "";

beforeAll(async () =>
{
    await ensureTenant(config);

    for (const [userId, name] of [[people.seojun, "서준"], [people.minji, "민지"]] as const)
    {
        await config.store.ensureMember(config.tenantId, { userId, role: "member", name });
    }

    ids.planner = await hireInLedger(config, "기획봇");

    // ⚠ 마당을 먼저 연다. `openProject` 는 하모니를 맞추며 옛 프로젝트의 코디네이터를 하모니로 옮긴다(`ensureHarmony`)
    const square = await projectInLedger("마당", config);

    ids.design = await projectMadeBy(people.seojun, { name: "디자인", coordinator: ids.planner, visibility: "private" }, config);
    await config.store.inviteToProject(config.tenantId, ids.design, { type: "user", userId: people.seojun }, "2026-11-06T00:00:00.000Z");

    // ⚠ 민지가 캠페인을 만든다. 프로젝트 공간에 쓰는 사람은 만든 사람 하나다(2026-11-18)
    const campaign = await projectMadeBy(people.minji, { name: "캠페인", coordinator: ids.planner, visibility: "private" }, config);

    for (const userId of [people.minji, people.seojun])
    {
        await config.store.inviteToProject(config.tenantId, campaign, { type: "user", userId }, "2026-11-06T00:00:00.000Z");
    }
    ids.campaign = campaign;
    ids.square = square.id;
    await config.store.inviteToProject(config.tenantId, ids.square, { type: "instance", instanceId: ids.planner }, "2026-11-06T00:00:00.000Z");

    const seojun = { type: "user_actor", userId: people.seojun } as const;
    const design: SpaceScope = { kind: "project", projectId: ids.design };

    await writeDriveFile(design, { path: DRAFT, content: "첫 시안", baseVersion: 0 }, seojun, config);
    await writeDriveFile(design, { path: "시안/비밀.md", content: "디자인에서만", baseVersion: 0 }, seojun, config);
    await shareDriveFile(design, DRAFT, { kind: "project", projectId: ids.campaign }, "edit", seojun, config);
    await writeDriveFile({ kind: "project", projectId: ids.campaign }, { path: MEMO, content: "메모", baseVersion: 0 }, { type: "user_actor", userId: people.minji }, config);
});

describe("채널 검색과 공유받은 파일", () =>
{
    it("채널 검색은 그 채널 공간에 공유받은 파일도 주인 공간과 함께 찾는다. 그 채널 공간의 파일은 그 공간의 번호로 서고, 주인 공간의 공유하지 않은 파일은 서지 않는다", async () =>
    {
        const hits = await search({ query: "시안", channel: `project:${ids.campaign}` }, await threadIn(ids.campaign));
        const files = hits.filter((hit) => hit["match"] === "file");

        expect(files).toHaveLength(2);
        expect(files).toContainEqual(expect.objectContaining({ channel: `project:${ids.campaign}`, space: `project:${ids.design}`, path: DRAFT, shared: { space: `project:${ids.design}`, name: "디자인", access: "edit" } }));
        expect(files).toContainEqual(expect.objectContaining({ channel: `project:${ids.campaign}`, space: `project:${ids.campaign}`, path: MEMO }));
        expect(files.find((hit) => hit["path"] === MEMO)).not.toHaveProperty("shared");
        expect(hits.some((hit) => hit["path"] === "시안/비밀.md")).toBe(false);
    });

    it("청중이 읽지 못하는 공유는 검색에 서지 않는다. 공개 프로젝트의 대화는 채널을 비우고 찾아도 비공개 프로젝트에 공유받은 파일을 꺼내지 않는다", async () =>
    {
        const hits = await search({ query: "시안" }, await threadIn(ids.square));

        expect(hits.some((hit) => hit["path"] === DRAFT)).toBe(false);
        expect(hits.some((hit) => hit["channel"] === `project:${ids.campaign}`)).toBe(false);
    });
});

describe("브리핑과 공유받은 파일", () =>
{
    it("브리핑의 파일 목록에 공유받은 파일이 주인 공간의 이름 · 번호와 권한과 함께 선다", async () =>
    {
        const text = await briefed(await threadIn(ids.campaign));

        expect(text).toContain("## 이 채널 공간에 공유받은 파일");
        expect(text).toContain(`- ${DRAFT} · 주인 디자인(space=project:${ids.design}) · 고치기`);
        expect(text).not.toContain(MEMO);
    });

    it("청중이 읽지 못하는 공유는 브리핑에 서지 않는다. 공유받지 않은 채널의 스레드에는 그 단락이 없다", async () =>
    {
        const text = await briefed(await threadIn(ids.square));

        expect(text).toContain("<channel-briefing>");
        expect(text).not.toContain("## 이 채널 공간에 공유받은 파일");
        expect(text).not.toContain(DRAFT);
    });
});
