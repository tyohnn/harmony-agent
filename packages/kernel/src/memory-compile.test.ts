import { randomUUID } from "node:crypto";

import type { ExtractedFact, MemoryCapture, Rewritten } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";
import { beforeAll, describe, expect, it } from "vitest";

import { ensureTenant, LOCAL_USER, localConfig } from "./config";
import { listSpace, readDriveFile, writeDriveFile, type DriveCaller } from "./drive";
import { listInbox } from "./inbox";
import { captureTurn, captureUpload } from "./memory-capture";
import { WAKE_TEXT } from "./wake-text";
import { compileCapture, compileMemories, type Compiler, type ExtractInput, type RewriteInput } from "./memory-compile";
import { resolveApproval } from "./memory-approval";
import { resolveContest } from "./memory-contest";
import { shareDriveFile } from "./drive-shares";
import { addTeamMember, createTeam, setTeamLead } from "./teams";
import { hireInLedger } from "./testing/fixtures";

/**
 * 메모리의 날것과 백그라운드 정리(2026-11-06). 차례가 끝나면 날것을 쌓고, 시계의 정리기가 날것의 청중이 덮는 자리에만 정리해 쓴다. 모델은 가짜
 * 정리기(`scripted`)가 대신한다. 테스트에서 실물 모델을 부르지 않는다.
 *
 * 카피는 마케팅(공개) · 기밀(비공개) 팀의 팀원이고, 팀장이 두 팀의 팀 코디네이터다. 민지는 두 팀의 사람 팀원이다.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });

const cast = { lead: "", copy: "", marketing: "", secret: "", marketingRoot: "", secretRoot: "", minji: "00000000-0000-4000-8000-0000000000d1" };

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

const threadIn = async (teamId: string): Promise<string> =>
    (await config.store.addChannelMessage(config.tenantId, { id: randomUUID(), channel: { kind: "team", teamId }, author: { type: "user", userId: LOCAL_USER.id }, text: "부탁해요", at: "2026-11-06T05:00:00.000Z" }))?.id ?? "";

/** 그 자리에서 끝난 차례 하나를 날것으로 쌓는다 */
const turnIn = async (seat: { readonly channel?: { readonly kind: "team"; readonly teamId: string }; readonly openedBy?: string }, said: string): Promise<MemoryCapture> =>
{
    const sessionId = randomUUID();
    const threadId = seat.channel === undefined ? undefined : await threadIn(seat.channel.teamId);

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
    cast.lead = await hireInLedger(config, "팀장");
    cast.copy = await hireInLedger(config, "카피");
    const marketing = await createTeam("마케팅", config);
    const secret = await createTeam("기밀", config, new Date(), { visibility: "private" });

    cast.marketing = marketing?.id ?? "";
    cast.secret = secret?.id ?? "";
    // ⚠ 팀의 메모리 자리는 이름이 아니라 슬러그다(`/memories/team/<슬러그>`)
    cast.marketingRoot = `/memories/team/${marketing?.slug ?? ""}`;
    cast.secretRoot = `/memories/team/${secret?.slug ?? ""}`;
    await config.store.ensureMember(config.tenantId, { userId: cast.minji, role: "member", name: "민지" });

    for (const team of [cast.marketing, cast.secret])
    {
        for (const member of [{ type: "instance", instanceId: cast.lead } as const, { type: "instance", instanceId: cast.copy } as const, { type: "user", userId: cast.minji } as const])
        {
            await addTeamMember(team, member, config);
        }

        await setTeamLead(team, cast.lead, config);
    }
});

