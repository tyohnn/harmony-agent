import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { CONNECTOR_CATALOG } from "@os-playground/apps";

import { logoSrc } from "@/lib/store";

const PUBLIC = join(import.meta.dirname, "..", "..", "..", "public");

describe("로고", () =>
{
    it("로고의 자리는 정적 파일이면 그 경로, 스토어 목록이면 버전 번호를 붙인 창구 주소, 없으면 없다", () =>
    {
        expect(logoSrc({ kind: "file", path: "/connector-logos/notion.svg" })).toBe("/connector-logos/notion.svg");
        expect(logoSrc({ kind: "listing", slug: "cards", versionId: "v 1" })).toBe("/api/store/apps/cards/logo?v=v%201");
        expect(logoSrc(undefined)).toBeUndefined();
    });

    it("카탈로그가 가리키는 로고 파일이 모두 창의 public 에 있고, 스크립트를 품지 않은 svg 다", () =>
    {
        for (const { logo: path } of CONNECTOR_CATALOG)
        {
            const file = join(PUBLIC, path);

            expect(existsSync(file), path).toBe(true);

            const text = readFileSync(file, "utf8");

            expect(text, path).toMatch(/<svg[\s>]/);
            expect(text, path).not.toMatch(/<script|<foreignObject|\son[a-z]+=/i);
        }
    });
});
