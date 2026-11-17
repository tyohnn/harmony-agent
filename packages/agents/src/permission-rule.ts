import { Result, Schema } from "effect";

/**
 * 「항상 허용」의 규칙(2026-11-11, `docs/decisions/2026-11-11-턴은-작업-폴더의-설정을-읽지-않고-항상-허용은-DB에-자리와-사람마다-둔다.md`).
 * 사람이 승인 카드에서 「항상 허용」으로 답하면 SDK 가 제안한 허용 규칙을 DB 에 (조직, 자리, 허락한 사람)마다 적고, 그 사람이 같은 자리에서 시작한
 * 다음 턴의 설정에 담는다.
 *
 * ⚠ **허용 규칙만 받는다.** 제안은 실행기가 보낸 값이라 믿지 않고 여기서 모양을 다시 확인한다. 거부 · 묻기의 규칙, 권한 방식 바꾸기, 폴더 더하기는
 *    DB 에 적지 않는다. 그 제안들은 그 턴 안에서만 쓰인다.
 * ⚠ 규칙의 모양은 SDK 의 `PermissionRuleValue`(도구 이름 · 규칙 텍스트)에서 쓰는 칸만 옮겼다.
 */

/**
 * 규칙 하나와 답 하나의 상한.
 *
 * ⚠ `ruleContent` 의 상한은 `os.permission_rule` 의 검사 제약(`permission_rule_content_check`, 마이그레이션 `20261111001000`)과 짝이고,
 *    `toolName` 의 상한은 같은 표의 `permission_rule_tool_check` 와 짝이다. 한쪽을 고치면 다른 쪽도 함께 고친다.
 */
export const RULE_LIMITS = {
    /** 도구 이름의 글자 수 */
    toolName: 200,
    /** 규칙 텍스트의 글자 수. 넘는 규칙은 적지 않아 다음 턴이 다시 묻는다 */
    ruleContent: 2000,
    /** 답 하나에 받는 규칙의 수 */
    perAnswer: 20,
    /** 턴 하나의 설정에 담는 규칙의 수. 넘으면 나중에 허락한 것부터 담는다 */
    perTurn: 200,
} as const;

/**
 * 규칙 하나. `ruleContent` 가 없으면 그 도구의 호출 모두다.
 *
 * ⚠ 도구 이름에는 괄호와 공백을 받지 않는다. 설정의 규칙 텍스트(`도구(내용)`)에서 이름과 내용의 경계가 달라지기 때문이다.
 * ⚠ NUL 은 받지 않는다. Postgres 의 텍스트 칸이 받지 못한다.
 */
export const PermissionRule = Schema.Struct({
    toolName: Schema.String.check(Schema.isPattern(new RegExp(`^[^\\s()\\u0000]{1,${RULE_LIMITS.toolName}}$`))),
    ruleContent: Schema.optionalKey(Schema.String.check(Schema.isPattern(new RegExp(`^[^\\u0000]{1,${RULE_LIMITS.ruleContent}}$`)))),
});

export type PermissionRule = typeof PermissionRule.Type;

/** SDK 의 제안(`PermissionUpdate`) 가운데 규칙을 더하는 허용. 규칙은 하나씩 따로 확인한다 */
const AllowSuggestion = Schema.Struct({ type: Schema.Literal("addRules"), behavior: Schema.Literal("allow"), rules: Schema.Array(Schema.Unknown) });

const decodeSuggestion = Schema.decodeUnknownResult(AllowSuggestion);

const decodeRule = Schema.decodeUnknownResult(PermissionRule);

/** 같은 규칙인지 비교하는 키. 도구 이름에 공백이 없어 한 칸 띄운 텍스트로 겹치지 않는다 */
const ruleKey = (rule: PermissionRule): string => `${rule.toolName} ${rule.ruleContent ?? ""}`;

/** 셸 도구의 이름. 규칙 텍스트가 없으면 셸의 명령 모두라 받지 않는다 */
const SHELL_TOOL = "Bash";

/**
 * 승인 질문 하나에 담겨 온 SDK 의 제안에서 DB 에 적을 허용 규칙을 선택한다. 모양이 틀린 제안과 규칙은 버리고, 같은 규칙은 한 번만, 답 하나에
 * `RULE_LIMITS.perAnswer` 개까지 받는다.
 *
 * ⚠ **물은 도구(`toolName`)의 규칙만 받는다.** 실행기 안의 모델이 연결에 말을 끼워 넣을 수 있으므로, Read 를 물으면서 Bash 의 규칙을 담아 보낼 수 있다.
 *    실물(SDK 0.3.318, `docs/findings.md`)은 물은 도구의 이름으로만 규칙을 제안했고 다른 이름으로 제안하는 짝은 보지 못했다. 짝이 실물에서 보이면 그때 표로 둔다.
 * ⚠ **규칙 텍스트 없는 Bash(셸 전부)는 받지 않는다.** 실물은 셸에 항상 명령 텍스트가 있는 규칙을 제안했다. 다른 도구는 텍스트가 없어도 받는다(MCP 도구의 규칙은 텍스트가 없다).
 */
export const allowRulesOf = (toolName: string, suggestions: unknown): ReadonlyArray<PermissionRule> =>
{
    const picked = new Map<string, PermissionRule>();

    for (const suggestion of Array.isArray(suggestions) ? suggestions : [])
    {
        const decoded = decodeSuggestion(suggestion);

        for (const candidate of Result.isSuccess(decoded) ? decoded.success.rules : [])
        {
            const rule = decodeRule(candidate);

            if (Result.isFailure(rule) || rule.success.toolName !== toolName || (toolName === SHELL_TOOL && rule.success.ruleContent === undefined) || picked.has(ruleKey(rule.success)))
            {
                continue;
            }

            picked.set(ruleKey(rule.success), rule.success.ruleContent === undefined ? { toolName: rule.success.toolName } : { toolName: rule.success.toolName, ruleContent: rule.success.ruleContent });
        }
    }

    return [...picked.values()].slice(0, RULE_LIMITS.perAnswer);
};

/**
 * 설정의 `permissions.allow` 에 담는 규칙 텍스트. `도구(내용)` 꼴이고 내용이 없으면 도구 이름뿐이다.
 *
 * ⚠ 내용의 역슬래시와 괄호는 역슬래시로 감싼다. 클로드 코드가 규칙 텍스트를 읽을 때 그 셋을 되돌린다(2026-11-11, SDK 0.3.318 의 CLI 에서 확인).
 */
export const ruleText = (rule: PermissionRule): string =>
    rule.ruleContent === undefined ? rule.toolName : `${rule.toolName}(${rule.ruleContent.replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)")})`;
