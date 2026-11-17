import { describe, expect, it } from "vitest";

import { navigation, paths } from "./paths";

describe("사이드바의 메뉴", () =>
{
    it("루트 메뉴는 에이전트 · 드라이브 · 앱 · 사용자 지정 턴이고 팀과 스킬은 루트가 아니다", () =>
    {
        expect(navigation.roots.map((item) => item.label)).toEqual(["에이전트", "드라이브", "앱", "사용자 지정"]);
        expect(navigation.roots.map((item) => item.root)).toEqual(["agents", "drive", "apps", "customize"]);
    });

    it("사용자 지정 메뉴는 스킬 · 커넥터 · 깃허브 · 팀 템플릿이다", () =>
    {
        expect(navigation.customize.map((item) => item.href)).toEqual(["/customize/skills", "/customize/connectors", "/customize/github", "/customize/templates"]);
    });

    it("앱은 들어간 겹의 메뉴가 없다", () =>
    {
        expect(Object.keys(navigation)).not.toContain("apps");
    });
});

describe("사용자 지정 · 앱의 주소", () =>
{
    it("스킬 · 커넥터 · 팀 템플릿은 사용자 지정 아래에 선다", () =>
    {
        expect([paths.skills(), paths.skill("sk 1"), paths.connectors(), paths.connector("notion"), paths.templates(), paths.template("tp 1"), paths.injectTemplate("tp-1")])
            .toEqual(["/customize/skills", "/customize/skills/sk%201", "/customize/connectors", "/customize/connectors/notion", "/customize/templates", "/customize/templates/tp%201", "/customize/templates/tp-1/inject"]);
    });

    it("사용자 지정의 세 탭은 맨 주소가 탐색이고 내 항목은 주소의 view 에 둔다", () =>
    {
        expect([paths.skills("mine"), paths.connectors("mine"), paths.templates("mine")]).toEqual(["/customize/skills?view=mine", "/customize/connectors?view=mine", "/customize/templates?view=mine"]);
    });

    it("앱 화면은 맨 주소가 내 항목이고 스토어는 주소의 view 에 둔다", () =>
    {
        expect([paths.apps(), paths.apps("store")]).toEqual(["/apps", "/apps?view=store"]);
    });

    it("앱 하나는 앱 아래에 선다", () =>
    {
        expect(paths.storeSkill("todo cards")).toBe("/apps/todo%20cards?from=skills");
        expect([paths.apps(), paths.app("todo cards"), paths.app("todo cards", "skills")]).toEqual(["/apps", "/apps/todo%20cards", "/apps/todo%20cards?tab=skills"]);
    });
});
