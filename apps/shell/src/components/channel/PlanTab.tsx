"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Button } from "@os-playground/ui/components/button";
import { Input } from "@os-playground/ui/components/input";
import { Check, Circle, CircleDashed, Trash } from "@os-playground/ui/icons";

import { addPlanItem, channelPlan, removePlanItem, updatePlanItem, type ChannelKind, type ChannelPlan, type PlanItem } from "@/lib/channelApi";
import { ErrorText } from "@/components/screen/ErrorText";

/**
 * 채널의 「계획」 탭(2026-11-06, 사람의 결정). 그 채널의 작업 목록이고 장부의 `plan_item` 이 정본이다. 코디네이터가 `plan.update` 로 더하고 고치며,
 * 스레드와 짝지은 작업은 그 스레드가 끝나면 끝남이 된다. 세션의 「계획」 곁칸(`PlanPanel`)과 같은 모양으로 그린다.
 *
 * ⚠ 그 채널에 쓸 수 있는 사람(`editable`)만 동그라미를 눌러 상태를 바꾸고(할 일 → 하는 중 → 끝남 → 할 일), 지우고, 더한다.
 * ⚠ 에이전트가 고치므로 5초마다 다시 읽는다.
 */
const POLL_MS = 5000;

const NEXT: Readonly<Record<PlanItem["status"], PlanItem["status"]>> = { pending: "in_progress", in_progress: "completed", completed: "pending" };

const LABEL: Readonly<Record<PlanItem["status"], string>> = { pending: "할 일", in_progress: "하는 중", completed: "끝남" };

function StatusMark({ status }: { readonly status: PlanItem["status"] })
{
    switch (status)
    {
        case "completed":
            return <Check className="size-4 shrink-0 text-muted-foreground" aria-hidden />;
        case "in_progress":
            return <CircleDashed className="size-4 shrink-0 text-foreground" aria-hidden />;
        case "pending":
            return <Circle className="size-4 shrink-0 text-muted-foreground" aria-hidden />;
    }
}

export function PlanTab({ kind, id, names }: { readonly kind: ChannelKind; readonly id: string; readonly names: ReadonlyMap<string, string> })
{
    const [plan, setPlan] = useState<ChannelPlan | undefined>(undefined);
    const [draft, setDraft] = useState("");
    const [error, setError] = useState<string | null>(null);

    const load = useCallback((): void =>
    {
        void channelPlan(kind, id).then((sent) => setPlan(sent.ok ? sent.value : { items: [], editable: false }));
    }, [kind, id]);

    useEffect(() =>
    {
        load();

        const timer = setInterval(load, POLL_MS);

        return () => clearInterval(timer);
    }, [load]);

    const settle = (sent: Awaited<ReturnType<typeof channelPlan>>): boolean =>
    {
        setError(sent.ok ? null : sent.error);

        if (sent.ok)
        {
            setPlan(sent.value);
        }

        return sent.ok;
    };

    const add = async (event: FormEvent): Promise<void> =>
    {
        event.preventDefault();

        if (draft.trim() !== "" && settle(await addPlanItem(kind, id, draft)))
        {
            setDraft("");
        }
    };

    if (plan === undefined)
    {
        return null;
    }

    return (
        <div className="mx-auto flex min-h-0 w-full max-w-xl flex-1 flex-col gap-3 overflow-y-auto px-6 py-6 text-[length:var(--ui-text-md)]">
            <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">작업</span>
            {plan.items.length === 0
                ? <EmptyState title="아직 계획이 없어요" description="코디네이터가 일을 나누면 여기에 작업이 서요." />
                : (
                    <ul className="flex flex-col gap-2">
                        {plan.items.map((item) => (
                            <li key={item.id} data-status={item.status} className="group flex items-start gap-2.5">
                                {plan.editable
                                    ? (
                                        <button type="button" className="mt-px rounded-sm" aria-label={`${item.title}, ${LABEL[item.status]}. 상태 바꾸기`} onClick={() => void updatePlanItem(kind, id, { id: item.id, status: NEXT[item.status] }).then(settle)}>
                                            <StatusMark status={item.status} />
                                        </button>
                                    )
                                    : <span className="mt-px" role="img" aria-label={LABEL[item.status]}><StatusMark status={item.status} /></span>}
                                <div className="flex min-w-0 flex-1 flex-col">
                                    <span className={item.status === "completed" ? "text-muted-foreground line-through" : item.status === "in_progress" ? "" : "text-muted-foreground"}>
                                        {item.status === "in_progress" && item.activeForm !== undefined ? item.activeForm : item.title}
                                    </span>
                                    {item.ownerId === undefined ? null : <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{names.get(item.ownerId) ?? "맡은 에이전트"}</span>}
                                </div>
                                {plan.editable
                                    ? (
                                        <Button size="icon-sm" variant="ghost" className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" aria-label={`${item.title} 지우기`} onClick={() => void removePlanItem(kind, id, item.id).then(settle)}>
                                            <Trash aria-hidden />
                                        </Button>
                                    )
                                    : null}
                            </li>
                        ))}
                    </ul>
                )}
            {plan.editable
                ? (
                    <form onSubmit={(event) => void add(event)} className="flex gap-2">
                        <Input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="작업 추가" aria-label="새 작업" maxLength={200} />
                        <Button type="submit" variant="outline" disabled={draft.trim() === ""}>추가</Button>
                    </form>
                )
                : null}
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
        </div>
    );
}
