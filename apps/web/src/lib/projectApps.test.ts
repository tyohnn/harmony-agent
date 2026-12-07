import { describe, expect, it } from "vitest";

import { projectApps, type AgentDefinitionSource } from "./projectApps";

const definition = (agentId: string, apps: ReadonlyArray<string> | undefined, extra: Partial<Omit<AgentDefinitionSource, "agent">> = {}): AgentDefinitionSource => ({
    agent: { id: agentId, config: apps === undefined ? {} : { apps } },
    versions: extra.versions ?? [],
    instances: extra.instances ?? [],
});

const installed = [{ id: "todo", name: "할 일 카드" }, { id: "notion", name: "노션" }];
const connections = [{ appId: "todo", state: "not-connected" as const, protected: true }];

describe("프로젝트의 앱 탭", () =>
{
    it("에이전트마다 에이전트 정의에 적힌 설치한 앱을 그 이름과 이 프로젝트의 연결 상태로 세우고, 연결 목록에 없는 앱은 연결할 것이 없다", () =>
    {
        const rows = projectApps({
            agents: [{ instanceId: "d-1", name: "리서처", lead: false }],
            choices: [{ id: "d-1", agentId: "a-1" }],
            definitions: new Map([["a-1", definition("a-1", ["todo", "notion"])]]),
            installed,
            connections,
        });

        expect(rows).toEqual([{
            instanceId: "d-1",
            name: "리서처",
            lead: false,
            agentId: "a-1",
            editable: true,
            all: false,
            unread: false,
            apps: [{ id: "todo", name: "할 일 카드", status: "not-connected" }, { id: "notion", name: "노션", status: "open" }],
        }]);
    });

    it("앱 칸이 없는 옛 에이전트 정의는 설치한 앱을 모두 싣고, 적혔지만 설치하지 않은 앱은 「설치 안 됨」으로 남는다", () =>
    {
        const [old, missing] = projectApps({
            agents: [{ instanceId: "d-1", name: "옛 에이전트", lead: false }, { instanceId: "d-2", name: "카피", lead: false }],
            choices: [{ id: "d-1", agentId: "a-1" }, { id: "d-2", agentId: "a-2" }],
            definitions: new Map([["a-1", definition("a-1", undefined)], ["a-2", definition("a-2", ["linear"])]]),
            installed,
            connections,
        });

        expect(old?.all).toBe(true);
        expect(old?.apps.map((app) => app.id)).toEqual(["todo", "notion"]);
        expect(missing?.apps).toEqual([{ id: "linear", name: "linear", status: "not-installed" }]);
    });

    it("버전을 고정한 고용한 에이전트는 그 버전의 에이전트 정의를 읽는다", () =>
    {
        const [row] = projectApps({
            agents: [{ instanceId: "d-1", name: "리서처", lead: false }],
            choices: [{ id: "d-1", agentId: "a-1" }],
            definitions: new Map([["a-1", definition("a-1", ["notion"], { versions: [{ version: 1, config: { apps: ["todo"] } }], instances: [{ id: "d-1", agentVersion: 1 }] })]]),
            installed,
            connections,
        });

        expect(row?.apps.map((app) => app.id)).toEqual(["todo"]);
    });

    it("게시본으로 고용한 에이전트는 그 게시본 버전의 앱 칸을 읽고 고칠 수 없다", () =>
    {
        const [shared, old] = projectApps({
            agents: [{ instanceId: "d-1", name: "받은 조사", lead: false }, { instanceId: "d-2", name: "받은 옛 조사", lead: false }],
            choices: [{ id: "d-1", listingId: "l-1", listingApps: ["notion"] }, { id: "d-2", listingId: "l-2" }],
            definitions: new Map(),
            installed,
            connections,
        });

        expect(shared).toMatchObject({ editable: false, unread: false, all: false, apps: [{ id: "notion", name: "노션", status: "open" }] });
        expect(old).toMatchObject({ editable: false, unread: false, all: true });
        expect(old?.apps.map((app) => app.id)).toEqual(["todo", "notion"]);
    });

    it("하모니(코디네이터)의 줄은 고칠 수 없고, 에이전트 정의를 읽지 못한 줄은 앱 없이 읽지 못했다고 남는다", () =>
    {
        const [lead, unread] = projectApps({
            agents: [{ instanceId: "d-h", name: "하모니", lead: true }, { instanceId: "d-9", name: "사라진 에이전트", lead: false }],
            choices: [{ id: "d-h", agentId: "a-h", harmony: true }],
            definitions: new Map([["a-h", definition("a-h", [])]]),
            installed,
            connections,
        });

        expect(lead).toMatchObject({ lead: true, editable: false, apps: [] });
        expect(unread).toMatchObject({ unread: true, apps: [] });
        expect(unread?.agentId).toBeUndefined();
    });
});
