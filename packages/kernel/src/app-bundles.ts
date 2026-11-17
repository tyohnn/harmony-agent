import { createHash } from "node:crypto";
import { join } from "node:path";

import { Unzip, UnzipInflate, type UnzipFile } from "fflate";

import {
    bundleIssueText,
    bundleManifest,
    checkLogo,
    normalizePaths,
    publicContentFiles,
    readBundle,
    type AppBundle,
    type AppManifest,
    type AppVersion,
    type BundleIssue,
    type BundleLogo,
} from "@os-playground/apps";

import { installWithConsent } from "./app-consent";
import { installedVersionId } from "./app-skills";
import { ensurePlugin } from "./plugin-folder";
import { myPublisher } from "./connectors";
import type { KernelConfig } from "./config";

/**
 * 앱 패키지와 버전(7c-2). 개발자가 올린 ZIP 을 풀어 읽고 검사하고(`readBundle`), 버전으로 덧붙인다. 버전의 스킬은 그 앱을 설치한 조직의 세션에 플러그인
 * 폴더로 로드한다(`skillPlugins`).
 *
 * ⚠ **저장소를 묻지 않는다.** ZIP 하나가 버전 하나이고 바이트의 sha256 이 버전이다. 같은 ZIP 을 다시 올리면 같은 버전이다.
 * ⚠ **ZIP 바이트는 두지 않는다.** 텍스트 파일(json · md · txt)만 풀어 읽고, 버전에는 읽어 둔 패키지와 스킬의 텍스트만 둔다. 그림은 v0 에 담지 않는다.
 * ⚠ ZIP 은 5MB, 풀어 둔 텍스트는 2MB(`BUNDLE_TEXT_LIMIT`), 항목은 500개까지다. 경로에 `..` 이나 뿌리(`/`)가 있으면 거절한다.
 * ⚠ 스킬 폴더는 `.sessions/plugins/<조직>/<앱>/<해시>/` 에 쓰고, 로드하기 전마다 버전의 텍스트와 비교해 다르면 다시 짓는다. SDK 에는 `skipMcpDiscovery` 로 넘긴다. MCP 연결은 커널이
 *    지금처럼 `mcpServers` 로 로드하고, 패키지의 `mcp.json` 은 SDK 가 읽지 않는다.
 */
export const ZIP_LIMIT = 5 * 1024 * 1024;

const ENTRY_LIMIT = 500;

/** 항목 하나를 풀어 둘 수 있는 바이트. 로고와 텍스트 파일 하나에 넉넉한 크기다 */
export const ENTRY_EXPANDED_LIMIT = 4 * 1024 * 1024;

/** ZIP 하나를 풀어 둘 수 있는 바이트의 합 */
export const TOTAL_EXPANDED_LIMIT = 16 * 1024 * 1024;

const TEXT = /\.(json|md|txt)$/i;

/** 그림 파일. 로고를 찾을 때만 바이트로 읽는다 */
const IMAGE = /\.(png|jpe?g|webp|svg)$/i;

export type UnzipResult =
    | { readonly ok: true; readonly files: ReadonlyMap<string, string>; readonly images: ReadonlyMap<string, Uint8Array> }
    | { readonly ok: false; readonly reason: string };

/**
 * ZIP 을 풀어 텍스트 파일만 꺼낸다. 그림 같은 다른 파일은 이름만 빈 텍스트로 둔다.
 *
 * ⚠ **푸는 동안 바이트를 센다.** 압축한 크기(5MB)만 보면 잘 줄어드는 ZIP 하나가 수 GB 로 부풀어 서버의 메모리를 다 쓴다. 항목마다
 *    `ENTRY_EXPANDED_LIMIT`, 모두 합쳐 `TOTAL_EXPANDED_LIMIT` 를 넘는 순간 멈추고 거절한다. 헤더의 크기(`originalSize`)는 앱이 적는 값이라 믿지 않는다.
 * ⚠ 텍스트 · 그림이 아닌 항목은 풀지 않고 이름만 둔다. 항목 수도 푸는 동안 센다.
 */
