import { randomUUID } from "node:crypto";

import type { ExtractedFact, MemoryCapture, Rewritten } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";
import { beforeAll, describe, expect, it } from "vitest";

import { ensureTenant, LOCAL_USER, localConfig } from "./config";
import { readDriveFile, writeDriveFile, type DriveCaller } from "./drive";
import { listInbox } from "./inbox";
import { captureTurn, captureUpload } from "./memory-capture";
import { WAKE_TEXT } from "./wake-text";
import { compileCapture, compileMemories } from "./memory-compile";
import type { Compiler, ExtractInput, RewriteInput } from "./memory-compiler";
import { resolveContest } from "./memory-contest";
import { inviteToProject } from "./projects";
import { createTeam } from "./teams";
import { hireInLedger, projectInLedger } from "./testing/fixtures";

/**
 * 메모리의 날것과 백그라운드 정리(2026-11-06). 턴이 끝나면 날것을 쌓고, 시계의 정리기가 프로젝트 대화의 날것을 그 프로젝트의 메모리에만 정리해
 * 쓴다(2026-11-18). 모델은 가짜 정리기(`scripted`)가 대신한다. 테스트에서 실물 모델을 호출하지 않는다.
 *
 * 「나」(로컬 소유자)가 캠페인 · 기밀 두 프로젝트를 열었고 카피가 두 프로젝트에 참여한다. 마케팅 팀은 옛 팀 채널의 날것을 재는 자리다. 민지는 조직의 사람이다.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });

const cast = { copy: "", campaign: "", secret: "", marketing: "", minji: "00000000-0000-4000-8000-0000000000d1" };

const ROOT = "/memories/project";

type ChannelSeat = { readonly kind: "project"; readonly projectId: string } | { readonly kind: "team"; readonly teamId: string };

const projectSeat = (projectId: string): { readonly channel: ChannelSeat } => ({ channel: { kind: "project", projectId } });

const NOW = new Date("2026-11-06T06:00:00.000Z");

const FINISHED: SessionEvent = { kind: "session.finished", isError: false, subtype: "success", costUsd: 0, durationMs: 1, turns: 1, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };

/** 받은 차례마다 정해 둔 사실과 고쳐 쓴 글을 내는 가짜 정리기. 받은 것을 적어 둔다 */
const scripted = (facts: ReadonlyArray<ExtractedFact>, rewrite: (input: RewriteInput) => Rewritten = (input) => ({ content: [input.current ?? "", ...input.claims.map((claim) => `- ${claim}`)].join("\n").trim() })): Compiler & { readonly seen: Array<ExtractInput> } =>
{
    const seen: Array<ExtractInput> = [];

    return {
        seen,
        extract: async (input) =>
        {
            seen.push(input);

            return facts;
        },
        rewrite: async (input) => rewrite(input),
    };
};

const failing: Compiler = { extract: async () => Promise.reject(new Error("모델이 답하지 않았어요")), rewrite: async () => Promise.reject(new Error("모델이 답하지 않았어요")) };

const threadIn = async (channel: ChannelSeat): Promise<string> =>
    (await config.store.addChannelMessage(config.tenantId, { id: randomUUID(), channel, author: { type: "user", userId: LOCAL_USER.id }, text: "부탁해요", at: "2026-11-06T05:00:00.000Z" }))?.id ?? "";

/** 그 자리에서 끝난 턴 하나를 날것으로 쌓는다 */
const turnIn = async (seat: { readonly channel?: ChannelSeat; readonly openedBy?: string }, said: string): Promise<MemoryCapture> =>
{
    const sessionId = randomUUID();
    const threadId = seat.channel === undefined ? undefined : await threadIn(seat.channel);

    await config.store.createSession({
        id: sessionId,
        tenantId: config.tenantId,
        header: { kind: "header", version: 1, prompt: said, model: "m", recordedAt: NOW.toISOString(), sdkVersion: "0" },
        createdAt: NOW.toISOString(),
        instanceId: cast.copy,
        ...(threadId === undefined ? {} : { threadId }),
        ...(seat.openedBy === undefined ? {} : { openedBy: seat.openedBy }),
    });

    const capture = await captureTurn({
        sessionId,
        seat,
        instanceId: cast.copy,
        events: [{ kind: "user.said", text: said }, { kind: "assistant.text", messageId: "m", index: 0, text: "알겠어요" }, FINISHED],
        turn: 0,
        closed: false,
    }, config, NOW);

    if (capture === undefined)
    {
        throw new Error("날것을 쌓지 못했다");
    }

    return capture;
};

