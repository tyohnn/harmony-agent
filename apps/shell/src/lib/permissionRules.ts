import type { AllowRule } from "@os-playground/session";

/**
 * 「항상 허용」의 규칙을 화면에 세우는 글(2026-11-11). 승인 카드는 「항상 허용」을 누르면 무엇이 적히는지 보이고, 계정 메뉴의 「항상 허용한 것」은
 * 적힌 규칙을 줄마다 세운다(`docs/decisions/2026-11-11-차례는-작업-폴더의-설정을-읽지-않고-항상-허용은-장부에-자리와-사람마다-둔다.md`).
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

export const alwaysAllowNote = (rules: ReadonlyArray<AllowRule> | undefined): AlwaysAllowNote | undefined =>
{
    if (rules === undefined || rules.length === 0)
    {
        return undefined;
    }

    return {
        text: rules.length === 1 ? "항상 허용하면 다음부터 이건 묻지 않아요." : `항상 허용하면 다음부터 이 ${rules.length}가지는 묻지 않아요.`,
        items: rules.map(ruleLabel),
    };
};
