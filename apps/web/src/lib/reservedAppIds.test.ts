import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { RESERVED_APP_IDS } from "@os-playground/apps";
import { describe, expect, it } from "vitest";

/**
 * 창의 `/apps/<이름>` 에 따로 선 주소와 앱 번호의 예약 목록(`RESERVED_APP_IDS`)이 맞는지(2026-11-17).
 * 앱의 상세가 `/apps/<앱 번호>` 라서, 목록에 없는 정적 경로가 생기면 그 이름의 앱이 게시될 때 상세를 열 수 없다. 걷은 경로의 이름은 다시 앱 번호로 쓸 수 있다.
 */
const APPS_ROUTES = fileURLToPath(new URL("../app/(app)/apps", import.meta.url));

describe("앱 번호의 예약 목록", () =>
{
    it("/apps 아래의 정적 경로 폴더와 앱 번호로 쓰지 못하는 이름은 같다 — 화면을 더하거나 빼면 packages/apps 의 RESERVED_APP_IDS 도 맞춘다", () =>
    {
        const routes = readdirSync(APPS_ROUTES, { withFileTypes: true })
            .filter((entry) => entry.isDirectory() && !entry.name.startsWith("[") && !entry.name.startsWith("_") && !entry.name.startsWith("("))
            .map((entry) => entry.name);

        expect([...routes].sort()).toEqual([...RESERVED_APP_IDS].sort());
    });
});