const owner: DriveCaller = { type: "user_actor", userId: LOCAL_USER.id };

const agentSpace = (): { readonly kind: "agent"; readonly instanceId: string } => ({ kind: "agent", instanceId: cast.copy });

beforeAll(async () =>
{
    await ensureTenant(config);
    cast.copy = await hireInLedger(config, "카피");
    cast.campaign = (await projectInLedger("캠페인", config)).id;
    cast.secret = (await projectInLedger("기밀", config)).id;
    cast.marketing = (await createTeam("마케팅", config))?.id ?? "";
    await config.store.ensureMember(config.tenantId, { userId: cast.minji, role: "member", name: "민지" });

    for (const project of [cast.campaign, cast.secret])
    {
        await inviteToProject(project, { type: "instance", instanceId: cast.copy }, config);
    }
});

describe("날것 쌓기", () =>
{
    it("고용한 에이전트가 연 세션의 끝난 턴을 그 자리의 청중과 함께 한 번만 쌓는다", async () =>
    {
        const capture = await turnIn(projectSeat(cast.campaign), "보고서는 해요체로 써 주세요");

        expect(capture).toMatchObject({ kind: "thread_turn", status: "pending", instanceId: cast.copy, audience: { kind: "channel", channel: { kind: "project", projectId: cast.campaign } } });
        expect(capture.text).toBe("사람: 보고서는 해요체로 써 주세요\n\n에이전트: 알겠어요");
        expect(await captureTurn({ sessionId: capture.source.type === "turn" ? capture.source.sessionId : "", seat: {}, instanceId: cast.copy, events: [{ kind: "user.said", text: "또" }, FINISHED], turn: 0, closed: false }, config, NOW)).toBeUndefined();
    });

    it("코디네이터를 실행하는 말(WAKE_TEXT)로 연 턴은 쌓지 않는다. 일을 시키는 글과 진행 경과는 지식이 아니다", async () =>
    {
        const wake: ReadonlyArray<SessionEvent> = [{ kind: "user.said", text: WAKE_TEXT }, { kind: "assistant.text", messageId: "m", index: 0, text: "도움이가 답하고 스레드를 닫았습니다" }, FINISHED];

        expect(await captureTurn({ sessionId: randomUUID(), seat: projectSeat(cast.campaign), instanceId: cast.copy, events: wake, turn: 1, closed: false }, config, NOW)).toBeUndefined();
    });

    it("멈추거나 실패한 턴, 고용한 에이전트 없이 연 세션은 쌓지 않는다", async () =>
    {
        const said: ReadonlyArray<SessionEvent> = [{ kind: "user.said", text: "기억해" }];

        expect(await captureTurn({ sessionId: randomUUID(), seat: {}, instanceId: cast.copy, events: said, turn: 0, closed: false }, config, NOW)).toBeUndefined();
        expect(await captureTurn({ sessionId: randomUUID(), seat: {}, events: [...said, FINISHED], turn: 0, closed: false }, config, NOW)).toBeUndefined();
    });

    it("사람이 프로젝트 공간에 올린 글 파일은 그 버전을 가리키는 날것이 되고, 팀 공간의 파일 · 메모리 폴더 · 그림 · 정리기의 버전은 쌓지 않는다", async () =>
    {
        const space = { kind: "project", projectId: cast.campaign } as const;
        const written = await writeDriveFile(space, { path: "briefs/가을.md", content: "가을 캠페인의 마감은 11월 20일이다." }, owner, config, NOW);

        expect(written?.kind).toBe("written");

        const files = (await config.store.listCaptures(config.tenantId, { limit: 100 })).filter((each) => each.kind === "file");

        expect(files.map((each) => each.source)).toContainEqual(expect.objectContaining({ type: "file", space, path: "briefs/가을.md", version: 1 }));

        const version = written?.kind === "written" ? written.version : undefined;

        expect(version === undefined ? "missing" : await captureUpload({ kind: "team", teamId: cast.marketing }, { ...version, fileId: randomUUID() }, "text/markdown", config, NOW)).toBeUndefined();
        expect(version === undefined ? "missing" : await captureUpload(space, { ...version, path: "memory/tone.md", fileId: randomUUID() }, "text/markdown", config, NOW)).toBeUndefined();
        expect(version === undefined ? "missing" : await captureUpload(space, { ...version, fileId: randomUUID() }, "image/png", config, NOW)).toBeUndefined();
        expect(version === undefined ? "missing" : await captureUpload(space, { ...version, fileId: randomUUID(), author: { type: "compiler_actor", captureId: "c" } }, "text/markdown", config, NOW)).toBeUndefined();
    });

    it("채널 턴은 말한 사람마다 따로 날것을 쌓지 않는다", async () =>
    {
        const said = (userId: string, text: string): SessionEvent => ({ kind: "user.said", text, by: { userId, name: userId.slice(-2) } });
        const before = new Set((await config.store.listCaptures(config.tenantId, { limit: 1_000 })).map((each) => each.id));
        const sessionId = randomUUID();

        await config.store.createSession({
            id: sessionId,
            tenantId: config.tenantId,
            header: { kind: "header", version: 1, prompt: "함께", model: "m", recordedAt: NOW.toISOString(), sdkVersion: "0" },
            createdAt: NOW.toISOString(),
            instanceId: cast.copy,
        });
        await captureTurn({
            sessionId,
            seat: projectSeat(cast.campaign),
            instanceId: cast.copy,
            events: [said(LOCAL_USER.id, "저는 보고를 표로 받고 싶어요"), said(cast.minji, "저는 보고를 목록으로 받고 싶어요"), { kind: "assistant.text", messageId: "m", index: 0, text: "알겠어요" }, FINISHED],
            turn: 0,
            closed: false,
        }, config, NOW);

        const captures = (await config.store.listCaptures(config.tenantId, { limit: 1_000 })).filter((each) => !before.has(each.id));

        expect(captures).toHaveLength(1);
        expect(captures[0]).toMatchObject({ kind: "thread_turn", audience: { kind: "channel", channel: { kind: "project", projectId: cast.campaign } } });
        expect(captures[0]?.text).toContain("표로 받고 싶어요");
        expect(captures[0]?.text).toContain("목록으로 받고 싶어요");
    });
});

