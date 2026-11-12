import { Schema } from "effect";

import { paths } from "./paths";
import { json, send, type Sent } from "./request";

/**
 * 계정 메뉴의 「항상 허용한 것」이 부르는 창구(2026-11-11). 규칙은 들어온 사람의 것만 오고, 거둘 때도 사람 번호를 싣지 않는다.
 */
export const RulePlace = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("dm"), agent: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("team"), agent: Schema.String, name: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("project"), agent: Schema.String, name: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("session"), name: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("hidden") }),
]);

export type RulePlace = typeof RulePlace.Type;

export const MyRule = Schema.Struct({ seat: Schema.String, toolName: Schema.String, ruleContent: Schema.optionalKey(Schema.String), createdAt: Schema.String });

export type MyRule = typeof MyRule.Type;

const MyRules = Schema.Struct({ rules: Schema.Array(MyRule), places: Schema.Record(Schema.String, RulePlace) });

export type MyRules = typeof MyRules.Type;

export const fetchMyRules = async (): Promise<Sent<MyRules>> => send(MyRules, paths.permissionRulesApi());

export const revokeRule = async (rule: Pick<MyRule, "seat" | "toolName" | "ruleContent">): Promise<Sent<unknown>> =>
    send(Schema.Unknown, paths.permissionRulesApi(), json("DELETE", { seat: rule.seat, toolName: rule.toolName, ...(rule.ruleContent === undefined ? {} : { ruleContent: rule.ruleContent }) }));
