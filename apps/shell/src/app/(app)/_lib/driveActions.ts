"use server";

import { Option, Schema } from "effect";
import { refresh } from "next/cache";

import { ShareAccess, SpaceScope, type ContestChoice } from "@os-playground/agents";

import { POST as contestPost } from "@/app/api/drive/contest/route";
import { PUT as filePut } from "@/app/api/drive/file/route";
import { POST as openPost } from "@/app/api/drive/open/route";
import { DELETE as sharesDelete, PUT as sharesPut } from "@/app/api/drive/shares/route";
import { spaceParam } from "@/lib/drive";
import { Written } from "@/lib/driveApi";
import { LinkOpening, type LinkChoice } from "@/lib/linkApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "./route";

/**
 * 드라이브의 바꾸기(Server Action). 파일 칸이 텍스트 파일 · 링크 파일을 쓸 때 호출하고, 끝나면 `refresh()` 로 서버가 목록을 다시 그린다
 * (`.claude/rules/data-fetching.md`).
 *
 * ⚠ 창구의 처리기를 그대로 호출한다(`readRoute`). 공간은 브라우저가 보낸 값이라 먼저 모양을 거르고, 쓸 수 있는지 · 경로 · 크기 · 기준 버전은
 *    창구가 판정한다(읽지 못하는 공간 404 · 읽기만 403 · 어긋난 버전 409).
 * ⚠ 파일 업로드(바이트, 4MB)는 액션의 몸 한도를 넘어 여기 두지 않는다. 화면이 창구(`POST /api/drive/raw`)를 호출하고 `router.refresh()` 한다.
 */
const MISSING: Sent<never> = { ok: false, status: 404, error: "이 공간을 찾지 못했어요." };

export async function writeDriveFileAction(space: SpaceScope, change: { readonly path: string; readonly content: string; readonly baseVersion: number }): Promise<Sent<typeof Written.Type>>
{
    const scope = Option.getOrUndefined(Schema.decodeUnknownOption(SpaceScope)(space));

    if (scope === undefined)
    {
        return MISSING;
    }

    const sent = await readRoute(Written, filePut, paths.driveFileApi(scope), { method: "PUT", params: {}, body: change });

    refresh();

    return sent;
}

/**
 * 메모리 파일의 충돌 하나를 선택한다. `manual` 이면 `text` 가 새 버전의 내용이다. 읽기만 하는 사람이 선택하면 403, 이미 선택한 충돌이면 404 다.
 *
 * ⚠ 파일의 내용이 바뀌므로 끝나면(실패해도) 서버가 메모리 목록과 열린 파일을 다시 그린다.
 */
export async function resolveContestAction(space: SpaceScope, change: { readonly path: string; readonly contest: string; readonly choice: ContestChoice; readonly text?: string }): Promise<Sent<unknown>>
{
    const scope = Option.getOrUndefined(Schema.decodeUnknownOption(SpaceScope)(space));

    if (scope === undefined)
    {
        return MISSING;
    }

    const sent = await readRoute(Schema.Unknown, contestPost, paths.driveContestApi(scope), { method: "POST", params: {}, body: change });

    refresh();

    return sent;
}

const Shared = Schema.Struct({ space: Schema.String, access: ShareAccess });

const Removed = Schema.Struct({ kind: Schema.Literal("removed") });

/**
 * 파일 하나를 그 공간에 공유하거나 권한을 바꾼다(2026-11-12). 이미 공유한 공간이면 줄이 더해지지 않고 권한만 바뀐다.
 *
 * ⚠ 공간 둘(주인 공간 · 받는 공간)은 브라우저가 보낸 값이라 먼저 모양을 거른다. 쓸 수 있는지 · 볼 수 없는 공간(404)은 창구가 판정한다.
 * ⚠ 끝나면(실패해도) 서버가 공유 화면을 다시 그린다. 그사이 다른 사람이 공유를 바꿨을 수 있다.
 */
export async function shareFileAction(space: SpaceScope, path: string, target: SpaceScope, access: ShareAccess): Promise<Sent<typeof Shared.Type>>
{
    const owner = Option.getOrUndefined(Schema.decodeUnknownOption(SpaceScope)(space));
    const to = Option.getOrUndefined(Schema.decodeUnknownOption(SpaceScope)(target));
    const level = Option.getOrUndefined(Schema.decodeUnknownOption(ShareAccess)(access));

    if (owner === undefined || to === undefined || level === undefined)
    {
        return MISSING;
    }

    const sent = await readRoute(Shared, sharesPut, paths.driveSharesApi(owner, path), { method: "PUT", params: {}, body: { target: spaceParam(to), access: level } });

    refresh();

    return sent;
}

/** 공유 하나를 그 번호로 거둔다. 볼 수 없는 대상 공간의 공유도 같다 */
export async function unshareFileAction(space: SpaceScope, path: string, share: string): Promise<Sent<typeof Removed.Type>>
{
    const owner = Option.getOrUndefined(Schema.decodeUnknownOption(SpaceScope)(space));

    if (owner === undefined)
    {
        return MISSING;
    }

    const sent = await readRoute(Removed, sharesDelete, paths.driveSharesApi(owner, path, share), { method: "DELETE", params: {} });

    refresh();

    return sent;
}

/**
 * 링크 파일을 선택한 앱으로 연다(2026-11-12). `remember` 면 사람 × 호스트로 「항상 이 앱으로 열기」를 DB 에 적는다.
 *
 * ⚠ 열린 화면은 액션의 답으로 받아 화면 상태에 둔다. 서버가 다시 그리지 않는다(앱을 호출한 결과는 서버가 그린 값이 아니라 여는 순간의 것이다).
 * ⚠ 「다른 앱으로 열기」(`ask`)는 기억을 삭제하고 다시 선택하게 하는 누른 뒤 읽기라 이 액션이 아니다(`LinkView`).
 */
export async function openLinkAction(space: SpaceScope, path: string, choice: Pick<LinkChoice, "appId" | "remember">): Promise<Sent<LinkOpening>>
{
    const scope = Option.getOrUndefined(Schema.decodeUnknownOption(SpaceScope)(space));

    if (scope === undefined)
    {
        return MISSING;
    }

    return readRoute(LinkOpening, openPost, paths.driveOpenApi(scope, path), { method: "POST", params: {}, body: choice });
}
