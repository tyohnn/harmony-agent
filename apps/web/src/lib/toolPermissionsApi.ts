import { Schema } from "effect";

import { ToolPolicySchema } from "@os-playground/apps";

/**
 * 커넥터 도구 권한 창구의 답의 모양(2026-11-08). 서버의 첫 읽기가 읽고 도구 권한 화면(`components/apps/ToolPermissions`)이 값으로 받는다.
 */
const Policies = Schema.Record(Schema.String, ToolPolicySchema);

/** 앱 하나의 정책과 호출한 사람이 바꿀 수 있는지. 서버의 첫 읽기(`apps/_lib/loadConnectors.ts`)가 이 모양으로 읽는다 */
export const ToolPermissionStateSchema = Schema.Struct({ policies: Policies, canManage: Schema.Boolean });

/** 조직의 모든 설치한 앱의 정책을 담은 답. 서버의 첫 읽기(`agents/_lib/loadAgents.ts`)도 이 모양으로 읽는다 */
export const AllToolPermissions = Schema.Struct({ apps: Schema.Array(Schema.Struct({ appId: Schema.String, name: Schema.String, url: Schema.String, policies: Policies })) });

export type ToolPermissionState = typeof ToolPermissionStateSchema.Type;

export type TenantToolPermissions = typeof AllToolPermissions.Type["apps"];

/* 앱 하나의 정책 읽기는 서버가(`app/(app)/apps/_lib/loadConnectors.ts`), 저장은 Server Action 이 한다(`(app)/_lib/appActions.ts`, 2026-11-12) */
