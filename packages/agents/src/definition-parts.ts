import { parseCron, validTimezone } from "./cron";
import type { AgentConfig, TriggerTemplate } from "./definition";

/**
 * 에이전트 정의의 앱 · 규칙 · 에이전트 정의의 트리거(2026-11-18, `docs/decisions/2026-11-17-하모니가-프로젝트를-돌리고-대화의-주체는-사람-한-명이다.md` 3 · 5번).
 *
 * - 앱: 이 에이전트가 쓰는 앱. 세션은 정의에 적힌 앱 가운데 실행 주체(`runnerOf`)가 추가한 것만 싣는다(`appsToLoad`, 2026-11-18).
 * - 규칙: 「이렇게 하라 / 하지 마라」는 행동의 약속이다. 프로젝트와 에이전트가 갖고 시스템 프롬프트의 「## 규칙」에 실린다(`composeRules`).
 *   사실은 규칙이 아니라 메모리에 둔다.
 * - 에이전트 정의의 트리거: 스케줄러 · 웹훅. 에이전트를 프로젝트에 더할 때 프로젝트의 트리거로 복사된다(옮기는 차례 4). 여기서는 본만 든다.
 *
 * ⚠ **세 칸은 없어도 된다.** 칸이 없는 옛 버전은 빈 목록으로 읽는다(`definitionParts`). 다만 앱 칸이 없는 옛 정의는 지금까지처럼 실행 주체가 추가한 앱을
 *    모두 싣는다. 빈 목록으로 읽어 앱을 모두 빼면 고치지 않은 에이전트가 말없이 앱을 잃기 때문이다. 앱 칸을 한 번 적으면 적은 것만 싣는다.
 * ⚠ 바꾸면 다른 칸처럼 새 버전이 선다(`updateOutcome`).
 */
export interface DefinitionParts
{
    readonly apps: ReadonlyArray<string>;
    readonly rules: ReadonlyArray<string>;
    readonly triggers: ReadonlyArray<TriggerTemplate>;
}

type Parts = Pick<AgentConfig, "apps" | "rules" | "triggers">;

/** 에이전트 정의의 세 칸. 없는 칸은 빈 목록이다 */
export const definitionParts = (config: Parts): DefinitionParts => ({ apps: config.apps ?? [], rules: config.rules ?? [], triggers: config.triggers ?? [] });

/** 정의에 적혔지만 세션에 싣지 않은 앱과 그 이유. 실행 주체가 추가하지 않았거나(`not-installed`) 연결하지 않았다(`not-connected`) */
export interface DroppedApp
{
    readonly appId: string;
    readonly reason: "not-installed" | "not-connected";
}

/**
 * 세션이 싣는 앱. 정의에 적힌 앱 가운데 실행 주체가 추가한 것만이고, 추가하지 않은 앱은 이유와 함께 돌려준다. 앱 칸이 없는 옛 정의는 추가한 앱을 모두 싣는다.
 * 연결하지 않은 앱은 토큰을 읽는 커널이 가린다(`app-turn.ts` 의 `unconnected`).
 */
export const appsToLoad = (config: Pick<AgentConfig, "apps">, installed: ReadonlyArray<string>): { readonly ids: ReadonlyArray<string>; readonly dropped: ReadonlyArray<DroppedApp> } =>
{
    if (config.apps === undefined)
    {
        return { ids: installed, dropped: [] };
    }

    const listed = [...new Set(config.apps)];

    return {
        ids: listed.filter((id) => installed.includes(id)),
        dropped: listed.filter((id) => !installed.includes(id)).map((appId) => ({ appId, reason: "not-installed" as const })),
    };
};

/** 화면이 체크해 보일 앱. 적힌 앱이고, 앱 칸이 없는 옛 에이전트 정의는 지금 싣는 설치한 앱 모두다 */
export const chosenApps = (config: Pick<AgentConfig, "apps">, installed: ReadonlyArray<string>): ReadonlyArray<string> => config.apps ?? installed;

/** 앱 하나를 켜거나 끈 에이전트 정의. 앱 칸이 없는 옛 에이전트 정의는 설치한 앱 모두에서 시작해 칸을 적는다 */
export const withAppChosen = <C extends Pick<AgentConfig, "apps">>(config: C, appId: string, on: boolean, installed: ReadonlyArray<string>): C =>
{
    const current = chosenApps(config, installed).filter((id) => id !== appId);

    return { ...config, apps: on ? [...current, appId] : current };
};

/** 규칙의 상한. 시스템 프롬프트에 늘 실리므로 짧게 둔다 */
export const RULE_LINE_LIMITS = { count: 30, length: 300 } as const;

/** 글을 규칙 줄로. 한 줄에 하나이고, 앞의 `-` · `*` 와 앞뒤 빈칸을 걷으며, 빈 줄과 겹친 줄은 버린다 */
export const ruleLines = (text: string): ReadonlyArray<string> =>
    [...new Set(text.split("\n").map((line) => line.trim().replace(/^[-*]\s+/, "").trim()).filter((line) => line !== ""))];

export type RulesIssue = "too_many_rules" | "long_rule";

/** 규칙 목록이 상한 안인가 */
export const rulesIssue = (rules: ReadonlyArray<string>): RulesIssue | undefined =>
{
    if (rules.length > RULE_LINE_LIMITS.count)
    {
        return "too_many_rules";
    }

    return rules.some((rule) => [...rule].length > RULE_LINE_LIMITS.length) ? "long_rule" : undefined;
};

export type PartsIssue = RulesIssue | "bad_cron" | "bad_timezone" | "empty_message" | "bad_app_event";

/** 에이전트 정의의 세 칸에서 고칠 곳. 규칙의 상한, 트리거의 cron · 시간대 · 보낼 말 · 앱 이벤트의 앱과 이름을 잰다 */
export const partsIssue = (config: Parts): PartsIssue | undefined =>
{
    const parts = definitionParts(config);
    const rules = rulesIssue(parts.rules);

    if (rules !== undefined)
    {
        return rules;
    }

    for (const trigger of parts.triggers)
    {
        if (trigger.message.trim() === "")
        {
            return "empty_message";
        }

        if (trigger.kind === "schedule" && parseCron(trigger.cron) === undefined)
        {
            return "bad_cron";
        }

        if (trigger.kind === "schedule" && !validTimezone(trigger.timezone))
        {
            return "bad_timezone";
        }

        if (trigger.kind === "app_event" && (trigger.app_id.trim() === "" || trigger.event.trim() === ""))
        {
            return "bad_app_event";
        }
    }

    return undefined;
};

/**
 * 시스템 프롬프트의 「## 규칙」. 프로젝트의 규칙이 먼저, 에이전트의 규칙이 다음이다. 둘 다 없으면 `undefined` 다. 모델이 읽는 글이라 평서체다.
 */
export const composeRules = (project: ReadonlyArray<string>, agent: ReadonlyArray<string>): string | undefined =>
{
    if (project.length === 0 && agent.length === 0)
    {
        return undefined;
    }

    const block = (title: string, rules: ReadonlyArray<string>): ReadonlyArray<string> => (rules.length === 0 ? [] : ["", `### ${title}`, ...rules.map((rule) => `- ${rule}`)]);

    return ["## 규칙", "늘 지키는 약속이다. 사실은 메모리에서 찾는다.", ...block("프로젝트", project), ...block("에이전트", agent)].join("\n");
};
