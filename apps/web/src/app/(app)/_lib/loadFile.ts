import { Schema } from "effect";

import type { SpaceScope } from "@os-playground/agents";

import { isLinkFile } from "@os-playground/apps";

import { GET as fileGet } from "@/app/api/drive/file/route";
import { GET as historyGet } from "@/app/api/drive/history/route";
import { POST as openPost } from "@/app/api/drive/open/route";
import { GET as sharesGet } from "@/app/api/drive/shares/route";
import { parseSpace } from "@/lib/drive";
import { DriveFile, FileVersionRow, ShareView } from "@/lib/driveApi";
import type { OpenedFile } from "@/lib/driveOpen";
import { LinkOpening } from "@/lib/linkApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "./route";

/**
 * 파일 칸에서 연 파일(주소의 `?file=`)과 그 내력을 서버가 읽는다(`.claude/rules/data-fetching.md`). 지난 버전을 보면(`&version=`) 그 버전도 읽는다.
 *
 * ⚠ 공유받은 파일(`&from=`)은 주인 공간에서 읽는다. 읽을 수 있는지는 창구가 판정하고, 읽지 못하면 파일이 없다(`file` 이 없다).
 * ⚠ 「공유」 단추를 보일지(`shares`)와 연 링크 파일(`.link`)의 지금 버전을 열 앱(`link`)도 함께 읽는다(2026-11-12). 둘 다 지금 버전을 볼 때만 읽고,
 *    공유받은 파일은 다시 공유하지 못하므로 `shares` 를 읽지 않는다. `link` 는 처음 열 때(선택한 앱 없이) 저장하는 것이 없는 창구(`POST /api/drive/open`)를 그대로 호출한다.
 */
export interface OpenFileView
{
    readonly path: string;
    /** 공유받은 파일이면 주인 공간(`spaceParam` 의 모양) */
    readonly from?: string;
    /** 파일을 읽은 공간(공유받은 파일이면 주인 공간) */
    readonly space: SpaceScope;
    /** 지금 버전. 읽지 못하면 없다 */
    readonly file?: DriveFile;
    readonly history: ReadonlyArray<FileVersionRow>;
    /** 공유 화면(공유할 수 있는지 · 지금 공유 · 선택할 수 있는 공간). 읽지 못했거나 이 버전에는 「공유」가 없으면 없다 */
    readonly shares?: ShareView;
    /** 링크 파일의 지금 버전을 열 앱을 처음 정한 결과. 링크 파일이 아니거나 지난 버전이면 없다 */
    readonly link?: Sent<LinkOpening>;
    /** 보고 있는 지난 버전의 번호와 그 버전(읽지 못하면 `file` 이 없다) */
    readonly past?: { readonly version: number; readonly file?: DriveFile };
}

export const loadOpenFile = async (space: SpaceScope, opened: OpenedFile | undefined): Promise<OpenFileView | undefined> =>
{
    if (opened === undefined)
    {
        return undefined;
    }

    const owner = opened.from === undefined ? space : (parseSpace(opened.from) ?? space);
    const [file, history, past] = await Promise.all([
        readRoute(DriveFile, fileGet, paths.driveFileApi(owner, opened.path), { params: {} }),
        readRoute(Schema.Array(FileVersionRow), historyGet, paths.driveHistoryApi(owner, opened.path), { params: {} }),
        opened.version === undefined ? Promise.resolve(undefined) : readRoute(DriveFile, fileGet, paths.driveFileApi(owner, opened.path, opened.version), { params: {} }),
    ]);

    // ⚠ 지금 버전일 때만 읽는다. 지난 버전을 볼 때는 「공유」도 링크 열기도 서지 않는다
    const current = file.ok && (opened.version === undefined || opened.version === file.value.version);
    const [shares, link] = await Promise.all([
        current && opened.from === undefined ? readRoute(ShareView, sharesGet, paths.driveSharesApi(owner, opened.path), { params: {} }) : Promise.resolve(undefined),
        current && file.ok && isLinkFile(opened.path, file.value.mediaType) ? readRoute(LinkOpening, openPost, paths.driveOpenApi(owner, opened.path), { method: "POST", params: {}, body: {} }) : Promise.resolve(undefined),
    ]);

    return {
        path: opened.path,
        ...(opened.from === undefined ? {} : { from: opened.from }),
        space: owner,
        ...(file.ok ? { file: file.value } : {}),
        history: history.ok ? history.value : [],
        ...(shares?.ok === true ? { shares: shares.value } : {}),
        ...(link === undefined ? {} : { link }),
        ...(opened.version === undefined ? {} : { past: { version: opened.version, ...(past?.ok === true ? { file: past.value } : {}) } }),
    };
};