describe("날것 쌓기", () =>
{
    it("배포가 연 세션의 끝난 차례를 그 자리의 청중과 함께 한 번만 쌓는다", async () =>
    {
        const capture = await turnIn({ channel: { kind: "team", teamId: cast.marketing } }, "보고서는 해요체로 써 주세요");

        expect(capture).toMatchObject({ kind: "thread_turn", status: "pending", instanceId: cast.copy, audience: { kind: "channel", channel: { kind: "team", teamId: cast.marketing } } });
        expect(capture.text).toBe("사람: 보고서는 해요체로 써 주세요\n\n에이전트: 알겠어요");
        expect(await captureTurn({ sessionId: capture.source.type === "turn" ? capture.source.sessionId : "", seat: {}, instanceId: cast.copy, events: [{ kind: "user.said", text: "또" }, FINISHED], turn: 0, closed: false }, config, NOW)).toBeUndefined();
    });

    it("코디네이터를 깨우는 말(WAKE_TEXT)로 연 차례는 쌓지 않는다. 일을 시키는 글과 진행 경과는 지식이 아니다", async () =>
    {
        const wake: ReadonlyArray<SessionEvent> = [{ kind: "user.said", text: WAKE_TEXT }, { kind: "assistant.text", messageId: "m", index: 0, text: "도움이가 답하고 스레드를 닫았습니다" }, FINISHED];

        expect(await captureTurn({ sessionId: randomUUID(), seat: { channel: { kind: "team", teamId: cast.marketing } }, instanceId: cast.copy, events: wake, turn: 1, closed: false }, config, NOW)).toBeUndefined();
    });

    it("멈추거나 실패한 차례, 배포 없이 연 세션은 쌓지 않는다", async () =>
    {
        const said: ReadonlyArray<SessionEvent> = [{ kind: "user.said", text: "기억해" }];

        expect(await captureTurn({ sessionId: randomUUID(), seat: {}, instanceId: cast.copy, events: said, turn: 0, closed: false }, config, NOW)).toBeUndefined();
        expect(await captureTurn({ sessionId: randomUUID(), seat: {}, events: [...said, FINISHED], turn: 0, closed: false }, config, NOW)).toBeUndefined();
    });

    it("사람이 팀 공간에 올린 글 파일은 그 판을 가리키는 날것이 되고, 메모리 폴더 · 그림 · 정리기의 판은 쌓지 않는다", async () =>
    {
        const space = { kind: "team", teamId: cast.marketing } as const;
        const written = await writeDriveFile(space, { path: "briefs/가을.md", content: "가을 캠페인의 마감은 11월 20일이다." }, owner, config, NOW);

        expect(written?.kind).toBe("written");

        const files = (await config.store.listCaptures(config.tenantId, { limit: 100 })).filter((each) => each.kind === "file");

        expect(files.map((each) => each.source)).toContainEqual(expect.objectContaining({ type: "file", space, path: "briefs/가을.md", version: 1 }));

        const version = written?.kind === "written" ? written.version : undefined;

        expect(version === undefined ? "missing" : await captureUpload(space, { ...version, path: "memory/tone.md", fileId: randomUUID() }, "text/markdown", config, NOW)).toBeUndefined();
        expect(version === undefined ? "missing" : await captureUpload(space, { ...version, fileId: randomUUID() }, "image/png", config, NOW)).toBeUndefined();
        expect(version === undefined ? "missing" : await captureUpload(space, { ...version, fileId: randomUUID(), author: { type: "compiler_actor", captureId: "c" } }, "text/markdown", config, NOW)).toBeUndefined();
    });
});

