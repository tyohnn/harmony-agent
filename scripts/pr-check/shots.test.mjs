import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { pickShots } from "./shots.mjs";

describe("보고서에 싣는 스크린숏", () =>
{
    it("실패한 검사의 사진이 먼저 오고 한 검사에서는 마지막 사진 하나이며 한도까지만 싣는다", () =>
    {
        const files = [
            { app: "web", path: "notes-찾기/test-finished-1.png" },
            { app: "web", path: "team-초대/test-finished-1.png" },
            { app: "web", path: "team-초대/test-finished-10.png" },
            { app: "web", path: "team-초대/test-finished-2.png" },
            { app: "agent", path: "chat-보내기/test-failed-1.png" },
        ];

        assert.deepEqual(pickShots(files).map((shot) => [shot.caption, shot.path.split("/")[1], shot.failed]), [
            ["agent · chat-보내기", "test-failed-1.png", true],
            ["web · notes-찾기", "test-finished-1.png", false],
            ["web · team-초대", "test-finished-10.png", false],
        ]);
        assert.equal(pickShots(files, 2).length, 2);
    });
});
