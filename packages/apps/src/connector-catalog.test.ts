import { describe, expect, it } from "vitest";

import { catalogDetails, CONNECTOR_CATALOG } from "./connector-catalog";

describe("카탈로그의 상세 본문", () =>
{
    it("노션은 소개 한 문단과 주요 기능 넷을 가진다", () =>
    {
        const details = catalogDetails("notion");

        expect(details?.intro).not.toBe("");
        expect(details?.features).toHaveLength(4);
    });

    it("카탈로그에 없는 슬러그는 상세 본문이 없다", () =>
    {
        expect(catalogDetails("my-own-connector")).toBeUndefined();
    });

    it("상세 본문이 있는 줄은 기능마다 앞말과 설명이 비어 있지 않다", () =>
    {
        for (const entry of CONNECTOR_CATALOG)
        {
            for (const feature of entry.details?.features ?? [])
            {
                expect(feature.title.trim()).not.toBe("");
                expect(feature.text.trim()).not.toBe("");
            }
        }
    });
});
