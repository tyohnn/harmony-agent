"use server";

import { Schema } from "effect";
import { refresh } from "next/cache";

import { DELETE as ruleDelete } from "@/app/api/me/permission-rules/route";
import { paths } from "@/lib/paths";
import type { MyRule } from "@/lib/permissionRulesApi";
import type { Sent } from "@/lib/request";

import { readRoute } from "./route";

/**
 * 「항상 허용한 것」의 바꾸기(Server Action, 2026-11-12). 「허용 철회」가 `useTransition` 안에서 호출한다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ **액션도 공개된 진입점이다.** 커널을 바로 호출하지 않고 창구의 처리기를 그대로 호출한다(`readRoute`). 철회할 규칙은 들어온 사람의 것만 찾는다.
 * ⚠ 실패해도(그사이 다른 창에서 거둔 404 도) `refresh()` 한다. 서버가 다시 그려야 줄이 사라진다.
 */
export async function revokeRuleAction(rule: Pick<MyRule, "seat" | "toolName" | "ruleContent">): Promise<Sent<unknown>>
{
    const body = { seat: rule.seat, toolName: rule.toolName, ...(rule.ruleContent === undefined ? {} : { ruleContent: rule.ruleContent }) };
    const sent = await readRoute(Schema.Unknown, ruleDelete, paths.permissionRulesApi(), { method: "DELETE", params: {}, body });

    refresh();

    return sent;
}