export const unzipBundle = (bytes: Uint8Array): UnzipResult =>
{
    if (bytes.byteLength > ZIP_LIMIT)
    {
        return { ok: false, reason: "ZIP이 너무 커요. 5MB 이하로 업로드해 주세요." };
    }

    // ⚠ 흐름으로 푸는 쪽은 ZIP 이 아닌 바이트를 빈 패키지로 읽는다. 헤더(`PK`)부터 본다
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b)
    {
        return { ok: false, reason: "ZIP 을 풀지 못했어요." };
    }

    const entries = new Map<string, Uint8Array>();
    let total = 0;
    let failure: string | undefined;

    const take = (file: UnzipFile): void =>
    {
        if (failure !== undefined)
        {
            return;
        }

        if (entries.size >= ENTRY_LIMIT)
        {
            failure = `ZIP 에 파일이 너무 많아요(${ENTRY_LIMIT}개까지).`;

            return;
        }

        entries.set(file.name, new Uint8Array(0));

        if (!TEXT.test(file.name) && !IMAGE.test(file.name))
        {
            return;
        }

        const chunks: Array<Uint8Array> = [];
        let size = 0;

        file.ondata = (error, chunk, final) =>
        {
            if (failure !== undefined)
            {
                return;
            }

            if (error !== null)
            {
                failure = "ZIP 을 풀지 못했어요.";

                return;
            }

            size += chunk.byteLength;
            total += chunk.byteLength;

            if (size > ENTRY_EXPANDED_LIMIT || total > TOTAL_EXPANDED_LIMIT)
            {
                failure = "ZIP 을 풀면 너무 커요.";
                file.terminate();

                return;
            }

            chunks.push(chunk);

            if (final)
            {
                entries.set(file.name, Buffer.concat(chunks));
            }
        };
        file.start();
    };

    try
    {
        const unzip = new Unzip(take);

        unzip.register(UnzipInflate);
        unzip.push(bytes, true);
    }
    catch
    {
        return { ok: false, reason: failure ?? "ZIP 을 풀지 못했어요." };
    }

    if (failure !== undefined)
    {
        return { ok: false, reason: failure };
    }

    const names = [...entries.keys()];

    if (names.some((name) => name.startsWith("/") || name.split("/").includes("..")))
    {
        return { ok: false, reason: "ZIP 의 경로가 패키지 밖을 가리켜요." };
    }

    const decoder = new TextDecoder("utf-8", { fatal: false });

    return {
        ok: true,
        files: new Map(names.map((name) => [name, TEXT.test(name) ? decoder.decode(entries.get(name)) : ""])),
        images: new Map(names.flatMap((name) =>
        {
            const image = entries.get(name);

            return IMAGE.test(name) && image !== undefined ? [[name, image] as const] : [];
        })),
    };
};

/**
 * 패키지가 가리키는 로고를 버전에 담을 모양으로 읽는다. ZIP 이 폴더 하나로 감싸여 있으면 그 폴더 아래에서도 찾는다(`normalizePaths` 와 같다).
 * 가리키지 않았으면 로고 없이 간다.
 */
const bundleLogo = (path: string | undefined, unzipped: Extract<UnzipResult, { ok: true }>): { readonly ok: true; readonly logo?: BundleLogo } | { readonly ok: false; readonly issue: string } =>
{
    if (path === undefined)
    {
        return { ok: true };
    }

    const top = unzipped.files.has("plugin.json") ? "" : [...unzipped.files.keys()].find((name) => /^[^/]+\/plugin\.json$/.test(name))?.replace(/plugin\.json$/, "") ?? "";
    const bytes = unzipped.images.get(`${top}${path}`) ?? unzipped.images.get(path);

    if (bytes === undefined)
    {
        return { ok: false, issue: `plugin.json 이 가리키는 로고(${path})를 찾지 못했어요.` };
    }

    const checked = checkLogo(bytes);

    return checked.ok ? { ok: true, logo: { contentType: checked.contentType, base64: Buffer.from(bytes).toString("base64") } } : { ok: false, issue: checked.reason };
};

export type UploadResult =
    | { readonly ok: true; readonly bundle: AppBundle; readonly version: AppVersion; readonly created: boolean }
    | { readonly ok: false; readonly status: 400 | 403 | 409; readonly reason: string; readonly issues?: ReadonlyArray<string> };

/**
 * 패키지 하나를 올린다. 프로필이 있어야 하고, 앱 번호가 다른 개발자의 패키지이면 409 다. 패키지의 서버 주소로 등록한 커넥터를 찾아 버전에 잇는다.
 */
