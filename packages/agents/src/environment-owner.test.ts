import { describe, expect, it } from "vitest";

import { defaultEnvironmentDraft } from "./environment";
import { carriesEnvironmentSecrets, newDefaultEnvironment, ownsEnvironment } from "./environment-owner";
import { memoryStore } from "./memory-store";

/**
 * 환경은 사람의 것이다(2026-11-19, `docs/decisions/2026-11-18-앱과-연결은-사람마다이고-턴은-실행-주체의-것으로-돈다.md` 「환경도 사람의 것」).
 */
describe("환경의 주인", () =>
{
    it("환경은 만든 사람의 것이라 그 사람만 설정 · 컴퓨터 · 비밀을 바꾸고 보관하고 지운다. 조직 소유자도 남의 환경은 바꾸지 못한다", () =>
    {
        const mine = { createdBy: "u1" };
        const orgOwner = { userId: "u2", role: "owner" };
        const colleague = { userId: "u3", role: "member" };

        expect(ownsEnvironment({ userId: "u1" }, mine)).toBe(true);
        expect(ownsEnvironment(orgOwner, mine)).toBe(false);
        expect(ownsEnvironment(colleague, mine)).toBe(false);
        expect(ownsEnvironment(undefined, mine)).toBe(false);
    });

    it("주인이 비어 있는 설정(실행 주체가 없는 턴의 기본 설정)은 누구의 환경도 아니다. 번호가 빈 사람도 주인으로 보지 않는다", () =>
    {
        expect(ownsEnvironment({ userId: "" }, { createdBy: "" })).toBe(false);
        expect(ownsEnvironment({ userId: "u1" }, { createdBy: "" })).toBe(false);
        expect(ownsEnvironment({ userId: "" }, { createdBy: "u1" })).toBe(false);
    });

    it("기본 환경은 사람마다 하나이고, 처음 필요할 때 그 사람의 것으로 선다", async () =>
    {
        const store = memoryStore();
        const tenant = "t1";
        const now = "2026-11-19T00:00:00.000Z";

        expect(newDefaultEnvironment("u1", "e1", now)).toEqual({ ...defaultEnvironmentDraft(), id: "e1", now, createdBy: "u1" });
        expect(await store.defaultEnvironment(tenant, "u1")).toBeUndefined();

        const first = await store.ensureDefaultEnvironment(tenant, newDefaultEnvironment("u1", "e1", now));
        const again = await store.ensureDefaultEnvironment(tenant, newDefaultEnvironment("u1", "e2", now));
        const other = await store.ensureDefaultEnvironment(tenant, newDefaultEnvironment("u2", "e3", now));

        expect(first).toMatchObject({ id: "e1", createdBy: "u1", isDefault: true });
        expect(again.id).toBe("e1");
        expect(other).toMatchObject({ id: "e3", createdBy: "u2", isDefault: true });
        expect((await store.listEnvironments(tenant, "u1")).map((row) => row.id)).toEqual(["e1"]);
    });

    it("고용한 에이전트에 적힌 환경의 비밀은 실행 주체가 그 환경의 주인이고 그 자리에서 턴을 시작하는 사람이 실행 주체 하나뿐일 때만 싣는다(프로젝트 채널 · 사람이 연 세션 · 사람 없이 연 그 프로젝트를 맡은 고용한 에이전트의 세션)", () =>
    {
        const environment = { createdBy: "u1" };
        const u1 = { kind: "person", userId: "u1" } as const;

        expect(carriesEnvironmentSecrets({ runner: u1, seat: { channel: { kind: "project", projectId: "p1" } }, written: true, projectRun: false }, environment)).toBe(true);
        expect(carriesEnvironmentSecrets({ runner: u1, seat: { openedBy: "u1" }, starter: "u1", written: true, projectRun: false }, environment)).toBe(true);
        expect(carriesEnvironmentSecrets({ runner: u1, seat: {}, written: true, projectRun: true }, environment)).toBe(true);
        expect(carriesEnvironmentSecrets({ runner: { kind: "person", userId: "u2" }, seat: { channel: { kind: "project", projectId: "p1" } }, written: true, projectRun: false }, environment)).toBe(false);
        expect(carriesEnvironmentSecrets({ runner: { kind: "person", userId: "u2" }, seat: { openedBy: "u2" }, written: true, projectRun: false }, environment)).toBe(false);
        expect(carriesEnvironmentSecrets({ runner: { kind: "nobody" }, seat: {}, written: true, projectRun: false }, environment)).toBe(false);
    });

    it("여러 사람이 말할 수 있는 자리(팀 채널 세션, 맡은 프로젝트가 없는 고용한 에이전트의 자리 없는 세션)에는 실행 주체가 주인이어도 비밀을 싣지 않는다", () =>
    {
        const environment = { createdBy: "u1" };
        const runner = { kind: "person", userId: "u1" } as const;

        expect(carriesEnvironmentSecrets({ runner, seat: { channel: { kind: "team", teamId: "t1" } }, written: true, projectRun: false }, environment)).toBe(false);
        expect(carriesEnvironmentSecrets({ runner, seat: { channel: { kind: "team", teamId: "t1" } }, written: false, projectRun: false }, environment)).toBe(false);
        expect(carriesEnvironmentSecrets({ runner, seat: {}, written: true, projectRun: false }, environment)).toBe(false);
    });

    it("환경이 적히지 않은 고용한 에이전트와 고용한 에이전트 없는 세션은 실행 주체의 기본 환경 비밀을 프로젝트 채널 · 사람이 연 세션에만 싣고, 사람 없이 연 세션에는 싣지 않는다", () =>
    {
        const environment = { createdBy: "u1" };
        const runner = { kind: "person", userId: "u1" } as const;

        expect(carriesEnvironmentSecrets({ runner, seat: { channel: { kind: "project", projectId: "p1" } }, written: false, projectRun: false }, environment)).toBe(true);
        expect(carriesEnvironmentSecrets({ runner, seat: { openedBy: "u1" }, starter: "u1", written: false, projectRun: false }, environment)).toBe(true);
        expect(carriesEnvironmentSecrets({ runner, seat: {}, written: false, projectRun: true }, environment)).toBe(false);
    });

    it("그 턴을 시작한 사람이 있으면 그 사람이 실행 주체일 때만 싣는다. 조직 소유자가 다른 사람이 연 세션에 말을 보낸 턴에는 세션을 연 사람의 환경 비밀을 싣지 않는다", () =>
    {
        const environment = { createdBy: "u1" };
        const runner = { kind: "person", userId: "u1" } as const;
        const opened = { openedBy: "u1" };
        const project = { channel: { kind: "project", projectId: "p1" } } as const;

        expect(carriesEnvironmentSecrets({ runner, seat: opened, starter: "owner", written: true, projectRun: false }, environment)).toBe(false);
        expect(carriesEnvironmentSecrets({ runner, seat: opened, starter: "owner", written: false, projectRun: false }, environment)).toBe(false);
        expect(carriesEnvironmentSecrets({ runner, seat: project, starter: "owner", written: true, projectRun: false }, environment)).toBe(false);
        expect(carriesEnvironmentSecrets({ runner, seat: {}, starter: "owner", written: true, projectRun: true }, environment)).toBe(false);
        expect(carriesEnvironmentSecrets({ runner, seat: opened, starter: "u1", written: true, projectRun: false }, environment)).toBe(true);
        expect(carriesEnvironmentSecrets({ runner, seat: project, starter: "u1", written: true, projectRun: false }, environment)).toBe(true);
    });

    it("사람이 연 세션은 그 세션을 연 사람이 시작한 턴에만 싣고, 사람 없이 실행한 턴(재실행 · 알림)에는 싣지 않는다. 프로젝트의 사람 없는 트리거 턴은 그대로 싣는다", () =>
    {
        const environment = { createdBy: "u1" };
        const runner = { kind: "person", userId: "u1" } as const;

        expect(carriesEnvironmentSecrets({ runner, seat: { openedBy: "u1" }, written: true, projectRun: false }, environment)).toBe(false);
        expect(carriesEnvironmentSecrets({ runner, seat: { channel: { kind: "project", projectId: "p1" } }, written: true, projectRun: false }, environment)).toBe(true);
        expect(carriesEnvironmentSecrets({ runner, seat: {}, written: true, projectRun: true }, environment)).toBe(true);
    });
});
