import { describe, expect, it } from "vitest";

import { pickSlug, slugBase, withSlugs } from "./team-slug";

describe("팀 슬러그", () =>
{
    it("한글 이름은 그대로 두고 띄어쓰기는 하이픈으로 바꾼다", () =>
    {
        expect(slugBase("마케팅")).toBe("마케팅");
        expect(slugBase("  콘텐츠 기획  팀 ")).toBe("콘텐츠-기획-팀");
    });

    it("로마자는 소문자로 바꾸고 경로에 쓰지 못할 기호는 걷는다", () =>
    {
        expect(slugBase("Growth / Ads")).toBe("growth-ads");
        expect(slugBase("R&D (2025)")).toBe("rd-2025");
        expect(slugBase("..")).toBe("팀");
        expect(slugBase("   ")).toBe("팀");
    });

    it("겹치면 -2 부터 비어 있는 첫 번호를 붙인다", () =>
    {
        expect(pickSlug("마케팅", [])).toBe("마케팅");
        expect(pickSlug("마케팅", ["마케팅"])).toBe("마케팅-2");
        expect(pickSlug("마케팅 ", ["마케팅", "마케팅-2"])).toBe("마케팅-3");
        expect(pickSlug("마케팅", ["마케팅-2"])).toBe("마케팅");
    });

    it("긴 이름은 40자에서 자른다", () =>
    {
        expect(slugBase("가".repeat(60))).toHaveLength(40);
    });
});

describe("옛 팀의 슬러그", () =>
{
    it("조직마다 만든 차례로 짓고 이미 있는 슬러그는 피한다", () =>
    {
        const rows = {
            b: { tenantId: "t", name: "마케팅", createdAt: "2026-11-02" },
            a: { tenantId: "t", name: "마케팅", createdAt: "2026-11-01" },
            c: { tenantId: "t", name: "디자인", createdAt: "2026-11-03", slug: "마케팅-2" },
            d: { tenantId: "u", name: "마케팅", createdAt: "2026-11-04" },
        };

        const filled = withSlugs(rows);

        expect(filled.a?.slug).toBe("마케팅");
        expect(filled.b?.slug).toBe("마케팅-3");
        expect(filled.c?.slug).toBe("마케팅-2");
        expect(filled.d?.slug).toBe("마케팅");
    });
});
