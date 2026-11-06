import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { CONNECTOR_CATALOG } from "@os-playground/apps";

const PUBLIC = join(import.meta.dirname, "..", "..", "..", "public");

describe("커넥터 로고", () =>
{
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
