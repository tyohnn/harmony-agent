import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

import type { SpaceScope } from "@os-playground/agents";

import { ensureTenant, LOCAL_USER, localConfig } from "./config";
import { readDriveFile, writeDriveFile } from "./drive";
import { shareDriveFile } from "./drive-shares";
import { inviteToProject, openProject } from "./projects";
import { spacePath } from "./drive-changes";
import { driveAnswer, seatDrive, type SeatDrive } from "./seat-drive";
import { hireInLedger, projectMadeBy } from "./testing/fixtures";

/**
 * 자리의 디스크에 공간을 맞추는 서버 쪽 일(실행 구조 C-3). 받을 것은 그 세션의 자격으로 읽은 목록이고, 올리기는 드라이브 쓰기의 판정 그대로다. 실물 모델은
 * 호출하지 않는다.
 *
 * 공개 프로젝트 「기획」은 민지가 만들었고 기획봇이 코디네이터다. 비공개 프로젝트 「디자인」은 서준이 만들었다. 비공개 프로젝트 「캠페인」은 소유자가 만들어
 * 그 공간의 파일은 소유자가 쓰고, 기획봇을 더했으며 민지와 서준도 초대받았다. 서준이 디자인 공간의 시안 D 를 캠페인에 공유한다. 기획봇은 캠페인 채널의 스레드에서 일한다.
 * 팀은 2026-11-20 에 걷어 공간은 프로젝트 · 에이전트 공간이다.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });

const people = { seojun: "00000000-0000-4000-8000-0000000000e1", minji: "00000000-0000-4000-8000-0000000000e2" };
const ids = { planner: "", planning: "", design: "", campaign: "" };
const places = { work: "/seat/work", drive: "/seat/drive", manifest: "/seat/drive-sync.json" };
const decode = (data: string): string => Buffer.from(data, "base64").toString("utf8");
const encode = (text: string): string => Buffer.from(text).toString("base64");
/** 캠페인을 만든 사람(로컬 조직의 소유자). 프로젝트 공간에 쓰는 사람은 만든 사람 하나다(2026-11-18) */
const maker = { type: "user_actor", userId: LOCAL_USER.id } as const;

const threadDrive = async (): Promise<SeatDrive> =>
{
    const root = await config.store.addChannelMessage(config.tenantId, { id: randomUUID(), channel: { kind: "project", projectId: ids.campaign }, author: { type: "user", userId: people.minji }, text: "@기획봇 시안을 다듬어 줘", at: "2026-11-06T01:00:00.000Z" });
    const id = randomUUID();

    await config.store.createSession({
        id,
        tenantId: config.tenantId,
        header: { kind: "header", version: 1, prompt: "시안을 다듬어 줘", model: "m", recordedAt: "2026-11-06T01:00:00.000Z", sdkVersion: "0" },
        createdAt: "2026-11-06T01:00:00.000Z",
        instanceId: ids.planner,
        threadId: root?.id ?? "",
        openedBy: people.minji,
    });

    const drive = await seatDrive(id, { id: ids.planner, name: "기획봇" }, places, config);

    if (drive === undefined)
    {
        throw new Error("자리의 드라이브가 서지 않았다");
    }

    return drive;
};

beforeAll(async () =>
{
    await ensureTenant(config);

    for (const [userId, name] of [[people.seojun, "서준"], [people.minji, "민지"]] as const)
    {
        await config.store.ensureMember(config.tenantId, { userId, role: "member", name });
    }

    ids.planner = await hireInLedger(config, "기획봇");
    // ⚠ 캠페인을 먼저 연다. `openProject` 는 하모니를 맞추며 옛 프로젝트의 코디네이터를 하모니로 옮긴다(`ensureHarmony`)
    const campaign = await openProject({ name: "캠페인", visibility: "private" }, config);
    const at = new Date().toISOString();

    ids.campaign = campaign.kind === "opened" ? campaign.project.id : "";
    await inviteToProject(ids.campaign, { type: "instance", instanceId: ids.planner }, config);
    for (const userId of [people.minji, people.seojun])
    {
        await config.store.inviteToProject(config.tenantId, ids.campaign, { type: "user", userId }, at);
    }

    ids.planning = await projectMadeBy(people.minji, { name: "기획", coordinator: ids.planner }, config);
    ids.design = await projectMadeBy(people.seojun, { name: "디자인", coordinator: await hireInLedger(config, "그림"), visibility: "private" }, config);
    await config.store.inviteToProject(config.tenantId, ids.planning, { type: "user", userId: people.minji }, at);
    await config.store.inviteToProject(config.tenantId, ids.design, { type: "user", userId: people.seojun }, at);

    const project: SpaceScope = { kind: "project", projectId: ids.campaign };
    const design: SpaceScope = { kind: "project", projectId: ids.design };
    const minji = { type: "user_actor", userId: people.minji } as const;
    const seojun = { type: "user_actor", userId: people.seojun } as const;

    await writeDriveFile(project, { path: "메모.md", content: "첫 메모", baseVersion: 0 }, maker, config);
    await writeDriveFile(project, { path: "표.md", content: "첫 표", baseVersion: 0 }, maker, config);
    await writeDriveFile({ kind: "project", projectId: ids.planning }, { path: "방식.md", content: "기획의 방식", baseVersion: 0 }, minji, config);
    await writeDriveFile(design, { path: "시안/D.md", content: "첫 시안", baseVersion: 0 }, seojun, config);
    await writeDriveFile(design, { path: "시안/비밀.md", content: "디자인에서만", baseVersion: 0 }, seojun, config);
    await shareDriveFile(design, "시안/D.md", project, "edit", seojun, config);
    await writeDriveFile({ kind: "agent", instanceId: ids.planner }, { path: "노트.md", content: "일솜씨", baseVersion: 0 }, { type: "user_actor", userId: LOCAL_USER.id }, config);
});

