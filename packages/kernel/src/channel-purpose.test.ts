import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Principal } from "@os-playground/agents";

import { COLLEAGUE_USER } from "./auth/seed";
import { channelPurpose, purposeOf, setChannelPurpose } from "./channel-purpose";
import { kernelFor, LOCAL_USER, type KernelConfig } from "./config";
import { writeDriveFile } from "./drive";
import { createProject, openProject } from "./projects";
import { createTeam } from "./teams";
import { tempRoot, type TempRoot } from "./testing/root";

/**
 * 채널의 목적(2026-11-06). 팀 · 프로젝트를 만들 때 적고, 팀 설정 · 프로젝트 설정에서 고친다. 목적을 적은 적이 없는 지난 채널은 처음 읽을 때
 * 그 채널 공간의 `캔버스.md` 첫 단락을 옮긴다.
 *
 * 조직: 소유자 「나」와 구성원 「동료」. 마케팅은 나만 팀원인 공개 팀이다.
 */
const COLLEAGUE: Principal = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name };

let temp: TempRoot;
let me: KernelConfig;
let colleague: KernelConfig;

/** 목적의 칸이 생기기 전에 만든 팀처럼, 장부에 목적 없이 팀과 그 공간을 세운다 */
const legacyTeam = async (name: string, canvas?: string): Promise<string> =>
{
    const team = await me.store.createTeam(me.tenantId, { id: randomUUID(), name, createdAt: "2026-11-05T00:00:00.000Z" });

    await me.store.addTeamMember(me.tenantId, team.id, { type: "user", userId: LOCAL_USER.id }, "2026-11-05T00:00:00.000Z");
    await me.store.ensureSpace(me.tenantId, { id: randomUUID(), scope: { kind: "team", teamId: team.id }, createdAt: "2026-11-05T00:00:00.000Z" });

    if (canvas !== undefined)
    {
        await writeDriveFile({ kind: "team", teamId: team.id }, { path: "캔버스.md", content: canvas }, { type: "user_actor", userId: LOCAL_USER.id }, me);
    }

    return team.id;
};

beforeAll(async () =>
{
    temp = tempRoot("kernel-channel-purpose-");
    me = temp.config;
    colleague = kernelFor(me.tenantId, COLLEAGUE, temp.config);
    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
});

afterAll(() => temp.cleanup());

describe("만들 때 적는 목적", () =>
{
    it("팀을 만들 때 적은 목적은 앞뒤 빈칸을 걷어 적고, 비우면 빈 목적이다. 200자를 넘으면 팀을 만들지 않는다", async () =>
    {
        const team = await createTeam("마케팅", me, new Date(), { purpose: "  20대 캠퍼에게 가을 캠핑을 알린다 " });
        const bare = await createTeam("디자인", me);

        expect(team?.purpose).toBe("20대 캠퍼에게 가을 캠핑을 알린다");
        expect(bare?.purpose).toBe("");
        expect(await createTeam("넘치는 팀", me, new Date(), { purpose: "가".repeat(201) })).toBeUndefined();
    });

    it("프로젝트도 팀과 함께 열든 팀 없이 열든 목적을 적을 수 있고, 200자를 넘으면 long_purpose 로 열지 않는다", async () =>
    {
        const team = await createTeam("운영", me);
        const opened = await openProject({ name: "가을 캠페인", originTeamId: team?.id ?? "", teamIds: [], purpose: "11월 첫 주에 광고를 낸다" }, me);
        const loose = await createProject("할일 앱", me, new Date(), "public", "할 일을 카드로 모은다");

        expect(opened.kind === "opened" ? opened.project.purpose : undefined).toBe("11월 첫 주에 광고를 낸다");
        expect(loose.purpose).toBe("할 일을 카드로 모은다");
        expect(await openProject({ name: "넘치는 프로젝트", originTeamId: team?.id ?? "", teamIds: [], purpose: "가".repeat(201) }, me)).toEqual({ kind: "long_purpose", limit: 200 });
    });
});

