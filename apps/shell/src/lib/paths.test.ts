import { describe, expect, it } from "vitest";

import { navigation, paths } from "./paths";

describe("사이드바의 메뉴", () =>
{
    it("조직의 스킬은 앱 메뉴 밖의 제 루트 메뉴이고, 루트 메뉴는 에이전트 · 팀 · 앱 · 스킬 · 드라이브 차례다", () =>
    {
        expect(navigation.roots.map((item) => item.label)).toEqual(["에이전트", "팀", "앱", "스킬", "드라이브"]);
        expect(navigation.apps.map((item) => item.href)).not.toContain(paths.skills());
        expect(navigation.skills.map((item) => item.href)).toEqual([paths.skills()]);
    });

    it("스킬의 주소는 앱 아래가 아니다", () =>
    {
        expect([paths.skills(), paths.skill("sk 1")]).toEqual(["/skills", "/skills/sk%201"]);
    });
});
