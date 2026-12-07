import { RULE_LINE_LIMITS, type PartsIssue } from "@os-playground/agents";

/**
 * 에이전트 정의의 앱 · 규칙 · 에이전트 정의의 트리거에서 고칠 곳(도메인의 `partsIssue`)을 사람이 읽을 글로. 에이전트를 만들고 고치는 창구가 400 의 오류로 돌려준다.
 */
export const partsIssueText = (issue: PartsIssue): string =>
{
    switch (issue)
    {
        case "too_many_rules":
            return `규칙은 ${RULE_LINE_LIMITS.count}줄까지 적을 수 있어요.`;
        case "long_rule":
            return `규칙 한 줄은 ${RULE_LINE_LIMITS.length}자까지예요.`;
        case "bad_cron":
            return "트리거의 cron 식을 읽지 못했어요. 다섯 칸으로 적어 주세요.";
        case "bad_timezone":
            return "트리거의 시간대를 찾지 못했어요. 예: Asia/Seoul";
        case "empty_message":
            return "트리거마다 에이전트에게 보낼 메시지를 적어 주세요.";
        case "bad_app_event":
            return "앱 이벤트 트리거에는 앱과 이벤트 이름을 적어 주세요.";
    }
};
