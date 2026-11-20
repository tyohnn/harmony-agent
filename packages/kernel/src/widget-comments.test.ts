import { randomUUID } from "node:crypto";

import { afterAll, describe, expect, it } from "vitest";

import { emptyLedger, memoryStore } from "@os-playground/agents";
import type { RecordingHeader } from "@os-playground/session";

import { loggingStore, memoryChangeBus } from "./changes";
import { kernelEnv, kernelFor, type KernelConfig, type KernelEnv } from "./config";
import { createOrganization } from "./organizations";
import { forgetSessions } from "./sessions";
import { deleteThread, editComment, EMPTY_COMMENTS_VERSION, openThread, replyThread, resolveThread, widgetCommentsVersion, widgetThreads } from "./widget-comments";
import { projectInLedger } from "./testing/fixtures";

/**
 * 앱 화면에 다는 댓글(2026-11-09, 2a). 스레드는 그 세션을 볼 수 있는 사람이 함께 보고, 세션을 읽는 판정(`loadSession`)을 그대로 지난다.
 * 세션은 턴을 실행하지 않고 DB 에 `app.widget` 이벤트를 바로 적어 세운다.
 */
const NOW = new Date("2026-11-09T09:00:00.000Z");
const JISU = { userId: "00000000-0000-4000-8000-0000000003a1", name: "김지수" };
const SEOYEON = { userId: "00000000-0000-4000-8000-0000000003a2", name: "이서연" };
const OUTSIDER = { userId: "00000000-0000-4000-8000-0000000003a3", name: "박민준" };
const ANCHOR = { kind: "element", label: "우유 사기", ref: "ul > li:nth-of-type(1)" };

const env: KernelEnv = { ...kernelEnv({ PATH: process.env.PATH }, "/"), store: memoryStore(emptyLedger()) };

const person = (tenantId: string, who: { readonly userId: string; readonly name: string }, role: "owner" | "member" = "member"): KernelConfig =>
    kernelFor(tenantId, { kind: "person", userId: who.userId, role, name: who.name }, env);

const header = (extra: Partial<RecordingHeader> = {}): RecordingHeader => ({ kind: "header", version: 1, prompt: "할 일 카드를 보여 줘", model: "m", recordedAt: NOW.toISOString(), sdkVersion: "0.0.0", mode: "replay", ...extra });

/** 앱 화면 하나(toolu_board)가 선 세션 */
const sessionWithWidget = async (config: KernelConfig, extra: { readonly openedBy?: string; readonly header?: Partial<RecordingHeader> } = {}): Promise<string> =>
{
    const id = randomUUID();

    await config.store.createSession({ id, tenantId: config.tenantId, header: header(extra.header), createdAt: NOW.toISOString(), ...(extra.openedBy === undefined ? {} : { openedBy: extra.openedBy }) });
    await config.store.appendEvent(id, {
        kind: "event",
        at: 1,
        event: { kind: "app.widget", appId: "sample-todo", toolUseId: "toolu_board", tool: "list_cards", resourceUri: "ui://sample-todo/board.html", flavor: "mcp-app", input: {}, result: {} },
    }, NOW.toISOString());

    return id;
};

let jisu: KernelConfig;
let seoyeon: KernelConfig;
let outsider: KernelConfig;

const ready = async (): Promise<void> =>
{
    if (jisu !== undefined)
    {
        return;
    }

    const created = await createOrganization(env, JISU, "플레이그라운드", NOW);
    const tenantId = created.kind === "created" ? created.tenant.id : "";
    const other = await createOrganization(env, OUTSIDER, "이웃", NOW);

    jisu = person(tenantId, JISU, "owner");
    seoyeon = person(tenantId, SEOYEON);
    outsider = person(other.kind === "created" ? other.tenant.id : "", OUTSIDER, "owner");
    await env.store.ensureMember(tenantId, { userId: SEOYEON.userId, role: "member", name: SEOYEON.name }, NOW.toISOString());
};

const later = (minutes: number): Date => new Date(NOW.getTime() + minutes * 60_000);

afterAll(() => forgetSessions());

