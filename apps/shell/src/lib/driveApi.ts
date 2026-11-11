import { Schema } from "effect";

import { DRIVE_FILE_LIMIT, MEMORY_STATUSES, type ContestChoice, MEMORY_TYPES, ShareAccess, type SpaceScope } from "@os-playground/agents";

import { writeDriveFileAction } from "@/app/(app)/_lib/driveActions";

import { spaceParam } from "./drive";
import { paths } from "./paths";
import { json, read, send, type Sent } from "./request";

/**
 * 드라이브 창구를 부르는 함수들. 창이 부르는 드라이브는 늘 창의 사람의 자격이다(`src/app/api/_lib/drive.ts`).
 *
 * ⚠ 쓰기는 기준 판을 함께 보낸다. 처음 쓰는 파일은 0 이다. 그사이 다른 곳에서 새 판을 저장했으면 `conflict` 로 답한다.
 */
/** 공유받은 파일의 표시. 주인 공간(`space`, `spaceParam` 의 모양)과 그 이름, 공유받은 권한이다 */
export const SharedMark = Schema.Struct({ space: Schema.String, name: Schema.String, access: ShareAccess });

export type SharedMark = typeof SharedMark.Type;

/** 메모리 파일의 충돌 하나. 새 주장 · 적힌 주장 · 새 주장을 받아들인 판의 자리다 */
export const ContestedClaim = Schema.Struct({ id: Schema.String, claim: Schema.String, existing: Schema.String, captureId: Schema.String, proposal: Schema.String, at: Schema.String });

/** 메모리 파일의 meta(frontmatter 와 장부가 더한 것). ⚠ 칸은 `@os-playground/agents` 의 `MemoryMeta`(`memory-meta.ts`)를 따른다 */
export const MemoryMeta = Schema.Struct({
    name: Schema.optionalKey(Schema.String),
    description: Schema.optionalKey(Schema.String),
    type: Schema.optionalKey(Schema.Literals(MEMORY_TYPES)),
    status: Schema.optionalKey(Schema.Literals(MEMORY_STATUSES)),
    pinned: Schema.optionalKey(Schema.Boolean),
    lastReferencedAt: Schema.optionalKey(Schema.String),
    contested: Schema.optionalKey(Schema.Array(ContestedClaim)),
});

/** 공간의 목록 한 줄. 공유받은 파일이면 `shared` 가 붙고, 그 파일은 주인 공간의 주소로 읽는다 */
export const DriveEntry = Schema.Struct({
    path: Schema.String,
    version: Schema.Number,
    size: Schema.Number,
    mediaType: Schema.String,
    updatedAt: Schema.String,
    by: Schema.String,
    shared: Schema.optionalKey(SharedMark),
    /** 메모리 파일의 meta(이름 · 설명 · type · 상태 · 고정 · 읽은 때 · 충돌) */
    meta: Schema.optionalKey(MemoryMeta),
});

export type DriveEntry = typeof DriveEntry.Type;

/** 파일 하나. 글 파일이면 `content` 에 글이, 그림 · PDF 처럼 글이 아니거나 1MB 를 넘는 글이면 `null` 이다 */
export const DriveFile = Schema.Struct({
    path: Schema.String,
    version: Schema.Number,
    content: Schema.NullOr(Schema.String),
    size: Schema.Number,
    mediaType: Schema.String,
    updatedAt: Schema.String,
    by: Schema.String,
    /** 부른 사람이 이 파일의 새 판을 쓸 수 있는가 */
    writable: Schema.Boolean,
});

export type DriveFile = typeof DriveFile.Type;

export const FileVersionRow = Schema.Struct({
    version: Schema.Number,
    operation: Schema.Literals(["created", "modified", "deleted"]),
    size: Schema.Number,
    mediaType: Schema.NullOr(Schema.String),
    createdAt: Schema.String,
    by: Schema.String,
});

export type FileVersionRow = typeof FileVersionRow.Type;

/**
 * 공간 하나의 파일 목록이 화면에 서는 모양. 읽지 못하는 공간(창구의 404)은 그 공간이 있는지 알리지 않고 「읽지 못함」으로만 선다.
 * 서버의 첫 읽기(드라이브 화면 · 채널의 「파일 및 링크」)가 창구의 답을 이 모양으로 옮겨 파일 칸에 넘긴다.
 */
export type DriveListing =
    | { readonly kind: "unreadable" }
    | { readonly kind: "failed"; readonly error: string }
    | { readonly kind: "ready"; readonly entries: ReadonlyArray<DriveEntry> };

export const listingOf = (sent: Sent<ReadonlyArray<DriveEntry>>): DriveListing =>
    sent.ok ? { kind: "ready", entries: sent.value } : sent.status === 404 ? { kind: "unreadable" } : { kind: "failed", error: sent.error };

