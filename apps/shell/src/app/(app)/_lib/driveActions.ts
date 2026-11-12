"use server";

import { Option, Schema } from "effect";
import { refresh } from "next/cache";

import { SpaceScope, type ContestChoice } from "@os-playground/agents";

import { POST as contestPost } from "@/app/api/drive/contest/route";
import { PUT as filePut } from "@/app/api/drive/file/route";
import { Written } from "@/lib/driveApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "./route";

/**
 * 드라이브의 바꾸기(Server Action). 파일 칸이 글 파일 · 링크 파일을 쓸 때 부르고, 끝나면 `refresh()` 로 서버가 목록을 다시 그린다
 * (`.claude/rules/data-fetching.md`).
 *
 * ⚠ 창구의 처리기를 그대로 부른다(`readRoute`). 공간은 브라우저가 보낸 값이라 먼저 모양을 거르고, 쓸 수 있는지 · 경로 · 크기 · 기준 판은
 *    창구가 판정한다(읽지 못하는 공간 404 · 읽기만 403 · 어긋난 판 409).
 * ⚠ 파일 업로드(바이트, 4MB)는 액션의 몸 한도를 넘어 여기 두지 않는다. 화면이 창구(`POST /api/drive/raw`)를 부르고 `router.refresh()` 한다.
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
 * 메모리 파일의 충돌 하나를 고른다. `manual` 이면 `text` 가 새 판의 글이다. 읽기만 하는 사람이 고르면 403, 이미 선택한 충돌이면 404 다.
 *
 * ⚠ 파일의 글이 바뀌므로 끝나면(실패해도) 서버가 메모리 목록과 열린 파일을 다시 그린다.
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
