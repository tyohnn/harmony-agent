import { describe, expect, it } from "vitest";

import { saveResultOf } from "./agentSave";

describe("에이전트 고치기의 답 읽기", () =>
{
    it("성공이면 새 버전 번호를 돌려준다", () =>
    {
        expect(saveResultOf(200, { id: "a", version: 3 })).toEqual({ kind: "saved", version: 3 });
    });

    it("몸에 버전이 없는 성공은 실패로 읽는다", () =>
    {
        expect(saveResultOf(200, { id: "a" })).toEqual({ kind: "failed" });
        expect(saveResultOf(200, null)).toEqual({ kind: "failed" });
    });

    it("409 에 archived 가 있으면 보관한 에이전트로 읽는다", () =>
    {
        expect(saveResultOf(409, { error: "보관한 에이전트는 고칠 수 없어요.", archived: true })).toEqual({ kind: "archived" });
    });

    it("archived 가 없는 409 는 그사이 바뀐 것으로 읽는다", () =>
    {
        expect(saveResultOf(409, { error: "그사이 다른 곳에서 고쳤어요." })).toEqual({ kind: "conflict" });
        expect(saveResultOf(409, null)).toEqual({ kind: "conflict" });
    });

    it("그 밖의 오류 상태와 창구를 호출하지 못한 것은 실패로 읽는다", () =>
    {
        expect(saveResultOf(400, { error: "정의의 형식이 맞지 않아요." })).toEqual({ kind: "failed" });
        expect(saveResultOf(404, { error: "정의가 없어요." })).toEqual({ kind: "failed" });
        expect(saveResultOf(0, null)).toEqual({ kind: "failed" });
    });
});
