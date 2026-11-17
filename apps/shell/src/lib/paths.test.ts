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
    it("스킬 · 커넥터의 상세와 조직 앱은 앱 아래에 서고, 팀 템플릿은 사용자 지정 아래에 남는다", () =>
    {
        expect([paths.skills(), paths.skill("sk 1"), paths.skillUpload(), paths.skillUpload("brief"), paths.storeStandalone("l 1"), paths.connectors(), paths.connector("notion"), paths.orgApp("brief")])
            .toEqual(["/apps", "/apps/skills/sk%201", "/apps/skills/upload", "/apps/skills/upload?app=brief", "/apps/skills/store/l%201", "/apps/mine", "/apps/connectors/notion", "/apps/org/brief"]);
        expect([paths.templates(), paths.template("tp 1"), paths.injectTemplate("tp-1")]).toEqual(["/customize/templates", "/customize/templates/tp%201", "/customize/templates/tp-1/inject"]);
    });

    it("스토어는 주소의 view 에 두고 갈래(앱 · 커넥터 · 스킬)는 kind 에 둔다. 앱이 처음이라 적지 않는다", () =>
    {
        expect([paths.apps("store"), paths.store(), paths.store("apps"), paths.connectors("store"), paths.skills("store")])
            .toEqual(["/apps?view=store", "/apps?view=store", "/apps?view=store", "/apps?view=store&kind=connectors", "/apps?view=store&kind=skills"]);
    });

    it("앱 하나는 앱 아래에 선다", () =>
    {
        expect(paths.storeSkill("todo cards")).toBe("/apps/todo%20cards?from=skills");
        expect([paths.apps(), paths.app("todo cards"), paths.app("todo cards", "skills")]).toEqual(["/apps", "/apps/todo%20cards", "/apps/todo%20cards?tab=skills"]);
    });
});
