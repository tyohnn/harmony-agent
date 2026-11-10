import { describe, expect, it } from "vitest";

import { navigation, paths } from "./paths";

describe("사이드바의 메뉴", () =>
{
    it("루트 메뉴는 에이전트 · 사용자 지정 · 앱 · 드라이브 차례이고 팀과 스킬은 루트가 아니다", () =>
    {
        expect(navigation.roots.map((item) => item.label)).toEqual(["에이전트", "사용자 지정", "앱", "드라이브"]);
        expect(navigation.roots.map((item) => item.root)).toEqual(["agents", "customize", "apps", "drive"]);
    });

    it("사용자 지정 메뉴는 스킬 · 커넥터 · 깃허브 · 팀 템플릿이다", () =>
    {
        expect(navigation.customize.map((item) => item.href)).toEqual(["/customize/skills", "/customize/connectors", "/customize/github", "/customize/templates"]);
    });

    it("앱 메뉴는 앱 · 기본 앱 · 개발자 콘솔이고 스토어와 내 연결은 없다", () =>
    {
        expect(navigation.apps.map((item) => item.label)).toEqual(["앱", "기본 앱", "개발자 콘솔"]);
        expect(navigation.apps.map((item) => item.href)).toEqual([paths.apps(), paths.linkDefaults(), paths.console()]);
    });
});

describe("사용자 지정 · 앱의 주소", () =>
{
    it("스킬 · 커넥터 · 팀 템플릿은 사용자 지정 아래에 선다", () =>
    {
        expect([paths.skills(), paths.skill("sk 1"), paths.connectors(), paths.connector("notion"), paths.templates(), paths.template("tp 1"), paths.injectTemplate("tp-1")])
            .toEqual(["/customize/skills", "/customize/skills/sk%201", "/customize/connectors", "/customize/connectors/notion", "/customize/templates", "/customize/templates/tp%201", "/customize/templates/tp-1/inject"]);
    });

    it("스토어는 주소의 view 에 둔다", () =>
    {
        expect([paths.skills("store"), paths.connectors("store"), paths.apps("store")]).toEqual(["/customize/skills?view=store", "/customize/connectors?view=store", "/apps?view=store"]);
    });

    it("앱 하나는 앱 아래에 선다", () =>
    {
        expect(paths.storeSkill("todo cards")).toBe("/apps/todo%20cards?from=skills");
        expect([paths.apps(), paths.app("todo cards"), paths.app("todo cards", "skills")]).toEqual(["/apps", "/apps/todo%20cards", "/apps/todo%20cards?tab=skills"]);
    });
});
