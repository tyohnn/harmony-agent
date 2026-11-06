import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { withGrants } from "./app-consent";
import { getApp } from "./apps";
import { type KernelConfig } from "./config";
import { readSpaceFile } from "./drive-bytes";
import { publicUrl } from "./grants";

/**
 * 드라이브 파일의 서명한 내려받기 주소(2026-11-06). 파일을 열 수 있는 앱(`opens` 의 `mediaTypes`)이 파일의 바이트를 받는 길이다.
 *
 * ⚠ **서명은 판정을 지난 바로 그 파일 한 판에 묶인다.** 여는 사람이 드라이브 판정(`readDriveFile`)을 지난 뒤에만 짓고, 조직 · 공간 · 경로 · 판 ·
 *    끝나는 때를 서버의 비밀로 서명한다. 하나라도 바꾸면 맞지 않는다. 쿠키 없이 받는 주소라 주소 자체가 자격이고, 5분 뒤에 끝난다.
 * ⚠ **서명은 받을 앱에도 묶이고, 받을 때 그 앱이 지금도 「드라이브 링크 열기」를 가졌는지 다시 본다**(보안 리뷰 2026-11-06). 동의를 거두면 5분이 남았어도
 *    그 앱의 주소는 받지 못한다. 파일의 공유를 풀거나 사람의 권한을 거둔 것은 이미 받은 주소에는 닿지 않는다(5분 · 한 판 · 한 파일로 좁혔다).
 * ⚠ 비밀은 `KERNEL_APP_SECRET` 에서 이 쓰임의 열쇠를 따로 뽑고(세션 파일의 주소와 열쇠를 나눈다), 없으면 프로세스가 뜰 때 새로 만든다.
 */
export const DRIVE_URL_LIFETIME_MS = 5 * 60 * 1000;

const holder = globalThis as typeof globalThis & { osPlaygroundDriveUrlSecret?: Buffer };

const secret = (): Buffer =>
{
    const fromEnv = process.env.KERNEL_APP_SECRET ?? "";

    holder.osPlaygroundDriveUrlSecret ??= fromEnv === "" ? randomBytes(32) : createHmac("sha256", fromEnv).update("os-playground/drive-url").digest();

    return holder.osPlaygroundDriveUrlSecret;
};

interface Target
{
    readonly tenantId: string;
    readonly appId: string;
    readonly spaceId: string;
    readonly path: string;
    readonly version: number;
    readonly expires: number;
}

const sign = (target: Target): string =>
    createHmac("sha256", secret()).update(JSON.stringify([target.tenantId, target.appId, target.spaceId, target.path, target.version, target.expires])).digest("base64url");

/** 창의 라우트 `GET /api/drive/signed` 와 같아야 한다 */
export const signedDriveUrl = (target: Omit<Target, "expires">, now: number, env: NodeJS.ProcessEnv = process.env): string =>
{
    const expires = now + DRIVE_URL_LIFETIME_MS;
    const query = new URLSearchParams({
        tenant: target.tenantId,
        app: target.appId,
        space: target.spaceId,
        path: target.path,
        version: String(target.version),
        expires: String(expires),
        signature: sign({ ...target, expires }),
    });

    return `${publicUrl(env)}/api/drive/signed?${query.toString()}`;
};

export type SignedDriveRead =
    | { readonly ok: true; readonly bytes: Uint8Array; readonly name: string; readonly mediaType: string }
    | { readonly ok: false; readonly reason: "expired" | "forbidden" | "missing" };

/** 주소의 서명과 때를 확인하고 바이트를 읽는다. 서명이 틀리면 거절, 때가 지났으면 끝남이다 */
export const readSignedDrive = async (
    query: { readonly app: string; readonly space: string; readonly path: string; readonly version: string; readonly expires: string; readonly signature: string },
    config: KernelConfig,
    now: number = Date.now(),
): Promise<SignedDriveRead> =>
{
    // ⚠ 숫자는 자릿수만 받는다. `1e0` · ` 1` · `0x1` 이 같은 서명으로 지나지 않게 한다
    const digits = /^\d{1,16}$/;

    if (!digits.test(query.version) || !digits.test(query.expires))
    {
        return { ok: false, reason: "forbidden" };
    }

    const version = Number(query.version);
    const expires = Number(query.expires);
    const expected = Buffer.from(sign({ tenantId: config.tenantId, appId: query.app, spaceId: query.space, path: query.path, version, expires }));
    const given = Buffer.from(query.signature);

    if (!Number.isInteger(version) || !Number.isFinite(expires) || expected.length !== given.length || !timingSafeEqual(expected, given))
    {
        return { ok: false, reason: "forbidden" };
    }

    if (!(expires > now))
    {
        return { ok: false, reason: "expired" };
    }

    const app = await getApp(query.app, config);

    if (app === undefined || !(await withGrants(app, config)).permissions.includes("drive.open"))
    {
        return { ok: false, reason: "forbidden" };
    }

    const read = await readSpaceFile(query.space, query.path, config, version);

    return read === undefined ? { ok: false, reason: "missing" } : { ok: true, bytes: read.bytes, name: query.path.split("/").at(-1) ?? query.path, mediaType: read.entry.mediaType };
};
