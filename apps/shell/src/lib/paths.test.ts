import { describe, expect, it } from "vitest";

import { navigation, paths } from "./paths";

describe("사이드바의 메뉴", () =>
{
    it("루트 메뉴는 에이전트 · 드라이브 · 앱 · 사용자 지정 턴이고 팀과 스킬은 루트가 아니다", () =>
    {
        expect(navigation.roots.map((item) => item.label)).toEqual(["에이전트", "드라이브", "앱", "사용자 지정"]);
        expect(navigation.roots.map((item) => item.root)).toEqual(["agents", "drive", "apps", "customize"]);
    });

    it("사용자 지정 메뉴는 깃허브 · 팀 템플릿이고 처음은 깃허브다 — 스킬 · 커넥터는 앱 한 곳으로 옮겼다", () =>
    {
        expect(navigation.customize.map((item) => item.href)).toEqual(["/customize/github", "/customize/templates", "/customize/defaults"]);
        expect(navigation.roots.find((item) => item.root === "customize")?.href).toBe("/customize/github");
    });

    it("앱은 들어간 겹의 메뉴가 없다", () =>
    {
        expect(Object.keys(navigation)).not.toContain("apps");
    });
});

describe("사용자 지정 · 앱의 주소", () =>
{
    it("스킬 · 커넥터의 목록은 앱 아래에 서고, 팀 템플릿은 사용자 지정 아래에 남는다", () =>
    {
        expect([paths.skills(), paths.connectors()]).toEqual(["/apps", "/apps/mine"]);
        expect([paths.templates(), paths.template("tp 1"), paths.injectTemplate("tp-1")]).toEqual(["/customize/templates", "/customize/templates/tp%201", "/customize/templates/tp-1/inject"]);
    });

    it("스토어는 주소의 view 에 두고 갈래(앱 · 커넥터 · 스킬)는 kind 에 둔다. 앱이 처음이라 적지 않는다", () =>
    {
        expect([paths.apps("store"), paths.store(), paths.store("apps"), paths.connectors("store"), paths.skills("store")])
            .toEqual(["/apps?view=store", "/apps?view=store", "/apps?view=store", "/apps?view=store&kind=connectors", "/apps?view=store&kind=skills"]);
    });

    it("앱 하나는 무엇이든(스토어 앱 · 커넥터 · 조직 앱 · 독립 스킬) /apps/<번호> 하나이고 탭은 그 아래 마디다 — 커넥터 상세 · 스킬 편집기의 주소는 따로 없다", () =>
    {
        expect(paths.storeSkill("todo cards")).toBe("/apps/todo%20cards?from=skills");
        expect([paths.apps(), paths.app("todo cards"), paths.appPermissions("notion"), paths.appFiles("brief")]).toEqual(["/apps", "/apps/todo%20cards", "/apps/notion/permissions", "/apps/brief/files"]);
    });

    it("파일 탭의 경로는 마디마다 따로 적어 슬래시를 남긴다", () =>
    {
        expect(paths.appFiles("notion-brief", "skills/brief monday/SKILL.md")).toBe("/apps/notion-brief/files/skills/brief%20monday/SKILL.md");
        expect(paths.appFiles("brief", "")).toBe("/apps/brief/files");
    });
});
