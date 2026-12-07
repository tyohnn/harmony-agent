import { describe, expect, it } from "vitest";

import type { DriveEntry } from "./driveApi";
import { listingOf } from "./driveListing";

/**
 * 공간 하나의 파일 목록이 화면에 서는 모양. 서버가 창구의 답을 옮긴다.
 */
const entry: DriveEntry = { path: "README.md", version: 1, size: 3, mediaType: "text/markdown", updatedAt: "2026-11-11T00:00:00.000Z", by: "김지수" };

describe("드라이브 공간의 목록", () =>
{
    it("창구가 목록을 주면 그 줄들로 선다", () =>
    {
        expect(listingOf({ ok: true, value: [entry] })).toEqual({ kind: "ready", entries: [entry] });
    });

    it("읽지 못하는 공간(404)은 있는지 알리지 않고 읽지 못함으로 선다", () =>
    {
        expect(listingOf({ ok: false, status: 404, error: "공간이 없어요." })).toEqual({ kind: "unreadable" });
    });

    it("그 밖의 실패는 창구의 이유와 함께 선다", () =>
    {
        expect(listingOf({ ok: false, status: 500, error: "잠시 뒤 다시 해 주세요." })).toEqual({ kind: "failed", error: "잠시 뒤 다시 해 주세요." });
    });
});
