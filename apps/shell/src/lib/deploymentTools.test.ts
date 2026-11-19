import { describe, expect, it } from "vitest";

import { withAppDefault, withAppToolChoice } from "@os-playground/agents";

import { appMenuValue } from "./deploymentTools";

describe("배포된 에이전트의 「도구 권한」 탭", () =>
{
    it("앱 통째 메뉴는 도구가 모두 같은 값이면 그 값이고, 하나라도 다르면 섞여 있음이다", () =>
    {
        const off = withAppDefault({}, "cards", "off");

        expect(appMenuValue(off, "cards", ["list_cards", "add_card"])).toBe("off");
        expect(appMenuValue(withAppToolChoice(off, "cards", "list_cards", "always_allow"), "cards", ["list_cards", "add_card"])).toBe("mixed");
    });

    it("도구 목록을 읽지 못한 앱은 앱 통째 기본값을 보인다", () =>
    {
        expect(appMenuValue(withAppDefault({}, "cards", "always_ask"), "cards", [])).toBe("always_ask");
        expect(appMenuValue({}, "cards", [])).toBe("auto");
    });
});
