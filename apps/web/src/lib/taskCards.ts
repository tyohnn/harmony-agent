import type { RootTaskCard } from "@os-playground/agents";
import { initialView, reduce, type TimedEvent } from "@os-playground/session";

/**
 * 채널 본문의 뿌리 작업 카드(2026-11-23, 보드 4단계). 프로젝트 화면의 채널 본문은 가운데 코디네이터의 대화라, 뿌리 작업마다 한 줄 카드를 그 대화 속
 * 그 작업이 마지막으로 바뀐 때의 자리에 끼운다. 카드는 뿌리마다 하나이고 상태가 바뀌면 그 때로 옮겨 선다(결정 노트 「계획에서 벗어난 것」).
 *
 * ⚠ 세션 이벤트의 시각(`at`)은 그 세션이 열린 때부터 잰 밀리초다. 열린 때(`startedAt`, 채널 본문의 `channelSession`)를 더해 카드의 때와 견준다.
 */
export interface TurnMark
{
    /** 이벤트의 시각(열린 때부터 밀리초) */
    readonly at: number;
    /** 그 이벤트를 접은 뒤 대화에 선 턴의 수 */
    readonly turns: number;
}

/** 이벤트마다 그때까지 선 턴의 수. 화면이 그리는 `fold` 와 같은 `reduce` 로 접는다 */
export const turnMarks = (events: ReadonlyArray<TimedEvent>): ReadonlyArray<TurnMark> =>
{
    let view = initialView;

    return events.map((timed) =>
    {
        view = reduce(view, timed.event);

        return { at: timed.at, turns: view.turns.length };
    });
};

/**
 * 카드마다 끼울 자리. 키 `k` 는 「턴 `k` 개 뒤」(0 이면 맨 앞, `turns` 면 맨 끝)이고 값은 바뀐 때의 차례다.
 * 채널 세션이 아직 없으면(`startedAt` 이 없다) 모두 맨 앞이다.
 */
export const cardSlots = (cards: ReadonlyArray<RootTaskCard>, marks: ReadonlyArray<TurnMark>, startedAt: string | undefined, turns: number): ReadonlyMap<number, ReadonlyArray<RootTaskCard>> =>
{
    const opened = startedAt === undefined ? Number.NaN : Date.parse(startedAt);
    const slotOf = (card: RootTaskCard): number =>
    {
        const offset = Date.parse(card.at) - opened;
        const before = marks.filter((mark) => mark.at <= offset).at(-1);

        return Number.isNaN(offset) || before === undefined ? 0 : Math.min(before.turns, turns);
    };
    const slots = new Map<number, Array<RootTaskCard>>();

    for (const card of [...cards].sort((left, right) => left.at.localeCompare(right.at) || left.taskId.localeCompare(right.taskId)))
    {
        const slot = slotOf(card);

        slots.set(slot, [...(slots.get(slot) ?? []), card]);
    }

    return slots;
};
