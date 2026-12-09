import { describe, expect, it } from "vitest";

import { applyTask } from "./task";
import { actorOfTopics, eventOfWrite, onBehalfOfTopics, stopOfTopics, stopTopic, LOGGED_SESSION_EVENTS, refsOfWrite, sessionTopics, touches, type TenantEvent } from "./tenant-log";

/**
 * 조직마다 하나인 순서 있는 이벤트 로그의 규칙(2026-11-19). 쓰기마다 남길 이벤트의 종류와 토픽, 흐름을 깨우는지를 잰다.
 */
const NOW = "2026-11-19T00:00:00.000Z";

describe("조직의 이벤트 로그", () =>
{
    it("지켜보는 쓰기마다 이벤트 종류와 토픽이 정해져 있고, 표에 없는 쓰기는 로그에 남지 않는다 — 읽기와 잦은 쓰기가 로그를 불리지 않게", () =>
    {
        const message = { id: "m1", channel: { kind: "project", projectId: "p9" }, author: { type: "user", userId: "u1" }, text: "안녕", at: NOW };

        expect(eventOfWrite("addChannelMessage", ["tenant", message], message)).toEqual({ kind: "message.posted", topics: ["channel:project:p9"] });
        expect(eventOfWrite("updateAgentInstance", ["tenant", "d1", { name: "카피" }, NOW], undefined)).toEqual({ kind: "instance.changed", topics: ["instance:d1", "shell"] });
        expect(eventOfWrite("startRun", ["tenant", { id: "r1", deploymentId: "d1", trigger: "manual", startedAt: NOW }], undefined)).toBeUndefined();
        expect(eventOfWrite("updateSession", ["tenant", "s1", { title: "새 이름" }, NOW], undefined)).toEqual({ kind: "session.changed", topics: ["session:s1", "shell"] });
        expect(refsOfWrite("updateSession", ["tenant", "s1", { title: "새 이름" }, NOW])).toEqual([{ session: "s1" }]);
        // ⚠ 채널의 계획은 2026-11-23 에 프로젝트 보드로 옮겨 그 쓰기가 로그에 남지 않는다. 지난 이벤트의 종류 plan.changed 는 읽으려고 둔다
        expect(eventOfWrite("updatePlanItem", ["tenant", "p1", { updatedBy: { type: "user", userId: "u1" }, now: NOW }], undefined, ["channel:project:x"])).toBeUndefined();
        expect(eventOfWrite("listChannelMessages", ["tenant", { kind: "project", projectId: "p9" }], [])).toBeUndefined();
        // ⚠ 팀의 쓰기는 2026-11-20 에 걷어 로그에 남지 않는다
        expect(eventOfWrite("createTeam", ["tenant", { id: "t1", name: "보안팀", createdAt: NOW }], undefined)).toBeUndefined();
        expect(eventOfWrite("appendEvent", ["s1", { kind: "event", at: 1, event: { kind: "assistant.delta", text: "안" } }, NOW], undefined)).toBeUndefined();
        // ⚠ 뿌리 메시지의 끝남(closeThread · reopenThread)은 2026-12-09 에 걷었다. 지난 이벤트의 종류 thread.reopened 는 읽으려고 둔다
        expect(eventOfWrite("reopenThread", ["tenant", "m1"], undefined)).toBeUndefined();
    });

    it("이벤트에는 번호 · 때 · 종류 · 토픽만 있고 글 · 제목 · 이름은 없다 — 받는 쪽이 들어온 사람의 관문으로 다시 읽는다", () =>
    {
        const message = { id: "m1", channel: { kind: "project", projectId: "p1" }, author: { type: "user", userId: "u1" }, text: "비밀 계획의 제목", at: NOW };
        const project = { id: "p2", name: "보안팀의 일", createdAt: NOW, createdBy: "u1", pinned: false, purpose: "남몰래 하는 일", coordinator: { type: "instance", instanceId: "d1" } };
        const written = [
            eventOfWrite("addChannelMessage", ["tenant", message], message),
            eventOfWrite("createProject", ["tenant", project], undefined),
            eventOfWrite("addNotification", ["tenant", { id: "n1", title: "김지수 님이 불렀어요", source: { type: "app_actor", appId: "a", appName: "앱" }, createdAt: NOW }], undefined),
        ];

        for (const event of written)
        {
            expect(Object.keys(event ?? {}).sort()).toEqual(["kind", "topics"]);
            expect(JSON.stringify(event)).not.toMatch(/비밀|보안팀|남몰래|김지수/);
        }
    });

    it("채널에 선 세션의 이벤트는 그 세션의 토픽과 그 채널의 토픽을 함께 단다", () =>
    {
        expect(sessionTopics({ id: "s1", instanceId: "d1", channel: { kind: "project", projectId: "p9" } })).toEqual(["session:s1", "instance:d1", "channel:project:p9", "shell"]);
        expect(sessionTopics({ id: "s2" })).toEqual(["session:s2", "shell"]);
        expect(eventOfWrite("createSession", [{ id: "s3", tenantId: "tenant", header: { channel: { key: "project:p1" } }, instanceId: "d1", createdAt: NOW }], undefined)?.topics).toEqual(["session:s3", "instance:d1", "channel:project:p1", "shell"]);
        expect(["assistant.text", "user.said", "session.finished", "thread.completed", "channel.noted"].every((kind) => LOGGED_SESSION_EVENTS.has(kind))).toBe(true);
        expect(["assistant.delta", "tool.called", "tool.returned", "hook", "context.usage"].some((kind) => LOGGED_SESSION_EVENTS.has(kind))).toBe(false);
    });

    it("사람에게 온 알림은 그 사람의 토픽만 달고, 받는 사람이 없는 알림은 셸 토픽을 단다", () =>
    {
        const notice = { id: "n1", title: "알림", source: { type: "app_actor", appId: "a", appName: "앱" }, createdAt: NOW };

        expect(eventOfWrite("addNotification", ["tenant", { ...notice, recipient: "u1" }], undefined)).toEqual({ kind: "notification.added", topics: ["person:u1"] });
        expect(eventOfWrite("addNotification", ["tenant", notice], undefined)).toEqual({ kind: "notification.added", topics: ["shell"] });
        expect(eventOfWrite("markNotificationRead", ["tenant", "n1", NOW, "u2"], undefined)).toEqual({ kind: "notification.read", topics: ["person:u2"] });
    });

    it("작업 쓰기는 어떤 전이였는지에 따라 종류가 갈리고, 그 프로젝트 채널 · 그 작업 · 부모 작업의 토픽을 단다", () =>
    {
        const task = { id: "k2", tenantId: "tenant", projectId: "p1", parentId: "k1", depth: 2, title: "비밀 카피", brief: "", status: "in_progress", assignee: { type: "instance", instanceId: "d1" }, needs: [], ordinal: 1, revision: 2, createdBy: { type: "user", userId: "u1" }, createdAt: NOW, updatedAt: NOW } as const;
        const topics = ["channel:project:p1", "task:k2", "task:k1"];
        const updated = (from: string, status: string): unknown => ({ kind: "updated", from, task: { ...task, status } });
        const update = (result: unknown): unknown => eventOfWrite("updateTask", ["tenant", "k2", 1, { now: NOW }], result)?.kind;

        expect(eventOfWrite("createTask", ["tenant", { id: "k2", projectId: "p1", title: "비밀 카피", createdBy: task.createdBy, now: NOW }], { ...task, status: "todo" })).toEqual({ kind: "task.created", topics });
        expect(eventOfWrite("createTask", ["tenant", { id: "k3", projectId: "p1", title: "뿌리", createdBy: task.createdBy, now: NOW }], { ...task, id: "k3", parentId: undefined, status: "todo" })?.topics).toEqual(["channel:project:p1", "task:k3"]);
        expect(eventOfWrite("claimNextTask", ["tenant", "p1", task.assignee, NOW], task)).toEqual({ kind: "task.started", topics });
        expect(update(updated("todo", "in_progress"))).toBe("task.started");
        expect(update(updated("in_progress", "blocked"))).toBe("task.blocked");
        expect(update(updated("blocked", "in_progress"))).toBe("task.unblocked");
        expect(update(updated("in_progress", "done"))).toBe("task.done");
        expect(update(updated("in_progress", "failed"))).toBe("task.failed");
        expect(update(updated("blocked", "canceled"))).toBe("task.canceled");
        expect(update(updated("in_progress", "todo"))).toBe("task.released");
        expect(update(updated("blocked", "todo"))).toBe("task.released");
        expect(update(updated("done", "todo"))).toBe("task.ready");
        expect(eventOfWrite("setTaskNeeds", ["tenant", "k2", [], NOW], { kind: "set", ready: true, task: { ...task, status: "todo" } })).toEqual({ kind: "task.ready", topics });
        expect(JSON.stringify(eventOfWrite("updateTask", ["tenant", "k2", 1, { now: NOW }], updated("todo", "in_progress")))).not.toMatch(/비밀/);
    });

    it("작업을 바꾼 쪽은 그 이벤트의 토픽에 싣고 작업 줄에는 적지 않는다 — 작업 감시자가 스스로 한 정리를 스스로에게 보고하지 않게", () =>
    {
        const task = { id: "k2", tenantId: "tenant", projectId: "p1", parentId: "k1", depth: 2, title: "카피", brief: "", status: "canceled", needs: [], ordinal: 1, revision: 2, createdBy: { type: "user", userId: "u1" }, createdAt: NOW, updatedAt: NOW } as const;
        const byLead = eventOfWrite("updateTask", ["tenant", "k2", 1, { status: "canceled", now: NOW, by: { type: "instance", instanceId: "d-lead" } }], { kind: "updated", from: "todo", task });
        const byPerson = eventOfWrite("updateTask", ["tenant", "k2", 1, { status: "canceled", now: NOW, by: { type: "user", userId: "u1" } }], { kind: "updated", from: "todo", task });
        const unknown = eventOfWrite("updateTask", ["tenant", "k2", 1, { status: "canceled", now: NOW }], { kind: "updated", from: "todo", task });

        expect(byLead).toEqual({ kind: "task.canceled", topics: ["channel:project:p1", "task:k2", "task:k1", "by:instance:d-lead"] });
        expect(actorOfTopics(byLead?.topics ?? [])).toEqual({ type: "instance", instanceId: "d-lead" });
        expect(actorOfTopics(byPerson?.topics ?? [])).toEqual({ type: "user", userId: "u1" });
        expect(actorOfTopics(unknown?.topics ?? [])).toBeUndefined();
        expect(actorOfTopics(["by:robot:x", "by:instance:"])).toBeUndefined();
        expect(applyTask(task, 2, { status: "todo", now: NOW, by: { type: "user", userId: "u1" } })).toMatchObject({ kind: "updated", task: expect.not.objectContaining({ by: expect.anything() }) });
    });

    it("할 일을 만들거나 바꾼 쓰기의 사람(그 턴의 사람이나 사람 행위자)을 토픽에 싣고 작업 줄에는 적지 않는다 — 감시자가 맡긴 작업 스레드의 첫 턴을 그 사람이 있는 턴으로 열게", () =>
    {
        const task = { id: "k2", tenantId: "tenant", projectId: "p1", parentId: "k1", depth: 2, title: "카피", brief: "", status: "todo", needs: [], ordinal: 1, revision: 1, createdBy: { type: "instance", instanceId: "d-harmony" }, createdAt: NOW, updatedAt: NOW } as const;
        const created = eventOfWrite("createTask", ["tenant", { id: "k2", projectId: "p1", title: "카피", createdBy: task.createdBy, onBehalfOf: "u1", now: NOW }], task);
        const done = eventOfWrite("updateTask", ["tenant", "k2", 1, { status: "done", now: NOW, by: { type: "instance", instanceId: "d-copy" }, onBehalfOf: "u2" }], { kind: "updated", from: "in_progress", task: { ...task, status: "done" } });
        const unattended = eventOfWrite("createTask", ["tenant", { id: "k2", projectId: "p1", title: "카피", createdBy: task.createdBy, now: NOW }], task);

        expect(created?.topics).toContain("for:user:u1");
        expect(onBehalfOfTopics(created?.topics ?? [])).toBe("u1");
        expect(onBehalfOfTopics(done?.topics ?? [])).toBe("u2");
        expect(onBehalfOfTopics(unattended?.topics ?? [])).toBeUndefined();
        expect(applyTask(task, 1, { status: "in_progress", now: NOW, onBehalfOf: "u2", assignee: { type: "instance", instanceId: "d-copy" } })).toMatchObject({ kind: "updated", task: expect.not.objectContaining({ onBehalfOf: expect.anything() }) });
    });

    it("멈춘 턴의 이벤트에는 어떻게 멈췄는지(오류 · 사람)를 토픽으로 싣는다 — 감시자가 세션 전체가 아니라 그 턴의 끝으로 판정하게", () =>
    {
        expect(stopTopic("failed")).toBe("stop:failed");
        expect(stopOfTopics(["session:s1", stopTopic("interrupted")])).toBe("interrupted");
        expect(stopOfTopics(["session:s1", stopTopic("failed")])).toBe("failed");
        expect(stopOfTopics(["session:s1", "stop:other"])).toBeUndefined();
    });

    it("충돌하거나 없는 작업에 쓴 것과 상태가 바뀌지 않은 고침은 로그에 남지 않는다", () =>
    {
        expect(eventOfWrite("updateTask", ["tenant", "k2", 1, { now: NOW }], { kind: "conflict", task: {} })).toBeUndefined();
        expect(eventOfWrite("updateTask", ["tenant", "k2", 1, { now: NOW }], { kind: "missing" })).toBeUndefined();
        expect(eventOfWrite("updateTask", ["tenant", "k2", 1, { title: "새 제목", now: NOW }], { kind: "updated", from: "todo", task: { id: "k2", projectId: "p1", status: "todo" } })).toBeUndefined();
        expect(eventOfWrite("createTask", ["tenant", { id: "k2", projectId: "p1", title: "남의 것", createdBy: { type: "user", userId: "u1" }, now: NOW }], undefined)).toBeUndefined();
        expect(eventOfWrite("claimNextTask", ["tenant", "p1", { type: "user", userId: "u1" }, NOW], undefined)).toBeUndefined();
        expect(eventOfWrite("setTaskNeeds", ["tenant", "k2", [], NOW], { kind: "set", ready: false, task: { id: "k2", projectId: "p1", status: "todo" } })).toBeUndefined();
    });

    it("흐름의 토픽과 겹치지 않는 이벤트는 그 흐름을 깨우지 않는다 — 다른 채널의 글로 지문을 다시 짓지 않는다", () =>
    {
        const posted: TenantEvent = { seq: 1, at: NOW, kind: "message.posted", topics: ["channel:team:other"] };
        const mine: TenantEvent = { seq: 2, at: NOW, kind: "message.posted", topics: ["channel:team:mine"] };

        expect(touches(posted, new Set(["channel:team:mine"]))).toBe(false);
        expect(touches(mine, new Set(["channel:team:mine"]))).toBe(true);
        expect(touches({ topics: [] }, new Set(["shell"]))).toBe(false);
    });
});
