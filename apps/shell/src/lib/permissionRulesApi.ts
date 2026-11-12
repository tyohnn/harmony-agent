import { Schema } from "effect";

/**
 * 계정 메뉴의 「항상 허용한 것」이 읽는 창구의 답(2026-11-11). 규칙은 들어온 사람의 것만 오고, 거둘 때도 사람 번호를 싣지 않는다.
 * 읽기는 서버가(`permissions/_lib/loadPermissionRules.ts`), 거두기는 Server Action 이(`(app)/_lib/permissionActions.ts`) 한다.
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

export const MyRules = Schema.Struct({ rules: Schema.Array(MyRule), places: Schema.Record(Schema.String, RulePlace) });

export type MyRules = typeof MyRules.Type;
