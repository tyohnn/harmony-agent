import { describe, expect, it } from "vitest";

import { blankConfig, decodeAgentConfig, updateOutcome, type AgentConfig } from "./definition";
import { appsToLoad, chosenApps, composeRules, definitionParts, partsIssue, ruleLines, RULE_LINE_LIMITS, withAppChosen } from "./definition-parts";

/**
 * 에이전트 정의의 앱 · 규칙 · 에이전트 정의의 트리거(2026-11-18, `docs/decisions/2026-11-17-하모니가-프로젝트를-돌리고-대화의-주체는-사람-한-명이다.md` 3 · 5번).
 * 앱은 조직이 설치한 앱 가운데 그 에이전트가 쓰는 것, 규칙은 행동의 약속(사실은 메모리), 에이전트 정의의 트리거는 프로젝트에 들어갈 때 복사할 스케줄러 · 웹훅이다.
 */
const at = "2026-11-18T00:00:00.000Z";

describe("정의의 앱 · 규칙 · 트리거", () =>
{
    it("에이전트의 정의는 앱 · 규칙 · 트리거를 갖고, 그 칸이 없는 옛 버전은 빈 목록으로 읽힌다", () =>
    {
        const old = blankConfig("카피");
        const next: AgentConfig = {
            ...old,
            apps: ["linear"],
            rules: ["보고는 결론부터 쓴다"],
            triggers: [{ kind: "schedule", cron: "0 9 * * 1", timezone: "Asia/Seoul", message: "주간 보고를 써 줘" }, { kind: "webhook", message: "새 이슈를 살펴 줘" }],
        };

        expect(definitionParts(old)).toEqual({ apps: [], rules: [], triggers: [] });
        expect(decodeAgentConfig(JSON.parse(JSON.stringify(old)))._tag).toBe("Some");
        expect(decodeAgentConfig(JSON.parse(JSON.stringify(next)))._tag).toBe("Some");
        expect(decodeAgentConfig({ ...next, triggers: [{ kind: "email", message: "가" }] })._tag).toBe("None");
        expect(definitionParts(next)).toEqual({ apps: ["linear"], rules: ["보고는 결론부터 쓴다"], triggers: next.triggers });
        // ⚠ 고치면 다른 칸처럼 새 버전이 선다
        expect(updateOutcome({ agentId: "a", version: 1, config: old, createdAt: at }, next)).toEqual({ kind: "created", version: 2 });
        expect(updateOutcome({ agentId: "a", version: 2, config: next, createdAt: at }, { ...next, rules: ["보고는 표로 쓴다"] })).toEqual({ kind: "created", version: 3 });
    });

    it("규칙은 한 줄에 하나이고 빈 줄 · 겹친 줄은 걷으며, 상한과 틀린 에이전트 정의의 트리거는 고칠 곳을 알린다", () =>
    {
        expect(ruleLines(" 보고는 결론부터 쓴다 \n\n- 표는 쓰지 않는다\n보고는 결론부터 쓴다")).toEqual(["보고는 결론부터 쓴다", "표는 쓰지 않는다"]);
        expect(partsIssue(blankConfig("카피"))).toBeUndefined();
        expect(partsIssue({ ...blankConfig("카피"), rules: Array.from({ length: RULE_LINE_LIMITS.count + 1 }, (_, index) => `규칙 ${index}`) })).toBe("too_many_rules");
        expect(partsIssue({ ...blankConfig("카피"), rules: ["가".repeat(RULE_LINE_LIMITS.length + 1)] })).toBe("long_rule");
        expect(partsIssue({ ...blankConfig("카피"), triggers: [{ kind: "schedule", cron: "매일", timezone: "Asia/Seoul", message: "가" }] })).toBe("bad_cron");
        expect(partsIssue({ ...blankConfig("카피"), triggers: [{ kind: "schedule", cron: "0 9 * * *", timezone: "달나라", message: "가" }] })).toBe("bad_timezone");
        expect(partsIssue({ ...blankConfig("카피"), triggers: [{ kind: "webhook", message: "  " }] })).toBe("empty_message");
        expect(partsIssue({ ...blankConfig("카피"), triggers: [{ kind: "app_event", app_id: "todo", event: " ", message: "가" }] })).toBe("bad_app_event");
        expect(partsIssue({ ...blankConfig("카피"), triggers: [{ kind: "app_event", app_id: "todo", event: "card.added", message: "가" }] })).toBeUndefined();
    });
});

describe("세션이 싣는 정의의 앱", () =>
{
    it("정의에 적힌 앱 가운데 조직이 설치한 앱만 싣고, 설치하지 않은 앱은 이유와 함께 돌려준다. 앱 칸이 없는 옛 정의는 설치한 앱을 모두 싣는다", () =>
    {
        expect(appsToLoad({ ...blankConfig("카피"), apps: ["linear", "notion"] }, ["notion", "slack"])).toEqual({ ids: ["notion"], dropped: [{ appId: "linear", reason: "not-installed" }] });
        expect(appsToLoad({ ...blankConfig("카피"), apps: [] }, ["notion", "slack"])).toEqual({ ids: [], dropped: [] });
        expect(appsToLoad(blankConfig("카피"), ["notion", "slack"])).toEqual({ ids: ["notion", "slack"], dropped: [] });
    });
});

describe("구성 화면의 앱 고르기", () =>
{
    it("앱 칸이 없는 옛 정의는 설치한 앱이 모두 고른 것으로 보이고, 하나를 끄면 나머지를 적은 앱 칸이 선다", () =>
    {
        const old = blankConfig("카피");

        expect(chosenApps(old, ["notion", "slack"])).toEqual(["notion", "slack"]);
        expect(withAppChosen(old, "slack", false, ["notion", "slack"]).apps).toEqual(["notion"]);
        expect(withAppChosen({ ...old, apps: ["notion"] }, "linear", true, ["notion", "slack"]).apps).toEqual(["notion", "linear"]);
    });
});

describe("시스템 프롬프트의 규칙", () =>
{
    it("프로젝트 규칙과 에이전트 규칙을 「## 규칙」 아래 나눠 싣고, 둘 다 없으면 싣지 않는다", () =>
    {
        const text = composeRules(["마감 전날에는 배포하지 않는다"], ["보고는 결론부터 쓴다"]) ?? "";

        expect(text.startsWith("## 규칙")).toBe(true);
        expect(text.indexOf("### 프로젝트")).toBeLessThan(text.indexOf("- 마감 전날에는 배포하지 않는다"));
        expect(text.indexOf("### 에이전트")).toBeLessThan(text.indexOf("- 보고는 결론부터 쓴다"));
        expect(composeRules([], ["보고는 결론부터 쓴다"])).not.toContain("### 프로젝트");
        expect(composeRules([], [])).toBeUndefined();
    });
});
