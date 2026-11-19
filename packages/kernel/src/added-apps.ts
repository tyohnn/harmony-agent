import { createHash } from "node:crypto";

import {
    addedFrom,
    authOfStatus,
    bundleIssueText,
    bundleManifest,
    customConnectorId,
    customConnectorManifest,
    normalizePaths,
    readBundle,
    readCustomConnector,
    type AppPermission,
    type ConnectorScan,
} from "@os-playground/apps";

import { probe } from "./app-auth/discovery";
import { unzipBundle } from "./app-bundles";
import { installWithConsent } from "./app-consent";
import type { KernelConfig } from "./config";
import { myInstallation, myInstallations } from "./installations";

/**
 * 사람이 스토어 밖에서 직접 더하는 앱(2026-11-18, `docs/decisions/2026-11-18-앱은-스토어에서-오고-사람이-더하는-것은-업로드와-커스텀-커넥터뿐이다.md`).
 * 길은 둘이다: 플러그인 업로드(zip, `uploadPlugin`)와 커스텀 커넥터(원격 MCP 주소, `addCustomConnector`). 나머지 앱은 모두 스토어에서 온다.
 *
 * ⚠ 둘 다 그 사람의 줄 하나만 세운다. 다른 사람과 나누는 일(조직 전체에 배포)은 개발자 콘솔의 몫이다.
 * ⚠ 같은 번호의 스토어 앱(조직 앱 · 커넥터 포함)이 있으면 덮지 않고 409 다. 사람이 먼저 삭제해야 한다(스토어의 앱을 모르고 바꾸지 않게 한다).
 *    그 사람이 직접 더한 앱(업로드 · 커스텀 커넥터 · 옛 붙여 넣은 앱)은 그 사람의 것이라 다시 올리면 바꾼다.
 */
export type UploadPreview = { readonly appId: string; readonly name: string; readonly permissions: ReadonlyArray<AppPermission>; readonly skills: number };

export type PluginUpload =
    | { readonly ok: true; readonly preview: UploadPreview; readonly installed: boolean }
    | { readonly ok: false; readonly status: 400 | 409; readonly reason: string; readonly issues?: ReadonlyArray<string> };

/**
 * 플러그인(zip)을 올린다. 개발자의 패키지와 같은 형식(Agent Plugins 포터블 형식, `readBundle`)을 읽고, 읽은 묶음과 스킬의 글을 출처(`upload`)에 담아
 * 그 사람의 줄로 추가한다. `granted` 를 주지 않으면 추가하지 않고 무엇이 들었는지만 돌려준다(동의 화면의 재료).
 *
 * ⚠ 웹훅은 싣지 않는다. 웹훅 주소는 등록한 커넥터의 일이라 업로드한 플러그인에는 없다(`bundleManifest`).
 */
export const uploadPlugin = async (bytes: Uint8Array, granted: ReadonlyArray<string> | undefined, config: KernelConfig, now: Date = new Date()): Promise<PluginUpload> =>
{
    const unzipped = unzipBundle(bytes);

    if (!unzipped.ok)
    {
        return { ok: false, status: 400, reason: unzipped.reason };
    }

    const read = readBundle(unzipped.files);

    if (!read.ok)
    {
        return { ok: false, status: 400, reason: "플러그인에 고칠 곳이 있어요.", issues: read.issues.map((issue) => bundleIssueText(issue)) };
    }

    const manifest = bundleManifest(read.bundle);
    const preview = { appId: manifest.id, name: manifest.name, permissions: manifest.permissions, skills: read.bundle.skills.length };
    const existing = await myInstallation(manifest.id, config);

    if (existing !== undefined && addedFrom(existing.source) === "store")
    {
        return { ok: false, status: 409, reason: `이미 같은 앱이 있어요: ${existing.manifest.name}. 그 앱을 삭제한 뒤 올려 주세요.` };
    }

    if (granted === undefined)
    {
        return { ok: true, preview, installed: false };
    }

    const files = normalizePaths(unzipped.files);
    const skillFiles = Object.fromEntries(read.bundle.skills.map((skill) => [skill.path, files.get(skill.path) ?? ""]));
    const hash = createHash("sha256").update(bytes).digest("hex");
    const installed = await installWithConsent(manifest, granted, config, now, { kind: "upload", hash, read: read.bundle, skillFiles });

    return installed.ok ? { ok: true, preview, installed: true } : { ok: false, status: 400, reason: installed.reason };
};

export type CustomConnectorAdd =
    | { readonly ok: true; readonly appId: string; readonly auth: ConnectorScan["auth"] }
    | { readonly ok: false; readonly status: 400; readonly reason: string };

/** 서버를 토큰 없이 두드려 읽은 인증. 401 이면 로그인, 답하면 연결 없음, 닿지 않으면 모른다 */
const probedAuth = async (url: string): Promise<ConnectorScan["auth"]> =>
{
    try
    {
        return authOfStatus((await probe(url)).status);
    }
    catch
    {
        return "unknown";
    }
};

/**
 * 커스텀 커넥터를 더한다(실물 Claude 의 「커스텀 커넥터 추가」). 주소와 이름을 읽어 권한 없는 앱으로 그 사람의 줄에 세우고, 서버를 두드려 읽은 인증을
 * 돌려준다. 화면은 `oauth` 일 때만 곧바로 로그인으로 간다(`storeConnectsOnAdd` 와 같은 규칙). 닿지 않아도 추가는 하고 줄의 「연결하기」에 맡긴다.
 *
 * ⚠ 앱 번호는 호스트에서 짓고(`customConnectorId`) 그 사람이 쓰는 번호와 겹치면 꼬리를 붙인다. 그래서 같은 주소를 두 번 더하면 연결이 둘 선다.
 */
export const addCustomConnector = async (body: unknown, config: KernelConfig, now: Date = new Date(), draw?: () => string): Promise<CustomConnectorAdd> =>
{
    const read = readCustomConnector(body);

    if (!read.ok)
    {
        return { ok: false, status: 400, reason: read.reason };
    }

    const taken = new Set((await myInstallations(config)).map((row) => row.manifest.id));
    const orgTaken = new Set((await config.store.listOrgApps(config.tenantId)).map((row) => row.manifest.id));
    const manifest = customConnectorManifest(customConnectorId(read.input.url, new Set([...taken, ...orgTaken]), draw), read.input);
    const installed = await installWithConsent(manifest, [], config, now, { kind: "custom", url: read.input.url });

    return installed.ok ? { ok: true, appId: manifest.id, auth: await probedAuth(read.input.url) } : { ok: false, status: 400, reason: installed.reason };
};
