import { describe, expect, it } from "vitest";

import { memoryStore, type Principal } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { calledSkill, recordSkillCall } from "./skill-calls";

const call = (input: Record<string, unknown>, extra: Partial<Extract<SessionEvent, { kind: "tool.called" }>> = {}): SessionEvent => ({ kind: "tool.called", toolUseId: "t1", name: "Skill", input, ...extra });

const person: Principal = { kind: "person", userId: "11111111-1111-4111-8111-111111111111", role: "owner", name: "나" };

describe("스킬 호출 기록", () =>
{
    it("Skill 도구의 호출만 스킬 이름으로 읽고 하위 에이전트의 호출은 읽지 않는다", () =>
    {
        expect(calledSkill(call({ skill: "todo:weekly-review" }))).toBe("todo:weekly-review");
        expect(calledSkill(call({ command: "/korean-commit" }))).toBe("korean-commit");
        expect(calledSkill(call({ skill: "x" }, { parentToolUseId: "p" }))).toBeUndefined();
        expect(calledSkill(call({ skill: "x" }, { name: "Bash" }))).toBeUndefined();
        expect(calledSkill(call({}))).toBeUndefined();
    });

    it("이 조직의 누군가가 추가한 앱의 스킬은 앱 키로, 독립 스킬은 이름으로 찾아 스킬 키로 적고, 설치하지 않은 앱 · 긴 앱 번호 · 어느 쪽도 아니면 적지 않는다", async () =>
    {
        const ledger = memoryStore();
        const tenantId = crypto.randomUUID();
        const skill = { id: crypto.randomUUID(), tenantId, appId: "korean-commit", name: "korean-commit", createdBy: person.kind === "person" ? person.userId : "", createdAt: new Date().toISOString(), archived: false };
        const store = { listSkills: async () => [skill], recordSkillCall: ledger.recordSkillCall, getOrgApp: async () => undefined, listAppInstallers: async (_tenantId: string, appId: string) => (appId === "todo" ? [{ id: "todo" } as never] : []) };
        const config = { tenantId, principal: person, store };
        const at = new Date().toISOString();

        await recordSkillCall(config, call({ skill: "todo:weekly-review" }), at);
        await recordSkillCall(config, call({ skill: "korean-commit" }), at);
        await recordSkillCall(config, call({ skill: "debug" }), at);
        await recordSkillCall(config, call({ skill: "not-installed:fake" }), at);
        await recordSkillCall(config, call({ skill: `${"x".repeat(200)}:fake` }), at);

        const usage = await ledger.skillUsage(tenantId, ["app:todo", `skill:${skill.id}`, "debug", "app:not-installed"], "2000-01-01T00:00:00.000Z");

        expect(usage["app:todo"]).toEqual({ adopters: 1, runs: 1 });
        expect(usage[`skill:${skill.id}`]).toEqual({ adopters: 1, runs: 1 });
        expect(usage.debug).toBeUndefined();
        expect(usage["app:not-installed"]).toBeUndefined();
    });

    it("조직 앱의 스킬은 <앱 번호>:<이름> 으로 불려도 앱이 아니라 그 스킬의 키로 적는다 — 스킬마다 도입률과 활동을 센다", async () =>
    {
        const ledger = memoryStore();
        const tenantId = crypto.randomUUID();
        const skill = { id: crypto.randomUUID(), tenantId, appId: "brief", name: "weekly", createdBy: person.kind === "person" ? person.userId : "", createdAt: new Date().toISOString(), archived: false };
        const org = { source: { kind: "org", createdBy: skill.createdBy } } as never;
        const store = { listSkills: async () => [skill], recordSkillCall: ledger.recordSkillCall, getOrgApp: async (_tenantId: string, appId: string) => (appId === "brief" ? org : undefined), listAppInstallers: async () => [] };
        const at = new Date().toISOString();

        await recordSkillCall({ tenantId, principal: person, store }, call({ skill: "brief:weekly" }), at);
        await recordSkillCall({ tenantId, principal: person, store }, call({ skill: "brief:daily" }), at);

        const usage = await ledger.skillUsage(tenantId, [`skill:${skill.id}`, "app:brief"], "2000-01-01T00:00:00.000Z");

        expect(usage[`skill:${skill.id}`]).toEqual({ adopters: 1, runs: 1 });
        expect(usage["app:brief"]).toBeUndefined();
    });

    it("사람 없이 실행되는 길의 호출은 활동에만 세고 도입률에는 세지 않는다", async () =>
    {
        const ledger = memoryStore();
        const tenantId = crypto.randomUUID();
        const store = { listSkills: async () => [], recordSkillCall: ledger.recordSkillCall, getOrgApp: async () => undefined, listAppInstallers: async () => [{ id: "todo" } as never] };

        await recordSkillCall({ tenantId, principal: { kind: "system", via: "schedule" } as Principal, store }, call({ skill: "todo:weekly-review" }), new Date().toISOString());

        expect((await ledger.skillUsage(tenantId, ["app:todo"], "2000-01-01T00:00:00.000Z"))["app:todo"]).toEqual({ adopters: 0, runs: 1 });
    });
});