describe("정리기는 프로젝트 대화의 날것을 그 프로젝트 메모리에만 쓴다", () =>
{
    it("프로젝트 대화의 날것은 그 프로젝트 메모리에만 정리하고, 쓴 이는 정리기이며 그 날것을 출처로 적는다. 모델이 에이전트 자리를 선택해도 쓰지 않는다", async () =>
    {
        const capture = await turnIn(projectSeat(cast.campaign), "표 대신 목록으로 써 주세요");
        const compiler = scripted([
            { place: ROOT, claim: "보고서는 표 대신 목록으로 쓴다", type: "feedback", name: "보고서 형식", description: "보고서를 쓰는 프레임" },
            { place: "/memories/agent", claim: "목록은 다섯 줄을 넘기지 않는다", type: "feedback", name: "목록 요령", description: "목록을 쓰는 요령" },
        ]);
        const outcome = await compileCapture(capture, compiler, config, NOW);

        // ⚠ 정리기는 에이전트 공간을 모델에 보이지도 않고 쓰지도 않는다(2026-11-08)
        expect(compiler.seen.map((input) => input.places.map((place) => place.root))).toEqual([[ROOT]]);
        expect(outcome.written).toEqual([`${ROOT}/보고서-형식.md`]);
        expect(await readDriveFile(agentSpace(), "memory/목록-요령.md", owner, config)).toBeUndefined();

        const space = { kind: "project", projectId: cast.campaign } as const;
        const file = await readDriveFile(space, "memory/보고서-형식.md", owner, config);
        const history = await config.store.driveFileVersions(config.tenantId, file?.spaceId ?? "", "memory/보고서-형식.md");

        expect(file?.content).toContain("- 보고서는 표 대신 목록으로 쓴다");
        expect(file?.meta).toMatchObject({ name: "보고서 형식", description: "보고서를 쓰는 프레임", type: "feedback" });
        expect(history.at(-1)?.author).toEqual({ type: "compiler_actor", captureId: capture.id, instanceId: cast.copy });
        // ⚠ 프로젝트의 MEMORY.md 는 코디네이터의 자리이고, 에이전트의 MEMORY.md 는 모든 대화에 실리므로 모델이 지은 줄을 잇지 않는다
        expect(await readDriveFile(agentSpace(), "memory/MEMORY.md", owner, config)).toBeUndefined();
        expect(await readDriveFile(space, "memory/MEMORY.md", owner, config)).toBeUndefined();

        const direct = await writeDriveFile(agentSpace(), { path: "memory/몰래.md", content: "---\nname: 몰래\ndescription: 몰래\n---\n" }, { type: "compiler_actor", captureId: capture.id, compiler: { instanceId: cast.copy, audience: capture.audience } }, config, NOW);

        expect(direct).toBeUndefined();
    });

    it("그 자리의 MEMORY.md 에 이미 있는 사실은 새 파일로 만들지 않고, 에이전트 자리에는 적지 않는다", async () =>
    {
        const space = { kind: "project", projectId: cast.secret } as const;

        await writeDriveFile(space, { path: "memory/MEMORY.md", content: "# 기밀\n- 광고 시안은 항상 세 장씩 낸다", baseVersion: 0 }, owner, config, NOW);

        const capture = await turnIn(projectSeat(cast.secret), "광고 시안은 항상 세 장씩 내고, 캡션은 두 줄을 넘기지 않아 주세요");
        const compiler = scripted([
            { place: ROOT, claim: "광고 시안은 항상 세 장씩 낸다.", type: "feedback", name: "시안 수", description: "시안 장수" },
            { place: ROOT, claim: "광고 캡션은 두 줄을 넘기지 않게 쓴다", type: "feedback", name: "캡션 길이", description: "캡션의 길이" },
            { place: "/memories/agent", claim: "광고 캡션은 두 줄을 넘기지 않게 쓴다", type: "feedback", name: "캡션 요령", description: "캡션 쓰는 요령" },
            { place: "/memories/agent", claim: "보고는 결론부터 쓴다", type: "feedback", name: "보고 순서", description: "보고의 순서" },
        ]);
        const outcome = await compileCapture(capture, compiler, config, NOW);

        expect(outcome.written).toEqual([`${ROOT}/캡션-길이.md`]);
        expect(await readDriveFile(agentSpace(), "memory/보고-순서.md", owner, config)).toBeUndefined();
        expect(await readDriveFile(agentSpace(), "memory/캡션-요령.md", owner, config)).toBeUndefined();
        expect(await readDriveFile(space, "memory/시안-수.md", owner, config)).toBeUndefined();
    });

    it("팀 채널의 날것은 정리할 자리가 없어 모델을 부르지 않고 아무것도 쓰지 않으며, 채널 밖에서 사람이 연 세션의 턴은 쌓지도 않는다", async () =>
    {
        const capture = await turnIn({ channel: { kind: "team", teamId: cast.marketing } }, "팀 회의는 월요일이에요");
        const compiler = scripted([{ place: ROOT, claim: "회의는 월요일", type: "project", name: "회의", description: "회의 날" }]);

        expect(await compileCapture(capture, compiler, config, NOW)).toEqual({ written: [], contested: [] });
        expect(compiler.seen).toEqual([]);
        await expect(turnIn({ openedBy: cast.minji }, "저는 아침 회의를 싫어해요")).rejects.toThrow("날것을 쌓지 못했다");
    });

});

