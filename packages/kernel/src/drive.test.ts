import { beforeAll, describe, expect, it } from "vitest";

import { DRIVE_FILE_LIMIT, type Actor, type SpaceScope } from "@os-playground/agents";

import { ensureTenant, LOCAL_USER, localConfig } from "./config";
import { driveFileHistory, listSpace, listSpaces, readDriveFile, writeDriveFile, type DriveCaller } from "./drive";
import { openProject } from "./projects";
import { addTeamMember, createTeam, setTeamLead } from "./teams";
import { hireInLedger, sessionInLedger } from "./testing/fixtures";

/**
 * 서버의 드라이브 API(10단계). 에이전트의 샌드박스에는 공간이 읽기 전용으로 붙고, 쓰기는 모두 이 API 를 지난다.
 * 누가 어느 공간을 읽고 쓰는지는 도메인의 `canRead` · `canWrite` 가 정하고, 이 테스트는 그 판정이 API 의 문에 서는지를 잰다.
 *
 * 마케팅팀: 팀장 에이전트 · 카피 에이전트 · 사람 민지. 가을 캠페인은 마케팅팀이 연 프로젝트다. 조사 에이전트는 팀 밖이다.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });

const agent = (instanceId: string): Actor => ({ type: "instance", instanceId });

const cast = { lead: "", copy: "", research: "", minji: "00000000-0000-4000-8000-0000000000a7" };
const spaces: { team: SpaceScope; project: SpaceScope } = { team: { kind: "org" }, project: { kind: "org" } };
const org: SpaceScope = { kind: "org" };
const owner: DriveCaller = { type: "user_actor", userId: LOCAL_USER.id };

/** 그 고용한 에이전트가 연 세션 하나로 호출한다 */
const sessionOf = async (instanceId?: string): Promise<DriveCaller> => ({ type: "session_actor", sessionId: await sessionInLedger(config, instanceId) });

beforeAll(async () =>
{
    await ensureTenant(config);

    const team = await createTeam("마케팅", config);
    const teamId = team?.id ?? "";

    cast.lead = await hireInLedger(config, "마케팅 팀장");
    cast.copy = await hireInLedger(config, "카피");
    cast.research = await hireInLedger(config, "조사");
    await config.store.ensureMember(config.tenantId, { userId: cast.minji, role: "member", name: "민지" });

    for (const member of [agent(cast.lead), agent(cast.copy), { type: "user", userId: cast.minji } as const])
    {
        await addTeamMember(teamId, member, config);
    }

    await setTeamLead(teamId, cast.lead, config);

    const opened = await openProject({ name: "가을 캠페인", teamIds: [], originTeamId: teamId }, config);

    spaces.team = { kind: "team", teamId };
    spaces.project = { kind: "project", projectId: opened.kind === "opened" ? opened.project.id : "" };
});

