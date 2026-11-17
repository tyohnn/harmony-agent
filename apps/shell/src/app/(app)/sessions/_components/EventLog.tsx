"use client";

import { eventDetail, type TimedEvent } from "@os-playground/session";

/**
 * 이벤트 사이드 패널. 세션에서 오간 이벤트를 시각과 함께 차례대로 보이는 개발 도구다. 훅이 언제 호출됐는지, 승인이 어디서 멈췄는지를 여기서 본다.
 *
 * ⚠ 흘러나오는 텍스트 조각(`assistant.delta`)은 너무 많아 접어 둔다. 몇 개였는지만 센다.
 * ⚠ 줄을 펼치면 이벤트를 JSON 그대로 보인다. 무엇이 화면에 옮겨지지 않았는지 대조하는 곳이다.
 */
const seconds = (at: number): string => `${(at / 1000).toFixed(2)}s`;

export function EventLog({ events }: { readonly events: ReadonlyArray<TimedEvent> })
{
    const shown = events.map((timed, index) => ({ timed, index })).filter(({ timed }) => timed.event.kind !== "assistant.delta");
    const deltas = events.length - shown.length;
    const hooks = events.filter((timed) => timed.event.kind === "hook").length;

    return (
        <section aria-label="이벤트" className="flex flex-col gap-2 py-4 text-[length:var(--ui-text-xs)]">
            <p className="text-muted-foreground">
                이벤트 {events.length}개 · 훅 {hooks}번 · 텍스트 조각 {deltas}개
            </p>
            <ol className="flex flex-col">
                {shown.map(({ timed, index }) => (
                    <li key={index} data-kind={timed.event.kind}>
                        <details>
                            <summary className="flex cursor-pointer items-baseline gap-2 py-0.5">
                                <span className="w-14 shrink-0 text-right text-muted-foreground tabular-nums">{seconds(timed.at)}</span>
                                <span className={timed.event.kind === "hook" ? "shrink-0 text-warning" : "shrink-0"}>{timed.event.kind}</span>
                                <span className="min-w-0 truncate text-muted-foreground">{eventDetail(timed.event)}</span>
                            </summary>
                            <pre className="ml-16 overflow-x-auto rounded bg-muted p-2 whitespace-pre-wrap">{JSON.stringify(timed.event, null, 2)}</pre>
                        </details>
                    </li>
                ))}
            </ol>
        </section>
    );
}