describe("정리기는 날것의 청중이 덮는 자리에만 쓴다", () =>
{
    it("공개 팀 채널의 날것은 팀과 에이전트 자리에 정리하고, 쓴 이는 정리기이며 그 날것을 출처로 적는다", async () =>
    {
        const capture = await turnIn({ channel: { kind: "team", teamId: cast.marketing } }, "표 대신 목록으로 써 주세요");
        const compiler = scripted([
            { place: `${cast.marketingRoot}`, claim: "보고서는 표 대신 목록으로 쓴다", type: "feedback", name: "보고서 형식", description: "보고서를 쓰는 틀" },
            { place: "/memories/agent", claim: "목록은 다섯 줄을 넘기지 않는다", type: "feedback", name: "목록 요령", description: "목록을 쓰는 요령" },
        ]);
        const outcome = await compileCapture(capture, compiler, config, NOW);

        // ⚠ 에이전트 자리는 따로 뽑는다. 팀의 PROFILE.md 가 에이전트 자리에 쓸 것을 이끌지 못하게 한다
        expect(compiler.seen.map((input) => input.places.map((place) => place.root))).toEqual([[`${cast.marketingRoot}`], ["/memories/agent"]]);
        // ⚠ 에이전트 자리에는 바로 쓰지 않고 제안으로 둔다(소유자의 승인)
        expect(outcome.written).toEqual([`${cast.marketingRoot}/보고서-형식.md`]);
        expect(outcome.proposed).toEqual(["/memories/agent/목록-요령.md"]);
        expect(await readDriveFile(agentSpace(), "memory/목록-요령.md", owner, config)).toBeUndefined();

        const team = await readDriveFile({ kind: "team", teamId: cast.marketing }, "memory/보고서-형식.md", owner, config);
        const history = await config.store.driveFileVersions(config.tenantId, team?.spaceId ?? "", "memory/보고서-형식.md");

        expect(team?.content).toContain("- 보고서는 표 대신 목록으로 쓴다");
        expect(team?.meta).toMatchObject({ name: "보고서 형식", description: "보고서를 쓰는 틀", type: "feedback" });
        expect(history.at(-1)?.author).toEqual({ type: "compiler_actor", captureId: capture.id, instanceId: cast.copy });
        // ⚠ 에이전트의 MEMORY.md 는 모든 대화에 실리므로 모델이 지은 줄을 잇지 않는다
        expect(await readDriveFile(agentSpace(), "memory/MEMORY.md", owner, config)).toBeUndefined();
        expect((await readDriveFile({ kind: "team", teamId: cast.marketing }, "memory/MEMORY.md", owner, config))).toBeUndefined();
    });

    it("팀 자리에 뽑은 사실을 에이전트 자리에 또 적지 않고, 그 자리의 MEMORY.md 에 이미 있는 사실은 새 파일로 만들지 않는다", async () =>
    {
        await writeDriveFile({ kind: "team", teamId: cast.marketing }, { path: "memory/MEMORY.md", content: "# 마케팅\n- 광고 시안은 항상 세 장씩 낸다", baseVersion: 0 }, owner, config, NOW);

        const capture = await turnIn({ channel: { kind: "team", teamId: cast.marketing } }, "광고 시안은 항상 세 장씩 내고, 캡션은 두 줄을 넘기지 않아 주세요");
        const compiler = scripted([
            { place: cast.marketingRoot, claim: "광고 시안은 항상 세 장씩 낸다.", type: "feedback", name: "시안 수", description: "시안 장수" },
            { place: cast.marketingRoot, claim: "광고 캡션은 두 줄을 넘기지 않게 쓴다", type: "feedback", name: "캡션 길이", description: "캡션의 길이" },
            { place: "/memories/agent", claim: "광고 캡션은 두 줄을 넘기지 않게 쓴다", type: "feedback", name: "캡션 요령", description: "캡션 쓰는 요령" },
            { place: "/memories/agent", claim: "보고는 결론부터 쓴다", type: "feedback", name: "보고 순서", description: "보고의 순서" },
        ]);
        const outcome = await compileCapture(capture, compiler, config, NOW);

        expect(outcome.written).toEqual([`${cast.marketingRoot}/캡션-길이.md`]);
        expect(outcome.proposed).toEqual(["/memories/agent/보고-순서.md"]);
        expect(await readDriveFile(agentSpace(), "memory/캡션-요령.md", owner, config)).toBeUndefined();
        expect(await readDriveFile({ kind: "team", teamId: cast.marketing }, "memory/시안-수.md", owner, config)).toBeUndefined();
    });

    it("비공개 팀 채널의 날것은 모델이 에이전트 자리를 골라도 그 팀 자리에만 쓴다", async () =>
    {
        const capture = await turnIn({ channel: { kind: "team", teamId: cast.secret } }, "출시일은 비밀이에요");
        const compiler = scripted([
            { place: "/memories/agent", claim: "출시일은 12월 1일", type: "project", name: "새어 나간 출시일", description: "새면 안 된다" },
            { place: `${cast.secretRoot}`, claim: "출시일은 12월 1일", type: "project", name: "출시일", description: "기밀 출시일" },
        ]);
        const outcome = await compileCapture(capture, compiler, config, NOW);

        expect(compiler.seen[0]?.places.map((place) => place.root)).toEqual([`${cast.secretRoot}`]);
        expect(outcome.written).toEqual([`${cast.secretRoot}/출시일.md`]);
        expect((await listSpace(agentSpace(), owner, config))?.some((entry) => entry.path.includes("출시일"))).toBe(false);

        const direct = await writeDriveFile(agentSpace(), { path: "memory/몰래.md", content: "---\nname: 몰래\ndescription: 몰래\n---\n" }, { type: "compiler_actor", captureId: capture.id, compiler: { instanceId: cast.copy, audience: capture.audience } }, config, NOW);

        expect(direct).toBeUndefined();
    });

    it("비공개 팀 공간의 메모리 파일을 공개 팀 공간에 공유했으면, 비공개 채널의 날것으로 그 파일을 고치지 않는다", async () =>
    {
        const secret = { kind: "team", teamId: cast.secret } as const;

        await writeDriveFile(secret, { path: "memory/일정.md", content: "---\nname: 일정\ndescription: 팀 일정\n---\n\n- 회의는 화요일\n" }, owner, config, NOW);
        expect(await shareDriveFile(secret, "memory/일정.md", { kind: "team", teamId: cast.marketing }, "view", owner, config, NOW)).toMatchObject({ kind: "shared" });

        const capture = await turnIn({ channel: secret }, "출시는 12월이에요");
        const outcome = await compileCapture(capture, scripted([{ place: `${cast.secretRoot}`, claim: "출시는 12월", type: "project", file: `${cast.secretRoot}/일정.md` }]), config, NOW);

        expect(outcome.written).toEqual([]);
        expect((await readDriveFile(secret, "memory/일정.md", owner, config))?.content).not.toContain("12월");
    });

    it("DM 의 날것은 그 DM 공간에만 쓴다", async () =>
    {
        const capture = await turnIn({ openedBy: cast.minji }, "저는 아침 회의를 싫어해요");
        const compiler = scripted([
            { place: "/memories/dm", claim: "민지는 아침 회의를 싫어한다", type: "entity", name: "민지", description: "민지가 바라는 것" },
            { place: "/memories/agent", claim: "민지는 아침 회의를 싫어한다", type: "entity", name: "민지", description: "새면 안 된다" },
        ]);

        expect((await compileCapture(capture, compiler, config, NOW)).written).toEqual(["/memories/dm/민지.md"]);
        expect((await readDriveFile({ kind: "dm", instanceId: cast.copy, userId: cast.minji }, "memory/민지.md", { type: "user_actor", userId: cast.minji }, config))?.content).toContain("아침 회의");
    });
});

