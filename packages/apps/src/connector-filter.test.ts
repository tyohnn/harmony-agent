import { describe, expect, it } from "vitest";

import { CONNECTOR_CATALOG } from "./connector-catalog";
import { CONNECTOR_GROUPS, CONNECTOR_TYPES, categoryAliases, connectorCounts, matchesConnectorFilter, readConnectorFilter, tagsOfGroup, type FilterableConnector } from "./connector-filter";

const platform = (category: string | undefined): FilterableConnector => ({ category, owner: { kind: "platform" }, status: "verified" });
const mine = (category: string | undefined): FilterableConnector => ({ category, owner: { kind: "publisher" }, status: "registered" });

describe("커넥터 필터의 표", () =>
{
    it("그룹은 주제 · 부서 · 산업 · 일상생활 넷이고 이 차례다", () =>
    {
        expect(CONNECTOR_GROUPS.map((group) => [group.key, group.label])).toEqual([["topic", "주제"], ["department", "부서"], ["industry", "산업"], ["life", "일상생활"]]);
    });

    it("유형은 전체 · 인기 급상승 · 신규 · 검증됨 · 커뮤니티 · 사용자 지정 · 채팅 내 UI · 데스크톱 확장 프로그램 여덟이고 이 차례다", () =>
    {
        expect(CONNECTOR_TYPES.map((type) => type.key)).toEqual(["all", "trending", "new", "verified", "community", "custom", "in-chat", "desktop"]);
        expect(CONNECTOR_TYPES[0]?.label).toBe("전체");
    });

    it("그룹마다 항목은 이름이 겹치지 않는다", () =>
    {
        for (const group of CONNECTOR_GROUPS)
        {
            expect(new Set(group.items).size).toBe(group.items.length);
        }
    });
});

describe("카탈로그의 category 를 표의 항목에 잇기", () =>
{
    it("별칭이 가리키는 항목은 모두 해당 그룹의 표 안에 있다", () =>
    {
        for (const entry of CONNECTOR_CATALOG)
        {
            for (const group of CONNECTOR_GROUPS)
            {
                for (const tag of categoryAliases(entry.category, group.key))
                {
                    expect(group.items as ReadonlyArray<string>).toContain(tag);
                }
            }
        }
    });

    it("카탈로그의 모든 category 는 적어도 한 그룹의 항목에 이어진다", () =>
    {
        for (const entry of CONNECTOR_CATALOG)
        {
            expect(CONNECTOR_GROUPS.some((group) => categoryAliases(entry.category, group.key).length > 0)).toBe(true);
        }
    });

    it("개발은 주제의 코드 · 부서의 엔지니어링 · 산업의 소프트웨어 및 SaaS 에 이어진다", () =>
    {
        expect(categoryAliases("개발", "topic")).toContain("코드");
        expect(categoryAliases("개발", "department")).toContain("엔지니어링");
        expect(categoryAliases("개발", "industry")).toContain("소프트웨어 및 SaaS");
    });

    it("모르는 category 와 category 가 없는 줄은 어느 항목에도 이어지지 않는다", () =>
    {
        expect(categoryAliases("없는 분류", "topic")).toEqual([]);
        expect(categoryAliases(undefined, "department")).toEqual([]);
    });
});

