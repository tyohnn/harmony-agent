"use client";

import { Schema } from "effect";

import { ToolPolicySchema, type ToolPermissionChange } from "@os-playground/apps";

import { json, send, type Sent } from "@/lib/request";

/**
 * 커넥터 도구 권한을 부르는 자리(2026-11-08). 도구 권한 화면(`components/apps/ToolPermissions`)과 에이전트의 MCP 줄이 fetch 를 직접 쓰지 않고 이 함수들을 부른다.
 *
 * ⚠ 실패는 던지지 않고 `{ ok: false, error }` 로 돌려준다. `error` 는 서버가 답한 해요체 문장이다.
 */
const Policies = Schema.Record(Schema.String, ToolPolicySchema);

const One = Schema.Struct({ policies: Policies, canManage: Schema.Boolean });

const All = Schema.Struct({ apps: Schema.Array(Schema.Struct({ appId: Schema.String, name: Schema.String, url: Schema.String, policies: Policies })) });

export type ToolPermissionState = typeof One.Type;

export type TenantToolPermissions = typeof All.Type["apps"];

export const readToolPermissions = async (appId: string): Promise<Sent<ToolPermissionState>> =>
    send(One, `/api/apps/${encodeURIComponent(appId)}/tool-permissions`);

export const saveToolPermissions = async (appId: string, changes: ReadonlyArray<ToolPermissionChange>): Promise<Sent<ToolPermissionState>> =>
    send(One, `/api/apps/${encodeURIComponent(appId)}/tool-permissions`, json("PUT", { changes }));

/** 조직의 모든 설치한 앱의 정책. 에이전트 화면이 MCP 서버 줄마다 조직 한계를 보인다 */
export const readTenantToolPermissions = async (): Promise<Sent<TenantToolPermissions>> =>
{
    const sent = await send(All, "/api/tool-permissions");

    return sent.ok ? { ok: true, value: sent.value.apps } : sent;
};