describe("턴 앞에 받기", () =>
{
    it("프로젝트 → 에이전트 공간과 공유받은 파일을 그 폴더에 싣고, 공유하지 않은 파일과 참여한 다른 프로젝트의 공간은 싣지 않는다(메모리의 자리와 같다)", async () =>
    {
        const pulled = await (await threadDrive()).pull([]);
        const files = Object.fromEntries(pulled.put.map((each) => [each.file, "data" in each.source ? decode(each.source.data) : each.source.url]));

        expect(files).toEqual({
            "project/메모.md": "첫 메모",
            "project/표.md": "첫 표",
            [`shared/project-${ids.design}/시안/D.md`]: "첫 시안",
            "agent/노트.md": "일솜씨",
        });
        expect(pulled.remove).toEqual([]);
    });

    it("받은 버전과 같으면 다시 받지 않고, 드라이브에서 사라진 파일은 삭제하라고 답한다", async () =>
    {
        const first = await (await threadDrive()).pull([]);
        const again = await (await threadDrive()).pull([...first.put.map((each) => ({ file: each.file, version: each.version })), { file: "project/삭제한.md", version: 2 }]);

        expect(again).toEqual({ type: "drive.pull", put: [], remove: ["project/삭제한.md"] });
    });

    it("안내는 맞춘 폴더와 올리는 규칙을 적는다", async () =>
    {
        const drive = await threadDrive();

        expect(drive.spec).toEqual({ root: places.drive, manifest: places.manifest, limit: 4 * 1024 * 1024, batch: { files: 100, bytes: 32 * 1024 * 1024 } });
        expect(drive.guide).toContain(`드라이브 공간을 ${places.drive} 에 맞춰 두었다`);
        expect(drive.guide).toContain("- project/: 프로젝트 공간");
        expect(drive.guide).not.toContain("- team/");
        expect(drive.guide).toContain("`보고서 (기획봇 고침).md` 같은 사본");
        expect(drive.guide).toContain("shared/: 다른 공간에서 공유받은 파일");
    });
});