describe("필터에 맞는 줄", () =>
{
    it("필터가 없으면 모든 줄이 맞는다", () =>
    {
        expect(matchesConnectorFilter(platform("개발"), {})).toBe(true);
        expect(matchesConnectorFilter(mine(undefined), {})).toBe(true);
    });

    it("항목을 고르면 그 항목에 이어진 category 의 줄만 맞는다", () =>
    {
        expect(matchesConnectorFilter(platform("개발"), { group: "department", tag: "엔지니어링" })).toBe(true);
        expect(matchesConnectorFilter(platform("문서"), { group: "department", tag: "엔지니어링" })).toBe(false);
        expect(matchesConnectorFilter(mine(undefined), { group: "topic", tag: "코드" })).toBe(false);
    });

    it("같은 이름의 항목도 그룹이 다르면 다른 항목이다", () =>
    {
        expect(matchesConnectorFilter(platform("결제"), { group: "topic", tag: "재무" })).toBe(true);
        expect(matchesConnectorFilter(platform("결제"), { group: "department", tag: "재무" })).toBe(true);
        expect(matchesConnectorFilter(platform("개발"), { group: "life", tag: "여행" })).toBe(false);
    });

    it("검증됨은 운영이 등록한 줄이고 사용자 지정은 내 조직이 등록한 줄이다", () =>
    {
        expect(matchesConnectorFilter(platform("개발"), { type: "verified" })).toBe(true);
        expect(matchesConnectorFilter(mine("개발"), { type: "verified" })).toBe(false);
        expect(matchesConnectorFilter(mine("개발"), { type: "custom" })).toBe(true);
        expect(matchesConnectorFilter(platform("개발"), { type: "custom" })).toBe(false);
    });

    it("인기 급상승 · 신규 · 커뮤니티 · 채팅 내 UI · 데스크톱 확장 프로그램은 우리 데이터에 근거가 없어 어느 줄도 맞지 않는다", () =>
    {
        for (const type of ["trending", "new", "community", "in-chat", "desktop"] as const)
        {
            expect(matchesConnectorFilter(platform("개발"), { type })).toBe(false);
            expect(matchesConnectorFilter(mine("개발"), { type })).toBe(false);
        }
    });

    it("전체 유형은 항목만 본다", () =>
    {
        expect(matchesConnectorFilter(platform("개발"), { type: "all", group: "topic", tag: "코드" })).toBe(true);
    });
});

describe("필터를 걸었을 때의 개수", () =>
{
    const rows = [platform("개발"), platform("개발"), platform("문서"), mine("개발")];

    it("유형의 개수는 지금 고른 항목 안에서 센다", () =>
    {
        const counts = connectorCounts(rows, { group: "topic", tag: "코드" });

        expect(counts.types).toMatchObject({ all: 3, verified: 2, custom: 1, trending: 0, new: 0, community: 0, "in-chat": 0, desktop: 0 });
    });

    it("항목의 개수는 지금 고른 유형 안에서 센다", () =>
    {
        expect(connectorCounts(rows, {}).tags("topic").get("코드")).toBe(3);
        expect(connectorCounts(rows, { type: "verified" }).tags("topic").get("코드")).toBe(2);
        expect(connectorCounts(rows, {}).tags("topic").get("노트 및 메모리")).toBe(1);
    });

    it("이어진 줄이 없는 항목은 0 이다", () =>
    {
        expect(connectorCounts(rows, {}).tags("life").get("게임") ?? 0).toBe(0);
    });

    it("모든 카테고리의 개수는 유형만 걸었을 때의 줄 수다", () =>
    {
        expect(connectorCounts(rows, { type: "verified" }).all).toBe(3);
        expect(connectorCounts(rows, {}).all).toBe(4);
    });
});

describe("주소에서 읽은 필터", () =>
{
    it("표 안의 그룹과 항목과 유형만 읽는다", () =>
    {
        expect(readConnectorFilter({ cgroup: "topic", ctag: "코드", ctype: "verified" })).toEqual({ group: "topic", tag: "코드", type: "verified" });
    });

    it("항목이 그 그룹의 표에 없거나 그룹이 없으면 둘 다 버린다", () =>
    {
        expect(readConnectorFilter({ cgroup: "topic", ctag: "엔지니어링" })).toEqual({});
        expect(readConnectorFilter({ cgroup: "other", ctag: "코드" })).toEqual({});
        expect(readConnectorFilter({ ctag: "코드" })).toEqual({});
        expect(readConnectorFilter({ cgroup: "topic" })).toEqual({});
    });

    it("모르는 유형은 버리고 전체는 적지 않은 것과 같다", () =>
    {
        expect(readConnectorFilter({ ctype: "nope" })).toEqual({});
        expect(readConnectorFilter({ ctype: "all" })).toEqual({});
    });

    it("그룹의 항목은 표의 차례대로 돌려준다", () =>
    {
        expect(tagsOfGroup("department")[0]).toBe("고객 지원");
    });
});