export const uploadBundle = async (bytes: Uint8Array, config: KernelConfig, now: Date = new Date()): Promise<UploadResult> =>
{
    const publisher = await myPublisher(config);

    if (publisher === undefined)
    {
        return { ok: false, status: 403, reason: "개발자 프로필을 먼저 만들어 주세요." };
    }

    const unzipped = unzipBundle(bytes);

    if (!unzipped.ok)
    {
        return { ok: false, status: 400, reason: unzipped.reason };
    }

    const read = readBundle(unzipped.files);

    if (!read.ok)
    {
        return { ok: false, status: 400, reason: "패키지에 고칠 곳이 있어요.", issues: read.issues.map((issue: BundleIssue) => bundleIssueText(issue)) };
    }

    const logo = bundleLogo(read.bundle.logo, unzipped);

    if (!logo.ok)
    {
        return { ok: false, status: 400, reason: "패키지에 고칠 곳이 있어요.", issues: [logo.issue] };
    }

    const existing = await config.store.bundleByAppId(read.bundle.appId);

    if (existing !== undefined && existing.publisherId !== publisher.id)
    {
        return { ok: false, status: 409, reason: `앱 번호 ${read.bundle.appId} 는 다른 개발자가 쓰고 있어요.` };
    }

    const saved = existing === undefined ? await config.store.saveBundle({ id: crypto.randomUUID(), appId: read.bundle.appId, publisherId: publisher.id, now: now.toISOString() }) : { ok: true as const, bundle: existing };

    if (!saved.ok)
    {
        return { ok: false, status: 409, reason: `앱 번호 ${read.bundle.appId} 는 다른 개발자가 쓰고 있어요.` };
    }

    const files = normalizePaths(unzipped.files);
    const skillFiles = Object.fromEntries(read.bundle.skills.map((skill) => [skill.path, files.get(skill.path) ?? ""]));
    const connector = await config.store.connectorByUrl(read.bundle.server.url);
    const added = await config.store.addVersion({
        id: crypto.randomUUID(),
        bundleId: saved.bundle.id,
        hash: createHash("sha256").update(bytes).digest("hex"),
        read: read.bundle,
        skillFiles,
        contentFiles: publicContentFiles(files),
        ...(connector === undefined ? {} : { connectorId: connector.id }),
        ...(logo.logo === undefined ? {} : { logo: logo.logo }),
        now: now.toISOString(),
    });

    if (added === undefined)
    {
        return { ok: false, status: 409, reason: "패키지를 적지 못했어요. 다시 해 주세요." };
    }

    return { ok: true, bundle: saved.bundle, version: added.version, created: added.created };
};

/** 버전으로 지은 매니페스트. 이은 커넥터에 웹훅 주소는 아직 없어 웹훅은 넣지 않는다 */
export const versionManifest = (version: AppVersion): AppManifest => bundleManifest(version.read);

export type VersionInstall = { readonly ok: true; readonly appId: string } | { readonly ok: false; readonly status: 400 | 404 | 409; readonly reason: string };

/**
 * 개발자가 제 버전을 제 조직에 설치해 써 본다(게시 전). 출처는 `version` 이다. 같은 번호의 다른 앱이 있으면 덮지 않는다.
 */
export const installOwnVersion = async (versionId: string, granted: ReadonlyArray<string> | undefined, config: KernelConfig, now: Date = new Date()): Promise<VersionInstall> =>
{
    const [publisher, version] = await Promise.all([myPublisher(config), config.store.getVersion(versionId)]);
    const bundle = version === undefined ? undefined : await config.store.getBundle(version.bundleId);

    if (publisher === undefined || version === undefined || bundle === undefined || bundle.publisherId !== publisher.id)
    {
        return { ok: false, status: 404, reason: "버전을 찾지 못했어요." };
    }

    const existing = await config.store.getAppInstallation(config.tenantId, bundle.appId);

    if (existing !== undefined && existing.source?.kind !== "version" && existing.source?.kind !== "listing")
    {
        return { ok: false, status: 409, reason: `이미 같은 번호(${bundle.appId})의 앱이 설치되어 있어요. 그 앱을 삭제한 뒤 설치해 주세요.` };
    }

    const manifest = versionManifest(version);
    const installed = await installWithConsent(manifest, granted ?? manifest.permissions, config, now, { kind: "version", bundleId: bundle.id, versionId: version.id });

    return installed.ok ? { ok: true, appId: bundle.appId } : { ok: false, status: 400, reason: installed.reason };
};

