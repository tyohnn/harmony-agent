import type { ProjectTriggers } from "@/lib/triggersApi";

import { TriggerItem } from "./TriggerItem";

/**
 * 프로젝트 화면 「컨텍스트」 탭의 「트리거」(2026-11-18, 「설정」 탭에서 옮긴 것은 2026-12-09). 스케줄러 · 웹훅 · 앱 이벤트는 고용한 에이전트가 아니라 프로젝트가 갖고, 줄마다 어느 에이전트를 무슨 말로 실행할지가 붙는다.
 * 줄은 에이전트를 프로젝트에 더할 때 에이전트 정의의 트리거에서 복사되고, 빼면 함께 빠진다. 트리거로 실행한 세션은 「세션」 탭에 선다.
 *
 * ⚠ 목록은 서버가 「컨텍스트」 탭을 열 때 읽어 넘긴다(`?tab=context`). 고칠 수 없는 사람에게는 켜기 · 고치기 · 비밀 없이 목록만 선다.
 */
export function TriggersField({ triggers }: { readonly triggers: ProjectTriggers | undefined })
{
    if (triggers === undefined)
    {
        return null;
    }

    return (
        <section aria-label="트리거" className="flex flex-col gap-1">
            <h3 className="text-[length:var(--ui-text-sm)] font-medium">트리거</h3>
            {triggers.triggers.length === 0
                ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">아직 트리거가 없어요. 트리거가 있는 에이전트를 더하면 여기에 생겨요.</p>
                : <ul className="flex flex-col">{triggers.triggers.map((trigger) => <TriggerItem key={`${trigger.id}:${trigger.updatedAt}`} initial={trigger} editable={triggers.editable} />)}</ul>}
        </section>
    );
}
