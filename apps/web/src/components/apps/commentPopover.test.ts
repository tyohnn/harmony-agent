import { describe, expect, it } from "vitest";

import { popoverAt } from "./commentPopover";

const area = { width: 800, height: 600 };
const size = { width: 300, height: 160 };

describe("댓글 칸의 자리", () =>
{
    it("댓글 칸은 선택한 자리 바로 아래에 서고, 층 밖으로 넘치면 위로 올라가며, 옆으로도 층 안에 머문다", () =>
    {
        expect(popoverAt({ left: 100, top: 100, width: 50, height: 20 }, area, size)).toEqual({ left: 100, top: 128 });
        expect(popoverAt({ left: 100, top: 500, width: 50, height: 20 }, area, size)).toEqual({ left: 100, top: 332 });
        expect(popoverAt({ left: 700, top: 100, width: 50, height: 20 }, area, size)).toEqual({ left: 492, top: 128 });
        expect(popoverAt({ left: -40, top: 100, width: 50, height: 20 }, area, size)).toEqual({ left: 8, top: 128 });
        expect(popoverAt({ left: 100, top: 100, width: 50, height: 20 }, { width: 800, height: 200 }, size)).toEqual({ left: 100, top: 32 });
    });
});