describe("충돌", () =>
{
    const space = { kind: "team", teamId: "" } as { kind: "team"; teamId: string };
    const FILE = "---\nname: 캠페인 마감\ndescription: 마감 날짜\ntype: decision\n---\n- 마감은 목요일";

    it("맞지 않는 주장은 덮지 않고 두 주장과 제안을 남기며, 그 공간을 읽는 사람에게 알린다", async () =>
    {
        space.teamId = cast.marketing;
        await writeDriveFile(space, { path: "memory/deadline.md", content: FILE }, owner, config, NOW);

        const capture = await turnIn({ channel: { kind: "team", teamId: cast.marketing } }, "마감이 금요일로 바뀌었어요");
        const compiler = scripted(
            [{ place: `${cast.marketingRoot}`, claim: "마감은 금요일", type: "decision", file: `${cast.marketingRoot}/deadline.md` }],
            (input) => ({ content: (input.current ?? "").replace("목요일", "금요일"), contested: [{ claim: "마감은 금요일", existing: "마감은 목요일" }] }),
        );

        expect(await compileCapture(capture, compiler, config, NOW)).toEqual({ written: [], contested: [`${cast.marketingRoot}/deadline.md`], proposed: [] });

        const file = await readDriveFile(space, "memory/deadline.md", owner, config);
        const contest = file?.meta?.contested?.[0];

        expect(file?.content).toBe(FILE);
        expect(contest).toMatchObject({ claim: "마감은 금요일", existing: "마감은 목요일", captureId: capture.id });
        expect((await readDriveFile(space, contest?.proposal ?? "", owner, config))?.content).toContain("마감은 금요일");
        expect((await listInbox(config)).some((notice) => notice.source.type === "memory_compiler" && notice.source.path === "memory/deadline.md")).toBe(true);
    });

    it("새 판을 써도 충돌은 남고, 사람이 새 주장을 고르면 제안이 새 판이 되고 충돌과 제안이 걷힌다", async () =>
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

    it("사람이 직접 고칠 때도 메모리 파일의 규칙을 지나야 하고, 읽기만 하는 사람은 고르지 못한다", async () =>
    {
        const file = await readDriveFile(space, "memory/deadline.md", owner, config);
        const capture = await turnIn({ channel: { kind: "team", teamId: cast.marketing } }, "마감이 다시 수요일이래요");
        const compiler = scripted(
            [{ place: `${cast.marketingRoot}`, claim: "마감은 수요일", type: "decision", file: `${cast.marketingRoot}/deadline.md` }],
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

describe("에이전트 공간은 소유자가 승인한 뒤에만 적는다", () =>
{
    const stranger = "00000000-0000-4000-8000-0000000000d8";
    const FACT: ReadonlyArray<ExtractedFact> = [{ place: "/memories/agent", claim: "보고는 결론부터 쓴다", type: "feedback", name: "보고 순서", description: "보고의 순서" }];

    /** 제안 하나를 만든다. 제안 파일의 경로와 meta 를 돌려준다 */
    const proposeOne = async (said: string, facts: ReadonlyArray<ExtractedFact> = FACT): Promise<{ readonly path: string; readonly captureId: string; readonly audience: MemoryCapture["audience"] }> =>
    {
        const capture = await turnIn({ channel: { kind: "team", teamId: cast.marketing } }, said);

        await compileCapture(capture, scripted(facts), config, NOW);

        const entry = (await listSpace(agentSpace(), owner, config))?.find((each) => each.meta?.proposal?.captureId === capture.id);

        return { path: entry?.path ?? "", captureId: capture.id, audience: capture.audience };
    };

    it("공개 채널의 날것에서 뽑은 사실은 에이전트 공간에 숨은 제안으로 두고, 받은편지함에 알리며, 목록의 메모리 파일로 서지 않는다", async () =>
    {
        const { path, captureId } = await proposeOne("보고는 결론부터 써 주세요");
        const proposal = await readDriveFile(agentSpace(), path, owner, config);

        expect(path).toMatch(/^memory\/\.proposed\/보고-순서-[0-9a-f]{8}\.md$/u);
        expect(proposal?.content).toContain("- 보고는 결론부터 쓴다");
        expect(proposal?.meta?.proposal).toMatchObject({ target: "memory/보고-순서.md", baseVersion: 0, captureId });
        expect(await readDriveFile(agentSpace(), "memory/보고-순서.md", owner, config)).toBeUndefined();
        expect((await listInbox(config)).some((notice) => notice.source.type === "memory_compiler" && notice.source.path === path && notice.body?.includes(path) === true)).toBe(true);
    });

    it("같은 날것이 다시 잡혀도 같은 파일을 두 번 제안하지 않는다", async () =>
    {
        const capture = await turnIn({ channel: { kind: "team", teamId: cast.marketing } }, "인사는 짧게 해 주세요");
        const facts: ReadonlyArray<ExtractedFact> = [{ place: "/memories/agent", claim: "인사는 한 줄로 짧게 한다", type: "feedback", name: "인사 요령", description: "인사하는 요령" }];

        expect((await compileCapture(capture, scripted(facts), config, NOW)).proposed).toEqual(["/memories/agent/인사-요령.md"]);
        expect((await compileCapture(capture, scripted(facts), config, NOW)).proposed).toEqual([]);
        expect(((await listSpace(agentSpace(), owner, config)) ?? []).filter((entry) => entry.meta?.proposal?.captureId === capture.id)).toHaveLength(1);
    });

    it("소유자가 받아들이면 목표 파일의 새 판이 되고 제안이 걷히며, 내력에는 고른 사람이 남는다", async () =>
    {
        const { path } = await proposeOne("답은 결론부터 써 주세요", [{ place: "/memories/agent", claim: "답은 결론부터 쓴다", type: "feedback", name: "답 순서", description: "답의 순서" }]);

        expect(await resolveApproval(agentSpace(), path, "approve", owner, config, NOW)).toEqual({ kind: "resolved", written: true });

        const file = await readDriveFile(agentSpace(), "memory/답-순서.md", owner, config);
        const history = await config.store.driveFileVersions(config.tenantId, file?.spaceId ?? "", "memory/답-순서.md");

        expect(file?.content).toContain("- 답은 결론부터 쓴다");
        expect(file?.meta).toMatchObject({ name: "답 순서", type: "feedback" });
        expect(history.at(-1)?.author).toEqual({ type: "user_actor", userId: LOCAL_USER.id });
        expect(await readDriveFile(agentSpace(), path, owner, config)).toBeUndefined();
        expect(await resolveApproval(agentSpace(), path, "approve", owner, config, NOW)).toEqual({ kind: "missing" });
    });

    it("거절하면 제안만 지우고 목표 파일은 만들지 않는다", async () =>
    {
        const { path } = await proposeOne("마무리 인사를 넣어 주세요", [{ place: "/memories/agent", claim: "마무리 인사를 꼭 넣는다", type: "feedback", name: "마무리", description: "마무리 인사" }]);

        expect(await resolveApproval(agentSpace(), path, "reject", owner, config, NOW)).toEqual({ kind: "resolved", written: false });
        expect(await readDriveFile(agentSpace(), path, owner, config)).toBeUndefined();
        expect(await readDriveFile(agentSpace(), "memory/마무리.md", owner, config)).toBeUndefined();
    });

    it("소유자가 아닌 사람 · 에이전트 · 정리기는 고르지 못하고, 제안은 그대로 남는다", async () =>
    {
        const { path, captureId, audience } = await proposeOne("메일은 존댓말로 써 주세요", [{ place: "/memories/agent", claim: "메일은 존댓말로 쓴다", type: "feedback", name: "메일 말투", description: "메일 말투" }]);

        await config.store.ensureMember(config.tenantId, { userId: stranger, role: "member", name: "손님" });

        const compiler: DriveCaller = { type: "compiler_actor", captureId, compiler: { instanceId: cast.copy, audience } };

        expect(await resolveApproval(agentSpace(), path, "approve", { type: "user_actor", userId: stranger }, config, NOW)).toEqual({ kind: "denied" });
        expect(await resolveApproval(agentSpace(), path, "approve", compiler, config, NOW)).toEqual({ kind: "denied" });
        expect(await resolveApproval(agentSpace(), path, "approve", { type: "session_actor", sessionId: randomUUID() }, config, NOW)).toEqual({ kind: "denied" });
        expect((await readDriveFile(agentSpace(), path, owner, config))?.meta?.proposal).toBeDefined();
        expect(await readDriveFile(agentSpace(), "memory/메일-말투.md", owner, config)).toBeUndefined();
    });

    it("제안한 뒤 목표 파일이 바뀌었으면 덮어쓰지 않고 충돌로 답하며, 제안은 남는다", async () =>
    {
        await writeDriveFile(agentSpace(), { path: "memory/표기.md", content: "---\nname: 표기\ndescription: 표기 규칙\ntype: reference\n---\n- 숫자는 아라비아 숫자" }, owner, config, NOW);

        const { path } = await proposeOne("날짜는 이렇게 써 주세요", [{ place: "/memories/agent", claim: "날짜는 연월일 순으로 쓴다", type: "reference", name: "표기", description: "표기 규칙", file: "/memories/agent/표기.md" }]);
        const before = await readDriveFile(agentSpace(), "memory/표기.md", owner, config);

        expect(before?.content).not.toContain("날짜는");
        await writeDriveFile(agentSpace(), { path: "memory/표기.md", content: `${before?.content ?? ""}\n- 쉼표는 반점`, baseVersion: before?.version ?? 0 }, owner, config, NOW);
        expect(await resolveApproval(agentSpace(), path, "approve", owner, config, NOW)).toEqual({ kind: "conflict" });
        expect((await readDriveFile(agentSpace(), "memory/표기.md", owner, config))?.content).not.toContain("날짜는");
        expect((await readDriveFile(agentSpace(), path, owner, config))?.meta?.proposal).toBeDefined();
    });

    it("제안이 아닌 파일 · 규칙에 어긋난 제안은 받아들이지 못하고, 없던 목표 파일이 먼저 생겼으면 충돌로 답한다", async () =>
    {
        expect(await resolveApproval(agentSpace(), "memory/표기.md", "approve", owner, config, NOW)).toEqual({ kind: "missing" });
        expect(await resolveApproval(agentSpace(), "memory/.proposed/없음-12345678.md", "approve", owner, config, NOW)).toEqual({ kind: "missing" });

        const { path } = await proposeOne("호칭은 님으로 해 주세요", [{ place: "/memories/agent", claim: "호칭은 님으로 통일한다", type: "feedback", name: "호칭", description: "호칭 규칙" }]);
        const proposal = await readDriveFile(agentSpace(), path, owner, config);

        // 제안의 글을 비운 판으로 바꾸면(meta 의 표시는 이어진다) 받아들일 수 없다
        await writeDriveFile(agentSpace(), { path, content: "  ", baseVersion: proposal?.version ?? 0 }, owner, config, NOW);
        expect(await resolveApproval(agentSpace(), path, "approve", owner, config, NOW)).toEqual({ kind: "invalid" });
        await writeDriveFile(agentSpace(), { path, content: proposal?.content ?? "", baseVersion: (proposal?.version ?? 0) + 1 }, owner, config, NOW);
        await writeDriveFile(agentSpace(), { path: "memory/호칭.md", content: "---\nname: 호칭\ndescription: 먼저 생긴 파일\n---\n- 먼저 적었다" }, owner, config, NOW);
        expect(await resolveApproval(agentSpace(), path, "approve", owner, config, NOW)).toEqual({ kind: "conflict" });
    });

    it("읽기만 하는 조직 사람은 고르지 못한다", async () =>
    {
        const { path } = await proposeOne("서명은 이름만 써 주세요", [{ place: "/memories/agent", claim: "서명은 이름만 쓴다", type: "feedback", name: "서명", description: "서명 규칙" }]);
        const reader = { type: "user_actor", userId: cast.minji } as const;

        expect(await readDriveFile(agentSpace(), path, reader, config)).toBeDefined();
        expect(await resolveApproval(agentSpace(), path, "approve", reader, config, NOW)).toEqual({ kind: "denied" });
        expect(await readDriveFile(agentSpace(), "memory/서명.md", owner, config)).toBeUndefined();
    });

    it("팀 · DM 공간에는 승인 없이 바로 쓴다", async () =>
    {
        const capture = await turnIn({ openedBy: cast.minji }, "커피는 아이스로 마셔요");
        const outcome = await compileCapture(capture, scripted([{ place: "/memories/dm", claim: "민지는 아이스 커피를 마신다", type: "entity", name: "커피", description: "커피 취향" }]), config, NOW);

        expect(outcome).toMatchObject({ written: ["/memories/dm/커피.md"], proposed: [] });
    });
});

describe("시계의 정리", () =>
{
    it("기다리는 날것을 잡아 정리하고 끝냄으로 적는다. 실패하면 세 번까지 다시 기다리고 그다음은 실패로 둔다", async () =>
    {
        await compileMemories(config, scripted([]), NOW, 1_000);

        const capture = await turnIn({ channel: { kind: "team", teamId: cast.marketing } }, "다음 주 회의는 화요일");
        const at = (minutes: number): Date => new Date(NOW.getTime() + minutes * 60_000);

        expect(await compileMemories(config, failing, at(1))).toBe(0);
        expect((await config.store.listCaptures(config.tenantId, { limit: 1_000 })).find((each) => each.id === capture.id)).toMatchObject({ status: "pending", attempts: 1, error: "모델이 답하지 않았어요" });
        await compileMemories(config, failing, at(2));
        await compileMemories(config, failing, at(3));
        expect((await config.store.listCaptures(config.tenantId, { limit: 1_000 })).find((each) => each.id === capture.id)).toMatchObject({ status: "failed", attempts: 3 });

        const next = await turnIn({ channel: { kind: "team", teamId: cast.marketing } }, "회의록은 금요일까지");

        expect(await compileMemories(config, scripted([]), at(4))).toBe(1);
        expect((await config.store.listCaptures(config.tenantId, { limit: 1_000 })).find((each) => each.id === next.id)?.status).toBe("completed");
    });
});