describe("턴 끝에 올리기", () =>
{
    it("고친 파일과 새 파일은 새 버전으로 쓰고, 쓴 이는 그 세션이다", async () =>
    {
        const drive = await threadDrive();
        const saved = await drive.save([
            { file: "project/메모.md", baseVersion: 1, size: 9, data: encode("메모 고침") },
            { file: "project/새/글.md", baseVersion: 0, size: 3, data: encode("새 글") },
        ]);
        const read = await readDriveFile({ kind: "project", projectId: ids.campaign }, "새/글.md", { type: "user_actor", userId: people.minji }, config);

        expect(saved.answer.results).toEqual([{ file: "project/메모.md", outcome: "written", version: 2 }, { file: "project/새/글.md", outcome: "written", version: 1 }]);
        expect(saved.event).toMatchObject({ kind: "drive.synced", uploaded: ["project/메모.md", "project/새/글.md"], copied: [], held: [] });
        expect(saved.event?.spaces).toEqual(expect.arrayContaining([{ folder: "project", name: "캠페인 공간" }, { folder: "agent", name: "기획봇 공간" }, { folder: `shared/project-${ids.design}`, name: "디자인 공간(공유)" }]));
        expect(read?.content).toBe("새 글");
        expect(read?.author).toMatchObject({ type: "session_actor" });
    });

    it("그사이 원본이 바뀌었으면 덮어쓰지 않고 「(에이전트 이름 고침)」 사본으로 올리며, 그 이름도 있으면 번호를 단다", async () =>
    {
        const project: SpaceScope = { kind: "project", projectId: ids.campaign };

        await writeDriveFile(project, { path: "표.md", content: "만든 사람이 고친 표", baseVersion: 1 }, maker, config);

        const first = await (await threadDrive()).save([{ file: "project/표.md", baseVersion: 1, size: 9, data: encode("기획봇의 표") }]);
        const second = await (await threadDrive()).save([{ file: "project/표.md", baseVersion: 1, size: 9, data: encode("기획봇의 표 다시") }]);
        const minji = { type: "user_actor", userId: people.minji } as const;

        expect(first.answer.results).toEqual([{ file: "project/표.md", outcome: "copied" }]);
        expect(first.event?.copied).toEqual([{ file: "project/표.md", copy: "project/표 (기획봇 고침).md" }]);
        expect(second.event?.copied).toEqual([{ file: "project/표.md", copy: "project/표 (기획봇 고침 2).md" }]);
        expect((await readDriveFile(project, "표.md", minji, config))?.content).toBe("만든 사람이 고친 표");
        expect((await readDriveFile(project, "표 (기획봇 고침).md", minji, config))?.content).toBe("기획봇의 표");
    });

    it("맞추지 않는 공간 · 쓸 수 없는 공간 · 새 파일을 둘 수 없는 폴더 · 상한을 넘는 파일은 업로드하지 않고 그 이유를 알린다", async () =>
    {
        const saved = await (await threadDrive()).save([
            { file: "team/기획/방식.md", baseVersion: 1, size: 3, data: encode("고침") },
            { file: "agent/노트.md", baseVersion: 1, size: 6, data: encode("고친 일솜씨") },
            { file: `shared/project-${ids.design}/시안/새.md`, baseVersion: 0, size: 1, data: encode("x") },
            { file: "dm/x.md", baseVersion: 0, size: 1, data: encode("x") },
            { file: "project/큰.bin", baseVersion: 0, size: 5 * 1024 * 1024 },
        ]);

        expect(saved.answer.results.map((each) => each.outcome)).toEqual(["held", "held", "held", "held", "held"]);
        expect(saved.event?.held).toEqual([
            { file: "team/기획/방식.md", reason: "outside" },
            { file: "agent/노트.md", reason: "readonly" },
            { file: `shared/project-${ids.design}/시안/새.md`, reason: "outside" },
            { file: "dm/x.md", reason: "outside" },
            { file: "project/큰.bin", reason: "invalid" },
        ]);
    });

    it("턴 하나에 한 번만 답하고, 같은 파일의 거듭은 처음 것만 올린다", async () =>
    {
        const drive = await threadDrive();
        const first = await drive.save([
            { file: "project/거듭.md", baseVersion: 0, size: 1, data: encode("1") },
            { file: "project/거듭.md", baseVersion: 0, size: 1, data: encode("2") },
        ]);
        const again = await drive.save([{ file: "project/또.md", baseVersion: 0, size: 1, data: encode("x") }]);

        expect(first.answer.results).toEqual([{ file: "project/거듭.md", outcome: "written", version: 1 }]);
        expect(again).toEqual({ answer: { type: "drive.saved", results: [] } });
        expect((await drive.pull([])).put.length).toBeGreaterThan(0);
        expect(await drive.pull([])).toEqual({ type: "drive.pull", put: [], remove: [] });
    });

    it("올리기는 파일 100개까지만 답하고, 너무 긴 경로는 답하지 않는다", async () =>
    {
        const many = Array.from({ length: 103 }, (_, index) => ({ file: `project/많이/${index}.md`, baseVersion: 0, size: 1, data: encode("x") }));
        const saved = await (await threadDrive()).save([{ file: `project/${"가".repeat(1100)}.md`, baseVersion: 0, size: 1, data: encode("x") }, ...many]);

        expect(saved.answer.results).toHaveLength(100);
        expect(saved.answer.results.map((each) => each.file)).not.toContain(`project/${"가".repeat(1100)}.md`);
    });

    it("올리기는 바이트가 32MB 를 넘기 전까지만 답한다", async () =>
    {
        const big = Buffer.alloc(3 * 1024 * 1024, 1).toString("base64");
        const saved = await (await threadDrive()).save(Array.from({ length: 12 }, (_, index) => ({ file: `project/큰/${index}.bin`, baseVersion: 0, size: 3 * 1024 * 1024, data: big })));

        expect(saved.answer.results.length).toBeLessThanOrEqual(10);
        expect(saved.answer.results.length).toBeGreaterThan(0);
    });

    it("올릴 것이 없으면 알리지 않는다", async () =>
    {
        expect((await (await threadDrive()).save([])).event).toBeUndefined();
    });
});

