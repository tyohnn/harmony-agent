import { Schema } from "effect";

import type { SpaceScope } from "@os-playground/agents";

import { GET as fileGet } from "@/app/api/drive/file/route";
import { GET as historyGet } from "@/app/api/drive/history/route";
import { parseSpace } from "@/lib/drive";
import { DriveFile, FileVersionRow } from "@/lib/driveApi";
import type { OpenedFile } from "@/lib/driveOpen";
import { paths } from "@/lib/paths";

import { readRoute } from "./route";

/**
 * 파일 칸에서 연 파일(주소의 `?file=`)과 그 내력을 서버가 읽는다(`.claude/rules/data-fetching.md`). 지난 판을 보면(`&version=`) 그 판도 읽는다.
 *
 * ⚠ 공유받은 파일(`&from=`)은 주인 공간에서 읽는다. 읽을 수 있는지는 창구가 판정하고, 읽지 못하면 파일이 없다(`file` 이 없다).
 */
export interface OpenFileView
{
    readonly path: string;
    /** 공유받은 파일이면 주인 공간(`spaceParam` 의 모양) */
    readonly from?: string;
    /** 파일을 읽은 공간(공유받은 파일이면 주인 공간) */
    readonly space: SpaceScope;
    /** 지금 판. 읽지 못하면 없다 */
    readonly file?: DriveFile;
    readonly history: ReadonlyArray<FileVersionRow>;
    /** 보고 있는 지난 판의 번호와 그 판(읽지 못하면 `file` 이 없다) */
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

    return {
        path: opened.path,
        ...(opened.from === undefined ? {} : { from: opened.from }),
        space: owner,
        ...(file.ok ? { file: file.value } : {}),
        history: history.ok ? history.value : [],
        ...(opened.version === undefined ? {} : { past: { version: opened.version, ...(past?.ok === true ? { file: past.value } : {}) } }),
    };
};
