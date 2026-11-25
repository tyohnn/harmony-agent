import type { DriveEntry, DriveFile, DriveFileMeta, DriveSpace, FileAuthor, FileVersion, HiggsBody, InlineVersion, SpaceScope } from "./drive";
import type { DriveBlob } from "./drive-bytes";
import type { FileShare, ShareAccess, SharedEntry } from "./drive-share";

/**
 * Store 포트 가운데 드라이브의 공간 · 파일과 버전 · 공유. 바이트는 바이트 저장소에 있고 DB 는 그 자리만 든다. `Store` 가 이 포트를 함께 든다.
 */
export interface DriveStore
{
    /** 그 범위의 공간을 세운다. 이미 있으면 있던 공간을 돌려준다. 그 테넌트에 없는 프로젝트 · 고용한 에이전트 · 사람이면 `undefined` 다 */
    ensureSpace(tenantId: string, space: { readonly id: string; readonly scope: SpaceScope; readonly createdAt: string }): Promise<DriveSpace | undefined>;
    getSpace(tenantId: string, scope: SpaceScope): Promise<DriveSpace | undefined>;
    /** 번호로 공간 하나를 읽는다. 그 테넌트에 없는 번호면 `undefined` 다. 바이트 층처럼 공간의 번호만 든 쪽이 그 범위를 찾는 길이다 */
    getSpaceById(tenantId: string, spaceId: string): Promise<DriveSpace | undefined>;
    /**
     * Higgs 에 둔 공간의 색인 커서(`indexedCommit`)를 비교 후 교체로 바꾼다. 지금 값이 `expected`(맞춘 적이 없으면 `undefined`)일 때만 `next` 로
     * 바꾸고 `true` 다. 지금 값이 다르거나 그 테넌트에 없는 공간이면 바꾸지 않고 `false` 다. 같은 `expected` 로 둘이 함께 바꾸면 하나만 이긴다
     */
    setIndexedCommit(tenantId: string, spaceId: string, expected: string | undefined, next: string): Promise<boolean>;
    /** 공간의 지금 파일. 경로 차례이고 내용은 싣지 않는다 */
    listDriveFiles(tenantId: string, spaceId: string): Promise<ReadonlyArray<DriveEntry>>;
    /** 지금 파일 한 줄. 내용 대신 몸(바이트의 자리, 옮기기 전의 버전이면 그 글)을 든다 */
    readDriveFile(tenantId: string, spaceId: string, path: string): Promise<DriveFile | undefined>;
    /**
     * 쓰거나(바이트 저장소의 자리 `DriveBlob`, Higgs 에 둔 공간이면 Higgs 의 몸 `HiggsBody`) 삭제한다(`null`). 버전 번호가 하나 오른 버전을 돌려준다. 바뀐 것이 없으면(같은 해시와 형식) `unchanged`,
     * 기준 버전(`baseVersion`, 처음 쓰는 파일은 0)이 지금 버전과 다르면 같은 내용이어도 `conflict`, 그 테넌트에 없는 공간이면 `undefined` 다.
     *
     * ⚠ 바이트는 커널이 바이트 저장소에 먼저 두고 그 자리를 넘긴다. DB 는 바이트를 보지 않는다.
     * ⚠ 파일의 번호(`fileId`)는 그 경로에 버전이 하나도 없을 때만 쓴다. 버전이 있으면(삭제한 뒤에 다시 써도) 있던 번호를 이어 쓴다.
     * ⚠ 삭제하면 그 파일의 공유도 함께 거둔다. 같은 경로에 다시 써서 번호가 같아도 공유는 되살아나지 않는다.
     * ⚠ `meta` 는 새 버전의 frontmatter 다(메모리 파일만). 주지 않으면 지금 파일의 줄에 meta 가 없다.
     */
    writeDriveFile(
        tenantId: string,
        spaceId: string,
        change: { readonly id: string; readonly fileId: string; readonly path: string; readonly blob: DriveBlob | HiggsBody | null; readonly author: FileAuthor; readonly now: string; readonly baseVersion?: number; readonly meta?: DriveFileMeta },
    ): Promise<FileVersion | "unchanged" | "conflict" | undefined>;
    /** 지금 파일의 meta 를 적는다. 지금 버전이 `version` 일 때만 적고 `true` 다. 버전이 바뀌었거나 없는 파일이면 `false` 다(이미 있던 파일을 옮기는 길) */
    setDriveFileMeta(tenantId: string, spaceId: string, path: string, version: number, meta: DriveFileMeta): Promise<boolean>;
    driveFileVersions(tenantId: string, spaceId: string, path: string): Promise<ReadonlyArray<FileVersion>>;
    /**
     * 옮기기 전의 버전(`inline`) 하나를 바이트 저장소로 옮긴 자리(`stored`)로 바꾼다. 그 버전이 지금 파일이면 지금 파일의 줄도 함께 바꾼다.
     * 바꿨으면 `true`, 이미 옮겼거나 없는 버전이면 `false` 다.
     *
     * ⚠ 버전의 다른 칸(번호 · 동작 · 쓴 이 · 때)은 그대로다. 덧붙이기만 하는 버전에서 고칠 수 있는 것은 이 한 가지뿐이다.
     */
    moveDriveVersion(tenantId: string, spaceId: string, versionId: string, blob: DriveBlob): Promise<boolean>;
    /** 그 조직에서 아직 옮기지 않은 버전. 오래된 차례로 `limit` 개까지다. 옮기는 스크립트가 쓴다 */
    listInlineDriveVersions(tenantId: string, limit: number): Promise<ReadonlyArray<InlineVersion>>;
    /**
     * 파일 하나를 다른 공간에 공유하거나, 이미 공유했으면 그 권한을 바꾼다. 파일 하나 · 공유받는 공간 하나에 한 줄이라 다시 공유하면 번호와
     * 처음 공유한 때는 두고 권한 · 공유한 사람 · 바꾼 때만 바꾼다. 그 공간(`spaceId`)의 지금 파일이 아닌 번호, 주인 공간 자신, 그 테넌트에
     * 없는 공간, 그 테넌트의 사람이 아닌 이면 `undefined` 다.
     *
     * ⚠ 누가 공유할 수 있는지는 도메인의 `shareVerdict` 가 판정한다. DB 는 참조가 맞는지만 지킨다.
     */
    shareDriveFile(
        tenantId: string,
        share: { readonly id: string; readonly spaceId: string; readonly fileId: string; readonly targetSpaceId: string; readonly access: ShareAccess; readonly sharedBy: string; readonly now: string },
    ): Promise<FileShare | undefined>;
    /** 공유를 거둔다. 거뒀으면 `true`, 없는 공유면 `false` 다 */
    unshareDriveFile(tenantId: string, fileId: string, targetSpaceId: string): Promise<boolean>;
    /** 파일 하나의 공유. 처음 공유한 턴이다 */
    listFileShares(tenantId: string, fileId: string): Promise<ReadonlyArray<FileShare>>;
    /** 그 공간이 공유받은 파일. 주인 공간의 지금 파일 줄과 함께 경로 차례로 준다 */
    listSharedInto(tenantId: string, targetSpaceId: string): Promise<ReadonlyArray<SharedEntry>>;
}
