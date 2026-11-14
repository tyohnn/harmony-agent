import { describe, expect, it } from "vitest";

import { legacyAppsOf } from "./installation";

/**
 * 조직이 설치한 앱 한 줄과, DB 로 옮기기 전의 파일(`.sessions/apps*.json`)을 읽는 규칙.
 */
const app = (id: string): Record<string, unknown> => ({ id, name: id, server: { url: "http://127.0.0.1:3820/mcp" }, permissions: [] });

describe("지난 파일의 설치한 앱", () =>
{
    it("지난 파일의 앱을 적힌 차례대로 읽고, 읽지 못하는 줄과 같은 번호의 앞선 줄은 버린다", () =>
    {
        const body = { apps: [app("alpha"), { id: "Broken" }, app("beta"), { ...app("alpha"), name: "다시 설치한 알파" }] };

        expect(legacyAppsOf(body).map((manifest) => [manifest.id, manifest.name])).toEqual([["beta", "beta"], ["alpha", "다시 설치한 알파"]]);
    });

    it("모양이 틀린 파일은 빈 목록이다", () =>
    {
        expect(legacyAppsOf(null)).toEqual([]);
        expect(legacyAppsOf({ apps: "x" })).toEqual([]);
        expect(legacyAppsOf([app("alpha")])).toEqual([]);
    });
});
