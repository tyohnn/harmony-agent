import { randomUUID } from "node:crypto";

import type { ExtractedFact, MemoryCapture, Rewritten } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";
import { beforeAll, describe, expect, it } from "vitest";

import { ensureTenant, LOCAL_USER, localConfig } from "./config";
import { readDriveFile, writeDriveFile, type DriveCaller } from "./drive";
import { captureTurn } from "./memory-capture";
import { compileMemories } from "./memory-compile";
import type { Compiler, RewriteInput } from "./memory-compiler";
import { addTeamMember, createTeam, setTeamLead } from "./teams";
import { hireInLedger } from "./testing/fixtures";

/**
 * 시계 한 번의 정리를 파일마다 버전 하나로 쓰기와 이름 짓기(2026-11-12, `docs/findings.md` 의 실물 시험 ④ ⑤). 모델은 가짜 정리기(`byText`)가 대신한다.
 * 카피는 마케팅(공개) 팀의 팀원이고, 팀장이 팀 코디네이터다.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });

const cast = { lead: "", copy: "", marketing: "", marketingRoot: "" };

const NOW = new Date("2026-11-12T06:00:00.000Z");

const FINISHED: SessionEvent = { kind: "session.finished", isError: false, subtype: "success", costUsd: 0, durationMs: 1, turns: 1, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };

const owner: DriveCaller = { type: "user_actor", userId: LOCAL_USER.id };

const drain: Compiler = { extract: async () => [], rewrite: async () => ({ content: "" }) };

/** 그 범위에서 끝난 턴 하나를 날것으로 쌓는다 */
const turnIn = async (seat: { readonly channel?: { readonly kind: "team"; readonly teamId: string }; readonly openedBy?: string }, said: string): Promise<MemoryCapture> =>
{
    const sessionId = randomUUID();
    const threadId = seat.channel === undefined
        ? undefined
        : (await config.store.addChannelMessage(config.tenantId, { id: randomUUID(), channel: seat.channel, author: { type: "user", userId: LOCAL_USER.id }, text: "부탁해요", at: "2026-11-12T05:00:00.000Z" }))?.id;

    await config.store.createSession({
        id: sessionId,
        tenantId: config.tenantId,
        header: { kind: "header", version: 1, prompt: said, model: "m", recordedAt: NOW.toISOString(), sdkVersion: "0" },
        createdAt: NOW.toISOString(),
        instanceId: cast.copy,
        ...(threadId === undefined ? {} : { threadId }),
        ...(seat.openedBy === undefined ? {} : { openedBy: seat.openedBy }),
    });

    const capture = await captureTurn({ sessionId, seat, instanceId: cast.copy, events: [{ kind: "user.said", text: said }, { kind: "assistant.text", messageId: "m", index: 0, text: "알겠어요" }, FINISHED], turn: 0, closed: false }, config, NOW);

    if (capture === undefined)
    {
        throw new Error("날것을 쌓지 못했다");
    }

    return capture;
};

beforeAll(async () =>
{
    await ensureTenant(config);
    cast.lead = await hireInLedger(config, "팀장");
    cast.copy = await hireInLedger(config, "카피");

    const marketing = await createTeam("마케팅", config);

    cast.marketing = marketing?.id ?? "";
    cast.marketingRoot = `/memories/team/${marketing?.slug ?? ""}`;

    for (const member of [{ type: "instance", instanceId: cast.lead } as const, { type: "instance", instanceId: cast.copy } as const])
    {
        await addTeamMember(cast.marketing, member, config);
    }

    await setTeamLead(cast.marketing, cast.lead, config);
});

