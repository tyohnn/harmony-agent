import { describe, expect, it } from "vitest";

import type { ChannelMessage } from "./channel";
import { rootTitle, withoutTaskThreads, withSessionWork, type LegacySession, type LegacyTask, type LegacyThreadClosure, type SessionWorkRows } from "./session-legacy";

const T = "t1";
const P = "p1";
const at = "2026-12-01T00:00:00.000Z";

const session = (id: string, threadId: string | undefined, extra: Partial<LegacySession> = {}): LegacySession => ({
    id,
    tenantId: T,
    header: { kind: "header", version: 1, prompt: "", model: "m", recordedAt: at, sdkVersion: "0" },
    archived: false,
    pinned: false,
    createdAt: at,
    updatedAt: at,
    ...(threadId === undefined ? {} : { threadId }),
    ...extra,
});

const root = (id: string, text: string, projectId = P): ChannelMessage => ({ id, tenantId: T, channel: { kind: "project", projectId }, author: { type: "user", userId: "u1" }, text, at });

const task = (id: string, threadId: string, projectId = P): LegacyTask =>
    ({ id, tenantId: T, projectId, title: "카피", status: "in_progress", threadId, depth: 0, revision: 1, createdAt: at, updatedAt: at, createdBy: { type: "user", userId: "u1" } }) as unknown as LegacyTask;

const closure = (messageId: string): LegacyThreadClosure => ({ tenantId: T, messageId, at, by: { type: "instance", instanceId: "copy" }, result: "다 했어요" });

const rows = (parts: Partial<SessionWorkRows>): SessionWorkRows => ({ sessions: {}, channelMessages: [], threadClosures: {}, tasks: {}, ...parts });

describe("파일 DB 의 뿌리 메시지를 세션으로 옮기기", () =>
{
    it("파일 DB 를 열 때 끝난 스레드의 세션은 모두 끝남을 받고, 작업 스레드의 세션은 그 작업을 가리킨다 — Postgres 의 옮기기와 같은 규칙", () =>
    {
        const moved = withSessionWork(rows({
            sessions: {
                a: session("a", "r1", { instanceId: "copy", projectId: P }),
                b: session("b", "r1", { instanceId: "design", projectId: P }),
                c: session("c", "r2", { instanceId: "copy" }),
            },
            channelMessages: [root("r1", "@카피 가을 카피 세 줄\n자세히"), root("r2", "시안")],
            threadClosures: { [`${T}/r1`]: closure("r1") },
            tasks: { k1: task("k1", "r1") },
        }));

        expect(moved["a"]).toMatchObject({ taskId: "k1", title: "가을 카피 세 줄", closure: { at, by: { type: "instance", instanceId: "copy" }, result: "다 했어요" } });
        expect(moved["b"]).toMatchObject({ taskId: "k1", closure: { result: "다 했어요" } });
        // 프로젝트가 비어 있던 스레드 세션은 뿌리의 프로젝트를 받는다
        expect(moved["c"]).toMatchObject({ projectId: P, title: "시안" });
        expect(moved["c"]?.closure).toBeUndefined();
        expect(moved["c"]?.taskId).toBeUndefined();
    });

    it("두 번 열어도 결과가 같다", () =>
    {
        const first = rows({ sessions: { a: session("a", "r1", { instanceId: "copy", projectId: P }) }, channelMessages: [root("r1", "카피")], threadClosures: { [`${T}/r1`]: closure("r1") }, tasks: { k1: task("k1", "r1") } });
        const once = withSessionWork(first);

        expect(withSessionWork({ ...first, sessions: once })).toEqual(once);
    });

    it("한 작업에 같은 에이전트의 세션은 먼저 연 하나만 그 작업을 가리키고, 이미 채운 칸 · 다른 프로젝트의 작업 · 한 뿌리의 작업 여럿은 건드리지 않는다 — INV-AGENT-02 를 옮기며 어기지 않게", () =>
    {
        const moved = withSessionWork(rows({
            sessions: {
                late: session("late", "r1", { instanceId: "copy", projectId: P, createdAt: "2026-12-02T00:00:00.000Z" }),
                early: session("early", "r1", { instanceId: "copy", projectId: P }),
                titled: session("titled", "r1", { instanceId: "lead", projectId: P, title: "그대로" }),
                other: session("other", "r3", { instanceId: "copy", projectId: P }),
                twice: session("twice", "r4", { instanceId: "copy", projectId: P }),
            },
            channelMessages: [root("r1", "카피"), root("r3", "남의 것"), root("r4", "둘")],
            tasks: { k1: task("k1", "r1"), k3: task("k3", "r3", "p2"), k4: task("k4", "r4"), k5: task("k5", "r4") },
        }));

        expect(moved["early"]?.taskId).toBe("k1");
        expect(moved["late"]?.taskId).toBeUndefined();
        expect(moved["titled"]).toMatchObject({ taskId: "k1", title: "그대로" });
        expect(moved["other"]?.taskId).toBeUndefined();
        expect(moved["twice"]?.taskId).toBeUndefined();
    });

    it("옮긴 세션과 작업에는 뿌리 메시지의 번호가 남지 않고, 프로젝트를 채우지 못한 스레드 세션(걷은 팀 채널 · 사라진 뿌리)은 지운다 — 자리 없는 세션이 되어 조직 모두에게 열리지 않게", () =>
    {
        const teamRoot: ChannelMessage = { ...root("r9", "팀 일"), channel: { kind: "team", teamId: "x" } as unknown as ChannelMessage["channel"] };
        const moved = withSessionWork(rows({
            sessions: {
                a: session("a", "r1", { instanceId: "copy" }),
                team: session("team", "r9", { instanceId: "copy" }),
                lost: session("lost", "r404", { instanceId: "copy" }),
                kept: session("kept", "r404", { instanceId: "copy", projectId: P }),
                plain: session("plain", undefined, { openedBy: "u1" }),
            },
            channelMessages: [root("r1", "카피"), teamRoot],
        }));

        expect(Object.keys(moved).sort()).toEqual(["a", "kept", "plain"]);
        expect(Object.values(moved).some((row) => "threadId" in row)).toBe(false);
        expect(moved["kept"]).toMatchObject({ projectId: P });
        expect(withoutTaskThreads({ k1: task("k1", "r1") })["k1"]).not.toHaveProperty("threadId");
    });

    it("제목은 뿌리 글의 첫 줄에서 맡긴 멘션을 뺀 것이고, 멘션뿐이면 채우지 않는다", () =>
    {
        expect(rootTitle("\n  @카피 @디자인 랜딩 개편\n둘째 줄")).toBe("랜딩 개편");
        expect(rootTitle("@카피 ")).toBeUndefined();
    });
});
