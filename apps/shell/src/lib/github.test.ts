import { describe, expect, it } from "vitest";

import { repositoryKey, resultMessage } from "./github";

describe("깃허브 화면의 문구", () =>
{
    it("설치 콜백의 결과마다 다음 걸음을 알리고, 붙였거나 결과가 없으면 말하지 않는다", () =>
    {
        expect(resultMessage("not_yours")).toEqual({ tone: "error", text: "내 깃허브 계정에서 관리할 수 없는 앱이에요. 내가 관리하는 계정에 설치한 뒤 다시 연결해 주세요." });
        expect(resultMessage("bad_state")?.text).toBe("설치 화면을 연 지 오래됐어요. 다시 설치해 주세요.");
        expect(resultMessage("installed")).toBeUndefined();
        expect(resultMessage(null)).toBeUndefined();
        expect(repositoryKey({ owner: "pax-humana", name: "web" })).toBe("pax-humana/web");
    });
});