describe("시계 한 번의 정리", () =>
{
    /** 날것의 텍스트에 든 낱말로 사실을 선택하는 가짜 정리기. 고쳐 쓴 횟수를 센다 */
    const byText = (rules: ReadonlyArray<{ readonly when: string; readonly facts: ReadonlyArray<ExtractedFact> }>, rewrite?: (input: RewriteInput) => Rewritten): Compiler & { readonly rewrites: Array<RewriteInput> } =>
    {
        const rewrites: Array<RewriteInput> = [];

        return {
            rewrites,
            extract: async (input) => rules.filter((rule) => input.text.includes(rule.when)).flatMap((rule) => rule.facts),
            rewrite: async (input) =>
            {
                rewrites.push(input);

                return rewrite?.(input) ?? { content: [input.current ?? "", ...input.claims.map((claim) => `- ${claim}`)].join("\n").trim() };
            },
        };
    };

    it("모아 쓴 그룹에서 맞지 않는 주장을 충돌로 남기면, 그 충돌의 출처는 그룹의 첫 날것이 아니라 그 주장을 낸 날것이다", async () =>
    {
        await compileMemories(config, drain, NOW, 1_000);

        const tag = randomUUID().slice(0, 6);
        const path = `memory/마감-${tag}.md`;
        const space = { kind: "team", teamId: cast.marketing } as const;

        await writeDriveFile(space, { path, content: `---\nname: 마감 ${tag}\ndescription: 캠페인 마감\ntype: decision\n---\n- 마감은 목요일` }, owner, config, NOW);

        await turnIn({ channel: { kind: "team", teamId: cast.marketing } }, `마감 회의는 오전이에요 ${tag}`);
        const clash = await turnIn({ channel: { kind: "team", teamId: cast.marketing } }, `마감이 금요일로 바뀌었어요 ${tag}`);
        const file = `${cast.marketingRoot}/마감-${tag}.md`;
        const compiler = byText(
            [
                { when: `마감 회의는 오전이에요 ${tag}`, facts: [{ place: cast.marketingRoot, claim: "마감 회의는 오전에 연다", type: "decision", file }] },
                { when: `마감이 금요일로 바뀌었어요 ${tag}`, facts: [{ place: cast.marketingRoot, claim: "마감은 금요일", type: "decision", file }] },
            ],
            (input) => ({ content: `${input.current ?? ""}\n- 마감은 금요일`, contested: [{ claim: "마감은 금요일", existing: "마감은 목요일" }] }),
        );

        expect(await compileMemories(config, compiler, new Date(NOW.getTime() + 60_000), 1_000)).toBe(2);

        const contest = (await readDriveFile(space, path, owner, config))?.meta?.contested?.[0];

        expect(compiler.rewrites).toHaveLength(1);
        expect(contest).toMatchObject({ claim: "마감은 금요일", captureId: clash.id });
    });

    it("모델이 충돌의 주장을 사실과 다른 텍스트로 돌려주면, 그 파일의 주장을 낸 날것이 하나일 때 그 날것을 출처로 적는다", async () =>
    {
        await compileMemories(config, drain, NOW, 1_000);

        const tag = randomUUID().slice(0, 6);
        const path = `memory/출시-${tag}.md`;
        const space = { kind: "team", teamId: cast.marketing } as const;

        await writeDriveFile(space, { path, content: `---\nname: 출시 ${tag}\ndescription: 출시 날짜\ntype: decision\n---\n- 출시는 3월` }, owner, config, NOW);

        await turnIn({ channel: { kind: "team", teamId: cast.marketing } }, `새 팀원은 다음 주에 와요 ${tag}`);
        const clash = await turnIn({ channel: { kind: "team", teamId: cast.marketing } }, `출시가 4월로 밀렸어요 ${tag}`);
        const compiler = byText(
            [
                { when: `새 팀원은 다음 주에 와요 ${tag}`, facts: [{ place: cast.marketingRoot, claim: "새 팀원은 다음 주에 합류한다", type: "project", name: `합류 ${tag}`, description: "새 팀원" }] },
                { when: `출시가 4월로 밀렸어요 ${tag}`, facts: [{ place: cast.marketingRoot, claim: "출시는 4월", type: "decision", file: `${cast.marketingRoot}/출시-${tag}.md` }] },
            ],
            (input) => (input.current === undefined
                ? { content: `---\nname: ${input.name}\ndescription: ${input.description}\ntype: project\n---\n- ${input.claims.join("\n- ")}` }
                : { content: `${input.current}\n- 출시는 4월`, contested: [{ claim: "출시가 4월로 밀렸다", existing: "출시는 3월" }] }),
        );

        expect(await compileMemories(config, compiler, new Date(NOW.getTime() + 60_000), 1_000)).toBe(2);
        expect((await readDriveFile(space, path, owner, config))?.meta?.contested?.[0]).toMatchObject({ claim: "출시가 4월로 밀렸다", captureId: clash.id });
    });

    it("시계 한 번에 같은 범위로 간 날것들의 사실은 파일마다 한 번 고쳐 써서 버전 하나로 쓰고, 그 버전의 출처에 날것을 모두 적는다", async () =>
    {
        await compileMemories(config, drain, NOW, 1_000);

        const tag = randomUUID().slice(0, 6);
        const name = `회의 규칙 ${tag}`;
        const first = await turnIn({ channel: { kind: "team", teamId: cast.marketing } }, `주간 회의는 화요일이에요 ${tag}`);
        const second = await turnIn({ channel: { kind: "team", teamId: cast.marketing } }, `회의록은 금요일까지 올려요 ${tag}`);
        const compiler = byText([
            { when: `주간 회의는 화요일이에요 ${tag}`, facts: [{ place: cast.marketingRoot, claim: "주간 회의는 화요일에 연다", type: "project", name, description: "팀 회의의 때와 규칙" }] },
            { when: `회의록은 금요일까지 올려요 ${tag}`, facts: [{ place: cast.marketingRoot, claim: "회의록은 금요일까지 올린다", type: "project", name, description: "팀 회의의 때와 규칙" }] },
        ]);

        expect(await compileMemories(config, compiler, new Date(NOW.getTime() + 60_000), 1_000)).toBe(2);
        // ⚠ 같은 때에 쌓인 날것은 DB 가 잡는 차례를 정하지 않는다. 사실의 턴과 첫 출처는 보지 않는다
        expect(compiler.rewrites.map((input) => [...input.claims].sort())).toEqual([["주간 회의는 화요일에 연다", "회의록은 금요일까지 올린다"].sort()]);

        const team = await readDriveFile({ kind: "team", teamId: cast.marketing }, `memory/회의-규칙-${tag}.md`, owner, config);
        const history = await config.store.driveFileVersions(config.tenantId, team?.spaceId ?? "", `memory/회의-규칙-${tag}.md`);

        expect(history).toHaveLength(1);
        const author = history[0]?.author;
        const sources = author?.type === "compiler_actor" ? [author.captureId, ...(author.alsoCaptureIds ?? [])].sort() : [];

        expect(author).toMatchObject({ type: "compiler_actor", instanceId: cast.copy });
        expect(sources).toEqual([first.id, second.id].sort());
    });

    it("이름 없이 온 새 사실은 모델이 지은 이름의 파일로 쓰고, DM 의 MEMORY.md 를 고친 사실과 함께 나오면 MEMORY.md 는 새 파일의 줄까지 담아 버전 하나만 오른다", async () =>
    {
        await compileMemories(config, drain, NOW, 1_000);

        const person = randomUUID();
        const dm = { kind: "dm", instanceId: cast.copy, userId: person } as const;
        const reader: DriveCaller = { type: "user_actor", userId: person };

        await config.store.ensureMember(config.tenantId, { userId: person, role: "member", name: "다은" });
        await writeDriveFile(dm, { path: "memory/MEMORY.md", content: "# 다은\n- 답은 짧게", baseVersion: 0 }, reader, config, NOW);

        await turnIn({ openedBy: person }, "저는 회의 전에 안건을 받고 싶어요. 출시 행사는 성수동이에요");
        const compiler = byText([{
            when: "안건을 받고 싶어요",
            facts: [
                { place: "/memories/dm", claim: "다은은 회의 전에 안건을 받고 싶어 한다", type: "feedback", file: "/memories/dm/MEMORY.md" },
                { place: "/memories/dm", claim: "출시 행사는 서울 성수동에서 연다", type: "project" },
            ],
        }], (input) => (input.named
            ? { content: [input.current ?? "", ...input.claims.map((claim) => `- ${claim}`)].join("\n").trim() }
            : { content: `---\nname: 출시 행사\ndescription: 출시 행사의 자리\n---\n\n${input.claims.map((claim) => `- ${claim}`).join("\n")}\n` }));

        await compileMemories(config, compiler, new Date(NOW.getTime() + 60_000), 1_000);

        const made = await readDriveFile(dm, "memory/출시-행사.md", reader, config);
        const index = await readDriveFile(dm, "memory/MEMORY.md", reader, config);
        const history = await config.store.driveFileVersions(config.tenantId, index?.spaceId ?? "", "memory/MEMORY.md");

        expect(compiler.rewrites.find((input) => !input.named)?.path).toBe("/memories/dm/출시-행사는-서울-성수동에서-연다.md");
        expect(made?.meta).toMatchObject({ name: "출시 행사", description: "출시 행사의 자리" });
        expect(await readDriveFile(dm, "memory/출시-행사는-서울-성수동에서-연다.md", reader, config)).toBeUndefined();
        expect(index?.content).toContain("- 다은은 회의 전에 안건을 받고 싶어 한다");
        expect(index?.content).toContain("- [[출시 행사]]: 출시 행사의 자리");
        expect(history).toHaveLength(2);
    });

    it("두 청중: 두 사람의 DM 날것은 같은 시계에 잡혀도 한 그룹이 되지 않고, 사람마다 제 DM 공간에만 쓴다", async () =>
    {
        await compileMemories(config, drain, NOW, 1_000);

        const [left, right] = [randomUUID(), randomUUID()];

        for (const [person, name] of [[left, "가람"], [right, "나래"]] as const)
        {
            await config.store.ensureMember(config.tenantId, { userId: person, role: "member", name });
        }

        const fromLeft = await turnIn({ openedBy: left }, "저는 보고를 아침에 받고 싶어요");
        const fromRight = await turnIn({ openedBy: right }, "저는 보고를 저녁에 받고 싶어요");
        const compiler = byText([
            { when: "아침에", facts: [{ place: "/memories/dm", claim: "보고는 아침에 받고 싶어 한다", type: "feedback", name: "보고 때", description: "보고를 받고 싶은 때" }] },
            { when: "저녁에", facts: [{ place: "/memories/dm", claim: "보고는 저녁에 받고 싶어 한다", type: "feedback", name: "보고 때", description: "보고를 받고 싶은 때" }] },
        ]);

        await compileMemories(config, compiler, new Date(NOW.getTime() + 60_000), 1_000);

        const read = async (person: string) => readDriveFile({ kind: "dm", instanceId: cast.copy, userId: person }, "memory/보고-때.md", { type: "user_actor", userId: person }, config);
        const [leftFile, rightFile] = [await read(left), await read(right)];

        expect(compiler.rewrites).toHaveLength(2);
        expect(leftFile?.content).toContain("아침");
        expect(leftFile?.content).not.toContain("저녁");
        expect(rightFile?.content).toContain("저녁");
        expect(rightFile?.content).not.toContain("아침");

        for (const [file, capture] of [[leftFile, fromLeft], [rightFile, fromRight]] as const)
        {
            const history = await config.store.driveFileVersions(config.tenantId, file?.spaceId ?? "", "memory/보고-때.md");

            expect(history[0]?.author).toEqual({ type: "compiler_actor", captureId: capture.id, instanceId: cast.copy });
        }
    });
});