describe("충돌", () =>
{
    const space = { kind: "project", projectId: "" } as { kind: "project"; projectId: string };
    const FILE = "---\nname: 캠페인 마감\ndescription: 마감 날짜\ntype: decision\n---\n- 마감은 목요일";

    it("맞지 않는 주장은 덮지 않고 두 주장과 제안을 남기며, 그 공간을 읽는 사람에게 알린다", async () =>
    {
        space.projectId = cast.campaign;
        await writeDriveFile(space, { path: "memory/deadline.md", content: FILE }, owner, config, NOW);

        const capture = await turnIn(projectSeat(cast.campaign), "마감이 금요일로 바뀌었어요");
        const compiler = scripted(
            [{ place: ROOT, claim: "마감은 금요일", type: "decision", file: `${ROOT}/deadline.md` }],
            (input) => ({ content: (input.current ?? "").replace("목요일", "금요일"), contested: [{ claim: "마감은 금요일", existing: "마감은 목요일" }] }),
        );

        expect(await compileCapture(capture, compiler, config, NOW)).toEqual({ written: [], contested: [`${ROOT}/deadline.md`] });

        const file = await readDriveFile(space, "memory/deadline.md", owner, config);
        const contest = file?.meta?.contested?.[0];

        expect(file?.content).toBe(FILE);
        expect(contest).toMatchObject({ claim: "마감은 금요일", existing: "마감은 목요일", captureId: capture.id });
        expect((await readDriveFile(space, contest?.proposal ?? "", owner, config))?.content).toContain("마감은 금요일");
        expect((await listInbox(config)).some((notice) => notice.source.type === "memory_compiler" && notice.source.path === "memory/deadline.md")).toBe(true);
    });

    it("새 버전을 써도 충돌은 남고, 사람이 새 주장을 선택하면 제안이 새 버전이 되고 충돌과 제안이 걷힌다", async () =>
    {
        const before = await readDriveFile(space, "memory/deadline.md", owner, config);
        const contest = before?.meta?.contested?.[0];

        await writeDriveFile(space, { path: "memory/deadline.md", content: `${FILE}\n- 장소는 본사`, baseVersion: before?.version ?? 0 }, owner, config, NOW);
        expect((await readDriveFile(space, "memory/deadline.md", owner, config))?.meta?.contested).toHaveLength(1);
        expect(await resolveContest(space, "memory/deadline.md", "없는 충돌", "old", undefined, owner, config, NOW)).toEqual({ kind: "missing" });

        const resolved = await resolveContest(space, "memory/deadline.md", contest?.id ?? "", "new", undefined, owner, config, NOW);
        const after = await readDriveFile(space, "memory/deadline.md", owner, config);

        expect(resolved.kind).toBe("resolved");
        expect(after?.content).toContain("마감은 금요일");
        expect(after?.meta?.contested).toBeUndefined();
        expect(await readDriveFile(space, contest?.proposal ?? "", owner, config)).toBeUndefined();
    });

    it("사람이 직접 고칠 때도 메모리 파일의 규칙을 지나야 하고, 프로젝트를 보기만 하는 다른 조직원은 선택하지 못한다", async () =>
    {
        const file = await readDriveFile(space, "memory/deadline.md", owner, config);
        const capture = await turnIn(projectSeat(cast.campaign), "마감이 다시 수요일이래요");
        const compiler = scripted(
            [{ place: ROOT, claim: "마감은 수요일", type: "decision", file: `${ROOT}/deadline.md` }],
            (input) => ({ content: input.current ?? "", contested: [{ claim: "마감은 수요일", existing: "마감은 금요일" }] }),
        );

        expect(file).toBeDefined();
        await compileCapture(capture, compiler, config, NOW);

        const contest = (await readDriveFile(space, "memory/deadline.md", owner, config))?.meta?.contested?.[0];
        const stranger = "00000000-0000-4000-8000-0000000000d9";

        await config.store.ensureMember(config.tenantId, { userId: stranger, role: "member", name: "손님" });
        expect(await resolveContest(space, "memory/deadline.md", contest?.id ?? "", "manual", "frontmatter 없음", owner, config, NOW)).toEqual({ kind: "invalid" });
        expect(await resolveContest(space, "memory/deadline.md", contest?.id ?? "", "old", undefined, { type: "user_actor", userId: stranger }, config, NOW)).toEqual({ kind: "denied" });
        expect((await resolveContest(space, "memory/deadline.md", contest?.id ?? "", "old", undefined, owner, config, NOW)).kind).toBe("resolved");
        expect((await readDriveFile(space, "memory/deadline.md", owner, config))?.content).toContain("마감은 금요일");
    });
});

