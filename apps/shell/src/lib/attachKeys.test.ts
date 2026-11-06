import { describe, expect, it } from "vitest";

import { itemKey, parseItem, parseTarget, targetKey } from "./attachKeys";

/** 붙이기 창구의 주소에 싣는 글. 앱 번호에 콜론이 없으므로 첫 콜론만 가른다 */
describe("붙이기 열쇠", () =>
{
    it("자리와 붙인 것을 글로 옮기고 다시 읽으면 같은 값이다", () =>
    {
        for (const target of [{ kind: "team", teamId: "t1" }, { kind: "project", projectId: "p1" }, { kind: "agent", instanceId: "i1" }] as const)
        {
            expect(parseTarget(targetKey(target))).toEqual(target);
        }

        for (const item of [{ kind: "app", appId: "notion-a1b2" }, { kind: "skill", skillId: "s1" }] as const)
        {
            expect(parseItem(itemKey(item))).toEqual(item);
        }
    });

    it("종류를 모르거나 번호가 비거나 콜론이 없으면 읽지 않는다", () =>
    {
        for (const bad of [null, undefined, "", "team", "team:", ":t1", "space:t1", "skill:s1"])
        {
            expect(parseTarget(bad)).toBeUndefined();
        }

        for (const bad of [null, undefined, "", "app", "app:", "team:t1"])
        {
            expect(parseItem(bad)).toBeUndefined();
        }
    });
});
