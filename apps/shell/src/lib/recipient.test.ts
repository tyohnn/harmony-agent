import { describe, expect, it } from "vitest";

import type { InstanceChoice } from "./agentsApi";
import { recipientOf, withRecipientOptions } from "./recipient";

const instance = (id: string, change: Partial<InstanceChoice> = {}): InstanceChoice => ({ id, name: id, agentId: `a-${id}`, agentName: id, version: 1, status: "active", model: "m-default", ...change });

describe("첫 메시지 화면의 받는 이", () =>
{
    const instances = [instance("d-1"), instance("d-h", { harmony: true }), instance("d-2")];

    it("주소가 가리킨 고용한 에이전트가 있으면 그 고용한 에이전트이고 사람이 선택한 것이다", () =>
    {
        expect(recipientOf("d-2", instances)).toEqual({ instance: instances[2], picked: true });
    });

    it("주소에 받는 이가 없으면 하모니를 저절로 선택한다", () =>
    {
        expect(recipientOf(null, instances)).toEqual({ instance: instances[1], picked: false });
        expect(recipientOf("", instances)).toEqual({ instance: instances[1], picked: false });
    });

    it("주소의 번호가 목록에 없으면 하모니를 저절로 선택한다", () =>
    {
        expect(recipientOf("d-9", instances)).toEqual({ instance: instances[1], picked: false });
    });

    it("하모니가 없으면 첫 고용한 에이전트이고, 고용한 에이전트가 없으면 받는 이가 없다", () =>
    {
        expect(recipientOf(null, [instance("d-1"), instance("d-2")]).instance?.id).toBe("d-1");
        expect(recipientOf(null, [])).toEqual({ instance: undefined, picked: false });
    });
});

describe("선택한 받는 이의 입력칸 값", () =>
{
    it("모델은 늘 따르고, 정의가 정한 노력 · 권한 방식만 얹는다", () =>
    {
        const base = { model: "m-old", effort: "low", mode: "default" } as const;

        expect(withRecipientOptions(base, instance("d-1", { model: "m-new" }))).toEqual({ model: "m-new", effort: "low", mode: "default" });
        expect(withRecipientOptions(base, instance("d-1", { model: "m-new", effort: "high", mode: "plan" }))).toEqual({ model: "m-new", effort: "high", mode: "plan" });
    });
});
