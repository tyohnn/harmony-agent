/**
 * 다른 사람이 만든 프로젝트에서 입력칸이 설 자리(2026-11-18). 프로젝트는 만든 사람 하나만 다루고(말 보내기 · 멘션 · 승인 · 댓글) 다른 조직원은 보기만
 * 하므로, 들어오는 단추(`JoinBar`) 없이 보기만 한다는 것과 누가 다루는지만 알린다. 서버도 같은 규칙으로 막는다(커널의 `project-control.ts`).
 */
export function ViewOnlyNote()
{
    return (
        <div role="note" data-slot="view-only" className="flex flex-col gap-0.5 rounded-lg border border-border px-4 py-3 text-[length:var(--ui-text-sm)]">
            <p className="font-medium">보기만 할 수 있어요</p>
            <p className="text-muted-foreground">프로젝트를 만든 사람만 메시지를 보내고 승인할 수 있어요.</p>
        </div>
    );
}
