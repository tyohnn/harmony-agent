import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { localConfig } from "./config";
import { placesOf } from "./registry";
import { prepareSeat, prepareSeatFrom, seatDriveMirrors, seatPlaces, seatsDir } from "./seats";
import { hireInLedger } from "./testing/fixtures";

/**
 * 고용한 에이전트 × 자리의 디스크(실행 구조 C-3). 자리마다 작업 폴더 · 드라이브 · 맞춘 목록이 따로 서고, 고용한 에이전트의 세션은 모두 그 자리에서 일한다.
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

    it("샌드박스 실행기면 서버의 디스크에는 작업 폴더를 펼치지 않고 자리의 경로만 돌려준다. 원본도 읽지 않는다", async () =>
    {
        vi.stubEnv("KERNEL_RUNNER", "sandbox");

        try
        {
            const seed = vi.fn(async () => ({ files: [], message: "원본" }));
            const seat = prepareSeat(root, "i3/dm:u1");
            const fromSeed = await prepareSeatFrom(root, "i3/team:t1", seed);

            expect(seat).toEqual(seatPlaces("i3/dm:u1"));
            expect(fromSeed).toEqual(seatPlaces("i3/team:t1"));
            expect(existsSync(join(scratch, "seats", "i3"))).toBe(false);
            expect(seed).not.toHaveBeenCalled();
        }
        finally
        {
            vi.unstubAllEnvs();
            vi.stubEnv("KERNEL_HOMES", join(scratch, "homes"));
            vi.stubEnv("KERNEL_SEATS", "");
        }
    });
});

describe("세션의 작업 폴더", () =>
{
    it("고용한 에이전트의 세션은 머리의 자리에서 일하고, 머리에 자리가 없으면 그 세션의 자리를 다시 정한다", async () =>
    {
        const instanceId = await hireInLedger(config, "비서");

        expect((await placesOf(config, { id: "s1", instanceId, header: { ...header, seat: `${instanceId}/dm:u1` } })).cwd).toBe(seatPlaces(`${instanceId}/dm:u1`)?.work);
        expect((await placesOf(config, { id: "s2", instanceId, openedBy: "u2", header })).cwd).toBe(seatPlaces(`${instanceId}/dm:u2`)?.work);
    });

    it("고용한 에이전트 없는 세션은 머리에 자리가 있어도 세션의 임시 폴더다", async () =>
    {
        expect((await placesOf(config, { id: "s3", header: { ...header, seat: "session/s3" } })).cwd).toMatch(/s3$/u);
    });
});

describe("자리의 디스크에 드라이브를 맞추는가(Vercel 보안 리뷰 #28)", () =>
{
    it("여러 사람이 쓰는 배포(Vercel · production)에서는 맞추지 않는다. 로컬 어댑터가 자리 사이를 막지 않아서다", () =>
    {
        expect(seatDriveMirrors({ VERCEL: "1" })).toBe(false);
        expect(seatDriveMirrors({ NODE_ENV: "production" })).toBe(false);
    });

    it("로컬 개발에서는 맞춘다", () =>
    {
        expect(seatDriveMirrors({ NODE_ENV: "development" })).toBe(true);
        expect(seatDriveMirrors({})).toBe(true);
    });

    it("KERNEL_SEAT_DRIVE 가 on · off 면 그대로 따른다", () =>
    {
        expect(seatDriveMirrors({ VERCEL: "1", KERNEL_SEAT_DRIVE: "on" })).toBe(true);
        expect(seatDriveMirrors({ KERNEL_SEAT_DRIVE: "off" })).toBe(false);
    });

    it("자리마다 기계를 나누는 어댑터(샌드박스)에서는 Vercel · production 에서도 맞춘다", () =>
    {
        expect(seatDriveMirrors({ VERCEL: "1" }, true)).toBe(true);
        expect(seatDriveMirrors({ NODE_ENV: "production" }, true)).toBe(true);
    });

    it("KERNEL_SEAT_DRIVE=off 면 자리마다 기계를 나누는 어댑터에서도 맞추지 않는다", () =>
    {
        expect(seatDriveMirrors({ VERCEL: "1", KERNEL_SEAT_DRIVE: "off" }, true)).toBe(false);
    });
});
