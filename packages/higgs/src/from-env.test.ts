import { describe, expect, it } from "vitest";

import { higgsFromEnv } from "./from-env";

const DATABASE_URL = "postgres://os:비밀번호@127.0.0.1:1/os_playground";

describe("앱이 넣을 Higgs", () =>
{
    it("Postgres DB 가 있을 때만 Higgs 를 켠다 - 파일 DB 로 띄운 창은 native 로 남는다", () =>
    {
        expect(higgsFromEnv({})).toBeUndefined();
        expect(higgsFromEnv({ DATABASE_URL: "" })).toBeUndefined();
        expect(higgsFromEnv({ DATABASE_URL })).toBeDefined();
    });

    it("드라이브 이름의 머리는 HIGGS_DRIVE_PREFIX 이고 없으면 비운다", () =>
    {
        expect(higgsFromEnv({ DATABASE_URL })?.prefix).toBe("");
        expect(higgsFromEnv({ DATABASE_URL, HIGGS_DRIVE_PREFIX: "prod-" })?.prefix).toBe("prod-");
    });

    it("지은 Higgs 를 JSON 으로 찍어도 DB 주소가 없다 - 커널의 설정을 서버 기록에 찍어도 비밀번호가 새지 않는다", () =>
    {
        expect(JSON.stringify(higgsFromEnv({ DATABASE_URL }))).not.toContain("비밀번호");
    });
});