describe("앱 화면 댓글", () =>
{
    it("세션을 볼 수 있는 사람은 그 세션의 화면에 스레드를 열고 답하며, 목록은 그 화면이나 그 세션의 것만 돌려준다", async () =>
    {
        await ready();

        const sessionId = await sessionWithWidget(jisu);
        const other = await sessionWithWidget(jisu);
        const opened = await openThread(sessionId, "toolu_board", { anchor: ANCHOR, body: "이 카드 이름을 바꿔 주세요" }, jisu, later(1));

        expect(opened).toMatchObject({ ok: true, value: { appId: "sample-todo", anchor: ANCHOR, comments: [{ authorName: "김지수", body: "이 카드 이름을 바꿔 주세요" }] } });

        const threadId = opened.ok ? opened.value.id : "";

        expect(await replyThread(threadId, { body: "「우유 두 통」은 어때요?" }, seoyeon, later(2))).toMatchObject({ ok: true, value: { comments: [{ authorName: "김지수" }, { authorName: "이서연", body: "「우유 두 통」은 어때요?" }] } });
        await openThread(other, "toolu_board", { anchor: ANCHOR, body: "다른 세션" }, jisu, later(3));

        expect((await widgetThreads(sessionId, { scope: { kind: "session" }, showResolved: false }, seoyeon))?.map((thread) => thread.id)).toEqual([threadId]);
        expect(await widgetThreads(sessionId, { scope: { kind: "widget", toolUseId: "toolu_list" }, showResolved: false }, seoyeon)).toEqual([]);
    });

    it("남의 DM 과 볼 수 없는 비공개 채널의 세션은 스레드 목록에도 없고 열기 · 답하기 · 해결이 모두 404 다. 거부와 부재를 구분하지 않는다", async () =>
    {
        await ready();

        const dm = await sessionWithWidget(jisu, { openedBy: JISU.userId, header: { dm: true } });
        const secret = await projectInLedger("인수 준비", jisu, { now: NOW, visibility: "private" });
        const hidden = await sessionWithWidget(jisu, { header: { channel: { key: `project:${secret?.id ?? ""}` } } });

        for (const sessionId of [dm, hidden])
        {
            const opened = await openThread(sessionId, "toolu_board", { anchor: ANCHOR, body: "지수의 메모" }, jisu, later(1));
            const threadId = opened.ok ? opened.value.id : "";

            expect(opened.ok).toBe(true);
            expect(await widgetThreads(sessionId, { scope: { kind: "session" }, showResolved: true }, seoyeon)).toBeUndefined();
            expect(await openThread(sessionId, "toolu_board", { anchor: ANCHOR, body: "몰래" }, seoyeon)).toEqual({ ok: false, reason: "missing" });
            expect(await replyThread(threadId, { body: "몰래" }, seoyeon)).toEqual({ ok: false, reason: "missing" });
            expect(await resolveThread(threadId, true, seoyeon)).toEqual({ ok: false, reason: "missing" });
            expect(await deleteThread(threadId, seoyeon)).toEqual({ ok: false, reason: "missing" });
        }
    });

    it("공개 채널의 세션은 구성원이 아닌 사람도 스레드를 읽지만, 열기 · 답하기 · 해결은 구성원만 한다 — 채널 본문에 말을 남기는 것과 같다", async () =>
    {
        await ready();

        const open = await projectInLedger("공개 의논", jisu, { now: NOW, visibility: "public" });
        const sessionId = await sessionWithWidget(jisu, { header: { channel: { key: `project:${open?.id ?? ""}` } } });
        const opened = await openThread(sessionId, "toolu_board", { anchor: ANCHOR, body: "구성원의 의논" }, jisu, later(1));
        const threadId = opened.ok ? opened.value.id : "";

        expect(opened.ok).toBe(true);
        expect((await widgetThreads(sessionId, { scope: { kind: "session" }, showResolved: false }, seoyeon))?.map((thread) => thread.id)).toEqual([threadId]);
        expect(await openThread(sessionId, "toolu_board", { anchor: ANCHOR, body: "밖에서" }, seoyeon)).toMatchObject({ ok: false, reason: "forbidden" });
        expect(await replyThread(threadId, { body: "밖에서" }, seoyeon)).toMatchObject({ ok: false, reason: "forbidden" });
        expect(await resolveThread(threadId, true, seoyeon)).toMatchObject({ ok: false, reason: "forbidden" });
    });

    it("두 조직: 다른 조직의 사람은 스레드 번호를 알아도 읽거나 답하지 못한다", async () =>
    {
        await ready();

        const sessionId = await sessionWithWidget(jisu);
        const opened = await openThread(sessionId, "toolu_board", { anchor: ANCHOR, body: "우리 조직의 의논" }, jisu, later(1));
        const threadId = opened.ok ? opened.value.id : "";

        expect(await widgetThreads(sessionId, { scope: { kind: "session" }, showResolved: true }, outsider)).toBeUndefined();
        expect(await replyThread(threadId, { body: "남의 조직" }, outsider)).toEqual({ ok: false, reason: "missing" });
        expect(await resolveThread(threadId, true, outsider)).toEqual({ ok: false, reason: "missing" });
        expect(await deleteThread(threadId, outsider)).toEqual({ ok: false, reason: "missing" });
        expect(await openThread(sessionId, "toolu_board", { anchor: ANCHOR, body: "남의 조직" }, outsider)).toEqual({ ok: false, reason: "missing" });
    });

    it("그 세션에 없는 화면(도구 호출 번호)에는 스레드를 열지 못하고, 고정점이나 글이 틀리면 열지 않는다", async () =>
    {
        await ready();

        const sessionId = await sessionWithWidget(jisu);

        expect(await openThread(sessionId, "toolu_nowhere", { anchor: ANCHOR, body: "없는 화면" }, jisu)).toEqual({ ok: false, reason: "missing" });
        expect(await openThread(sessionId, "toolu_board", { anchor: { kind: "point", x: 120, y: 3 }, body: "밖" }, jisu)).toMatchObject({ ok: false, reason: "invalid" });
        expect(await openThread(sessionId, "toolu_board", { anchor: ANCHOR, body: "  " }, jisu)).toMatchObject({ ok: false, reason: "invalid" });
    });

    it("댓글은 쓴 사람만 고치고, 스레드는 첫 댓글을 쓴 사람만 삭제한다. 남의 것은 403 이다", async () =>
    {
        await ready();

        const sessionId = await sessionWithWidget(jisu);
        const opened = await openThread(sessionId, "toolu_board", { anchor: ANCHOR, body: "처음 글" }, jisu, later(1));
        const threadId = opened.ok ? opened.value.id : "";
        const commentId = opened.ok ? opened.value.comments[0]?.id ?? "" : "";

        expect(await editComment(threadId, commentId, { body: "남이 고침" }, seoyeon)).toMatchObject({ ok: false, reason: "forbidden" });
        expect(await deleteThread(threadId, seoyeon)).toMatchObject({ ok: false, reason: "forbidden" });
        expect(await editComment(threadId, commentId, { body: "고친 글" }, jisu, later(2))).toMatchObject({ ok: true, value: { comments: [{ body: "고친 글", editedAt: later(2).toISOString() }] } });
        expect(await deleteThread(threadId, jisu)).toEqual({ ok: true, value: true });
        expect(await widgetThreads(sessionId, { scope: { kind: "session" }, showResolved: true }, jisu)).toEqual([]);
    });

    it("해결과 다시 열기는 그 세션을 볼 수 있는 사람 누구나 하고, 누가 언제 했는지 남는다", async () =>
    {
        await ready();

        const sessionId = await sessionWithWidget(jisu);
        const opened = await openThread(sessionId, "toolu_board", { anchor: ANCHOR, body: "해결할 것" }, jisu, later(1));
        const threadId = opened.ok ? opened.value.id : "";

        expect(await resolveThread(threadId, true, seoyeon, later(2))).toMatchObject({ ok: true, value: { resolvedBy: SEOYEON.userId, resolvedAt: later(2).toISOString() } });
        expect(await widgetThreads(sessionId, { scope: { kind: "session" }, showResolved: false }, jisu)).toEqual([]);
        expect((await widgetThreads(sessionId, { scope: { kind: "session" }, showResolved: true }, jisu))?.map((thread) => thread.id)).toEqual([threadId]);

        const reopened = await resolveThread(threadId, false, jisu);

        expect(reopened.ok).toBe(true);
        expect(reopened.ok ? reopened.value.resolvedAt : "실패").toBeUndefined();
    });

    it("스레드가 없는 세션의 버전은 EMPTY_COMMENTS_VERSION 이고, 스레드를 열면 그 값을 벗어난다", async () =>
    {
        await ready();

        const sessionId = await sessionWithWidget(jisu);

        expect(await widgetCommentsVersion(sessionId, jisu)).toBe(EMPTY_COMMENTS_VERSION);

        await openThread(sessionId, "toolu_board", { anchor: ANCHOR, body: "여기 봐 주세요" }, jisu);

        expect(await widgetCommentsVersion(sessionId, jisu)).not.toBe(EMPTY_COMMENTS_VERSION);
    });

    it("댓글의 버전은 열기 · 답 · 고치기 · 해결 · 다시 열기 · 삭제하기마다 바뀌고, 아무것도 바뀌지 않으면 같다 — 창이 바뀐 때만 스레드를 다시 읽는다", async () =>
    {
        await ready();

        const sessionId = await sessionWithWidget(jisu);
        const versions: Array<string | undefined> = [await widgetCommentsVersion(sessionId, seoyeon)];
        const changed = async (work: Promise<unknown>): Promise<void> =>
        {
            await work;
            versions.push(await widgetCommentsVersion(sessionId, seoyeon));

            expect(versions.at(-1)).not.toBe(versions.at(-2));
        };

        expect(versions[0]).toBeTypeOf("string");
        expect(await widgetCommentsVersion(sessionId, jisu)).toBe(versions[0]);

        const opened = await openThread(sessionId, "toolu_board", { anchor: ANCHOR, body: "처음 글" }, jisu, later(1));
        const threadId = opened.ok ? opened.value.id : "";
        const commentId = opened.ok ? opened.value.comments[0]?.id ?? "" : "";

        versions.push(await widgetCommentsVersion(sessionId, seoyeon));
        expect(versions[1]).not.toBe(versions[0]);
        expect(await widgetCommentsVersion(sessionId, seoyeon)).toBe(versions[1]);

        await changed(replyThread(threadId, { body: "답" }, seoyeon, later(2)));
        await changed(editComment(threadId, commentId, { body: "고친 글" }, jisu, later(3)));
        await changed(resolveThread(threadId, true, seoyeon, later(4)));
        await changed(resolveThread(threadId, false, seoyeon, later(5)));
        await changed(deleteThread(threadId, jisu));
    });

    it("남의 DM · 볼 수 없는 비공개 채널 · 다른 조직의 세션은 댓글의 버전도 없다 — 목록과 같은 보기 판정을 지난다", async () =>
    {
        await ready();

        const dm = await sessionWithWidget(jisu, { openedBy: JISU.userId, header: { dm: true } });
        const secret = await projectInLedger("버전 비밀", jisu, { now: NOW, visibility: "private" });
        const hidden = await sessionWithWidget(jisu, { header: { channel: { key: `project:${secret?.id ?? ""}` } } });
        const mine = await sessionWithWidget(jisu);

        expect(await widgetCommentsVersion(dm, jisu)).toBeTypeOf("string");
        expect(await widgetCommentsVersion(dm, seoyeon)).toBeUndefined();
        expect(await widgetCommentsVersion(hidden, seoyeon)).toBeUndefined();
        expect(await widgetCommentsVersion(mine, outsider)).toBeUndefined();
        expect(await widgetCommentsVersion(randomUUID(), jisu)).toBeUndefined();
    });

    it("댓글은 모델에도 앱의 웹훅에도 가지 않는다 — 세션의 이벤트로 적지 않는다", async () =>
    {
        await ready();

        const sessionId = await sessionWithWidget(jisu);
        const before = await env.store.readEvents(sessionId);

        await openThread(sessionId, "toolu_board", { anchor: ANCHOR, body: "사람끼리의 의논" }, jisu, later(1));

        expect(await env.store.readEvents(sessionId)).toEqual(before);
    });
});

