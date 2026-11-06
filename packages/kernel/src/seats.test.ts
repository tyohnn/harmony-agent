import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { localConfig } from "./config";
import { placesOf } from "./registry";
import { prepareSeat, seatPlaces, seatsDir } from "./seats";
import { hireInLedger } from "./testing/fixtures";

/**
 * 배포 × 자리의 디스크(실행 구조 C-3). 자리마다 작업 폴더 · 드라이브 · 맞춘 목록이 따로 서고, 자리를 나누기 전에 연 세션은 옛 홈에서 이어 간다.
 */
const root = fileURLToPath(new URL("../../..", import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), "os-playground-seats-"));
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root);
const header = { kind: "header", version: 1, prompt: "", model: "m", recordedAt: "2026-11-06T00:00:00.000Z", sdkVersion: "0" } as const;

beforeAll(() =>
{
    vi.stubEnv("KERNEL_HOMES", join(scratch, "homes"));
    vi.stubEnv("KERNEL_SEATS", "");
});

afterAll(() =>
{
    vi.unstubAllEnvs();
    rmSync(scratch, { recursive: true, force: true });
});

describe("자리의 폴더", () =>
{
    it("옛 홈 폴더 옆에 서고, KERNEL_SEATS 로 바꾼다", () =>
    {
        expect(seatsDir()).toBe(join(scratch, "seats"));
        expect(seatsDir({ KERNEL_SEATS: "/다른/자리" })).toBe("/다른/자리");
    });

    it("자리마다 작업 폴더 · 드라이브 · 맞춘 목록이 따로 서고, 맞춘 목록은 드라이브 밖에 있다", () =>
    {
        expect(seatPlaces("i1/project:p1")).toEqual({
            work: join(scratch, "seats", "i1", "project-p1", "work"),
            drive: join(scratch, "seats", "i1", "project-p1", "drive"),
            manifest: join(scratch, "seats", "i1", "project-p1", "drive-sync.json"),
        });
        expect(seatPlaces("i1/dm:u1")?.work).not.toBe(seatPlaces("i1/project:p1")?.work);
        expect(seatPlaces("../밖")).toBeUndefined();
    });

    it("처음 열 때 작업 폴더에 본보기 저장소를 펼친다. 옛 홈은 베끼지 않는다", () =>
    {
        const seat = prepareSeat(root, "i2/team:t1");

        expect(readFileSync(join(seat?.work ?? "", "README.md"), "utf8")).toBe(readFileSync(join(root, "examples", "sample-project", "README.md"), "utf8"));
        expect(existsSync(join(seat?.work ?? "", ".git"))).toBe(true);
        expect(existsSync(seat?.drive ?? "")).toBe(false);
    });
});

describe("세션의 작업 폴더", () =>
{
    it("배포의 세션은 머리의 자리에서, 자리를 나누기 전에 연 세션은 옛 홈에서 일한다", async () =>
    {
        const instanceId = await hireInLedger(config, "비서");
        const home = (await config.store.getInstance(config.tenantId, instanceId))?.home;

        expect((await placesOf(config, { id: "s1", instanceId, header: { ...header, seat: `${instanceId}/dm:u1` } })).cwd).toBe(seatPlaces(`${instanceId}/dm:u1`)?.work);
        expect((await placesOf(config, { id: "s2", instanceId, header })).cwd).toBe(home);
    });

    it("배포 없는 세션은 머리에 자리가 있어도 세션의 임시 폴더다", async () =>
    {
        expect((await placesOf(config, { id: "s3", header: { ...header, seat: "session/s3" } })).cwd).toMatch(/s3$/u);
    });
});
