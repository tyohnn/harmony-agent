import { describe, expect, it } from "vitest";

import { avatarSeed, exploreItems, exploreSections, featuredItems, matchesExplore, type ExploreMarket } from "./agentExplore";

const market: ReadonlyArray<ExploreMarket> = [
    { id: "m-review", name: "코드 리뷰어", description: "바뀐 코드를 읽어요.", categories: ["engineering"], publisherName: "기본 제공", operator: true, mine: false },
    { id: "m-test", name: "테스트 작성자", description: "테스트를 먼저 써요.", categories: ["engineering"], publisherName: "기본 제공", operator: true, mine: false },
    { id: "m-docs", name: "문서 정리", description: "README 를 고쳐요.", categories: ["docs"], publisherName: "기본 제공", operator: true, mine: false },
    { id: "m-incident", name: "인시던트 정리", description: "Sentry 알림을 정리해요.", categories: ["operations"], publisherName: "기본 제공", operator: true, mine: false },
    { id: "m-research", name: "리서처", description: "웹을 찾아 정리해요.", categories: ["research"], publisherName: "기본 제공", operator: true, mine: false },
];
const agents = [
    { id: "a-2", name: "하모니", deployments: 1 },
    { id: "a-1", name: "카피", description: "광고 문안을 써요.", deployments: 3 },
    { id: "a-3", name: "옛 비서", deployments: 5, archived: true },
    { id: "a-4", name: "새 에이전트", deployments: 0 },
];

describe("에이전트 탐색", () =>
{
    it("「우리 조직」은 조직에 공유된 게시본이 이름 차례로 서고 내가 올린 것도 서며, 「전체」에서는 줄이 있을 때만 선다", () =>
    {
        const listings = [{ id: "l-2", name: "회의록 정리", mine: false }, { id: "l-1", name: "경쟁사 조사", description: "웹을 찾아요.", mine: true }];
        const items = exploreItems(agents, market, listings);

        expect(items.filter((item) => item.categories.includes("org")).map((item) => [item.kind, item.name])).toEqual([["listing", "경쟁사 조사"], ["listing", "회의록 정리"]]);
        expect(exploreSections(items, "all").map((section) => section.label)).toContain("우리 조직");
        expect(exploreSections(exploreItems(agents, market), "all").map((section) => section.label)).not.toContain("우리 조직");
        expect(exploreSections(exploreItems(agents, market), "org").map((section) => [section.label, section.items.length])).toEqual([["우리 조직", 0]]);
    });

    it("운영이 올린 마켓 게시본은 탐색에 서고 그대로 고용한다 — 템플릿 대신 마켓 줄이 갈래마다 서고 「추가」가 아니라 고용으로 간다", () =>
    {
        const items = exploreItems([], market);

        expect(items.every((item) => item.kind === "market")).toBe(true);
        expect(exploreSections(items, "engineering").map((section) => section.items.map((item) => item.name))).toEqual([["코드 리뷰어", "테스트 작성자"]]);
    });

    it("내 에이전트가 이름 차례로 먼저 서고, 마켓은 운영의 것이 받은 차례로 먼저 서고 다른 조직의 것이 이름 차례로 뒤따르며, 보관한 에이전트는 빠진다", () =>
    {
        const others: ReadonlyArray<ExploreMarket> = [
            { id: "m-z", name: "회의록 정리", categories: ["docs"], publisherName: "이웃", operator: false, mine: false },
            { id: "m-a", name: "경쟁사 조사", categories: ["research", "docs"], publisherName: "이웃", operator: false, mine: false },
        ];

        expect(exploreItems(agents, [...others, ...market]).map((item) => item.name)).toEqual(["새 에이전트", "카피", "하모니", "코드 리뷰어", "테스트 작성자", "문서 정리", "인시던트 정리", "리서처", "경쟁사 조사", "회의록 정리"]);
        // 한 게시본이 여러 갈래에 선다
        expect(exploreSections(exploreItems([], others), "all").map((section) => [section.label, section.items.map((item) => item.name)])).toEqual([
            ["내 에이전트", []],
            ["문서", ["경쟁사 조사", "회의록 정리"]],
            ["리서치", ["경쟁사 조사"]],
        ]);
    });

    it("추천은 고용한 에이전트가 많은 내 에이전트부터 넷이고, 고용한 에이전트가 없는 에이전트는 건너뛰고 마켓 게시본으로 채운다", () =>
    {
        expect(featuredItems(exploreItems(agents, market)).map((item) => item.name)).toEqual(["카피", "하모니", "코드 리뷰어", "테스트 작성자"]);
    });

    it("검색은 이름과 설명에서 대소문자 없이 찾고, 빈 검색어는 모두 맞는다", () =>
    {
        const items = exploreItems(agents, market);

        expect(items.filter((item) => matchesExplore(item, "readme")).map((item) => item.name)).toEqual(["문서 정리"]);
        expect(items.filter((item) => matchesExplore(item, "  ")).length).toBe(items.length);
    });

    it("「전체」는 줄이 있는 갈래마다 한 묶음이고 묶음마다 정한 줄까지만 보이며, 넘치면 더 있다고 알린다", () =>
    {
        const sections = exploreSections(exploreItems(agents, market), "all", 2);

        expect(sections.map((section) => [section.label, section.items.length, section.more])).toEqual([
            ["내 에이전트", 2, true],
            ["개발", 2, false],
            ["문서", 1, false],
            ["운영", 1, false],
            ["리서치", 1, false],
        ]);
    });

    it("「전체」의 「내 에이전트」은 에이전트가 없어도 서고, 읽는 동안에는 마켓의 갈래도 막대로 선다 — 읽는 동안의 자리가 다 읽은 뒤와 가깝다", () =>
    {
        expect(exploreSections(exploreItems([], market), "all").map((section) => [section.label, section.items.length])).toEqual([
            ["내 에이전트", 0], ["개발", 2], ["문서", 1], ["운영", 1], ["리서치", 1],
        ]);
        expect(exploreSections([], "all", 6, true).map((section) => section.label)).toEqual(["내 에이전트", "개발", "문서", "운영", "리서치"]);
    });

    it("갈래를 선택하면 그 갈래 한 패키지에 줄을 모두 보이고, 줄이 없어도 묶음은 선다", () =>
    {
        expect(exploreSections(exploreItems(agents, market), "mine", 2).map((section) => [section.label, section.items.length, section.more])).toEqual([["내 에이전트", 3, false]]);
        expect(exploreSections(exploreItems([], market), "mine").map((section) => section.items.length)).toEqual([0]);
    });

    it("얼굴의 수는 이름이 같으면 같고 다르면 대개 다르다", () =>
    {
        expect(avatarSeed("카피")).toBe(avatarSeed("카피"));
        expect(avatarSeed("카피")).not.toBe(avatarSeed("하모니"));
    });
});
