import { describe, expect, it } from "vitest";

import { environmentSaveOf } from "./environmentsApi";

describe("환경 저장의 답 읽기", () =>
{
    it("400 에 고칠 곳이 담기면 그 위치들을 돌려준다", () =>
    {
        expect(environmentSaveOf(400, { issues: [{ kind: "empty_name", at: "name" }] })).toEqual({ kind: "invalid", issues: [{ kind: "empty_name", at: "name" }] });
    });

    it("고칠 곳 없는 실패는 창구가 적은 이유를, 이유가 없으면 기본 문구를 돌려준다", () =>
    {
        expect(environmentSaveOf(403, { error: "조직 소유자와 이 환경을 만든 사람만 바꿀 수 있어요." })).toEqual({ kind: "failed", error: "조직 소유자와 이 환경을 만든 사람만 바꿀 수 있어요." });
        expect(environmentSaveOf(500, null)).toEqual({ kind: "failed", error: "저장하지 못했어요. 다시 해 주세요." });
    });
});