export const listSpace = (space: SpaceScope): Promise<Sent<ReadonlyArray<DriveEntry>>> => send(Schema.Array(DriveEntry), paths.driveApi(space));

/** 파일 하나를 읽는다. 판을 주면 그 판이다 */
export const readFile = (space: SpaceScope, path: string, version?: number): Promise<DriveFile | undefined> => read(DriveFile, paths.driveFileApi(space, path, version));

export const fileHistory = async (space: SpaceScope, path: string): Promise<ReadonlyArray<FileVersionRow>> => (await read(Schema.Array(FileVersionRow), paths.driveHistoryApi(space, path))) ?? [];

export type Saved =
    | { readonly kind: "written"; readonly version: number }
    | { readonly kind: "unchanged" }
    | { readonly kind: "conflict" }
    | { readonly kind: "failed"; readonly error: string };

export const Written = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("written"), version: Schema.Number }),
    Schema.Struct({ kind: Schema.Literal("unchanged") }),
]);

export const writeFile = async (space: SpaceScope, change: { readonly path: string; readonly content: string; readonly baseVersion: number }): Promise<Saved> =>
{
    const sent = await writeDriveFileAction(space, change);

    if (sent.ok)
    {
        return sent.value;
    }

    return sent.status === 409 ? { kind: "conflict" } : { kind: "failed", error: sent.error };
};

/**
 * 사람이 고른 파일 하나를 바이트 그대로 올린다. 처음 올리는 파일이면 기준 판은 0 이고, 같은 경로에 파일이 있으면 `conflict` 다.
 *
 * ⚠ 4MB 를 넘으면 보내지 않고 바로 실패로 답한다. 창의 서버가 받는 본문의 상한이다.
 */
export const uploadFile = async (space: SpaceScope, path: string, file: Blob, baseVersion: number = 0): Promise<Saved> =>
{
    if (file.size > DRIVE_FILE_LIMIT)
    {
        return { kind: "failed", error: "파일은 4MB까지 올릴 수 있어요." };
    }

    const sent = await send(Written, paths.driveRawApi(space, path, undefined, baseVersion), { method: "POST", headers: { "content-type": file.type === "" ? "application/octet-stream" : file.type }, body: file });

    if (sent.ok)
    {
        return sent.value;
    }

    return sent.status === 409 ? { kind: "conflict" } : { kind: "failed", error: sent.error };
};

/**
 * 파일 하나의 공유 화면. 공유할 수 있는지, 지금 공유(번호 · 공유받은 공간 · 권한), 고를 수 있는 공간이다. 보는 사람이 볼 수 없는 대상 공간이면
 * 공간과 이름이 `null` 이다.
 */
export const ShareView = Schema.Struct({
    canShare: Schema.Boolean,
    shares: Schema.Array(Schema.Struct({ id: Schema.String, space: Schema.NullOr(Schema.String), name: Schema.NullOr(Schema.String), access: ShareAccess, by: Schema.String, updatedAt: Schema.String })),
    targets: Schema.Array(Schema.Struct({ space: Schema.String, name: Schema.String })),
});

export type ShareView = typeof ShareView.Type;

export const fileShares = (space: SpaceScope, path: string): Promise<ShareView | undefined> => read(ShareView, paths.driveSharesApi(space, path));

const Shared = Schema.Struct({ space: Schema.String, access: ShareAccess });

/** 파일 하나를 그 공간에 공유하거나 권한을 바꾼다. 실패하면 창구가 적은 까닭을 돌려준다 */
export const shareFile = async (space: SpaceScope, path: string, target: SpaceScope, access: ShareAccess): Promise<string | null> =>
{
    const sent = await send(Shared, paths.driveSharesApi(space, path), json("PUT", { target: spaceParam(target), access }));

    return sent.ok ? null : sent.error;
};

const Removed = Schema.Struct({ kind: Schema.Literal("removed") });

/** 공유 하나를 그 번호로 거둔다. 볼 수 없는 대상 공간의 공유도 같다. 실패하면 창구가 적은 까닭을 돌려준다 */
export const unshareFile = async (space: SpaceScope, path: string, share: string): Promise<string | null> =>
{
    const sent = await send(Removed, paths.driveSharesApi(space, path, share), { method: "DELETE" });

    return sent.ok ? null : sent.error;
};

/** 메모리 파일의 충돌 하나를 고른다. `manual` 이면 `text` 가 새 판의 글이다 */
export const resolveContest = async (space: SpaceScope, change: { readonly path: string; readonly contest: string; readonly choice: ContestChoice; readonly text?: string }): Promise<Sent<unknown>> =>
    send(Schema.Unknown, paths.driveContestApi(space), json("POST", change));
