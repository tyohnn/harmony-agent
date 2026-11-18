"use server";

import { Schema } from "effect";
import { refresh } from "next/cache";

import { DELETE as agentsDelete, POST as agentsPost } from "@/app/api/apps/[id]/agents/route";
import { PUT as keyPut } from "@/app/api/apps/[id]/key/route";
import { DELETE as oauthDelete } from "@/app/api/apps/[id]/oauth/route";
import { PATCH as appPatch } from "@/app/api/apps/[id]/route";
import { POST as connectorPost } from "@/app/api/store/connectors/[slug]/route";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "./route";

/**
 * 앱 연결의 바꾸기(Server Action, 2026-11-12). API 키 저장 · 연결 끊기 · 에이전트 계정(등록 · 권한 확인 · 해제) · 커넥터 설치와 다른 계정 연결 · 연결 이름 바꾸기가
 * `useTransition` 안에서 호출한다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ **액션도 공개된 진입점이다.** 커널을 바로 호출하지 않고 창구의 처리기를 그대로 호출한다(`readRoute`). 누가 어느 연결을 맺고 끊는지(403)는 커널의 판정이다.
 * ⚠ 저장한 키는 답에 실리지 않고 기록에도 남기지 않는다.
 * ⚠ 그 자리에서 바뀌는 것은 `refresh()` 로 서버가 화면을 다시 그린다. 실패해도 다시 그린다(그사이 연결이 바뀌었을 수 있다).
 * ⚠ 「연결하기」(`POST /api/apps/:id/oauth`)는 사람의 브라우저를 인가 서버로 보내는 이동이라 액션이 아니다(아직 정하지 않은 예외다).
 */
const Checked = Schema.Struct({ scope: Schema.String });

const done = <A>(sent: Sent<A>): Sent<A> =>
{
    refresh();

    return sent;
};

/** 앱의 API 키를 금고에 둔다. 저장한 뒤에는 키가 화면에 다시 오지 않는다 */
export async function saveAppKeyAction(appId: string, key: string): Promise<Sent<unknown>>
{
    return done(await readRoute(Schema.Unknown, keyPut, paths.appKeyApi(appId), { method: "PUT", params: { id: appId }, body: { key } }));
}

/** 앱 연결을 끊는다(철회). `holder` 를 주면 그 주인의 연결이다 */
export async function disconnectAppAction(appId: string, holder: string | undefined): Promise<Sent<unknown>>
{
    return done(await readRoute(Schema.Unknown, oauthDelete, paths.appConnectionApi(appId, holder), { method: "DELETE", params: { id: appId } }));
}

/** 이 배포된 에이전트의 에이전트를 앱에 등록한다(내 연결의 토큰으로) */
export async function registerAgentAccountAction(appId: string, deploymentId: string): Promise<Sent<unknown>>
{
    return done(await readRoute(Schema.Unknown, agentsPost, paths.appAgentsApi(appId), { method: "POST", params: { id: appId }, body: { deploymentId } }));
}

/** 앱이 그 에이전트에 준 권한을 다시 묻는다. 답은 앱이 준 범위다 */
export async function checkAgentAccountAction(appId: string, deploymentId: string): Promise<Sent<typeof Checked.Type>>
{
    return done(await readRoute(Checked, agentsPost, paths.appAgentsApi(appId), { method: "POST", params: { id: appId }, body: { deploymentId, action: "check" } }));
}

/** 에이전트의 등록을 거둔다 */
export async function unregisterAgentAccountAction(appId: string, deploymentId: string): Promise<Sent<unknown>>
{
    return done(await readRoute(Schema.Unknown, agentsDelete, paths.appAgentsApi(appId, deploymentId), { method: "DELETE", params: { id: appId } }));
}

/** 스토어의 커넥터를 이 조직에 설치한다. `label` 이 있으면 같은 커넥터의 다른 계정 연결을 더한다 */
export async function installConnectorAction(slug: string, values: Readonly<Record<string, string>>, granted: ReadonlyArray<string>, label: string | undefined): Promise<Sent<unknown>>
{
    return done(await readRoute(Schema.Unknown, connectorPost, paths.storeConnectorApi(slug), { method: "POST", params: { slug }, body: { values, granted, ...(label === undefined ? {} : { label }) } }));
}

/** 연결 하나의 이름을 고친다. 앱 번호는 그대로다 */
export async function renameConnectionAction(appId: string, label: string): Promise<Sent<unknown>>
{
    return done(await readRoute(Schema.Unknown, appPatch, paths.appApi(appId), { method: "PATCH", params: { id: appId }, body: { label } }));
}
