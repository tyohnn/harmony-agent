import { describe, expect, it } from "vitest";

import { readPublisher } from "./publisher";

describe("개발자 프로필의 칸", () =>
{
    it("빈 칸은 빼고 다듬어 읽는다", () =>
    {
        expect(readPublisher({ displayName: " 임팩터스 ", website: "", supportEmail: " help@impacters.ai " })).toEqual({ ok: true, value: { displayName: "임팩터스", supportEmail: "help@impacters.ai" } });
    });

    it("표시 이름이 없거나 웹사이트가 https 가 아니거나 메일의 모양이 틀리면 해요체로 거절한다", () =>
    {
        expect(readPublisher({})).toEqual({ ok: false, reason: "표시 이름을 적어 주세요." });
        expect(readPublisher({ displayName: "a", website: "http://a.com" })).toEqual({ ok: false, reason: "웹사이트는 https 로 시작해야 해요." });
        expect(readPublisher({ displayName: "a", supportEmail: "nope" })).toEqual({ ok: false, reason: "지원 메일의 모양을 확인해 주세요." });
    });
});
