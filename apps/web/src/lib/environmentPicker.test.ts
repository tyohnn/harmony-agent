import { describe, expect, it } from "vitest";

import { environmentLabel, initialEnvironment, pickableEnvironments } from "./environmentPicker";

const ARCHIVED = "2026-11-01T00:00:00Z";
const rows = [
    { id: "e-1", isDefault: false },
    { id: "e-default", isDefault: true },
    { id: "e-old", isDefault: false, archivedAt: ARCHIVED },
];

describe("환경 선택기", () =>
{
    it("보관한 환경은 선택할 수 없고, 나머지는 만든 차례 그대로다", () =>
    {
        expect(pickableEnvironments(rows, "").map((row) => row.id)).toEqual(["e-1", "e-default"]);
    });

    it("지금 선택해 둔 환경은 보관했어도 목록에 남는다 — 고용한 에이전트는 보관한 환경으로도 그대로 실행된다", () =>
    {
        expect(pickableEnvironments(rows, "e-old").map((row) => row.id)).toEqual(["e-1", "e-default", "e-old"]);
    });

    it("값이 비었으면 기본 환경을 선택한다", () =>
    {
        expect(initialEnvironment(rows, "")).toBe("e-default");
    });

    it("값이 있으면 보관한 환경이라도 바꾸지 않는다 — 고용한 에이전트가 가리키는 환경을 몰래 옮기지 않는다", () =>
    {
        expect(initialEnvironment(rows, "e-old")).toBeUndefined();
        expect(initialEnvironment(rows, "e-1")).toBeUndefined();
    });

    it("기본 환경이 없거나 보관됐으면 보관하지 않은 첫 환경이고, 선택할 환경이 없으면 선택하지 않는다", () =>
    {
        expect(initialEnvironment([{ id: "e-d", isDefault: true, archivedAt: ARCHIVED }, { id: "e-1", isDefault: false }], "")).toBe("e-1");
        expect(initialEnvironment([{ id: "e-old", isDefault: true, archivedAt: ARCHIVED }], "")).toBeUndefined();
    });

    it("이름에 보관한 환경은 「(보관됨)」, 기본 환경은 「(기본)」을 붙이되, 이름이 「기본」이면 되풀이하지 않는다", () =>
    {
        expect(environmentLabel({ name: "분석", isDefault: false, archivedAt: ARCHIVED })).toBe("분석 (보관됨)");
        expect(environmentLabel({ name: "조직 기본값", isDefault: true })).toBe("조직 기본값 (기본)");
        expect(environmentLabel({ name: "기본", isDefault: true })).toBe("기본");
        expect(environmentLabel({ name: "분석", isDefault: false })).toBe("분석");
    });
});
