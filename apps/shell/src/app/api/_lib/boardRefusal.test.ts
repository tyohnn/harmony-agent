import { describe, expect, it } from "vitest";

import { boardRefusalResponse, boardRefusalText } from "./boardRefusal";

describe("보드 창구의 거절", () =>
{
    it("거절은 409 와 이유(reason)를 싣고, 화면에 뜨는 글은 이유마다 다르며 할 일을 먼저 말한다", async () =>
    {
        const answered = boardRefusalResponse("open_children");

        expect(answered.status).toBe(409);
        expect(await answered.json()).toEqual({ error: "하위 작업을 먼저 끝내거나 취소해 주세요. 끝나지 않은 하위 작업이 있어요.", reason: "open_children" });
    });

    it("끝나지 않은 하위 작업 · 결과 한 줄 · 지금 상태에서 할 수 없는 동작 · 권한 · 기다림은 서로 다른 글이다", () =>
    {
        expect(boardRefusalText("result_missing")).toBe("결과를 한 줄로 적어 주세요.");
        expect(boardRefusalText("result_multiline")).toBe("결과는 한 줄로 적어 주세요.");
        expect(boardRefusalText("wrong_status")).toBe("새로고침한 뒤 다시 해 주세요. 지금 작업 상태에서는 할 수 없어요.");
        expect(boardRefusalText("forbidden")).toBe("프로젝트를 만든 사람만 할 수 있어요.");
        expect(boardRefusalText("waiting")).toBe("앞선 작업이 끝난 뒤 담당해 주세요.");
        expect(new Set(["open_children", "result_missing", "wrong_status", "forbidden", "waiting"].map(boardRefusalText)).size).toBe(5);
    });

    it("만들기의 거절(상위 작업 · 깊이 · 개수 · 앞선 작업 · 담당 후보 · 스레드)도 고칠 길을 말하고, 모르는 이유는 영문 코드를 싣지 않는다", () =>
    {
        expect(boardRefusalText("too_deep")).toBe("더 위의 작업 아래에 만들어 주세요. 작업은 4단계까지예요.");
        expect(boardRefusalText("candidate_missing")).toBe("담당 후보를 이 프로젝트의 에이전트 가운데서 골라 주세요.");
        expect(boardRefusalText("cycle")).toBe("앞선 작업을 다시 골라 주세요. 서로를 기다리게 돼요.");
        expect(boardRefusalText("nope")).toBe("새로고침한 뒤 다시 해 주세요.");
        expect(boardRefusalText("nope")).not.toContain("nope");
    });
});
