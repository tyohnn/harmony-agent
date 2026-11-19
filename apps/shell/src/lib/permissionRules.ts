import type { AllowRule } from "@os-playground/session";

import type { MyRule, RulePlace } from "./permissionRulesApi";

/**
 * 「항상 허용」의 규칙을 화면에 세우는 글(2026-11-11). 승인 카드는 「항상 허용」을 누르면 무엇이 적히는지 보이고, 계정 메뉴의 「항상 허용한 것」은
 * 적힌 규칙을 줄마다 세운다(`docs/decisions/2026-11-11-턴은-작업-폴더의-설정을-읽지-않고-항상-허용은-DB에-자리와-사람마다-둔다.md`).
 */

/** 셸 도구의 이름. 규칙 글이 곧 명령이라 도구 이름을 붙이지 않는다 */
const SHELL_TOOL = "Bash";

/**
 * 규칙 하나의 글. 셸 규칙은 명령 그대로, 글이 있는 다른 도구는 「도구 이름 글」, 글이 없으면 도구 이름뿐이다(그 도구의 호출 모두).
 *
 * ⚠ 도구 이름과 규칙 글은 SDK 가 지은 것이라 우리말로 바꾸지 않는다. 사람이 승인 카드의 도구 이름과 견줄 수 있어야 한다.
 */
export const ruleLabel = (rule: AllowRule): string =>
{
    if (rule.ruleContent === undefined)
    {
        return rule.toolName;
    }

    return rule.toolName === SHELL_TOOL ? rule.ruleContent : `${rule.toolName} ${rule.ruleContent}`;
};

/** 승인 카드에 세울 「항상 허용」의 안내. 받을 규칙이 없으면 서지 않는다 */
export interface AlwaysAllowNote
{
    readonly text: string;
    readonly items: ReadonlyArray<string>;
}

/** 「항상 허용한 것」의 묶음 하나. 지금 볼 수 없는 자리들은 이름 없이 한 묶음(`hidden`)으로 맨 끝에 선다 */
export interface RuleGroup
{
    readonly key: string;
    /** 배포된 에이전트의 이름. 배포된 에이전트 없는 세션이면 세션의 이름, 볼 수 없는 자리면 비어 있다 */
    readonly title: string;
    /** 자리의 이름 */
    readonly place: string;
    readonly hidden: boolean;
    readonly rows: ReadonlyArray<RuleRow>;
}

export interface RuleRow
{
    readonly key: string;
    readonly label: string;
    readonly createdAt: string;
    readonly rule: MyRule;
}

/** 볼 수 없는 자리들의 묶음 */
export const HIDDEN_PLACE = "지금은 볼 수 없는 자리";

const titleOf = (place: RulePlace): { readonly title: string; readonly place: string } =>
{
    switch (place.kind)
    {
        case "dm":
            return { title: place.agent, place: "다이렉트 메시지" };
        case "team":
            return { title: place.agent, place: `${place.name} 팀` };
        case "project":
            return { title: place.agent, place: `${place.name} 프로젝트` };
        case "session":
            return { title: place.name, place: "대화" };
        case "hidden":
            return { title: "", place: HIDDEN_PLACE };
    }
};

/**
 * 규칙을 자리마다 묶는다. 묶음은 그 자리에서 처음 허락한 차례로 서고, 볼 수 없는 자리(이름이 오지 않은 자리도)는 한 묶음으로 맨 끝에 선다.
 * 줄은 허락한 턴이다.
 */
export const ruleGroups = (rules: ReadonlyArray<MyRule>, places: Readonly<Record<string, RulePlace>>): ReadonlyArray<RuleGroup> =>
{
    const groups = new Map<string, { readonly title: string; readonly place: string; readonly hidden: boolean; readonly rows: Array<RuleRow> }>();

    for (const rule of rules)
    {
        const place: RulePlace = places[rule.seat] ?? { kind: "hidden" };
        const hidden = place.kind === "hidden";
        const key = hidden ? "hidden" : rule.seat;
        const group = groups.get(key) ?? { ...titleOf(place), hidden, rows: [] };

        group.rows.push({ key: JSON.stringify([rule.seat, rule.toolName, rule.ruleContent ?? ""]), label: ruleLabel(rule), createdAt: rule.createdAt, rule });
        groups.set(key, group);
    }

    const ordered = [...groups.entries()].map(([key, group]) => ({ key, ...group }));

    return [...ordered.filter((group) => !group.hidden), ...ordered.filter((group) => group.hidden)];
};

export const alwaysAllowNote =(rules: ReadonlyArray<AllowRule> | undefined): AlwaysAllowNote | undefined =>
{
    if (rules === undefined || rules.length === 0)
    {
        return undefined;
    }

    return {
        text: rules.length === 1 ? "항상 허용하면 다음부터 아래 일은 묻지 않아요." : `항상 허용하면 다음부터 아래 일 ${rules.length}개는 묻지 않아요.`,
        items: rules.map(ruleLabel),
    };
};

/**
 * 규칙 하나를 거둔 뒤의 목록(거두기를 먼저 그릴 때 `useOptimistic` 의 reducer). 같은 규칙은 자리 · 도구 이름 · 규칙 글이 모두 같은 것이다.
 *
 * ⚠ 서버가 다시 그린 값이 오면 이 값은 버려진다. 거두기가 실패하면 처음 목록으로 돌아온다.
 */
export const withoutRule = (rules: ReadonlyArray<MyRule>, target: Pick<MyRule, "seat" | "toolName" | "ruleContent">): ReadonlyArray<MyRule> =>
    rules.filter((rule) => !(rule.seat === target.seat && rule.toolName === target.toolName && rule.ruleContent === target.ruleContent));
