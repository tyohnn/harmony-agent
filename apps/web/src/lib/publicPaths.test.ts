import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { isPublic } from "./publicPaths";

/**
 * 로그인하지 않은 사람을 돌려보내는 미들웨어의 판정(`isPublic`).
 *
 * ⚠ e2e 는 이것을 `smoke.spec.ts` 하나로만 잰다. 화면마다 「로그인하지 않으면 로그인 화면으로」를 쓰는 대신, 셸 안쪽 화면의
 *    주소를 폴더에서 모두 모아 여기서 한 번에 잰다. 공개 주소 목록에 앱 화면과 겹치는 앞마디를 더하면 여기서 빨개진다.
 */
const shellDir = fileURLToPath(new URL("../app/(app)/", import.meta.url));

const shellRoutes = readdirSync(shellDir)
    .filter((entry) => !entry.startsWith("_") && statSync(join(shellDir, entry)).isDirectory())
    .map((entry) => `/${entry}`);

describe("공개 주소", () =>
{
    it("셸 안쪽 화면(app/(app) 의 라우트)의 주소는 하나도 공개로 답하지 않는다", () =>
    {
        expect(shellRoutes.length).toBeGreaterThan(0);
        expect(shellRoutes.flatMap((route) => [route, `${route}/1`]).filter(isPublic)).toEqual([]);
    });

    it("첫 화면 · 로그인 · 블로그 · 문서 · 새 소식 · 약관과 그 아래 주소는 공개로 답한다", () =>
    {
        const open = ["/", "/login", "/blog", "/blog/hello", "/docs", "/docs/getting-started", "/changelog", "/changelog/1.2.0", "/terms", "/privacy"];

        expect(open.filter((path) => !isPublic(path))).toEqual([]);
    });

    it("뿌리 주소는 정확히 / 만 공개이고, 공개 앞마디와 이름만 비슷한 주소는 공개가 아니다", () =>
    {
        expect(["/docsx", "/blogger", "/login-help", "/x"].filter(isPublic)).toEqual([]);
    });
});