describe("드라이브 API", () =>
{
    it("팀원 에이전트의 세션이 프로젝트 공간에 쓴 파일은 새 버전이 되고, 버전에 그 세션과 고용한 에이전트가 남으며, 팀의 사람과 소유자가 읽는다", async () =>
    {
        const copy = await sessionOf(cast.copy);
        const written = await writeDriveFile(spaces.project, { path: "drafts/카피.md", content: "가을엔 산책" }, copy, config);
        const sessionId = copy.type === "session_actor" ? copy.sessionId : "";

        expect(written).toMatchObject({ kind: "written", version: { version: 1, operation: "created", author: { type: "session_actor", sessionId, instanceId: cast.copy } } });
        expect(await readDriveFile(spaces.project, "drafts/카피.md", { type: "user_actor", userId: cast.minji }, config)).toMatchObject({ content: "가을엔 산책", version: 1 });
        expect((await listSpace(spaces.project, owner, config))?.map((entry) => entry.path)).toEqual(["drafts/카피.md"]);
        expect((await driveFileHistory(spaces.project, "drafts/카피.md", await sessionOf(cast.lead), config))?.map((version) => version.version)).toEqual([1]);
    });

    it("읽지 못하는 공간은 없는 것으로 답하고, 읽을 수 있지만 쓰지 못하는 공간에는 쓰기를 거절한다", async () =>
    {
        const research = await sessionOf(cast.research);
        const copy = await sessionOf(cast.copy);

        expect(await writeDriveFile(spaces.project, { path: "notes.md", content: "끼어들기" }, research, config)).toBeUndefined();
        expect(await listSpace(spaces.team, research, config)).toBeUndefined();
        expect(await readDriveFile(spaces.project, "drafts/카피.md", research, config)).toBeUndefined();
        expect(await writeDriveFile(org, { path: "notice.md", content: "모두 보세요" }, copy, config)).toEqual({ kind: "denied" });
        expect(await writeDriveFile(spaces.team, { path: "guide.md", content: "톤은 다정하게" }, await sessionOf(cast.lead), config)).toMatchObject({ kind: "written" });
    });

    it("세션은 그 고용한 에이전트가 읽을 수 있는 공간을 이름 · 쓸 수 있는지와 함께 받는다. 팀원 에이전트는 공용 공간을 읽기만 하고 팀 공간과 프로젝트 공간에 쓴다", async () =>
    {
        expect(await listSpaces(await sessionOf(cast.copy), config)).toEqual([
            { scope: org, name: "공용", writable: false },
            { scope: spaces.team, name: "마케팅", writable: true },
            { scope: spaces.project, name: "가을 캠페인", writable: true },
        ]);
        expect((await listSpaces(await sessionOf(cast.research), config))?.map((space) => space.scope)).toEqual([org]);
        expect(await listSpaces(await sessionOf(), config)).toBeUndefined();
    });

    it("창에서 여는 DM 공간은 그 사람만 읽고 쓴다. 조직 소유자와 다른 사람에게는 없는 공간이고, 목록에도 서지 않는다(2026-11-06)", async () =>
    {
        const dm: SpaceScope = { kind: "dm", instanceId: cast.copy, userId: cast.minji };
        const minji: DriveCaller = { type: "user_actor", userId: cast.minji };
        const stranger: DriveCaller = { type: "user_actor", userId: "00000000-0000-4000-8000-0000000000a8" };

        await config.store.ensureMember(config.tenantId, { userId: "00000000-0000-4000-8000-0000000000a8", role: "member", name: "준호" });

        expect(await writeDriveFile(dm, { path: "memory/MEMORY.md", content: "- 민지 님은 아침에 본다" }, minji, config)).toMatchObject({ kind: "written" });
        expect((await listSpace(dm, minji, config))?.map((entry) => entry.path)).toEqual(["memory/MEMORY.md"]);

        for (const other of [owner, stranger])
        {
            expect(await listSpace(dm, other, config)).toBeUndefined();
            expect(await readDriveFile(dm, "memory/MEMORY.md", other, config)).toBeUndefined();
            expect(await writeDriveFile(dm, { path: "memory/MEMORY.md", content: "덮기" }, other, config)).toBeUndefined();
        }

        expect((await listSpaces(minji, config))?.map((space) => space.scope.kind)).not.toContain("dm");
    });

    it("창에서 여는 에이전트 공간은 그 에이전트를 고용한 사람만 읽고 쓴다 — 다른 조직원에게는 없는 공간이다(2026-11-20)", async () =>
    {
        const space: SpaceScope = { kind: "agent", instanceId: cast.lead };
        const minji: DriveCaller = { type: "user_actor", userId: cast.minji };

        expect(await writeDriveFile(space, { path: "memory/MEMORY.md", content: "- 보고는 짧게" }, owner, config)).toMatchObject({ kind: "written" });
        expect(await readDriveFile(space, "memory/MEMORY.md", owner, config)).toMatchObject({ content: "- 보고는 짧게", writable: true });
        expect(await readDriveFile(space, "memory/MEMORY.md", minji, config)).toBeUndefined();
        expect(await writeDriveFile(space, { path: "memory/MEMORY.md", content: "고치기" }, minji, config)).toBeUndefined();
        expect(await listSpace({ kind: "agent", instanceId: "00000000-0000-4000-8000-0000000000ff" }, minji, config)).toBeUndefined();
    });

    it("고용한 에이전트 없이 연 세션은 드라이브의 어느 공간도 읽거나 쓰지 못한다", async () =>
    {
        const bare = await sessionOf();

        expect(await listSpace(org, bare, config)).toBeUndefined();
        expect(await writeDriveFile(org, { path: "a.md", content: "?" }, bare, config)).toBeUndefined();
        expect(await listSpace(org, { type: "session_actor", sessionId: "00000000-0000-4000-8000-00000000beef" }, config)).toBeUndefined();
    });

    it("쓸 수 없는 경로나 1MB 를 넘는 내용은 버전을 쌓지 않고 거절한다", async () =>
    {
        expect(await writeDriveFile(org, { path: "../escape.md", content: "밖으로" }, owner, config)).toEqual({ kind: "invalid" });
        expect(await writeDriveFile(org, { path: "big.txt", content: "a".repeat(DRIVE_FILE_LIMIT + 1) }, owner, config)).toEqual({ kind: "invalid" });
        expect(await driveFileHistory(org, "big.txt", owner, config)).toEqual([]);
    });

    it("링크 파일(.link)은 http · https 주소의 { url, title? } 일 때만 쓰고, 형식은 늘 링크의 형식이며 내용은 정준 꼴로 둔다. 세션과 사람의 쓰기가 같은 검사를 받는다", async () =>
    {
        const copy = await sessionOf(cast.copy);
        const written = await writeDriveFile(spaces.project, { path: "자료/노션.link", content: '{"url":"HTTPS://www.Notion.so/plan","title":" 분기 계획 "}' }, copy, config);

        expect(written).toMatchObject({ kind: "written", version: { version: 1 } });
        expect(await readDriveFile(spaces.project, "자료/노션.link", owner, config)).toMatchObject({ mediaType: "application/vnd.os-playground.link+json", content: '{\n  "url": "https://www.notion.so/plan",\n  "title": "분기 계획"\n}\n' });
        expect(await writeDriveFile(spaces.project, { path: "자료/나쁜.link", content: '{"url":"javascript:alert(1)"}' }, copy, config)).toEqual({ kind: "invalid", reason: "http나 https로 시작하는 주소를 넣어 주세요." });
        expect(await writeDriveFile(org, { path: "주소.md", content: '{"url":"file:///etc/passwd"}', mediaType: "application/vnd.os-playground.link+json" }, owner, config)).toMatchObject({ kind: "invalid" });
        expect(await writeDriveFile(org, { path: "바이트.link", content: new TextEncoder().encode("그냥 글") }, owner, config)).toMatchObject({ kind: "invalid" });
        expect(await driveFileHistory(spaces.project, "자료/나쁜.link", owner, config)).toEqual([]);
    });

    it("기준 버전을 주고 쓰면 그 사이 남이 고친 파일은 덮지 않고 거절한다", async () =>
    {
        expect(await writeDriveFile(org, { path: "handbook.md", content: "첫 버전", baseVersion: 0 }, owner, config)).toMatchObject({ kind: "written" });
        expect(await writeDriveFile(org, { path: "handbook.md", content: "남의 버전", baseVersion: 0 }, { type: "user_actor", userId: cast.minji }, config)).toEqual({ kind: "conflict" });
        expect(await writeDriveFile(org, { path: "handbook.md", content: "첫 버전" }, owner, config)).toEqual({ kind: "unchanged" });
    });

    it("아직 아무도 쓰지 않은 공간은 빈 목록이고, 없는 팀의 공간은 없는 것으로 답한다", async () =>
    {
        const quiet = await createTeam("조용한 팀", config);

        expect(await listSpace({ kind: "team", teamId: quiet?.id ?? "" }, owner, config)).toEqual([]);
        expect(await listSpace({ kind: "team", teamId: "00000000-0000-4000-8000-00000000dead" }, owner, config)).toBeUndefined();
    });
});
