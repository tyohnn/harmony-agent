"use client";

import { useOptimistic, useState, useTransition } from "react";

import { PendingText } from "@os-playground/blocks/pending";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";

import { revokeRuleAction } from "@/app/(app)/_lib/permissionActions";
import type { Sent } from "@/lib/request";
import { ErrorText } from "@/components/screen/ErrorText";
import { monthDay } from "@/lib/format";
import { ruleGroups, withoutRule, type RuleGroup, type RuleRow } from "@/lib/permissionRules";
import type { MyRules } from "@/lib/permissionRulesApi";

/**
 * 「항상 허용한 것」(계정 메뉴, 2026-11-11). 들어온 사람이 승인 카드에서 「항상 허용」한 규칙을 자리마다 보고 하나씩 거둔다.
 *
 * ⚠ 규칙은 사람의 것이지만 조직마다 따로 적힌다. 지금 조직에서 허락한 것만 선다.
 * ⚠ 거두면 그 사람이 그 자리에서 시작하는 다음 턴부터 다시 묻는다. 다시 허락할 수 있어 확인 창을 두지 않는다.
 * ⚠ 지금 볼 수 없는 자리(빠진 비공개 채널 · 보관한 배포된 에이전트)의 규칙은 이름 없이 한 묶음으로 서고 거둘 수 있다.
 * ⚠ **값은 서버가 읽어 넘긴다**(`loadPermissionRules`). 거두기는 Server Action 이고, 먼저 줄을 걷은 뒤(`useOptimistic`) 서버가 다시 그린 값으로 맞춘다. 머리(`ScreenFrame`)는 페이지가 세운다.
 */
function RuleItem({ row, onRevoke }: { readonly row: RuleRow; readonly onRevoke: (row: RuleRow) => void })
{
    return (
        <li className="flex items-center gap-3 px-4 py-3">
            <code className="min-w-0 flex-1 font-mono text-[length:var(--ui-text-sm)] break-all">{row.label}</code>
            <span className="shrink-0 text-[length:var(--ui-text-sm)] text-muted-foreground">{monthDay(row.createdAt)}</span>
            <Button type="button" variant="ghost" aria-label={`${row.label} 허용 철회`} onClick={() => onRevoke(row)}>허용 철회</Button>
        </li>
    );
}

/**
 * 자리 하나의 묶음. 규칙이 오기 전(`loading`)에는 같은 카드에 이름과 줄의 값 자리만 막대로 선다.
 */
function GroupCard(props: { readonly loading: true } | { readonly loading?: false; readonly group: RuleGroup; readonly onRevoke: (row: RuleRow) => void })
{
    if (props.loading === true)
    {
        return (
            <Card className="gap-0 p-0" aria-busy>
                <p className="border-b px-4 py-3 font-medium"><PendingText length={8} /></p>
                <ul aria-hidden className="divide-y">
                    {[12, 9].map((length) => (
                        <li key={length} className="flex items-center gap-3 px-4 py-3">
                            <span className="min-w-0 flex-1"><PendingText length={length} /></span>
                        </li>
                    ))}
                </ul>
            </Card>
        );
    }

    const { group, onRevoke } = props;
    const name = group.hidden ? group.place : `${group.title} · ${group.place}`;

    return (
        <Card className="gap-0 p-0" data-slot="permission-group" {...(group.hidden ? { "data-hidden": "" } : {})}>
            <p className="border-b px-4 py-3 font-medium">{group.hidden ? group.place : <>{group.title} <span className="font-normal text-muted-foreground">· {group.place}</span></>}</p>
            <ul aria-label={name} className="divide-y">
                {group.rows.map((row) => <RuleItem key={row.key} row={row} onRevoke={onRevoke} />)}
            </ul>
        </Card>
    );
}

export function PermissionsScreen({ view }: { readonly view: Sent<MyRules> | null })
{
    const [, startTransition] = useTransition();
    const [mine, revokeOptimistically] = useOptimistic(
        view?.ok === true ? view.value : undefined,
        (current: MyRules | undefined, target: RuleRow["rule"]) => (current === undefined ? current : { ...current, rules: withoutRule(current.rules, target) }),
    );
    const [error, setError] = useState<string | null>(null);

    const revoke = (row: RuleRow): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            revokeOptimistically(row.rule);

            const sent = await revokeRuleAction(row.rule);

            // ⚠ 그사이 다른 창에서 거뒀으면 404 다. 그때도 서버가 다시 그려 줄을 걷는다
            setError(sent.ok || sent.status === 404 ? null : sent.error);
        });
    };

    if (view !== null && !view.ok)
    {
        return <ErrorText size="sm">{view.error}</ErrorText>;
    }

    const groups = mine === undefined ? undefined : ruleGroups(mine.rules, mine.places);

    return (
        <>
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
            {groups === undefined
                ? <GroupCard loading />
                : groups.length === 0
                    ? <Card className="px-4 py-3 text-muted-foreground">아직 항상 허용한 것이 없어요.</Card>
                    : groups.map((group) => <GroupCard key={group.key} group={group} onRevoke={revoke} />)}
        </>
    );
}
