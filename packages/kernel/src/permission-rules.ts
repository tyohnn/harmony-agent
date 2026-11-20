import { allowRulesOf, RULE_LIMITS, ruleText, type PermissionRule } from "@os-playground/agents";

import type { KernelConfig } from "./config";
import { errorText } from "./failure";
import { mustAsk } from "./instances";
import { OS_SERVER } from "./system-tools/registry";

/**
 * 「항상 허용」의 규칙을 DB 에 두고 턴에 싣는 서버 쪽 일(2026-11-11,
 * `docs/decisions/2026-11-11-턴은-작업-폴더의-설정을-읽지-않고-항상-허용은-DB에-자리와-사람마다-둔다.md`).
 *
 * 1. 서버가 승인을 물을 때 `offer` 가 그 질문에 실려 온 SDK 의 제안에서 받을 규칙을 선택해 질문(`permission.asked` 의 `rules`)에 싣는다.
 *    사람이 「항상 허용」으로 답하면 `remember` 가 **그 질문에 실은 규칙만** DB 에 적는다. 줄은 (조직, 자리, 허락한 사람)마다 따로다.
 *    SDK 에는 그 턴 안에서만 쓰이게 돌려준다(`runner/execute.ts` 의 `inTurnOnly`).
 * 2. 다음 턴을 열 때 그 자리에서 그 턴을 시작한 사람이 허락해 둔 규칙을 읽어 명세의 설정(`settings.permissions.allow`)에 싣는다.
 *
 * ⚠ **내가 허락한 규칙은 내가 시작한 턴에만 실린다.** 채널 세션과 그 채널의 스레드는 같은 자리(작업 폴더)를 쓰지만, 다른 사람이 시작한 턴에는
 *    싣지 않는다. 승인은 그 턴을 시작한 사람만 하기 때문이다(`registry.ts` 의 `answer`). 시스템이 실행한 턴(시작한 사람 없음)에는 싣지 않고,
 *    그 턴에서 「항상 허용」으로 답해도 적을 사람이 없어 그 턴 안에서만 쓰인다.
 * ⚠ **제안은 실행기가 보낸 값이라 믿지 않는다.** 모양과 길이는 도메인의 `allowRulesOf` 가 다시 확인하고, 물은 도구의 허용 규칙만 받으며 글 없는
 *    Bash 는 받지 않는다. 사람이 승인 카드에서 본 규칙만 적으므로 답 뒤에 실행기가 무엇을 보내도 적히는 것은 바뀌지 않는다.
 * ⚠ **조직 · 고용한 에이전트가 「늘 묻기」나 「끄기」로 정한 도구의 규칙은 받지도 싣지도 않는다**(`asks`, `app-turn.ts` 의 `alwaysAsk` 와 고용한 에이전트의
 *    `alwaysAsk` · `disallowedTools`). DB 에 남아 있어도 턴의 명세에 싣지 않는다. 권한은 조직 → 고용한 에이전트 → 세션의 세 겹이고 아래 겹은 위 겹을 넘지 못한다
 *    (`docs/decisions/2026-11-18-에이전트-정의는-앱-하나로-도구-권한은-배포된-에이전트와-세션에서.md`). SDK 는 훅의 「묻기」와 막기가 설정의 허용을 이기지만 그 동작에 기대지 않는다.
 * ⚠ **시스템 도구(`os` 서버)를 가리키는 규칙은 적지도 싣지도 않는다.** 그 도구의 쓰기는 사람이 허락할 때까지 창구가 붙들고(`real-answers.ts` 의
 *    `holdsUntilAnswered`), 규칙이 생기면 SDK 가 묻지 않고 호출한다.
 *    다른 도구의 질문에 실려 와도 받지 않는다.
 * ⚠ DB 를 읽지 못하거나 적지 못해도 턴은 실행된다. 규칙 없이 실행되면 다시 물을 뿐이다.
 */
export interface TurnRules
{
    /** 이 턴의 설정에 실을 규칙 글 */
    readonly allow: ReadonlyArray<string>;
    /** 물은 도구와 그 질문에 실려 온 제안(실행기가 보낸 그대로)에서 「항상 허용」으로 받을 규칙을 선택한다. 없으면 「항상 허용」을 두지 않는다 */
    readonly offer: (toolName: string, suggestions: unknown) => ReadonlyArray<PermissionRule>;
    /** 「항상 허용」으로 답한 질문에 실은 규칙(`offer` 가 선택한 것)을 DB 에 적는다. 적기가 끝난 뒤에 승인의 답을 보낸다 */
    readonly remember: (rules: ReadonlyArray<PermissionRule>) => Promise<void>;
}

/** 커널이 쓰는 MCP 서버(`os`)의 도구나 그 서버 전체를 가리키는 규칙인가 */
const reserved = (rule: PermissionRule): boolean => rule.toolName === `mcp__${OS_SERVER}` || rule.toolName.startsWith(`mcp__${OS_SERVER}__`);

/**
 * 턴 하나의 규칙. `seat` 는 실행기의 자리(`runner/host.ts` 의 `seatKey`), `starter` 는 그 턴을 시작한 사람이다. 시작한 사람이 없으면 `undefined` 다.
 * `asks` 는 이 턴에서 조직과 고용한 에이전트가 「늘 묻기」 · 「끄기」로 정한 도구다(`mustAsk` 의 모양).
 */
export const turnRules = async (seat: string, starter: string | undefined, asks: ReadonlyArray<string>, config: Pick<KernelConfig, "store" | "tenantId">): Promise<TurnRules | undefined> =>
{
    if (starter === undefined)
    {
        return undefined;
    }

    const held = await config.store.listPermissionRules(config.tenantId, seat, starter).catch((error: unknown) =>
    {
        console.error(`[kernel] 「항상 허용」의 규칙을 읽지 못했어요(${seat})`, errorText(error));

        return [];
    });

    const usable = (rule: PermissionRule): boolean => !reserved(rule) && !mustAsk(asks, rule.toolName);

    return {
        // ⚠ 상한을 넘으면 나중에 허락한 것부터 싣는다. DB 는 적은 차례로 돌려준다
        allow: held.filter(usable).slice(-RULE_LIMITS.perTurn).map(ruleText),
        offer: (toolName, suggestions) => allowRulesOf(toolName, suggestions).filter(usable),
        remember: async (rules) =>
        {
            if (rules.length === 0)
            {
                return;
            }

            await config.store.rememberPermissionRules(config.tenantId, seat, starter, rules, new Date().toISOString())
                .catch((error: unknown) => console.error(`[kernel] 「항상 허용」의 규칙을 적지 못했어요(${seat})`, errorText(error)));
        },
    };
};
