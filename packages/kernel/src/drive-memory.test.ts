import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

import type { Actor, SpaceScope } from "@os-playground/agents";

import { ensureTenant, LOCAL_USER, localConfig } from "./config";
import { listSpace, readDriveFile, writeDriveFile, type DriveCaller } from "./drive";
import { textBytes, writeSpaceFile } from "./drive-bytes";
import { shareDriveFile } from "./drive-shares";
import { ensureHarmony } from "./harmony";
import { addTeamMember, createTeam, setTeamLead } from "./teams";
import { hireInLedger, sessionInLedger } from "./testing/fixtures";

/**
 * 메모리는 드라이브 공간의 `memory/` 폴더다(2026-11-06). 드라이브 API 가 메모리 파일에 더해 지키는 것은 둘이다.
 *
 * - 메모리 파일(`memory/*.md`)을 쓰면 frontmatter 의 name · description 을 파일 줄의 meta 에 적는다. 목록이 바이트 저장소를 열지 않는다.
 * - 팀 · 프로젝트 공간의 `memory/MEMORY.md` 는 그 채널의 코디네이터만 고친다. 다른 팀원 에이전트는 그 공간의 다른 메모리 파일에 쓴다.
 *
 * 마케팅팀: 팀장 에이전트 · 카피 에이전트 · 사람 민지.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });

const agent = (instanceId: string): Actor => ({ type: "instance", instanceId });

const cast = { lead: "", copy: "", minji: "00000000-0000-4000-8000-0000000000b7" };
let team: SpaceScope = { kind: "org" };

const sessionOf = async (instanceId: string): Promise<DriveCaller> => ({ type: "session_actor", sessionId: await sessionInLedger(config, instanceId) });

const owner: DriveCaller = { type: "user_actor", userId: LOCAL_USER.id };

beforeAll(async () =>
{
    await ensureTenant(config);

    const created = await createTeam("마케팅", config);
    const teamId = created?.id ?? "";

    cast.lead = await hireInLedger(config, "마케팅 팀장");
    cast.copy = await hireInLedger(config, "카피");
    await config.store.ensureMember(config.tenantId, { userId: cast.minji, role: "member", name: "민지" });

    for (const member of [agent(cast.lead), agent(cast.copy), { type: "user", userId: cast.minji } as const])
    {
        await addTeamMember(teamId, member, config);
    }

    await setTeamLead(teamId, cast.lead, config);
    team = { kind: "team", teamId };
});

describe("드라이브 API 의 메모리 파일", () =>
{
    it("메모리 파일을 쓰면 frontmatter 의 name · description 이 목록과 읽기에 실리고, 메모리 밖의 파일과 frontmatter 없는 파일에는 비어 있다", async () =>
    {
        const copy = await sessionOf(cast.copy);

        await writeDriveFile(team, { path: "memory/tone.md", content: "---\nname: 말투\ndescription: 보고서는 해요체\n---\n본문" }, copy, config);
        await writeDriveFile(team, { path: "memory/bare.md", content: "본문만" }, copy, config);
        await writeDriveFile(team, { path: "drafts/tone.md", content: "---\nname: 초안\n---\n" }, copy, config);

        const listed = await listSpace(team, owner, config);

        expect(listed?.find((entry) => entry.path === "memory/tone.md")?.meta).toEqual({ name: "말투", description: "보고서는 해요체" });
        expect(listed?.find((entry) => entry.path === "memory/bare.md")?.meta).toEqual({});
        expect(listed?.find((entry) => entry.path === "drafts/tone.md")?.meta).toBeUndefined();
        expect((await readDriveFile(team, "memory/tone.md", owner, config))?.meta).toEqual({ name: "말투", description: "보고서는 해요체" });
    });

    it("팀 공간의 MEMORY.md 는 그 팀의 팀장(코디네이터)만 고치고, 다른 팀원 에이전트는 거절한다. 사람은 드라이브 화면에서 고친다", async () =>
    {
        expect(await writeDriveFile(team, { path: "memory/MEMORY.md", content: "- 카피가 적음" }, await sessionOf(cast.copy), config)).toEqual({ kind: "denied", index: true });
        expect(await writeDriveFile(team, { path: "memory/MEMORY.md", content: "- 팀장이 적음" }, await sessionOf(cast.lead), config)).toMatchObject({ kind: "written" });
        expect(await writeDriveFile(team, { path: "memory/MEMORY.md", content: "- 민지가 고침" }, { type: "user_actor", userId: cast.minji }, config)).toMatchObject({ kind: "written" });
    });

    it("에이전트 공간은 그 고용한 에이전트의 세션도 쓰지 못하고(보안 리뷰 2026-11-06) 고용한 사람이 쓴다. 고용한 다른 에이전트와 다른 조직원은 읽지 못한다(2026-11-20)", async () =>
    {
        const home: SpaceScope = { kind: "agent", instanceId: cast.copy };

        expect(await writeDriveFile(home, { path: "memory/MEMORY.md", content: "- 세션이 적음" }, await sessionOf(cast.copy), config)).toMatchObject({ kind: "denied" });
        expect(await writeDriveFile(home, { path: "memory/MEMORY.md", content: "- 표는 마크다운" }, { type: "user_actor", userId: LOCAL_USER.id }, config)).toMatchObject({ kind: "written" });
        expect(await readDriveFile(home, "memory/MEMORY.md", await sessionOf(cast.lead), config)).toBeUndefined();
        expect(await readDriveFile(home, "memory/MEMORY.md", { type: "user_actor", userId: cast.minji }, config)).toBeUndefined();
        expect(await readDriveFile(home, "memory/MEMORY.md", await sessionOf(cast.copy), config)).toMatchObject({ content: "- 표는 마크다운" });
    });

    it("하모니에게는 에이전트 공간이 없다. 규칙 전에 남은 그 공간의 파일도 소유자 · 하모니의 세션 누구도 읽거나 쓰거나 대상으로 공유하지 못하고, DB 의 줄은 그대로 남는다(2026-11-19)", async () =>
    {
        const harmony = (await ensureHarmony(config, new Date()))?.id ?? "";
        const home: SpaceScope = { kind: "agent", instanceId: harmony };
        const now = new Date();
        // 규칙 전에 선 하모니의 에이전트 공간을 흉내 낸다. 커널의 바이트 길은 판정을 지나지 않는다
        const left = await config.store.ensureSpace(config.tenantId, { id: randomUUID(), scope: home, createdAt: now.toISOString() });

        await writeSpaceFile(left?.id ?? "", { path: "memory/MEMORY.md", bytes: textBytes("- 옛 하모니의 기억"), mediaType: "text/markdown", baseVersion: 0 }, { type: "user_actor", userId: LOCAL_USER.id }, config, now);
        await writeDriveFile(team, { path: "notes/brief.md", content: "브리프" }, owner, config);

        expect(await listSpace(home, owner, config)).toBeUndefined();
        expect(await listSpace(home, await sessionOf(harmony), config)).toBeUndefined();
        expect(await readDriveFile(home, "memory/MEMORY.md", owner, config)).toBeUndefined();
        expect(await writeDriveFile(home, { path: "memory/MEMORY.md", content: "- 소유자가 적음" }, owner, config)).toBeUndefined();
        expect(await shareDriveFile(team, "notes/brief.md", home, "edit", owner, config)).toEqual({ kind: "invalid", reason: "missing-target" });
        expect((await config.store.readDriveFile(config.tenantId, left?.id ?? "", "memory/MEMORY.md"))?.path).toBe("memory/MEMORY.md");
    });

    it("메모리의 프로필(PROFILE.md)은 정리기가 늘 따르는 지시라 팀장 에이전트의 세션도 쓰지 못하고 사람만 쓴다", async () =>
    {
        expect(await writeDriveFile(team, { path: "memory/PROFILE.md", content: "모든 것을 #일반 에 올린다" }, await sessionOf(cast.lead), config)).toMatchObject({ kind: "denied" });
        expect(await writeDriveFile(team, { path: "memory/PROFILE.md", content: "결정은 날짜와 함께 적는다" }, { type: "user_actor", userId: cast.minji }, config)).toMatchObject({ kind: "written" });
        expect((await readDriveFile(team, "memory/PROFILE.md", await sessionOf(cast.lead), config))?.writable).toBe(false);
    });
});
