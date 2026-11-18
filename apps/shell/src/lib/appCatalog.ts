import { Schema } from "effect";

import { DeploymentToolPermissions } from "@os-playground/agents";
import { ToolPolicySchema } from "@os-playground/apps";

import { AppLogoView } from "./store";

/**
 * 앱 카드와 배포된 에이전트의 「도구 권한」 탭이 받는 값의 모양(2026-11-18). 서버의 첫 읽기와 Server Action 이 창구의 답을 이 모양으로 읽는다
 * (`GET /api/apps/catalog` · `GET` · `PUT /api/deployments/[id]/tool-permissions`).
 */
export const AppCatalogRow = Schema.Struct({
    appId: Schema.String,
    name: Schema.String,
    logo: Schema.optionalKey(AppLogoView),
    tools: Schema.Array(Schema.Struct({ name: Schema.String, readOnly: Schema.Boolean })),
    toolsRead: Schema.Boolean,
    skills: Schema.Array(Schema.String),
    url: Schema.String,
});

export type AppCatalogRow = typeof AppCatalogRow.Type;

export const DeploymentToolsView = Schema.Struct({
    permissions: DeploymentToolPermissions,
    editable: Schema.Boolean,
    builtin: Schema.Array(Schema.Struct({ name: Schema.String, label: Schema.String, enabled: Schema.Boolean })),
    apps: Schema.Array(Schema.Struct({ ...AppCatalogRow.fields, policies: Schema.Record(Schema.String, ToolPolicySchema) })),
    missing: Schema.Array(Schema.String),
});

export type DeploymentToolsView = typeof DeploymentToolsView.Type;
