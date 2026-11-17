"use client";

import { useMemo } from "react";

import { fold, subagentEvents, type BackgroundRow, type Call, type TimedEvent, type Turn } from "@os-playground/session";
import { Button } from "@os-playground/ui/components/button";
import { ChevronLeft } from "@os-playground/ui/icons";

import { Markdown } from "@/components/Markdown";
import { CallsGroup } from "@/components/transcript/CallsGroup";
import { RunningDots } from "@/components/transcript/turns";

/**
 * 백그라운드 작업 사이드 패널에서 하위 에이전트 줄을 누르면 한 겹 들어가는 페이지. 실물 앱을 따른다(화면 사진, 2026-11-05).
 * 헤더에는 「‹ 에이전트 이름」(뒤로) · 크게 보기 · 닫기가 서고, 몸에는 그 에이전트의 대화가 선다.
 *
 * ⚠ **읽기만 한다.** 입력칸도 승인 카드도 없다. 하위 에이전트의 이벤트만 선택해(`subagentEvents`) 세션의 대화와 같은 `fold` 로 접고,
 *    접힌 도구 호출 그룹(종류별 요약과 줄 수) · 중간에 적은 텍스트 · 실행되는 도구의 설명(▸)을 차례대로 세운다.
 * ⚠ **하위 에이전트가 넘긴 보고(`SubagentHandback`)는 도구 호출이 아니라 그 에이전트의 마지막 메시지로 그린다.** 보고의 텍스트는 그 호출의
 *    넣은 값(`message`)에 있다. 텍스트를 따로 쓰지 않는 하위 에이전트(2026-11-05 녹화 `20261105-015309.jsonl` 의 Haiku)는 이 보고가 유일한 말이다.
 * ⚠ 하위 에이전트의 이벤트는 그 에이전트를 호출한 도구 호출의 번호로 선택한다. 백그라운드로 실행한 에이전트 줄은 그 번호를 `toolUseId` 로 들고,
 *    앞에서 호출한 에이전트 줄은 `id` 가 곧 그 번호다.
 * ⚠ 실행되는 동안 맨 아래에 점 셋이 깜박인다. 실행되고 있는지는 사이드 패널의 줄(`BackgroundRow`)이 말한다. 하위 에이전트의 이벤트에는 턴의
 *    시작과 끝이 없어 `fold` 의 처지로는 알 수 없다.
 * ⚠ 어느 에이전트의 페이지를 열었는지는 세션 화면이 사이드 패널마다 들고 있다. 다른 세션을 열면 목록으로 돌아간다.
 */
export function SubagentTitle({ label, onBack }: { readonly label: string; readonly onBack: () => void })
{
    return (
        <span className="flex min-w-0 items-center gap-1">
            <Button variant="ghost" size="icon-sm" aria-label="목록으로 돌아가기" className="-ml-2 shrink-0" onClick={onBack}>
                <ChevronLeft aria-hidden />
            </Button>
            <span className="truncate">{label}</span>
        </span>
    );
}

/** 하위 에이전트가 호출한 사람에게 보고를 넘기는 도구다 */
const HANDBACK = "SubagentHandback";

type Line =
    | { readonly kind: "text"; readonly id: string; readonly text: string }
    | { readonly kind: "calls"; readonly id: string; readonly calls: ReadonlyArray<Call> };

/** 접힌 대화의 줄을 페이지의 줄로 옮긴다. 도구 그룹에서 보고를 떼어 그 그룹 뒤에 텍스트로 세운다 */
const linesOf = (turns: ReadonlyArray<Turn>): ReadonlyArray<Line> => turns.flatMap((turn): Array<Line> =>
{
    if (turn.kind === "replied")
    {
        return [{ kind: "text", id: turn.id, text: turn.text }];
    }

    if (turn.kind !== "calls")
    {
        return [];
    }

    const calls = turn.calls.filter((call) => call.name !== HANDBACK);
    const reports = turn.calls.flatMap((call): Array<Line> =>
    {
        const message = call.input["message"];

        return call.name === HANDBACK && typeof message === "string" && message !== "" ? [{ kind: "text", id: call.id, text: message }] : [];
    });

    return [...(calls.length === 0 ? [] : [{ kind: "calls" as const, id: turn.id, calls }]), ...reports];
});

export function SubagentPage({ events, row }: { readonly events: ReadonlyArray<TimedEvent>; readonly row: BackgroundRow })
{
    const toolUseId = row.toolUseId ?? row.id;
    const lines = useMemo(() => linesOf(fold(subagentEvents(events.map((timed) => timed.event), toolUseId)).turns), [events, toolUseId]);
    const running = row.status === "running";

    return (
        <div data-slot="subagent" className="flex flex-col gap-4 px-4 py-4 text-[length:var(--ui-text-sm)]">
            {lines.map((line) => (
                <div key={line.id}>
                    {line.kind === "text" ? <Markdown text={line.text} /> : <CallsGroup calls={line.calls} />}
                </div>
            ))}
            {lines.length === 0 && !running ? <p className="text-muted-foreground">보여 줄 대화가 없어요.</p> : null}
            {running ? <div data-slot="subagent-running" className="py-1"><RunningDots /></div> : null}
        </div>
    );
}
