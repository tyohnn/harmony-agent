import { describe, expect, it } from "vitest";

import { withOwnedAgents } from "./agent-legacy";
import { blankConfig, type Agent } from "./definition";
import { harmonyConfig } from "./harmony";
import type { StoredProject } from "./ledger";
import type { AgentInstance } from "./store-deployments";
import type { SessionRecord } from "./store-sessions";

const at = "2026-11-05T00:00:00.000Z";

const agent = (id: string, createdBy?: string, config = blankConfig(id)): Agent => ({ id, tenantId: "t1", version: 1, config, createdAt: at, updatedAt: at, archived: false, ...(createdBy === undefined ? {} : { createdBy }) });

const instance = (id: string, agentId: string, hiredBy?: string): AgentInstance =>
    ({ id, tenantId: "t1", agentId, name: id, home: "/h", memoryStoreId: "m", hiredAt: at, status: "active", ...(hiredBy === undefined ? {} : { hiredBy }) });

const project = (id: string, coordinator: string): StoredProject =>
    ({ id, tenantId: "t1", name: id, createdAt: at, createdBy: "u1", pinned: false, coordinator: { type: "instance", instanceId: coordinator }, messages: [], visibility: "public", purpose: "" });

const session = (id: string, patch: Partial<SessionRecord>): SessionRecord =>
    ({ id, tenantId: "t1", header: { kind: "header", version: 1, prompt: "p", model: "m", recordedAt: at, sdkVersion: "0" }, createdAt: at, updatedAt: at, archived: false, pinned: false, ...patch });

describe("주인 없는 정의 · 고용한 에이전트 줄", () =>
{
    it("파일 DB 를 열 때 프로젝트를 만든 사람이 아닌 사람이 고용한 에이전트의 초대 줄과 그 트리거를 걷고, 만든 사람이 고용한 에이전트와 하모니는 남긴다", () =>
    {
        const cleaned = withOwnedAgents({
            agents: { mine: agent("mine", "u1"), theirs: agent("theirs", "u2") },
            versions: { mine: [], theirs: [] },
            agentInstances: { m: instance("m", "mine", "u1"), t: instance("t", "theirs", "u2"), h: instance("h", "harmony") },
            sessions: {},
            projects: { p: project("p", "h") },
            teams: {},
            invitees: { p: [{ type: "instance", instanceId: "m", invitedAt: at }, { type: "instance", instanceId: "t", invitedAt: at }, { type: "instance", instanceId: "h", invitedAt: at }] },
            projectTriggers: {
                tm: { id: "tm", tenantId: "t1", projectId: "p", instanceId: "m", kind: "webhook", message: "m", enabled: true, fromTemplate: false, createdAt: at, updatedAt: at },
                tt: { id: "tt", tenantId: "t1", projectId: "p", instanceId: "t", kind: "webhook", message: "t", enabled: true, fromTemplate: false, createdAt: at, updatedAt: at },
            },
            triggerSecrets: { tt: { tenantId: "t1", secret: "whsec_t" } },
        });

        expect(cleaned.invitees["p"]?.map((row) => (row.type === "instance" ? row.instanceId : row.userId))).toEqual(["m", "h"]);
        expect(Object.keys(cleaned.projectTriggers)).toEqual(["tm"]);
        expect(cleaned.triggerSecrets).toEqual({});
        expect(Object.keys(cleaned.agentInstances).sort()).toEqual(["h", "m", "t"]);
        expect(withOwnedAgents(cleaned)).toEqual(cleaned);
    });

    it("파일 DB 를 열 때 주인 없는 정의 · 고용한 에이전트와 그것을 가리키는 세션 · 팀원 · 프로젝트의 초대 · 트리거를 걷고, 코디네이터는 하모니로 옮기며 하모니는 남긴다. 두 번 해도 같다", () =>
    {
        const cleaned = withOwnedAgents({
            agents: { harmony: agent("harmony", undefined, harmonyConfig()), old: agent("old"), mine: agent("mine", "u1") },
            versions: { harmony: [], old: [], mine: [] },
            agentInstances: { h: instance("h", "harmony"), o: instance("o", "old"), m: instance("m", "mine", "u1") },
            sessions: { s1: session("s1", { instanceId: "o" }), s2: session("s2", { instanceId: "m" }) },
            projects: { p: project("p", "o") },
            teams: { t: { id: "t", tenantId: "t1", name: "팀", slug: "t", createdAt: at, leadInstanceId: "o", members: [{ type: "instance", instanceId: "o", joinedAt: at }, { type: "instance", instanceId: "m", joinedAt: at }] } },
            invitees: { p: [{ type: "instance", instanceId: "o", invitedAt: at }, { type: "instance", instanceId: "m", invitedAt: at }] },
            projectTriggers: { tr: { id: "tr", tenantId: "t1", projectId: "p", instanceId: "o", kind: "webhook", message: "m", enabled: true, fromTemplate: false, createdAt: at, updatedAt: at } },
            triggerSecrets: { tr: { tenantId: "t1", secret: "whsec_x" } },
        });

        expect(Object.keys(cleaned.agents).sort()).toEqual(["harmony", "mine"]);
        expect(Object.keys(cleaned.versions).sort()).toEqual(["harmony", "mine"]);
        expect(Object.keys(cleaned.agentInstances).sort()).toEqual(["h", "m"]);
        expect(Object.keys(cleaned.sessions)).toEqual(["s2"]);
        expect(cleaned.projects["p"]?.coordinator).toEqual({ type: "instance", instanceId: "h" });
        expect(cleaned.teams["t"]?.members.map((member) => (member.type === "instance" ? member.instanceId : member.userId))).toEqual(["m"]);
        expect(cleaned.teams["t"]?.leadInstanceId).toBeUndefined();
        expect(cleaned.invitees["p"]?.map((row) => (row.type === "instance" ? row.instanceId : row.userId))).toEqual(["m"]);
        expect(cleaned.projectTriggers).toEqual({});
        expect(cleaned.triggerSecrets).toEqual({});
        expect(withOwnedAgents(cleaned)).toEqual(cleaned);
    });
});
