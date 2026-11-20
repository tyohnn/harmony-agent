import { randomUUID } from "node:crypto";

import type { SessionEvent } from "@os-playground/session";
import { beforeAll, describe, expect, it } from "vitest";

import { ensureTenant, LOCAL_USER, localConfig } from "./config";
import { writeDriveFile } from "./drive";
import { turnMemory } from "./memory-turn";
import { inviteToProject } from "./projects";
import { hireInLedger, projectInLedger } from "./testing/fixtures";

/**
 * 턴의 메모리(2026-11-17). 시스템 프롬프트의 메모리는 세션의 첫 턴에 읽어 고정하고(`memory.loaded` fixed), 다음 턴은 그 글을 그대로 쓴다.
 * 그사이 바뀐 메모리 파일은 그 턴 입력 앞의 「바뀐 메모리」로 한 번만 싣는다(`memory.loaded` changed). 압축 뒤 첫 턴은 다시 고정한다.
 *
 * 고용한 에이전트 카피의 에이전트 자리에 조직 소유자가 MEMORY.md 를 적어 두었다. 카피의 실행(채널에 서지 않은 세션)은 메모리를 시스템 프롬프트에 싣고,
 * 캠페인 프로젝트의 스레드에 선 세션은 메모리를 브리핑에 싣는다.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });

const cast = { copy: "", campaign: "" };

const me = { type: "user_actor", userId: LOCAL_USER.id } as const;

const said: SessionEvent = { kind: "user.said", text: "이어 가자" };

const sessionOf = async (threadId?: string): Promise<string> =>
{
    const id = randomUUID();

    await config.store.createSession({
        id,
        tenantId: config.tenantId,
        header: { kind: "header", version: 1, prompt: "도와줘", model: "m", recordedAt: "2026-11-17T05:00:00.000Z", sdkVersion: "0" },
        createdAt: "2026-11-17T05:00:00.000Z",
        instanceId: cast.copy,
        ...(threadId === undefined ? {} : { threadId, openedBy: LOCAL_USER.id }),
    });

    return id;
};

/** 세션 하나의 이벤트를 쌓아 가며 턴을 하나씩 연다 */
const conversation = (sessionId: string): { readonly events: Array<SessionEvent>; readonly turn: (announce?: boolean) => ReturnType<typeof turnMemory> } =>
{
    const events: Array<SessionEvent> = [];

    return {
        events,
        turn: async (announce = true) =>
        {
            events.push(said);

            return turnMemory({ sessionId, instanceId: cast.copy, events: [...events], announce }, config, (event) => events.push(event));
        },
    };
};

const agentIndex = async (content: string): Promise<void> =>
{
    await writeDriveFile({ kind: "agent", instanceId: cast.copy }, { path: "memory/MEMORY.md", content }, me, config);
};

beforeAll(async () =>
{
    await ensureTenant(config);
    cast.copy = await hireInLedger(config, "카피");
    cast.campaign = (await projectInLedger("캠페인", config)).id;
    await inviteToProject(cast.campaign, { type: "instance", instanceId: cast.copy }, config);
});

describe("턴의 메모리", () =>
{
    it("시스템 프롬프트의 메모리는 세션을 열 때 읽은 것으로 고정되고, 그 뒤 턴에서 메모리가 바뀌어도 시스템 프롬프트는 같다", async () =>
    {
        await agentIndex("- 표는 마크다운으로 만든다");

        const talk = conversation(await sessionOf());
        const first = await talk.turn();

        await agentIndex("- 표는 CSV 로 만든다");

        const second = await talk.turn();

        expect(first.system).toContain("- 표는 마크다운으로 만든다");
        expect(second.system).toBe(first.system);
        expect(talk.events.filter((event) => event.kind === "memory.loaded").map((event) => event.kind === "memory.loaded" ? event.mode : "")).toEqual(["fixed", "changed"]);
        expect(talk.events.find((event) => event.kind === "memory.loaded")).toMatchObject({ mode: "fixed", text: first.system, files: [{ path: "/memories/agent/MEMORY.md", version: expect.any(Number) }] });
    });

    it("그사이 바뀐 메모리 파일은 그 턴 입력 앞의 「바뀐 메모리」에 한 번만 실린다", async () =>
    {
        await agentIndex("- 보고는 짧게");

        const talk = conversation(await sessionOf());

        expect((await talk.turn()).changes).toBeUndefined();

        await agentIndex("- 보고는 표 하나로");
        await writeDriveFile({ kind: "agent", instanceId: cast.copy }, { path: "memory/deadline.md", content: "---\nname: 마감\ndescription: 출시 일정과 이유\n---\n금요일" }, me, config);

        // ⚠ 이어 가는 조각(announce 가 거짓)은 싣지 않는다. 그 턴의 첫 조각이 이미 실었거나 다음 턴이 싣는다
        expect((await talk.turn(false)).changes).toBeUndefined();

        const changed = await talk.turn();

        expect(changed.changes).toContain("<memory-changes>");
        expect(changed.changes).toContain("- /memories/agent/MEMORY.md(고침):\n- 보고는 표 하나로");
        expect(changed.changes).toContain("- /memories/agent/deadline.md · 마감: 출시 일정과 이유(새 파일)");
        expect((await talk.turn()).changes).toBeUndefined();
    });

    it("프로젝트의 대화도 시스템 프롬프트(안내)를 고정하고, 브리핑에 실린 뒤 바뀐 프로젝트의 메모리를 「바뀐 메모리」로 싣는다", async () =>
    {
        const root = await config.store.addChannelMessage(config.tenantId, { id: randomUUID(), channel: { kind: "project", projectId: cast.campaign }, author: { type: "user", userId: LOCAL_USER.id }, text: "부탁해요", at: "2026-11-17T05:00:00.000Z" });
        const talk = conversation(await sessionOf(root?.id ?? ""));
        const first = await talk.turn();

        await writeDriveFile({ kind: "project", projectId: cast.campaign }, { path: "memory/launch.md", content: "---\nname: 출시\ndescription: 출시 장소\n---\n성수동" }, me, config);

        const second = await talk.turn();

        expect(first.system).toContain("- /memories/project/: 이 프로젝트의 사실과 결정");
        expect(second.system).toBe(first.system);
        expect(second.changes).toContain("- /memories/project/launch.md · 출시: 출시 장소(새 파일)");
    });

    it("압축 뒤 첫 턴은 메모리를 다시 읽어 고정을 새로 한다", async () =>
    {
        await agentIndex("- 회의는 30분");

        const talk = conversation(await sessionOf());
        const first = await talk.turn();

        await agentIndex("- 회의는 15분");
        talk.events.push({ kind: "hook", name: "PostCompact", input: { trigger: "auto" } });

        const refreshed = await talk.turn();
        const after = await talk.turn();

        expect(first.system).toContain("- 회의는 30분");
        expect(refreshed.system).toContain("- 회의는 15분");
        expect(refreshed.changes).toBeUndefined();
        expect(after.system).toBe(refreshed.system);
        expect(talk.events.filter((event) => event.kind === "memory.loaded" && event.mode === "fixed")).toHaveLength(2);
    });
});
