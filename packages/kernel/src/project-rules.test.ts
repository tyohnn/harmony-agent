import { blankConfig } from "@os-playground/agents";
import { beforeAll, describe, expect, it } from "vitest";

import { ensureTenant, localConfig } from "./config";
import { definitionOptions } from "./instances";
import { projectRules, rulesPrompt, setProjectRules, withRules } from "./project-rules";
import { projectInLedger } from "./testing/fixtures";

/**
 * 규칙(2026-11-18). 프로젝트와 에이전트 정의가 규칙을 갖고, 둘 다 시스템 프롬프트의 「## 규칙」에 실린다. 사실은 메모리에 둔다.
 * 「나」(로컬 소유자)가 연 출시 프로젝트의 채널에 선 세션을 잰다.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });

let projectId = "";

beforeAll(async () =>
{
    await ensureTenant(config);
    projectId = (await projectInLedger("출시", config)).id;
});

describe("규칙", () =>
{
    it("규칙은 프로젝트와 에이전트가 갖고, 둘 다 시스템 프롬프트의 「규칙」에 실린다", async () =>
    {
        expect(await setProjectRules(projectId, ["마감 전날에는 배포하지 않는다", "  "], config)).toEqual({ kind: "saved", rules: ["마감 전날에는 배포하지 않는다"] });

        const definition = { ...blankConfig("카피"), system: "너는 카피라이터다.", rules: ["보고는 결론부터 쓴다"] };
        const rules = await rulesPrompt({ channel: { kind: "project", projectId } }, definition, config);
        const system = definitionOptions(definition, withRules(rules, "## 메모리\n- 마감은 금요일"), {}, false).appendSystemPrompt;

        expect(system.indexOf("너는 카피라이터다.")).toBeLessThan(system.indexOf("## 규칙"));
        expect(system.indexOf("## 규칙")).toBeLessThan(system.indexOf("- 마감 전날에는 배포하지 않는다"));
        expect(system.indexOf("- 마감 전날에는 배포하지 않는다")).toBeLessThan(system.indexOf("- 보고는 결론부터 쓴다"));
        expect(system.indexOf("- 보고는 결론부터 쓴다")).toBeLessThan(system.indexOf("## 메모리"));
        // ⚠ 프로젝트 밖의 세션은 에이전트 정의의 규칙만, 규칙이 없으면 「규칙」을 싣지 않는다
        expect(await rulesPrompt({}, definition, config)).not.toContain("마감 전날");
        expect(await rulesPrompt({}, blankConfig("카피"), config)).toBeUndefined();
    });

    it("프로젝트의 규칙은 목적을 고칠 수 있는 사람이 통째로 바꾸고, 상한을 넘으면 고칠 곳을 알리며, 없는 프로젝트는 없다고 답한다", async () =>
    {
        expect(await projectRules(projectId, config)).toEqual({ rules: ["마감 전날에는 배포하지 않는다"], editable: true });
        expect(await setProjectRules(projectId, ["가".repeat(301)], config)).toEqual({ kind: "invalid", issue: "long_rule" });
        expect(await setProjectRules(projectId, [], config)).toEqual({ kind: "saved", rules: [] });
        expect(await setProjectRules("00000000-0000-4000-8000-000000000000", ["가"], config)).toEqual({ kind: "missing" });
        expect(await projectRules("00000000-0000-4000-8000-000000000000", config)).toBeUndefined();
    });
});
