import { describe, expect, it } from "vitest";

import type { RootTaskCard } from "@os-playground/agents";
import type { TimedEvent } from "@os-playground/session";

import { cardSlots, turnMarks } from "./taskCards";

const START = "2026-11-23T01:00:00.000Z";

/** 열린 때에서 `seconds` 초 뒤 */
const after = (seconds: number): string => new Date(Date.parse(START) + seconds * 1000).toISOString();

const card = (taskId: string, at: string): RootTaskCard => ({ taskId, title: taskId, status: "in_progress", at });

const said = (at: number, text: string): TimedEvent => ({ at, event: { kind: "user.said", text } });

const replied = (at: number, text: string): TimedEvent => ({ at, event: { kind: "assistant.text", text, index: 0, messageId: `m-${at}` } });

describe("채널 본문의 뿌리 작업 카드", () =>
{
    // 0초: 사람의 말(턴 1개), 10초: 답(턴 2개), 20초: 사람의 말(턴 3개)
    const events = [said(0, "목표를 짜 줘"), replied(10_000, "짰어요"), said(20_000, "시작해 줘")];

    it("대화의 이벤트마다 그때까지 선 턴의 수를 잰다 — 카드를 끼울 자리의 재료", () =>
    {
        expect(turnMarks(events)).toEqual([{ at: 0, turns: 1 }, { at: 10_000, turns: 2 }, { at: 20_000, turns: 3 }]);
    });

    it("카드는 그 뿌리 작업이 마지막으로 바뀐 때까지 선 턴 뒤에 선다 — 상태가 바뀐 때의 대화 자리에 한 줄로", () =>
    {
        const slots = cardSlots([card("goal", after(15)), card("ads", after(5))], turnMarks(events), START, 3);

        expect(slots.get(1)?.map((each) => each.taskId)).toEqual(["ads"]);
        expect(slots.get(2)?.map((each) => each.taskId)).toEqual(["goal"]);
    });

    it("대화가 시작되기 전에 바뀐 카드는 맨 앞에, 마지막 이벤트 뒤에 바뀐 카드는 맨 끝에 서고, 같은 자리는 바뀐 때의 차례다", () =>
    {
        const slots = cardSlots([card("late-b", after(40)), card("early", "2026-11-23T00:00:00.000Z"), card("late-a", after(30))], turnMarks(events), START, 3);

        expect(slots.get(0)?.map((each) => each.taskId)).toEqual(["early"]);
        expect(slots.get(3)?.map((each) => each.taskId)).toEqual(["late-a", "late-b"]);
    });

    it("코디네이터의 채널 세션이 아직 없으면 카드는 모두 맨 앞(소개 아래)에 선다", () =>
    {
        const slots = cardSlots([card("goal", after(5))], [], undefined, 0);

        expect([...slots]).toEqual([[0, [card("goal", after(5))]]]);
    });

    it("턴이 줄어 자리가 대화의 끝을 넘으면 맨 끝에 선다 — 카드가 사라지지 않게", () =>
    {
        expect([...cardSlots([card("goal", after(25))], turnMarks(events), START, 2).keys()]).toEqual([2]);
    });
});
