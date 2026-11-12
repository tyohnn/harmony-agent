import { Schema } from "effect";

import { ToolPolicySchema, type ToolPermissionChange } from "@os-playground/apps";

import { paths } from "@/lib/paths";
import { json, send, type Sent } from "@/lib/request";

/**
 * 커넥터 도구 권한을 부르는 자리(2026-11-08). 도구 권한 화면(`components/apps/ToolPermissions`)과 에이전트의 MCP 줄이 fetch 를 직접 쓰지 않고 이 함수들을 부른다.
 *
 * ⚠ 실패는 던지지 않고 `{ ok: false, error }` 로 돌려준다. `error` 는 서버가 답한 해요체 문장이다.
 */
const Policies = Schema.Record(Schema.String, ToolPolicySchema);

/** 앱 하나의 정책과 부른 사람이 바꿀 수 있는지. 서버의 첫 읽기(`apps/_lib/loadConnectors.ts`)가 이 모양으로 읽는다 */
export const ToolPermissionStateSchema = Schema.Struct({ policies: Policies, canManage: Schema.Boolean });

/** 조직의 모든 설치한 앱의 정책을 담은 답. 서버의 첫 읽기(`agents/_lib/loadAgents.ts`)도 이 모양으로 읽는다 */
export const AllToolPermissions = Schema.Struct({ apps: Schema.Array(Schema.Struct({ appId: Schema.String, name: Schema.String, url: Schema.String, policies: Policies })) });

export type ToolPermissionState = typeof ToolPermissionStateSchema.Type;

export type TenantToolPermissions = typeof AllToolPermissions.Type["apps"];

export const readToolPermissions = async (appId: string): Promise<Sent<ToolPermissionState>> =>
    send(ToolPermissionStateSchema, `/api/apps/${encodeURIComponent(appId)}/tool-permissions`);

export const saveToolPermissions = async (appId: string, changes: ReadonlyArray<ToolPermissionChange>): Promise<Sent<ToolPermissionState>> =>
    send(ToolPermissionStateSchema, `/api/apps/${encodeURIComponent(appId)}/tool-permissions`, json("PUT", { changes }));
