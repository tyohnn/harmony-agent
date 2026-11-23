import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

import { ensureTenant, LOCAL_USER, localConfig } from "./config";
import { listSpace, readDriveFile, writeDriveFile } from "./drive";
import { storeBytes, textBytes } from "./drive-bytes";
import { memoryPrompt, placedMemory, sessionPlaces } from "./memory-context";
import { forgetMoved, moveOldMemory } from "./memory-move";
import { inviteToProject } from "./projects";
import { hireInLedger, projectInLedger } from "./testing/fixtures";

/**
 * 세션에 넣는 메모리(2026-11-06). 커널이 턴 앞에 자리마다의 `memory/MEMORY.md` 와 다른 메모리 파일의 목록을 DB 에서 읽는다. 채널의 대화는 브리핑에,
 * 채널에 서지 않은 대화(사람이 연 세션 · 고용한 에이전트의 실행)는 시스템 프롬프트에 싣는다. 자리는 프로젝트와 에이전트 둘이다(2026-11-17). 옛 기억(`os.memory`)은 처음 읽을 때 메모리 공간으로 옮긴다.
 *
 * 고용한 에이전트 카피는 마케팅 프로젝트(공개)에 더한 에이전트다. 민지는 조직의 구성원이다.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });

const cast = { copy: "", marketing: "", minji: "00000000-0000-4000-8000-0000000000d1" };

const NOTE = "---\nname: 말투\ndescription: 보고서의 말투\n---\n해요체";

const sessionOf = async (seat: { readonly threadId?: string; readonly openedBy?: string } = {}, instanceId: string = cast.copy): Promise<string> =>
{
    const id = randomUUID();

    await config.store.createSession({
        id,
        tenantId: config.tenantId,
        header: { kind: "header", version: 1, prompt: "도와줘", model: "m", recordedAt: "2026-11-06T05:00:00.000Z", sdkVersion: "0" },
        createdAt: "2026-11-06T05:00:00.000Z",
        instanceId,
        ...seat,
    });

    return id;
};

beforeAll(async () =>
{
    await ensureTenant(config);
    cast.copy = await hireInLedger(config, "카피");
    cast.marketing = (await projectInLedger("마케팅", config)).id;
    await inviteToProject(cast.marketing, { type: "instance", instanceId: cast.copy }, config);
    await config.store.ensureMember(config.tenantId, { userId: cast.minji, role: "member", name: "민지" });

    const me = { type: "user_actor", userId: LOCAL_USER.id } as const;

    await writeDriveFile({ kind: "agent", instanceId: cast.copy }, { path: "memory/MEMORY.md", content: "- 표는 마크다운으로 만든다" }, me, config);
    await writeDriveFile({ kind: "agent", instanceId: cast.copy }, { path: "memory/tone.md", content: NOTE }, me, config);
});

describe("세션에 넣는 메모리", () =>
{
    it("채널에 서지 않은 대화(사람이 연 세션 · 고용한 에이전트의 실행)의 시스템 프롬프트에는 안내와 함께 에이전트 자리의 MEMORY.md 와 목록만 실린다. 옛 DM 자리는 싣지 않는다", async () =>
    {
        const minji = { type: "user_actor", userId: cast.minji } as const;

        await writeDriveFile({ kind: "dm", instanceId: cast.copy, userId: cast.minji }, { path: "memory/MEMORY.md", content: "- 민지는 짧은 답을 좋아한다" }, minji, config);

        for (const seat of [{ openedBy: cast.minji }, {}])
        {
            const prompt = await memoryPrompt(await sessionOf(seat), cast.copy, config) ?? "";

            expect(prompt).toContain("# 메모리");
            expect(prompt).toContain("- 표는 마크다운으로 만든다");
            expect(prompt).toContain("- /memories/agent/tone.md · 말투: 보고서의 말투");
            expect(prompt).not.toContain("민지는 짧은 답을 좋아한다");
            expect(prompt).not.toContain("/memories/dm");
        }
    });

    it("프로젝트의 대화는 시스템 프롬프트에 안내만 싣는다. 메모리는 브리핑에 실리고, 상태가 바뀌면 MEMORY.md 를 고치라는 줄은 코디네이터에게만 싣는다", async () =>
    {
        const project = await projectInLedger("캠페인", config);
        const harmony = project.coordinator.type === "instance" ? project.coordinator.instanceId : "";

        await inviteToProject(project.id, { type: "instance", instanceId: cast.copy }, config);

        const root = await config.store.addChannelMessage(config.tenantId, { id: randomUUID(), channel: { kind: "project", projectId: project.id }, author: { type: "user", userId: LOCAL_USER.id }, text: "부탁해요", at: "2026-11-06T05:00:00.000Z" });
        const prompt = await memoryPrompt(await sessionOf({ threadId: root?.id ?? "" }), cast.copy, config) ?? "";
        const coordinator = await memoryPrompt(await sessionOf({ threadId: root?.id ?? "" }, harmony), harmony, config) ?? "";

        expect(prompt).toContain("- /memories/project/: 이 프로젝트의 사실과 결정");
        expect(prompt).not.toContain("표는 마크다운");
        expect(prompt).not.toContain("프로젝트의 상태(목표");
        expect(coordinator).toContain("- 프로젝트의 상태(목표 · 진행 중인 일 · 결정 · 열린 질문)가 바뀌었으면 /memories/project/MEMORY.md 를");
    });

    it("하모니의 시스템 프롬프트는 프로젝트 메모리만 안내하고 에이전트 메모리를 적지 않는다. 하모니에게는 에이전트 공간이 없다(2026-11-19)", async () =>
    {
        const project = await projectInLedger("하모니의 자리", config);
        const harmony = project.coordinator.type === "instance" ? project.coordinator.instanceId : "";
        const root = await config.store.addChannelMessage(config.tenantId, { id: randomUUID(), channel: { kind: "project", projectId: project.id }, author: { type: "user", userId: LOCAL_USER.id }, text: "부탁해요", at: "2026-11-06T05:00:00.000Z" });
        const session = await sessionOf({ threadId: root?.id ?? "" }, harmony);

        expect((await sessionPlaces(session, harmony, config))?.places.map((place) => place.kind)).toEqual(["project"]);
        expect(await memoryPrompt(session, harmony, config)).toContain("- /memories/project/: 이 프로젝트의 사실과 결정");
        expect(await memoryPrompt(session, harmony, config)).not.toContain("/memories/agent");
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
    it("옛 기억은 범위에 따라 에이전트 공간 · DM 공간 · 채널 공간의 memory/ 로 옮기고, 채널 공간에서는 고용한 에이전트마다 겹치지 않는 폴더에 둔다. 걷은 팀 채널(2026-11-20)의 옛 기억은 옮기지 않고, 삭제한 메모리는 되살리지 않는다", async () =>
    {
        const id = await hireInLedger(config, "옛 비서");
        const instance = await config.store.getAgentInstance(config.tenantId, id);
        const write = async (scope: string, path: string, content: string): Promise<void> =>
        {
            await config.store.writeMemory(config.tenantId, instance?.memoryStoreId ?? "", { id: randomUUID(), path, content, scope, actor: { type: "user_actor", userId: LOCAL_USER.id }, now: "2026-11-04T00:00:00.000Z" });
        };
        const owner = { type: "user_actor", userId: LOCAL_USER.id } as const;

        await write("org", "MEMORY.md", "- 옛 핵심");
        await write(`person:${cast.minji}`, "likes.md", "민지의 취향");
        await write(`project:${cast.marketing}`, "plan.md", "마케팅 계획");
        await write(`team:${randomUUID()}`, "gone.md", "걷은 팀의 계획");

        expect(await moveOldMemory(id, config)).toBe(3);
        expect((await readDriveFile({ kind: "agent", instanceId: id }, "memory/MEMORY.md", owner, config))?.content).toBe("- 옛 핵심");
        expect((await readDriveFile({ kind: "dm", instanceId: id, userId: cast.minji }, "memory/likes.md", { type: "user_actor", userId: cast.minji }, config))?.content).toBe("민지의 취향");
        expect((await readDriveFile({ kind: "project", projectId: cast.marketing }, `memory/${id}/plan.md`, owner, config))?.content).toBe("마케팅 계획");

        await writeDriveFile({ kind: "agent", instanceId: id }, { path: "memory/MEMORY.md", content: null }, owner, config);
        forgetMoved();

        expect(await moveOldMemory(id, config)).toBe(0);
        expect(await readDriveFile({ kind: "agent", instanceId: id }, "memory/MEMORY.md", owner, config)).toBeUndefined();
    });
});
