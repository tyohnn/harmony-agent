import { describe, expect, it } from "vitest";

import { eventChoice, type AppEventList } from "./appEvents";
import type { Sent } from "./request";

const listed = (events: AppEventList["events"], canWake = true): Sent<AppEventList> => ({ ok: true, value: { events, canWake } });

describe("앱 이벤트 트리거의 이벤트 이름 칸", () =>
{
    it("목록을 읽는 동안은 기다리고, 읽으면 이름과 설명을 함께 단 선택 칸이다", () =>
    {
        expect(eventChoice(undefined, "")).toEqual({ kind: "loading" });
        expect(eventChoice(listed([{ name: "card.added", description: "할 일 카드가 새로 생겼어요." }, { name: "card.completed" }]), "card.added")).toEqual({
            kind: "pick",
            options: [{ name: "card.added", label: "card.added · 할 일 카드가 새로 생겼어요." }, { name: "card.completed", label: "card.completed" }],
        });
    });

    it("이미 고른 이름이 목록에 없으면 지우지 않고 맨 앞에 앱이 보내지 않는 이벤트로 남긴다", () =>
    {
        expect(eventChoice(listed([{ name: "card.added" }]), "card.moved")).toEqual({
            kind: "pick",
            options: [{ name: "card.moved", label: "card.moved · 앱이 보내지 않는 이벤트예요" }, { name: "card.added", label: "card.added" }],
        });
    });

    it("목록을 못 읽었으면 창구가 준 이유와 함께, 비었으면 비었다고 하고 이름을 직접 적는다", () =>
    {
        expect(eventChoice({ ok: false, status: 502, error: "앱에 연결하지 못했어요." }, "card.added")).toEqual({ kind: "type", note: "앱에 연결하지 못했어요. 이벤트 이름을 직접 적어 주세요." });
        expect(eventChoice(listed([]), "")).toEqual({ kind: "type", note: "이 앱이 보내는 이벤트가 없어요. 이벤트 이름을 직접 적어 주세요." });
    });

    it("에이전트 실행 권한이 없는 앱이면 목록은 그대로 고르고, 권한을 받아야 에이전트를 실행할 수 있다고 한 줄 알린다", () =>
    {
        const notice = "에이전트 실행 권한을 받아야 이 앱의 이벤트로 에이전트를 실행할 수 있어요.";

        expect(eventChoice(listed([{ name: "card.added" }], false), "card.added")).toEqual({ kind: "pick", options: [{ name: "card.added", label: "card.added" }], notice });
        expect(eventChoice(listed([], false), "")).toEqual({ kind: "type", note: `이 앱이 보내는 이벤트가 없어요. 이벤트 이름을 직접 적어 주세요. ${notice}` });
    });
});