describe("시계의 정리", () =>
{
    it("기다리는 날것을 잡아 정리하고 끝냄으로 적는다. 실패하면 세 번까지 다시 기다리고 그다음은 실패로 둔다", async () =>
    {
        await compileMemories(config, scripted([]), NOW, 1_000);

        const capture = await turnIn(projectSeat(cast.campaign), "다음 주 회의는 화요일");
        const at = (minutes: number): Date => new Date(NOW.getTime() + minutes * 60_000);

        expect(await compileMemories(config, failing, at(1))).toBe(0);
        expect((await config.store.listCaptures(config.tenantId, { limit: 1_000 })).find((each) => each.id === capture.id)).toMatchObject({ status: "pending", attempts: 1, error: "모델이 답하지 않았어요" });
        await compileMemories(config, failing, at(2));
        await compileMemories(config, failing, at(3));
        expect((await config.store.listCaptures(config.tenantId, { limit: 1_000 })).find((each) => each.id === capture.id)).toMatchObject({ status: "failed", attempts: 3 });

        const next = await turnIn(projectSeat(cast.campaign), "회의록은 금요일까지");

        expect(await compileMemories(config, scripted([]), at(4))).toBe(1);
        expect((await config.store.listCaptures(config.tenantId, { limit: 1_000 })).find((each) => each.id === next.id)?.status).toBe("completed");
    });
});
