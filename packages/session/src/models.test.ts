import { describe, expect, it } from "vitest";

import { EFFORTS, effortOf, modeOf, MODELS, modelById, modelOf, retirementNote } from "./models";

describe("입력칸의 고를 것", () =>
{
    it("맨 위 모델 넷은 실물 메뉴의 차례(Opus 5.5 · Fable 5.1 · Sonnet 5.5 · Haiku 5.5)다", () =>
    {
        expect(MODELS.filter((model) => model.primary).map((model) => model.label)).toEqual(["Opus 5.5", "Fable 5.1", "Sonnet 5.5", "Haiku 5.5"]);
    });

    it("노력은 다섯이고 중간이 추천이며, 모르는 값은 중간으로 읽는다", () =>
    {
        expect(EFFORTS.map((effort) => effort.label)).toEqual(["낮음", "중간", "높음", "엑스트라", "최대"]);
        expect(effortOf("nope").key).toBe("medium");
    });

    it("모르는 모델과 권한 방식은 기본값(Opus 5.5 · 자동)으로 읽는다", () =>
    {
        expect(modelOf("nope").label).toBe("Opus 5.5");
        expect(modeOf(undefined).label).toBe("자동");
    });

    it("SDK 가 알려 준 이름은 바로 가는 이름이든 게이트웨이의 이름이든 같은 모델로 찾는다", () =>
    {
        expect(modelById("claude-sonnet-5-5")?.key).toBe("sonnet-5.5");
        expect(modelById("anthropic/claude-sonnet-5.5")?.key).toBe("sonnet-5.5");
        expect(modelById("gpt")).toBeUndefined();
    });

    it("내려가는 날이 알려진 모델만 「11월 30일에 내려가요」로 알린다", () =>
    {
        expect(retirementNote({ ...modelOf("opus-5.5"), retires: "2026-11-30" })).toBe("11월 30일에 내려가요");
        expect(retirementNote(modelOf("opus-5.5"))).toBeUndefined();
    });
});
