import { audienceOf, canEditPurpose, canSeeChannel, composeRules, definitionParts, rulesIssue, type AgentConfig, type RulesIssue, type SessionSeat } from "@os-playground/agents";

import { rosterOf } from "./access";
import type { KernelConfig } from "./config";

/**
 * 규칙(2026-11-18, `docs/decisions/2026-11-17-하모니가-프로젝트를-돌리고-대화의-주체는-사람-한-명이다.md` 5번). 「이렇게 하라 / 하지 마라」는 행동의 약속을
 * 프로젝트와 에이전트(에이전트 정의의 `rules`)가 갖고, 둘 다 시스템 프롬프트의 「## 규칙」에 실린다(도메인의 `composeRules`). 사실은 메모리에 둔다.
 *
 * ⚠ **규칙은 턴마다 읽어 시스템 프롬프트의 에이전트 정의 지침 뒤 · 메모리 앞에 싣는다**(`rulesPrompt`). 메모리처럼 세션을 열 때 고정하지 않았다. 규칙은 사람이 드물게
 *    고치는 짧은 글이라 고친 뒤 한 턴만 캐시를 처음부터 다시 쓰고, 고친 약속이 다음 턴부터 곧바로 걸리는 편이 낫기 때문이다. 에이전트의 규칙은 세션이
 *    고정한 에이전트 정의의 버전에서 읽는다.
 * ⚠ 프로젝트의 규칙을 보고 고치는 사람은 프로젝트의 목적과 같다(도메인의 `canSeeChannel` · `canEditPurpose`).
 */
export type RulesChange =
    | { readonly kind: "saved"; readonly rules: ReadonlyArray<string> }
    | { readonly kind: "missing" }
    | { readonly kind: "not-member" }
    | { readonly kind: "invalid"; readonly issue: RulesIssue };

/** 화면이 볼 프로젝트의 규칙과 호출한 사람이 고칠 수 있는지. 없거나 볼 수 없는 프로젝트면 `undefined` 다(부재) */
export const projectRules = async (projectId: string, config: KernelConfig): Promise<{ readonly rules: ReadonlyArray<string>; readonly editable: boolean } | undefined> =>
{
    const scope = { kind: "project", projectId } as const;
    const roster = await rosterOf(config);
    const project = canSeeChannel(config.principal, scope, roster) ? await config.store.getProject(config.tenantId, projectId) : undefined;

    return project === undefined ? undefined : { rules: project.rules ?? [], editable: canEditPurpose(config.principal, scope, roster) };
};

/** 프로젝트의 규칙을 통째로 바꾼다. 빈 목록이면 비운다. 볼 수 없으면 `missing`, 고칠 수 없는 사람은 `not-member`, 상한을 넘으면 `invalid` 다 */
export const setProjectRules = async (projectId: string, rules: ReadonlyArray<string>, config: KernelConfig): Promise<RulesChange> =>
{
    const scope = { kind: "project", projectId } as const;
    const roster = await rosterOf(config);

    if (!canSeeChannel(config.principal, scope, roster))
    {
        return { kind: "missing" };
    }

    if (!canEditPurpose(config.principal, scope, roster))
    {
        return { kind: "not-member" };
    }

    const trimmed = rules.map((rule) => rule.trim()).filter((rule) => rule !== "");
    const issue = rulesIssue(trimmed);

    if (issue !== undefined)
    {
        return { kind: "invalid", issue };
    }

    const saved = await config.store.updateProject(config.tenantId, projectId, { rules: trimmed });

    return saved === undefined ? { kind: "missing" } : { kind: "saved", rules: saved.rules ?? [] };
};

/** 그 세션의 시스템 프롬프트에 실을 「## 규칙」. 프로젝트 채널의 세션이면 그 프로젝트의 규칙과, 에이전트 정의의 규칙이다. 둘 다 없으면 `undefined` 다 */
export const rulesPrompt = async (seat: SessionSeat, definition: Pick<AgentConfig, "rules"> | undefined, config: KernelConfig): Promise<string | undefined> =>
{
    const audience = audienceOf(seat);
    const project = audience.kind === "channel" && audience.channel.kind === "project" ? await config.store.getProject(config.tenantId, audience.channel.projectId) : undefined;

    return composeRules(project?.rules ?? [], definitionParts(definition ?? {}).rules);
};

/** 시스템 프롬프트에 에이전트 정의의 지침 뒤로 붙일 글. 규칙이 먼저, 메모리가 다음이다. 둘 다 없으면 `undefined` 다 */
export const withRules = (rules: string | undefined, memory: string | undefined): string | undefined =>
{
    const joined = [rules, memory].filter((part): part is string => part !== undefined && part.trim() !== "").join("\n\n");

    return joined === "" ? undefined : joined;
};
