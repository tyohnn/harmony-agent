import { createHash, randomBytes } from "node:crypto";

import { withGrants } from "./app-consent";
import { getApp } from "./apps";
import { type KernelConfig } from "./config";
import { readSpaceFile } from "./drive-bytes";
import { publicUrl } from "./grants";

/**
 * 드라이브 파일의 다운로드하기 주소(2026-11-06). 파일을 열 수 있는 앱(`opens` 의 `mediaTypes`)이 파일의 바이트를 받는 길이다.
 *
 * ⚠ **주소는 불투명한 토큰이다**(`?token=`). 조직 · 공간 · 경로는 주소에 싣지 않는다(앱 서버의 접근 로그에 남지 않게 한다, 보안 리뷰 2026-11-06). 토큰이 가리키는 것
 *    (조직 · 앱 · 공간 · 경로 · 버전 · 끝나는 때)은 DB 의 줄(`os.drive_download`)이 들고, DB 에는 토큰의 해시만 둔다.
 * ⚠ **줄은 판정을 지난 바로 그 파일 한 버전에 묶인다.** 여는 사람이 드라이브 판정(`readDriveFile`)을 지난 뒤에만 짓고, 5분 뒤에 끝난다. 쿠키 없이 받는 주소라 토큰이 자격이다.
 * ⚠ **받을 때 그 앱이 지금도 「드라이브 링크 열기」를 가졌는지 다시 본다.** 동의를 거두면 5분이 남았어도 받지 못한다. 앱이 처음 받은 때는 줄에 적힌다(`receivedAt`).
 *    파일의 공유를 풀거나 사람의 권한을 거둔 것은 이미 지은 주소에 닿지 않는다(5분 · 한 버전 · 한 파일로 좁혔다).
 * ⚠ 토큰은 32바이트 난수다. 없는 토큰 · 틀린 토큰 · 다른 조직의 토큰은 모두 같은 답(`forbidden`)이라 어느 것인지 밝히지 않는다.
 */
export const DRIVE_URL_LIFETIME_MS = 5 * 60 * 1000;

const hashOf = (token: string): string => createHash("sha256").update(token).digest("hex");

/** 새 다운로드하기 주소를 짓고 그 줄을 DB 에 적는다. 창의 라우트 `GET /api/drive/signed` 와 같아야 한다 */
export const signedDriveUrl = async (
    target: { readonly appId: string; readonly spaceId: string; readonly path: string; readonly version: number },
    config: KernelConfig,
    now: number,
    env: NodeJS.ProcessEnv = process.env,
): Promise<string> =>
{
    // ⚠ 256비트 난수라 해시가 겹칠 일은 없지만, 겹치면(DB 가 덮지 않고 `false` 로 답한다) 새 토큰으로 다시 짓는다
    for (let attempt = 0; attempt < 3; attempt += 1)
    {
        const token = randomBytes(32).toString("base64url");
        const saved = await config.store.saveDriveDownload(config.tenantId, { tokenHash: hashOf(token), ...target, expiresAt: new Date(now + DRIVE_URL_LIFETIME_MS).toISOString(), now: new Date(now).toISOString() });

        if (saved)
        {
            return `${publicUrl(env)}/api/drive/signed?${new URLSearchParams({ token }).toString()}`;
        }
    }

    throw new Error("다운로드하기 주소를 만들지 못했어요");
};

export type SignedDriveRead =
    | { readonly ok: true; readonly bytes: Uint8Array; readonly name: string; readonly mediaType: string }
    | { readonly ok: false; readonly reason: "expired" | "forbidden" | "missing" };

/** 그 앱을 추가한 사람 가운데 「드라이브 링크 열기」를 허용한 첫 사람의 설정. 아무도 없으면 `undefined` 다 */
const firstAllowing = async (installers: ReadonlyArray<string>, appId: string, base: KernelConfig): Promise<KernelConfig | undefined> =>
{
    for (const userId of installers)
    {
        const config: KernelConfig = { ...base, runner: { kind: "person", userId } };
        const app = await getApp(appId, config);

        if (app !== undefined && (await withGrants(app, config)).permissions.includes("drive.open"))
        {
            return config;
        }
    }

    return undefined;
};

/**
 * 토큰으로 줄을 찾아 바이트를 읽는다. `base` 는 조직이 정해지지 않은 시스템의 설정이고, 줄이 말하는 조직으로 바꿔 읽는다.
 * 없는 토큰은 거절, 때가 지났으면 끝남이다.
 */
export const readSignedDrive = async (token: string, base: KernelConfig, now: number = Date.now()): Promise<SignedDriveRead> =>
{
    // ⚠ 토큰은 난수 글자만이다. 모양이 다르면 DB 를 두드리지 않고 거절한다
    if (!/^[A-Za-z0-9_-]{43}$/.test(token))
    {
        return { ok: false, reason: "forbidden" };
    }

    const row = await base.store.findDriveDownload(hashOf(token));

    if (row === undefined)
    {
        return { ok: false, reason: "forbidden" };
    }

    if (!(Date.parse(row.expiresAt) > now))
    {
        return { ok: false, reason: "expired" };
    }

    // ⚠ 앱과 그 동의는 사람마다다(2026-11-18). 주소를 받은 뒤에도 그 조직에서 그 앱을 추가하고 「드라이브 링크 열기」를 허용한 사람이 남아 있을 때만 내준다.
    //   줄에 연 사람을 적지 않아 추가한 사람마다 견준다. 주소를 내기 전에 연 사람의 동의는 이미 견줬다(`drive-link-openers.ts`)
    const installers = (await base.store.listAppInstallers(row.tenantId, row.appId)).flatMap((each) => (each.userId === undefined ? [] : [each.userId]));
    const opener = await firstAllowing(installers, row.appId, { ...base, tenantId: row.tenantId });

    if (opener === undefined)
    {
        return { ok: false, reason: "forbidden" };
    }

    const config = opener;

    const read = await readSpaceFile(row.spaceId, row.path, config, row.version);

    if (read === undefined)
    {
        return { ok: false, reason: "missing" };
    }

    // ⚠ 받은 때는 동의와 바이트 읽기가 모두 지난 뒤에만 적는다. 거절된 부름이 「받았다」로 남지 않게 한다
    await base.store.markDriveDownloadReceived(row.tokenHash, new Date(now).toISOString());

    return { ok: true, bytes: read.bytes, name: row.path.split("/").at(-1) ?? row.path, mediaType: read.entry.mediaType };
};
