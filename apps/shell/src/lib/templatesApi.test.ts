import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { checkedOf, Saved } from "./templatesApi";

describe("템플릿 창구의 답 읽기", () =>
{
    it("성공이면 몸을 읽어 값으로 돌려준다", () =>
    {
        expect(checkedOf(Saved, 200, { id: "t1", version: 2 })).toEqual({ ok: true, value: { id: "t1", version: 2 } });
        expect(checkedOf(Saved, 201, { id: "t2", version: 1 })).toEqual({ ok: true, value: { id: "t2", version: 1 } });
    });

    it("읽을 수 없는 몸의 성공은 다시 해 달라는 실패로 읽는다", () =>
    {
        expect(checkedOf(Saved, 200, { id: "t1" })).toEqual({ ok: false, status: 200, error: "답을 읽지 못했어요. 다시 해 주세요.", issues: [] });
        expect(checkedOf(Saved, 200, null)).toMatchObject({ ok: false, issues: [] });
    });

    it("422 의 고칠 곳은 아는 종류만 남기고 모르는 종류는 버린다", () =>
    {
        const body = { error: "템플릿을 고쳐 주세요.", issues: [{ kind: "missing_value", at: "variables.company" }, { kind: "처음 보는 종류", at: "members.x" }] };

        expect(checkedOf(Saved, 422, body)).toEqual({ ok: false, status: 422, error: "템플릿을 고쳐 주세요.", issues: [{ kind: "missing_value", at: "variables.company" }] });
    });

    it("409 는 상태 번호와 창구의 이유를 그대로 담는다", () =>
    {
        expect(checkedOf(Saved, 409, { error: "그사이 다른 곳에서 고쳤어요." })).toEqual({ ok: false, status: 409, error: "그사이 다른 곳에서 고쳤어요.", issues: [] });
    });

    it("이유가 없는 실패는 기본 문구를 담고 고칠 곳은 비운다", () =>
    {
        expect(checkedOf(Schema.Unknown, 500, null)).toEqual({ ok: false, status: 500, error: "다시 해 주세요.", issues: [] });
    });
});
