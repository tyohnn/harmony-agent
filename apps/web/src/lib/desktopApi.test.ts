import { describe, expect, it } from "vitest";

import { desktopClosedReason } from "./desktopApi";

describe("데스크톱 화면 연결이 닫힌 이유", () =>
{
    it("입력이 없어 닫았거나 키가 만료됐으면 그렇게 알리고, 나머지는 끊겼다고만 한다", () =>
    {
        expect(desktopClosedReason(4408)).toBe("한동안 입력이 없어 연결을 닫았어요.");
        expect(desktopClosedReason(4401)).toBe("연결한 지 오래되어 닫았어요.");
        expect(desktopClosedReason(1011)).toBe("화면 연결이 끊겼어요.");
        expect(desktopClosedReason(undefined)).toBe("화면 연결이 끊겼어요.");
    });
});