describe("고치는 목적", () =>
{
    it("팀의 목적은 구성원과 소유자가 고치고, 공개 채널을 볼 수만 있는 사람은 not-member 로 거절된다. 200자를 넘으면 too-long 이다", async () =>
    {
        const teamId = (await createTeam("마케팅 2", me))?.id ?? "";
        const scope = { kind: "team", teamId } as const;

        expect(await setChannelPurpose(scope, " 가을 캠핑을 알린다 ", me)).toEqual({ kind: "saved", purpose: "가을 캠핑을 알린다" });
        expect(await channelPurpose(scope, colleague)).toEqual({ purpose: "가을 캠핑을 알린다", editable: false });
        expect(await setChannelPurpose(scope, "남이 고친 목적", colleague)).toEqual({ kind: "not-member" });
        expect(await setChannelPurpose(scope, "가".repeat(201), me)).toEqual({ kind: "too-long", limit: 200 });
        expect(await channelPurpose(scope, me)).toEqual({ purpose: "가을 캠핑을 알린다", editable: true });
    });

    it("비공개 채널의 목적은 구성원이 아닌 사람에게 없는 것이고, 고치려 해도 missing 이다", async () =>
    {
        const teamId = (await createTeam("인수 준비", me, new Date(), { visibility: "private", purpose: "비밀" }))?.id ?? "";
        const scope = { kind: "team", teamId } as const;

        expect(await channelPurpose(scope, colleague)).toBeUndefined();
        expect(await setChannelPurpose(scope, "엿본 목적", colleague)).toEqual({ kind: "missing" });
    });

    it("프로젝트의 목적도 같은 판정으로 고치고, 빈 글로 비울 수 있다", async () =>
    {
        const project = await createProject("가을 행사", me, new Date(), "public", "행사를 연다");
        const scope = { kind: "project", projectId: project.id } as const;

        expect(await setChannelPurpose(scope, "", me)).toEqual({ kind: "saved", purpose: "" });
        expect(await setChannelPurpose(scope, "남이 고친 목적", colleague)).toEqual({ kind: "not-member" });
        expect(await channelPurpose(scope, me)).toEqual({ purpose: "", editable: true });
    });
});

describe("지난 캔버스에서 옮기기", () =>
{
    it("목적을 적은 적 없는 지난 채널은 처음 읽을 때 캔버스.md 의 첫 단락을 목적으로 옮겨 적고, 다음부터는 적은 목적을 읽는다(캔버스를 고쳐도 따라가지 않는다)", async () =>
    {
        const teamId = await legacyTeam("지난 마케팅", "# 가을 캠페인\n목표: 20대 캠퍼\n\n## 일정\n- 11월 첫 주");
        const scope = { kind: "team", teamId } as const;

        expect((await me.store.getTeam(me.tenantId, teamId))?.purpose).toBeUndefined();
        expect(await purposeOf(scope, me)).toBe("가을 캠페인 목표: 20대 캠퍼");
        expect((await me.store.getTeam(me.tenantId, teamId))?.purpose).toBe("가을 캠페인 목표: 20대 캠퍼");

        await writeDriveFile(scope, { path: "캔버스.md", content: "# 바뀐 캔버스", baseVersion: 1 }, { type: "user_actor", userId: LOCAL_USER.id }, me);

        expect(await purposeOf(scope, me)).toBe("가을 캠페인 목표: 20대 캠퍼");
    });

    it("캔버스도 없는 지난 채널은 빈 목적으로 적고, 사람이 비운 목적은 다시 옮기지 않는다", async () =>
    {
        const bare = await legacyTeam("지난 디자인");
        const cleared = await legacyTeam("지난 운영", "# 운영 수칙");

        expect(await purposeOf({ kind: "team", teamId: bare }, me)).toBe("");
        expect((await me.store.getTeam(me.tenantId, bare))?.purpose).toBe("");

        await setChannelPurpose({ kind: "team", teamId: cleared }, "", me);

        expect(await purposeOf({ kind: "team", teamId: cleared }, me)).toBe("");
    });

    it("없는 채널의 목적은 없다", async () =>
    {
        expect(await purposeOf({ kind: "team", teamId: randomUUID() }, me)).toBeUndefined();
    });
});
