import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

import { teamSlug } from "@os-playground/agents";

import { ensureTenant, LOCAL_USER, localConfig } from "./config";
import { listSpace, readDriveFile, writeDriveFile } from "./drive";
import { storeBytes, textBytes } from "./drive-bytes";
import { memoryPrompt, placedMemory, sessionPlaces } from "./memory-context";
import { forgetMoved, moveOldMemory } from "./memory-move";
import { addTeamMember, createTeam } from "./teams";
import { hireInLedger } from "./testing/fixtures";

/**
 * 세션에 넣는 메모리(2026-11-06). 커널이 턴 앞에 자리마다의 `memory/MEMORY.md` 와 다른 메모리 파일의 목록을 DB 에서 읽는다. 채널의 대화는 브리핑에,
 * 채널에 서지 않은 대화(DM · 배포의 실행)는 시스템 프롬프트에 싣는다. 옛 기억(`os.memory`)은 처음 읽을 때 메모리 공간으로 옮긴다.
 *
 * 배포 카피는 마케팅 팀(공개)의 팀원이다. 민지는 조직의 구성원이다.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });

const cast = { copy: "", marketing: "", minji: "00000000-0000-4000-8000-0000000000d1" };

const NOTE = "---\nname: 말투\ndescription: 보고서의 말투\n---\n해요체";

const sessionOf = async (seat: { readonly threadId?: string; readonly openedBy?: string } = {}): Promise<string> =>
{
    const id = randomUUID();

    await config.store.createSession({
        id,
        tenantId: config.tenantId,
        header: { kind: "header", version: 1, prompt: "도와줘", model: "m", recordedAt: "2026-11-06T05:00:00.000Z", sdkVersion: "0" },
        createdAt: "2026-11-06T05:00:00.000Z",
        instanceId: cast.copy,
        ...seat,
    });

    return id;
};

beforeAll(async () =>
{
    await ensureTenant(config);
    cast.copy = await hireInLedger(config, "카피");
    cast.marketing = (await createTeam("마케팅", config))?.id ?? "";
    await addTeamMember(cast.marketing, { type: "instance", instanceId: cast.copy }, config);
    await config.store.ensureMember(config.tenantId, { userId: cast.minji, role: "member", name: "민지" });

    const me = { type: "user_actor", userId: LOCAL_USER.id } as const;

    await writeDriveFile({ kind: "agent", instanceId: cast.copy }, { path: "memory/MEMORY.md", content: "- 표는 마크다운으로 만든다" }, me, config);
    await writeDriveFile({ kind: "agent", instanceId: cast.copy }, { path: "memory/tone.md", content: NOTE }, me, config);
});

describe("세션에 넣는 메모리", () =>
{
    it("DM 의 시스템 프롬프트에는 안내와 함께 에이전트 → 그 DM 의 MEMORY.md 와 목록이 실린다", async () =>
    {
        const minji = { type: "user_actor", userId: cast.minji } as const;

        await writeDriveFile({ kind: "dm", instanceId: cast.copy, userId: cast.minji }, { path: "memory/MEMORY.md", content: "- 민지는 짧은 답을 좋아한다" }, minji, config);

        const prompt = await memoryPrompt(await sessionOf({ openedBy: cast.minji }), cast.copy, config) ?? "";

        expect(prompt).toContain("# 메모리");
        expect(prompt).toContain("- /memories/dm/: 이 DM 의 사람에 대한 것");
        expect(prompt).toContain("- 표는 마크다운으로 만든다");
        expect(prompt).toContain("- /memories/agent/tone.md · 말투: 보고서의 말투");
        expect(prompt.indexOf("표는 마크다운")).toBeLessThan(prompt.indexOf("민지는 짧은 답을 좋아한다"));
    });

    it("다른 사람의 DM 에는 그 DM 의 메모리가 실리지 않는다", async () =>
    {
        const prompt = await memoryPrompt(await sessionOf({ openedBy: LOCAL_USER.id }), cast.copy, config) ?? "";

        expect(prompt).not.toContain("민지는 짧은 답을 좋아한다");
        expect(prompt).toContain("- 표는 마크다운으로 만든다");
    });

    it("채널의 대화는 시스템 프롬프트에 안내만 싣는다. 메모리는 브리핑에 실린다", async () =>
    {
        const root = await config.store.addChannelMessage(config.tenantId, { id: randomUUID(), channel: { kind: "team", teamId: cast.marketing }, author: { type: "user", userId: LOCAL_USER.id }, text: "부탁해요", at: "2026-11-06T05:00:00.000Z" });
        const prompt = await memoryPrompt(await sessionOf({ threadId: root?.id ?? "" }), cast.copy, config) ?? "";

        expect(prompt).toContain(`- /memories/team/${teamSlug("마케팅", cast.marketing)}/: 그 팀의 일하는 방식`);
        expect(prompt).not.toContain("표는 마크다운");
    });

    it("meta 칸이 빈 지난 메모리 파일은 읽는 김에 frontmatter 를 읽어 채운다", async () =>
    {
        const space = await config.store.ensureSpace(config.tenantId, { id: randomUUID(), scope: { kind: "agent", instanceId: cast.copy }, createdAt: "2026-11-06T05:00:00.000Z" });
        const bytes = textBytes("---\nname: 지난 파일\ndescription: meta 없이 적힌 파일\n---\n");
        const blob = await storeBytes(space?.id ?? "", randomUUID(), randomUUID(), bytes, "text/markdown", config);

        await config.store.writeDriveFile(config.tenantId, space?.id ?? "", { id: randomUUID(), fileId: randomUUID(), path: "memory/old.md", blob, author: { type: "user_actor", userId: LOCAL_USER.id }, now: "2026-11-06T05:00:00.000Z" });

        const session = await sessionOf();
        const found = await sessionPlaces(session, cast.copy, config);
        const [self] = await placedMemory(found?.places ?? [], session, cast.copy, config);

        expect(self?.files).toContainEqual({ path: "memory/old.md", name: "지난 파일", description: "meta 없이 적힌 파일" });
        expect((await listSpace({ kind: "agent", instanceId: cast.copy }, { type: "user_actor", userId: LOCAL_USER.id }, config))?.find((entry) => entry.path === "memory/old.md")?.meta).toEqual({ name: "지난 파일", description: "meta 없이 적힌 파일" });
    });
});

describe("옛 기억 옮기기", () =>
{
    it("옛 기억은 범위에 따라 에이전트 공간 · DM 공간 · 채널 공간의 memory/ 로 옮기고, 채널 공간에서는 배포마다 겹치지 않는 폴더에 둔다. 삭제한 메모리는 되살리지 않는다", async () =>
    {
        const id = await hireInLedger(config, "옛 비서");
        const instance = await config.store.getInstance(config.tenantId, id);
        const write = async (scope: string, path: string, content: string): Promise<void> =>
        {
            await config.store.writeMemory(config.tenantId, instance?.memoryStoreId ?? "", { id: randomUUID(), path, content, scope, actor: { type: "user_actor", userId: LOCAL_USER.id }, now: "2026-11-04T00:00:00.000Z" });
        };
        const owner = { type: "user_actor", userId: LOCAL_USER.id } as const;

        await write("org", "MEMORY.md", "- 옛 핵심");
        await write(`person:${cast.minji}`, "likes.md", "민지의 취향");
        await write(`team:${cast.marketing}`, "plan.md", "마케팅 계획");

        expect(await moveOldMemory(id, config)).toBe(3);
        expect((await readDriveFile({ kind: "agent", instanceId: id }, "memory/MEMORY.md", owner, config))?.content).toBe("- 옛 핵심");
        expect((await readDriveFile({ kind: "dm", instanceId: id, userId: cast.minji }, "memory/likes.md", { type: "user_actor", userId: cast.minji }, config))?.content).toBe("민지의 취향");
        expect((await readDriveFile({ kind: "team", teamId: cast.marketing }, `memory/${id}/plan.md`, owner, config))?.content).toBe("마케팅 계획");

        await writeDriveFile({ kind: "agent", instanceId: id }, { path: "memory/MEMORY.md", content: null }, owner, config);
        forgetMoved();

        expect(await moveOldMemory(id, config)).toBe(0);
        expect(await readDriveFile({ kind: "agent", instanceId: id }, "memory/MEMORY.md", owner, config)).toBeUndefined();
    });
});
