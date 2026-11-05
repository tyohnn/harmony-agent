import { Schema } from "effect";

import type { SpaceScope } from "@os-playground/agents";

import { paths } from "./paths";
import { json, read, send, type Sent } from "./request";

/**
 * 드라이브 창구를 부르는 함수들. 창이 부르는 드라이브는 늘 창의 사람의 자격이다(`src/app/api/_lib/drive.ts`).
 *
 * ⚠ 쓰기는 기준 판을 함께 보낸다. 처음 쓰는 파일은 0 이다. 그사이 다른 곳에서 새 판을 저장했으면 `conflict` 로 답한다.
 */
export const DriveEntry = Schema.Struct({ path: Schema.String, version: Schema.Number, size: Schema.Number, updatedAt: Schema.String, by: Schema.String });

export type DriveEntry = typeof DriveEntry.Type;

export const DriveFile = Schema.Struct({ path: Schema.String, version: Schema.Number, content: Schema.String, updatedAt: Schema.String, by: Schema.String });

export type DriveFile = typeof DriveFile.Type;

export const FileVersionRow = Schema.Struct({
    version: Schema.Number,
    operation: Schema.Literals(["created", "modified", "deleted"]),
    content: Schema.NullOr(Schema.String),
    createdAt: Schema.String,
    by: Schema.String,
});

export type FileVersionRow = typeof FileVersionRow.Type;

export const listSpace = (space: SpaceScope): Promise<Sent<ReadonlyArray<DriveEntry>>> => send(Schema.Array(DriveEntry), paths.driveApi(space));

export const readFile = (space: SpaceScope, path: string): Promise<DriveFile | undefined> => read(DriveFile, paths.driveFileApi(space, path));

export const fileHistory = async (space: SpaceScope, path: string): Promise<ReadonlyArray<FileVersionRow>> => (await read(Schema.Array(FileVersionRow), paths.driveHistoryApi(space, path))) ?? [];

export type Saved =
    | { readonly kind: "written"; readonly version: number }
    | { readonly kind: "unchanged" }
    | { readonly kind: "conflict" }
    | { readonly kind: "failed"; readonly error: string };

const Written = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("written"), version: Schema.Number }),
    Schema.Struct({ kind: Schema.Literal("unchanged") }),
]);

export const writeFile = async (space: SpaceScope, change: { readonly path: string; readonly content: string; readonly baseVersion: number }): Promise<Saved> =>
{
    const sent = await send(Written, paths.driveFileApi(space), json("PUT", change));

    if (sent.ok)
    {
        return sent.value;
    }

    return sent.status === 409 ? { kind: "conflict" } : { kind: "failed", error: sent.error };
};
