"use server";

import { Schema } from "effect";
import { refresh } from "next/cache";

import type { AppPermission, ToolPermissionChange } from "@os-playground/apps";

import { PUT as grantsPut } from "@/app/api/apps/[id]/grants/route";
import { GET as listsGet } from "@/app/api/apps/[id]/lists/route";
import { PUT as toolPermissionsPut } from "@/app/api/apps/[id]/tool-permissions/route";
import { DELETE as appDelete } from "@/app/api/apps/[id]/route";
import { POST as customConnectorsPost } from "@/app/api/custom-connectors/route";
import { DELETE as defaultsDelete } from "@/app/api/drive/defaults/route";
import { POST as storeAppPost } from "@/app/api/store/apps/[slug]/route";
import { CustomConnectorAdded } from "@/lib/addedAppsApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "./route";

/**
 * 앱 화면들의 바꾸기(Server Action, 2026-11-12). 커스텀 커넥터 추가 · 삭제 · 권한 저장 · 스토어 앱 설치와 업데이트 · 도구 권한 저장 · 기본 앱 잊기가
 * `useTransition` 안에서 호출한다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ **액션도 공개된 진입점이다.** 커널을 바로 호출하지 않고 창구의 처리기를 그대로 호출한다(`readRoute`). 인자는 브라우저가 보낸 값이라 창구의 몸으로 실어
 *    관문(`asPerson`) · 몸의 검증 · 커널의 판정 · 오류 문구가 창구와 한 길을 지나게 한다.
 * ⚠ 그 자리에서 바뀌는 것은 `refresh()` 로 서버가 화면을 다시 그린다. 실패해도 다시 그린다(그사이 다른 창에서 바뀌었을 수 있다).
 *    다른 화면으로 옮겨 가는 것(`leaving`)은 성공하면 다시 그리지 않고 화면이 `router.push` 한다.
 */
const Removed = Schema.Struct({ removed: Schema.Boolean });

/**
 * 커스텀 커넥터를 더한다(2026-11-18). 원격 MCP 서버의 주소와 이름을 받고, 앱 번호와 서버를 두드려 읽은 인증을 돌려준다.
 * 늘 다시 그린다(내 앱에 줄이 선다). 서버가 로그인을 읽었으면(`oauth`) 화면이 이어서 로그인으로 간다.
 */
export async function addCustomConnectorAction(url: string, name: string): Promise<Sent<typeof CustomConnectorAdded.Type>>
{
    const sent = await readRoute(CustomConnectorAdded, customConnectorsPost, paths.customConnectorsApi(), { method: "POST", params: {}, body: { url, name } });

    refresh();

    return sent;
}

/** 설치한 앱을 삭제한다. 이미 삭제했으면(404) 실패로 돌려준다. `leaving` 이면 성공한 뒤 화면이 옮겨 가므로 다시 그리지 않는다 */
export async function removeAppAction(appId: string, leaving: boolean): Promise<Sent<unknown>>
{
    const sent = await readRoute(Schema.Unknown, appDelete, paths.appApi(appId), { method: "DELETE", params: { id: appId } });

    if (!(leaving && sent.ok))
    {
        refresh();
    }

    return sent;
}

/** 설치한 앱에 허용한 권한을 바꾼다. 대화 공유(`shareConversations`)는 스토어에서 설치한 앱에만 있다 */
export async function saveAppGrantsAction(appId: string, permissions: ReadonlyArray<AppPermission>, shareConversations: boolean | undefined): Promise<Sent<unknown>>
{
    const sent = await readRoute(Schema.Unknown, grantsPut, paths.appGrantsApi(appId), {
        method: "PUT",
        params: { id: appId },
        body: { permissions, ...(shareConversations === undefined ? {} : { shareConversations }) },
    });

    refresh();

    return sent;
}

/**
 * 스토어의 앱을 이 조직에 설치하거나 새 버전으로 올린다. `shareConversations` 는 처음 설치할 때만 보낸다.
 * 설치한 뒤 「앱 열기」로 이어 가면(`leaving`) 화면이 옮겨 가므로 성공해도 다시 그리지 않는다.
 */
export async function installStoreAppAction(slug: string, granted: ReadonlyArray<AppPermission>, shareConversations: boolean | undefined, leaving: boolean): Promise<Sent<unknown>>
{
    const sent = await readRoute(Schema.Unknown, storeAppPost, paths.storeAppApi(slug), {
        method: "POST",
        params: { slug },
        body: { granted, ...(shareConversations === undefined ? {} : { shareConversations }) },
    });

    if (!(leaving && sent.ok))
    {
        refresh();
    }

    return sent;
}

/** 커넥터의 도구 권한을 바꾼다(조직 소유자만). 답은 바꾼 뒤의 상태이고 서버가 다시 그린다 */
export async function saveToolPermissionsAction(appId: string, changes: ReadonlyArray<ToolPermissionChange>): Promise<Sent<unknown>>
{
    const sent = await readRoute(Schema.Unknown, toolPermissionsPut, paths.appToolPermissionsApi(appId), { method: "PUT", params: { id: appId }, body: { changes } });

    refresh();

    return sent;
}

/** 「항상 이 앱으로 열기」로 선택한 앱 하나를 잊는다. 다음에 열 때 다시 선택하게 한다 */
export async function clearLinkDefaultAction(key: string): Promise<Sent<{ readonly removed: boolean }>>
{
    const sent = await readRoute(Removed, defaultsDelete, paths.linkDefaultsApi(key), { method: "DELETE", params: {} });

    refresh();

    return sent;
}

/**
 * 「내 앱」 줄의 「도구 목록 새로고침」(2026-11-17, 실물 Claude 의 Refresh tools list). 앱 서버의 도구 목록을 조직의 연결로 다시 읽고 화면을 다시 그린다.
 * 서버에 닿지 못하거나 연결이 필요하면 창구의 오류 글을 돌려준다.
 */
export async function refreshToolsAction(appId: string): Promise<Sent<unknown>>
{
    const sent = await readRoute(Schema.Unknown, listsGet, paths.appToolListApi(appId), { params: { id: appId } });

    refresh();

    return sent;
}
