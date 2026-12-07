import { describe, expect, it } from "vitest";

import { choiceValue, deployChoices, deploymentName } from "./deployChoice";

describe("에이전트 고용하기의 선택기", () =>
{
    const agents = [{ id: "a-2", name: "하모니" }, { id: "a-1", name: "카피" }, { id: "a-3", name: "옛 비서", archived: true }];
    const market = [{ id: "m-review", name: "코드 리뷰어", publisherName: "기본 제공" }];

    it("내 에이전트가 이름 차례로 먼저 서고 마켓플레이스의 에이전트가 뒤따르며, 보관한 에이전트는 선택할 수 없다", () =>
    {
        expect(deployChoices(agents, market).map(choiceValue)).toEqual(["agent:a-1", "agent:a-2", "market:m-review"]);
    });

    it("고용한 에이전트 이름은 고치기 전에는 선택한 것의 이름을 따르고, 고친 뒤에는 선택한 것이 바뀌어도 그대로다", () =>
    {
        const [copy, harmony] = deployChoices(agents, market);

        expect(deploymentName(undefined, copy)).toBe("카피");
        expect(deploymentName(undefined, harmony)).toBe("하모니");
        expect(deploymentName("광고 카피", harmony)).toBe("광고 카피");
        expect(deploymentName(undefined, undefined)).toBe("");
    });
});