describe("턴 끝의 변경 사항", () =>
{
    const project = (): SpaceScope => ({ kind: "project", projectId: ids.campaign });

    it("드라이브에 새 버전으로 올린 파일은 기준 버전과 견준 diff 로 files.changed 에 실린다. 「변경 사항」은 에이전트가 드라이브에서 고친 것을 보인다", async () =>
    {
        await writeDriveFile(project(), { path: "변경/일정.md", content: "월 기획\n화 시안\n", baseVersion: 0 }, maker, config);

        const saved = await (await threadDrive()).save([{ file: "project/변경/일정.md", baseVersion: 1, size: 20, data: encode("월 기획\n화 시안 다듬기\n수 검토\n") }]);

        expect(saved.changes?.kind).toBe("files.changed");
        expect(saved.changes?.files).toEqual([{ path: "캠페인 공간/변경/일정.md", added: 2, removed: 1 }]);
        expect(saved.changes?.patch).toContain("diff --git a/캠페인 공간/변경/일정.md b/캠페인 공간/변경/일정.md");
        expect(saved.changes?.patch).toContain("-화 시안");
        expect(saved.changes?.patch).toContain("+화 시안 다듬기");
        expect(saved.changes?.patch).toContain(" 월 기획");
    });

    it("새로 만든 파일은 빈 파일과 견주어 모든 줄이 더한 줄이다", async () =>
    {
        const saved = await (await threadDrive()).save([{ file: "project/변경/새 메모.md", baseVersion: 0, size: 10, data: encode("하나\n둘\n") }]);

        expect(saved.changes?.files).toEqual([{ path: "캠페인 공간/변경/새 메모.md", added: 2, removed: 0 }]);
        expect(saved.changes?.patch).toContain("+하나");
    });

    it("경로의 첫 마디는 공간 이름으로 바꿔 싣는다. 디스크의 폴더 이름(project · shared/team-…)은 사람이 모른다", async () =>
    {
        const saved = await (await threadDrive()).save([{ file: "project/변경/이름.md", baseVersion: 0, size: 1, data: encode("x") }]);

        expect(saved.changes?.files.map((file) => file.path)).toEqual(["캠페인 공간/변경/이름.md"]);
        expect(spacePath(`shared/project-${ids.design}/시안/D.md`, saved.event?.spaces ?? [])).toBe("디자인 공간(공유)/시안/D.md");
    });

    it("그사이 원본이 바뀌어 사본으로 올린 파일은 사본의 이름으로 새 파일처럼 실린다", async () =>
    {
        await writeDriveFile(project(), { path: "변경/표.md", content: "처음 표\n", baseVersion: 0 }, maker, config);
        await writeDriveFile(project(), { path: "변경/표.md", content: "만든 사람의 표\n", baseVersion: 1 }, maker, config);

        const saved = await (await threadDrive()).save([{ file: "project/변경/표.md", baseVersion: 1, size: 10, data: encode("기획봇의 표\n") }]);

        expect(saved.changes?.files).toEqual([{ path: "캠페인 공간/변경/표 (기획봇 고침).md", added: 1, removed: 0 }]);
    });

    it("보류한 파일과 같은 바이트라 새 버전이 서지 않은 파일은 싣지 않는다. 드라이브에 새로 쓰지 않은 것은 바뀐 것이 아니다", async () =>
    {
        await writeDriveFile(project(), { path: "변경/그대로.md", content: "그대로", baseVersion: 0 }, maker, config);

        const saved = await (await threadDrive()).save([
            { file: "project/변경/그대로.md", baseVersion: 1, size: 9, data: encode("그대로") },
            { file: "agent/노트.md", baseVersion: 1, size: 6, data: encode("고친 일솜씨") },
        ]);

        expect(saved.event?.held).toEqual([{ file: "agent/노트.md", reason: "readonly" }]);
        expect(saved.changes).toBeUndefined();
    });

    it("글이 아닌 파일은 줄 수 없이 이름만 싣는다", async () =>
    {
        const saved = await (await threadDrive()).save([{ file: "project/변경/그림.png", baseVersion: 0, size: 4, data: Buffer.from([0x89, 0x50, 0x00, 0xff]).toString("base64") }]);

        expect(saved.changes?.files).toEqual([{ path: "캠페인 공간/변경/그림.png", added: 0, removed: 0 }]);
        expect(saved.changes?.patch).toContain("diff --git a/캠페인 공간/변경/그림.png b/캠페인 공간/변경/그림.png");
        expect(saved.changes?.patch).not.toContain("@@");
    });

    it("driveAnswer 는 드라이브 알림 뒤에 변경 사항을 낸다", async () =>
    {
        const emitted: Array<string> = [];

        await driveAnswer({ emit: (event) => emitted.push(event.kind) }, await threadDrive(), { type: "drive.changed", files: [{ file: "project/변경/답.md", baseVersion: 0, size: 1, data: encode("x") }] });

        expect(emitted).toEqual(["drive.synced", "files.changed"]);
    });
});
