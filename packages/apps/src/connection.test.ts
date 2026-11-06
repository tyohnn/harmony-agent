import { describe, expect, it } from "vitest";

import { connectionAppName, connectionsOf, newConnectionId, readConnectionLabel } from "./connection";
import type { AppInstallation } from "./installation";

const installation = (id: string, source?: AppInstallation["source"]): AppInstallation => ({
    tenantId: "t",
    manifest: { id, name: id, server: { url: "https://example.com/mcp" }, permissions: [] },
    ...(source === undefined ? {} : { source }),
    installedAt: "2026-11-06T00:00:00.000Z",
    updatedAt: "2026-11-06T00:00:00.000Z",
});

describe("연결 이름", () =>
{
    it("연결 이름은 앞뒤 공백을 걷고 1자부터 40자까지 받는다", () =>
    {
        expect(readConnectionLabel("  베타 조직 ")).toEqual({ ok: true, label: "베타 조직" });
        expect(readConnectionLabel("   ")).toMatchObject({ ok: false });
        expect(readConnectionLabel("가".repeat(41))).toMatchObject({ ok: false });
        expect(readConnectionLabel(3)).toMatchObject({ ok: false });
    });

    it("연결 이름이 있으면 앱 이름은 「커넥터 이름 · 연결 이름」이고, 없으면 커넥터 이름 그대로다", () =>
    {
        expect(connectionAppName("깃허브", "베타")).toBe("깃허브 · 베타");
        expect(connectionAppName("깃허브", undefined)).toBe("깃허브");
    });
});

describe("연결의 앱 번호", () =>
{
    it("둘째 연결부터 앱 번호가 <슬러그>-<무작위 4자> 로 선다", () =>
    {
        expect(newConnectionId("github", new Set(["github"]), () => "k7x2")).toBe("github-k7x2");
    });

    it("무작위 꼬리가 그 조직의 앱 번호와 겹치면 다시 뽑는다", () =>
    {
        const draws = ["k7x2", "k7x2", "a1b2"];

        expect(newConnectionId("github", new Set(["github", "github-k7x2"]), () => draws.shift() ?? "zzzz")).toBe("github-a1b2");
    });

    it("슬러그가 길어 앱 번호의 40자를 넘으면 슬러그를 줄여 꼬리를 붙인다", () =>
    {
        const id = newConnectionId(`a${"b".repeat(39)}`, new Set(), () => "k7x2");

        expect(id).toBe(`a${"b".repeat(34)}-k7x2`);
        expect(id.length).toBe(40);
    });
});

describe("커넥터의 연결들", () =>
{
    it("그 커넥터에서 온 설치만 설치한 차례로 연결이 되고, 연결 이름은 출처의 이름이다", () =>
    {
        const rows = [
            installation("github", { kind: "connector", connectorId: "conn_github" }),
            installation("notes", { kind: "connector", connectorId: "conn_notes" }),
            installation("private"),
            installation("github-k7x2", { kind: "connector", connectorId: "conn_github", label: "베타" }),
        ];

        expect(connectionsOf(rows, "conn_github")).toEqual([{ appId: "github" }, { appId: "github-k7x2", label: "베타" }]);
    });
});
