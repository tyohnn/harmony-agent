import { describe, expect, it } from "vitest";

import { pickSlug, slugBase, teamSlug, withSlugs } from "./team-slug";

const A = "3f9a1c2b-0000-4000-8000-000000000001";
const B = "7d0e44aa-0000-4000-8000-000000000002";

describe("팀 슬러그", () =>
{
    it("한글 이름은 그대로 두고 띄어쓰기는 하이픈으로 바꾼다", () =>
    {
        expect(slugBase("마케팅")).toBe("마케팅");
        expect(slugBase("  콘텐츠 기획  팀 ")).toBe("콘텐츠-기획-팀");
    });

    it("로마자는 소문자로 바꾸고 경로에 쓰지 못할 기호는 없앤다", () =>
    {
        expect(slugBase("Growth / Ads")).toBe("growth-ads");
        expect(slugBase("R&D (2025)")).toBe("rd-2025");
        expect(slugBase("..")).toBe("팀");
        expect(slugBase("   ")).toBe("팀");
    });

    it("긴 이름은 40자에서 자른다", () =>
    {
        expect(slugBase("가".repeat(60))).toHaveLength(40);
    });

    it("항상 팀 번호의 앞 여섯 자를 붙여, 다른 팀이 있는지와 상관없이 정해진다", () =>
    {
        expect(teamSlug("마케팅", A)).toBe("마케팅-3f9a1c");
        expect(teamSlug("마케팅", B)).toBe("마케팅-7d0e44");
        expect(pickSlug("마케팅", A, [])).toBe("마케팅-3f9a1c");
        expect(pickSlug("마케팅", A, ["마케팅-7d0e44", "디자인-3f9a1c"])).toBe("마케팅-3f9a1c");
    });

    it("번호의 앞 여섯 자까지 같은 슬러그가 이미 있으면 꼬리를 늘린다", () =>
    {
        expect(pickSlug("마케팅", A, ["마케팅-3f9a1c"])).toBe("마케팅-3f9a1c2b");
    });
});

describe("옛 팀의 슬러그", () =>
{
    it("팀 번호로 짓고, 이미 있는 슬러그는 그대로 두며, 다시 지어도 같다", () =>
    {
        const rows = {
            a: { id: A, tenantId: "t", name: "마케팅" },
            b: { id: B, tenantId: "t", name: "마케팅", slug: "마케팅" },
        };

        expect(withSlugs(rows).a?.slug).toBe("마케팅-3f9a1c");
        expect(withSlugs(rows).b?.slug).toBe("마케팅");
        expect(withSlugs(rows).a?.slug).toBe(withSlugs(rows).a?.slug);
    });
});