export interface SkillPlugin
{
    readonly type: "local";
    readonly path: string;
    readonly skipMcpDiscovery: true;
}

/**
 * 버전의 스킬을 플러그인 폴더로 쓴다. 버전은 바뀌지 않지만 폴더는 로드하기 전마다 버전의 텍스트와 비교하고 다르면 다시 짓는다(`plugin-folder.ts`, Vercel 보안 리뷰 #29).
 * 짓지 못하면 `undefined` 다
 */
const writePlugin = (root: string, tenantId: string, version: AppVersion): string | undefined =>
{
    const dir = join(root, ".sessions", "plugins", tenantId, version.read.appId, version.hash.slice(0, 16));
    const encoder = new TextEncoder();
    const files = [
        ...Object.entries(version.skillFiles).map(([path, body]) => ({ path, bytes: encoder.encode(body) })),
        { path: ".claude-plugin/plugin.json", bytes: encoder.encode(`${JSON.stringify({ name: version.read.appId, version: version.read.version, description: version.read.description ?? version.read.displayName }, null, 2)}\n`) },
    ];

    return ensurePlugin(dir, files) ? dir : undefined;
};

/** 턴에 로드할 설치한 앱의 스킬. 플러그인 폴더와, 그 폴더가 로드한 스킬의 SDK 이름(`<앱 번호>:<스킬 이름>`)이다 */
export interface AppSkills
{
    readonly plugins: ReadonlyArray<SkillPlugin>;
    readonly names: ReadonlyArray<string>;
}

/**
 * 설치한 앱 가운데 스토어의 버전이나 써 보는 버전으로 설치한 앱의 스킬을 SDK 의 플러그인으로 로드한다. 스킬이 없는 버전은 로드하지 않는다.
 *
 * ⚠ 플러그인의 이름이 앱 번호라서 SDK 는 버전의 스킬을 `<앱 번호>:<스킬 이름>` 으로 호출한다. 정의의 `custom` 스킬이 이 이름을 가리킨다(`skillFilter`).
 */
export const skillPlugins = async (apps: ReadonlyArray<AppManifest>, config: KernelConfig): Promise<AppSkills> =>
{
    const plugins: Array<SkillPlugin> = [];
    const names: Array<string> = [];

    for (const app of apps)
    {
        const installation = await config.store.getAppInstallation(config.tenantId, app.id);
        const versionId = installedVersionId(installation?.source);
        const version = versionId === undefined ? undefined : await config.store.getVersion(versionId);

        const path = version !== undefined && version.read.skills.length > 0 ? writePlugin(config.root, config.tenantId, version) : undefined;

        if (version !== undefined && path !== undefined)
        {
            plugins.push({ type: "local", path, skipMcpDiscovery: true });
            names.push(...version.read.skills.map((skill) => `${version.read.appId}:${skill.name}`));
        }
    }

    return { plugins, names };
};

/** 개발자의 패키지 하나와 그 버전들 · 제출 · 스토어의 목록 */
export interface DevBundle
{
    readonly bundle: AppBundle;
    readonly versions: ReadonlyArray<AppVersion & { readonly submission?: { readonly id: string; readonly status: string } }>;
    readonly listing?: { readonly slug: string; readonly versionId: string; readonly approvedTools?: ReadonlyArray<string> };
}

/** 호출한 사람의 패키지들. 버전은 최근 것이 앞이고 스킬의 본문은 넣지 않는다 */
export const myBundles = async (config: KernelConfig): Promise<ReadonlyArray<DevBundle>> =>
{
    const publisher = await myPublisher(config);

    if (publisher === undefined)
    {
        return [];
    }

    return Promise.all((await config.store.listBundles(publisher.id)).map(async (bundle): Promise<DevBundle> =>
    {
        const [versions, listing] = await Promise.all([config.store.listVersions(bundle.id), config.store.listingOfBundle(bundle.id)]);
        const rows = await Promise.all(versions.map(async (version) =>
        {
            const submission = await config.store.submissionOfVersion(version.id);

            return { ...version, skillFiles: {}, ...(submission === undefined ? {} : { submission: { id: submission.id, status: submission.status } }) };
        }));

        return { bundle, versions: rows, ...(listing === undefined ? {} : { listing: { slug: listing.slug, versionId: listing.versionId, ...(listing.approvedTools === undefined ? {} : { approvedTools: listing.approvedTools }) } }) };
    }));
};