describe("앱 화면 댓글의 알림", () =>
{
    it("댓글을 열고 · 답하고 · 고치고 · 해결하고 · 삭제할 때마다 그 조직으로 알리고, 에이전트의 답이 달릴 때도 알린다(세션 단위 신호가 받는다)", async () =>
    {
        const bus = memoryChangeBus();
        const signaled: KernelEnv = { ...kernelEnv({ PATH: process.env.PATH }, "/"), store: loggingStore(memoryStore(emptyLedger()), bus.publish) };
        const created = await createOrganization(signaled, JISU, "알림 조직", NOW);
        const tenantId = created.kind === "created" ? created.tenant.id : "";
        const owner = kernelFor(tenantId, { kind: "person", userId: JISU.userId, role: "owner", name: JISU.name }, signaled);
        const seen: Array<string> = [];
        const sessionId = await sessionWithWidget(owner);

        bus.subscribe(tenantId, () => seen.push(tenantId));

        const opened = await openThread(sessionId, "toolu_board", { anchor: ANCHOR, body: "여기 봐 주세요" }, owner, later(1));
        const threadId = opened.ok ? opened.value.id : "";
        const commentId = opened.ok ? opened.value.comments[0]?.id ?? "" : "";

        expect(seen).toHaveLength(1);

        await replyThread(threadId, { body: "답이에요" }, owner, later(2));
        await editComment(threadId, commentId, { body: "여기를 봐 주세요" }, owner, later(2));
        await resolveThread(threadId, true, owner, later(3));

        expect(seen).toHaveLength(4);

        const before = seen.length;

        await signaled.store.addWidgetComment(tenantId, { id: randomUUID(), threadId, authorKind: "agent", authorId: "instance-1", body: "고쳤어요", now: later(4).toISOString() });

        expect(seen.length).toBe(before + 1);

        await deleteThread(threadId, owner);

        expect(seen.length).toBe(before + 2);
    });
});
