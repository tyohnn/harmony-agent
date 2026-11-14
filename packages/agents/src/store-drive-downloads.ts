/**
 * Store 포트 가운데 드라이브 파일의 다운로드하기 주소(2026-11-06, `docs/decisions/2026-11-06-드라이브의-링크는-…` 의 「파일의 형식으로 열기」). 파일을 열 수 있는 앱에
 * 넘기는 주소는 불투명한 토큰이고, 그 토큰이 가리키는 조직 · 앱 · 공간 · 경로 · 버전 · 끝나는 때는 이 줄이 든다. `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ **토큰 자체는 두지 않고 그 해시(`tokenHash`)만 둔다.** DB 가 새도 받을 수 있는 주소가 되지 않는다.
 * ⚠ **찾는 읽기(`findDriveDownload`)는 조직을 가리지 않는다.** 주소에는 조직이 없으므로 토큰의 해시로 줄을 찾고 그 줄의 조직으로 호출한다. 줄을 찾는 일과 받은 때를
 *    적는 일(`markDriveDownloadReceived`)을 나눈다. 앱의 동의 · 바이트 읽기가 모두 지난 뒤에만 받은 때를 적어, 거절된 부름이 「받았다」로 남지 않게 한다.
 * ⚠ 토큰은 5분 안에 여러 번 쓸 수 있다(재시도와 범위 요청이 있다). `receivedAt` 은 처음 받은 때 하나다.
 */
export interface DriveDownload
{
    readonly tenantId: string;
    readonly tokenHash: string;
    readonly appId: string;
    readonly spaceId: string;
    readonly path: string;
    readonly version: number;
    readonly expiresAt: string;
    readonly createdAt: string;
    /** 앱이 처음 받은 때. 아직 받지 않았으면 없다 */
    readonly receivedAt?: string;
}

export interface NewDriveDownload
{
    readonly tokenHash: string;
    readonly appId: string;
    readonly spaceId: string;
    readonly path: string;
    readonly version: number;
    readonly expiresAt: string;
    readonly now: string;
}

export interface DriveDownloadStore
{
    /** 줄을 적는다. 같은 해시가 이미 있으면 덮지 않고 `false` 다. 끝난 지 오래된 줄(하루 넘게)은 이때 함께 삭제한다 */
    saveDriveDownload(tenantId: string, download: NewDriveDownload): Promise<boolean>;
    /** 토큰의 해시로 줄을 찾는다. 없는 줄은 `undefined` 다. 끝난 줄도 그대로 돌려주어 호출하는 쪽이 「끝남」으로 답하게 한다 */
    findDriveDownload(tokenHash: string): Promise<DriveDownload | undefined>;
    /** 받은 때를 적는다. 끝나지 않았고 처음일 때만 적고, 아니면 줄을 그대로 둔다 */
    markDriveDownloadReceived(tokenHash: string, now: string): Promise<void>;
    /** 그 조직에서 그 앱이 받은 줄. 개발자 기록이 아니라 조직이 보는 「앱이 받은 파일」의 재료다 */
    listDriveDownloads(tenantId: string, appId: string): Promise<ReadonlyArray<DriveDownload>>;
}

/** 끝난 줄을 삭제하기 전에 두는 때(하루) */
export const DRIVE_DOWNLOAD_KEEP_MS = 24 * 60 * 60 * 1000;
