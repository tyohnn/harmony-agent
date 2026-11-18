import {
    addedPermissions,
    approveTools,
    effectivePermissions,
    move,
    type AppListing,
    type AppLogo,
    type AppManifest,
    type AppVersion,
    type BundleRead,
    type ConnectorScan,
} from "@os-playground/apps";
import { usageSince, type SkillUsage } from "@os-playground/agents";

import { versionManifest } from "./app-bundles";
import { listingLogo } from "./app-logos";
import { installWithConsent } from "./app-consent";
import { isReviewer, toolsToApprove } from "./app-submissions";
import { installApp } from "./apps";
import { myPublisher, rescanConnector } from "./connectors";
import { eachTenant, personOf, systemKernel, type KernelConfig, type KernelEnv } from "./config";
import { postToInbox } from "./inbox";
import { myInstallation } from "./installations";

/**
 * 스토어의 앱 탭과 게시 · 설치 · 버전 따라가기 · 하루 한 번의 다시 스캔(7c-4).
 *
 * ⚠ **게시는 승인된 제출을 낸 개발자가 한다.** 묶음 하나에 목록 하나이고 슬러그는 앱 번호다. 게시하면 그 목록으로 설치한 조직들이 새 버전을 따라간다.
 * ⚠ **권한이 같으면 조용히 따라가고, 권한이 늘면 다시 동의할 때까지 옛 버전이 실행된다.** 늘어난 권한은 그 조직의 받은편지함에 알리고, 사람이 스토어의
 *    앱에서 「업데이트」를 누르면 동의를 지나 새 버전으로 바뀐다(`installListing`).
 * ⚠ **보일 도구(`approvedTools`)는 게시할 때의 스캔에서 정한다.** 하루 한 번 다시 스캔해 검사를 지난 새 도구만 더하고 걸린 새 도구는 보류한다.
 *    보류한 도구는 모델 길(`disallowedTools`)과 화면 길(도구 목록 · 화면의 도구 호출하기)에서 막는다(`heldToolsOf`).
 * ⚠ 다시 스캔은 게시된 목록이 잇는 개발자의 커넥터만 한다. 운영 카탈로그는 바깥 서버라 시계가 두드리지 않는다.
 */
const DAY_MS = 24 * 60 * 60 * 1000;

const listingSource = (listing: AppListing) => ({ kind: "listing" as const, listingId: listing.id, versionId: listing.versionId });

export type PublishResult = { readonly ok: true; readonly listing: AppListing; readonly followed: number; readonly asked: number } | { readonly ok: false; readonly status: 404 | 409; readonly reason: string };

/**
 * 승인된 제출을 게시한다. 목록을 적고(보일 도구와 함께), 그 목록으로 설치한 조직들이 새 버전을 따라가게 한다.
 */
export const publishSubmission = async (submissionId: string, config: KernelConfig, now: Date = new Date()): Promise<PublishResult> =>
{
    const [submission, publisher] = await Promise.all([config.store.getSubmission(submissionId), myPublisher(config)]);
    const person = personOf(config);

    if (submission === undefined || publisher === undefined || person === undefined || submission.publisherId !== publisher.id)
    {
        return { ok: false, status: 404, reason: "제출을 찾지 못했어요." };
    }

    const moved = move(submission.status, "publish", { kind: "publisher", userId: person.userId });
    const [version, bundle] = await Promise.all([config.store.getVersion(submission.versionId), config.store.getBundle(submission.bundleId)]);

    if (!moved.ok || version === undefined || bundle === undefined)
    {
        return { ok: false, status: 409, reason: moved.ok ? "버전을 찾지 못했어요." : moved.reason };
    }

    const { createdAt: _created, updatedAt: _updated, ...fields } = submission;
    const tools = await toolsToApprove(version, config);
    const existing = await config.store.listingOfBundle(bundle.id);

    await config.store.saveSubmission({ ...fields, status: moved.status, now: now.toISOString() });
    await config.store.addReviewEvent({ submissionId, at: now.toISOString(), actor: { kind: "publisher", userId: person.userId }, kind: "published" });

    const listing = await config.store.saveListing({
        id: existing?.id ?? crypto.randomUUID(),
        bundleId: bundle.id,
        slug: bundle.appId,
        publisherId: publisher.id,
        versionId: version.id,
        ...(tools === undefined ? {} : { approvedTools: tools }),
        now: now.toISOString(),
    });
    const followed = await followListing(listing, version, config, now);

    return { ok: true, listing, ...followed };
};

/**
 * 그 목록으로 추가한 사람마다 새 버전을 따라가게 한다. 권한이 같거나 줄었으면 매니페스트를 바꾸고(동의는 그대로 두어 줄어든 권한은 저절로 빠진다),
 * 권한이 늘었으면 받은편지함에 알리고 옛 버전을 둔다.
 */
export const followListing = async (listing: AppListing, version: AppVersion, config: KernelConfig, now: Date = new Date()): Promise<{ readonly followed: number; readonly asked: number }> =>
{
    const manifest = versionManifest(version);
    // ⚠ 앱은 사람마다 추가한다(2026-11-18). 그 목록으로 추가한 사람마다 그 사람의 줄을 따라가게 한다
    const results = (await eachTenant(config, "app-store", async (tenant): Promise<ReadonlyArray<"followed" | "asked" | "none">> =>
        Promise.all((await tenant.store.listAppInstallers(tenant.tenantId, listing.slug)).map(async (installation): Promise<"followed" | "asked" | "none"> =>
        {
            if (installation.userId === undefined || installation.source?.kind !== "listing" || installation.source.listingId !== listing.id || installation.source.versionId === version.id)
            {
                return "none";
            }

            const mine: KernelConfig = { ...tenant, runner: { kind: "person", userId: installation.userId } };
            const added = addedPermissions(version.read, installation.manifest.permissions);

            if (added.length > 0)
            {
                await postToInbox({ title: `${version.read.displayName} 새 버전이 권한을 더 요청해요`, body: `스토어에서 업데이트하면 새 버전으로 바뀌어요.` }, { type: "app_actor", appId: listing.slug, appName: version.read.displayName }, mine, now);

                return "asked";
            }

            await installApp(manifest, mine, now, listingSource(listing));

            return "followed";
        })))).flat();

    return { followed: results.filter((result) => result === "followed").length, asked: results.filter((result) => result === "asked").length };
};

/** 스토어의 앱 한 줄 */
export interface StoreApp
{
    readonly listing: AppListing;
    readonly read: BundleRead;
    readonly publisherName: string;
    readonly installs: number;
    /** 로고의 자리(`listingLogo`). 없으면 화면이 이름의 첫 글자로 그린다 */
    readonly logo?: AppLogo;
    /** 이 조직이 설치했는가와 그 버전. 새 버전이 있으면 `outdated` 다 */
    readonly installed?: { readonly versionId: string; readonly outdated: boolean; readonly addedPermissions: ReadonlyArray<string> };
    /**
     * 서버의 인증. 버전이 이은 커넥터의 마지막 스캔이 읽은 것이고(401 이면 `oauth`), 스캔이 없거나 닿지 않았으면 `unknown` 이다.
     * 화면은 `oauth` 일 때만 「추가」하자마자 로그인으로 간다(2026-11-18)
     */
    readonly auth: ConnectorScan["auth"];
}

const storeRow = async (listing: AppListing, config: KernelConfig): Promise<StoreApp | undefined> =>
{
    const [version, publisher, installs, installation] = await Promise.all([
        config.store.getVersion(listing.versionId),
        config.store.getPublisher(listing.publisherId),
        config.store.countListingInstalls(listing.id),
        myInstallation(listing.slug, config),
    ]);

    if (version === undefined)
    {
        return undefined;
    }

    const scan = version.connectorId === undefined ? undefined : await config.store.latestConnectorScan(version.connectorId);

    const mine = installation?.source?.kind === "listing" && installation.source.listingId === listing.id ? installation : undefined;
    const logo = await listingLogo(listing, version, config);

    return {
        listing,
        read: version.read,
        publisherName: publisher?.displayName ?? "개발자",
        installs,
        auth: scan?.auth ?? "unknown",
        ...(logo === undefined ? {} : { logo }),
        ...(mine === undefined || mine.source?.kind !== "listing"
            ? {}
            : { installed: { versionId: mine.source.versionId, outdated: mine.source.versionId !== listing.versionId, addedPermissions: addedPermissions(version.read, mine.manifest.permissions) } }),
    };
};

/** 스토어의 앱 탭. 게시된 목록이고 처음 게시한 턴이다 */
export const storeApps = async (config: KernelConfig): Promise<ReadonlyArray<StoreApp>> =>
{
    const rows = await Promise.all((await config.store.listListings()).map((listing) => storeRow(listing, config)));

    return rows.filter((row): row is StoreApp => row !== undefined);
};

/** 스토어의 앱 하나. 게시되지 않은 앱은 없다 */
export const storeApp = async (slug: string, config: KernelConfig): Promise<StoreApp | undefined> =>
{
    const listing = await config.store.listingBySlug(slug);

    return listing === undefined ? undefined : storeRow(listing, config);
};

/** 스토어 앱의 지금 버전에 담긴 파일(스킬마다의 `SKILL.md`). 읽는 사람의 조직과 상관없이 게시된 목록은 모두에게 열려 있다 */
export interface ListingFiles
{
    readonly versionId: string;
    readonly version: string;
    /** 경로 차례. 글 파일이고 바이트가 아니다 */
    readonly files: ReadonlyArray<{ readonly path: string; readonly content: string }>;
}

/**
 * 스토어 앱의 파일. 게시되지 않은 앱 · 버전이 없는 앱은 없다.
 *
 * ⚠ 버전에는 올릴 때 담은 공개 글 파일(`contentFiles`: README · LICENSE · skills)이 있고, 설정 파일(`plugin.json` · `mcp.json`)은 담지 않는다.
 *    그 칸이 생기기 전에 올린 버전은 스킬의 `SKILL.md` 들(`skillFiles`)만 보인다.
 * ⚠ 게시해 가리키는 버전(`listing.versionId`)만 준다. 올렸지만 게시하지 않은 버전의 글은 내지 않는다.
 */
export const listingFiles = async (slug: string, config: Pick<KernelConfig, "store">): Promise<ListingFiles | undefined> =>
{
    const listing = await config.store.listingBySlug(slug);
    const version = listing === undefined ? undefined : await config.store.getVersion(listing.versionId);

    return version === undefined
        ? undefined
        : {
            versionId: version.id,
            version: version.read.version,
            // 내용 탭은 공개 글 파일(README · skills …)을 보이고, 그 칸이 생기기 전의 버전은 스킬의 글만 있다
            files: Object.entries(version.contentFiles ?? version.skillFiles).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)).map(([path, content]) => ({ path, content })),
        };
};

/**
 * 스토어 앱마다 사용 현황(스킬 상세의 「도입률」 · 「활동」과 탐색의 「많이 사용됨」). 키는 앱 번호(slug)다.
 *
 * ⚠ `usage` 는 이 조직의 최근 30일이고, `popularity` 는 모든 조직의 최근 30일 호출 수 합이다. 조직별 값은 내지 않는다.
 * ⚠ 호출 기록이 없는 앱은 두 칸 모두 없다. 화면은 없음을 0 이 아닌 「—」로 그린다.
 */
export interface StoreSkillUsage
{
    readonly usage: Readonly<Record<string, SkillUsage>>;
    readonly popularity: Readonly<Record<string, number>>;
}

const APP_KEY = "app:";

export const storeSkillUsage = async (config: Pick<KernelConfig, "store" | "tenantId">, now: Date = new Date()): Promise<StoreSkillUsage> =>
{
    const since = usageSince(now);
    const slugs = (await config.store.listListings()).map((listing) => listing.slug);
    const [usage, popularity] = await Promise.all([config.store.skillUsage(config.tenantId, slugs.map((slug) => `${APP_KEY}${slug}`), since), config.store.skillPopularity(since)]);
    const bare = <V,>(rows: Readonly<Record<string, V>>): Readonly<Record<string, V>> => Object.fromEntries(Object.entries(rows).filter(([key]) => key.startsWith(APP_KEY)).map(([key, value]) => [key.slice(APP_KEY.length), value]));

    return { usage: bare(usage), popularity: bare(popularity) };
};

export type ListingInstall = { readonly ok: true; readonly appId: string } | { readonly ok: false; readonly status: 400 | 404 | 409; readonly reason: string };

/**
 * 스토어의 앱을 이 조직에 설치하거나 새 버전으로 올린다. 동의는 사람이 선택한 권한이다. 같은 번호의 다른 앱(사설 앱 · 커넥터)이 있으면 덮지 않는다.
 */
export const installListing = async (slug: string, granted: ReadonlyArray<string> | undefined, config: KernelConfig, now: Date = new Date(), shareConversations?: boolean): Promise<ListingInstall> =>
{
    const listing = await config.store.listingBySlug(slug);
    const version = listing === undefined ? undefined : await config.store.getVersion(listing.versionId);

    if (listing === undefined || version === undefined)
    {
        return { ok: false, status: 404, reason: "스토어에서 앱을 찾지 못했어요." };
    }

    const existing = await myInstallation(slug, config);

    if (existing !== undefined && existing.source?.kind !== "listing" && existing.source?.kind !== "version")
    {
        return { ok: false, status: 409, reason: `이미 같은 번호(${slug})의 앱이 설치되어 있어요. 그 앱을 삭제한 뒤 설치해 주세요.` };
    }

    const manifest = versionManifest(version);
    const installed = await installWithConsent(manifest, granted ?? manifest.permissions, config, now, listingSource(listing), shareConversations);

    return installed.ok ? { ok: true, appId: slug } : { ok: false, status: 400, reason: installed.reason };
};

/**
 * 하루 한 번의 다시 스캔. 게시된 목록이 잇는 개발자의 커넥터를 스캔해 보일 도구를 고친다. 이번에 고친 목록의 수를 돌려준다.
 *
 * ⚠ 마지막 스캔이 하루 안이면 건너뛴다. 운영 카탈로그의 커넥터는 두드리지 않는다.
 */
export const rescanListings = async (env: KernelEnv, now: Date = new Date()): Promise<number> =>
{
    let changed = 0;

    for (const listing of await env.store.listListings())
    {
        const version = await env.store.getVersion(listing.versionId);
        const connector = version === undefined ? undefined : (version.connectorId === undefined ? undefined : await env.store.getConnector(version.connectorId)) ?? (await env.store.connectorByUrl(version.read.server.url));

        if (connector === undefined || connector.owner.kind === "platform")
        {
            continue;
        }

        const latest = await env.store.latestConnectorScan(connector.id);

        if (latest !== undefined && now.getTime() - Date.parse(latest.at) < DAY_MS)
        {
            continue;
        }

        const [tenant] = await env.store.listTenants();

        if (tenant === undefined)
        {
            continue;
        }

        const scan = await rescanConnector(connector.id, systemKernel(tenant.id, "app-store", env), now);

        if (scan === undefined || !scan.listed || listing.approvedTools === undefined)
        {
            continue;
        }

        const flagged = new Set(scan.issues.flatMap((issue) => ("tool" in issue ? [issue.tool] : [])));
        const next = approveTools(listing.approvedTools, scan.tools, flagged).approved;

        if (next.join("\u0000") !== listing.approvedTools.join("\u0000"))
        {
            const { publishedAt: _published, updatedAt: _updated, ...fields } = listing;

            await env.store.saveListing({ ...fields, approvedTools: next, now: now.toISOString() });
            changed += 1;
        }
    }

    return changed;
};

/** 딥링크 「앱 열기」가 갈 곳. 설치했으면 새 세션에서 열고, 스토어에 있으면 상세로, 없으면 찾지 못한 것이다 */
export type OpenTarget =
    | { readonly kind: "installed"; readonly appId: string; readonly name: string; readonly prompt: string }
    | { readonly kind: "store"; readonly slug: string }
    | { readonly kind: "missing" };

export const openTarget = async (appId: string, prompt: string | undefined, config: KernelConfig): Promise<OpenTarget> =>
{
    const installation = await myInstallation(appId, config);

    if (installation !== undefined)
    {
        const given = (prompt ?? "").trim().slice(0, 2000);

        return { kind: "installed", appId, name: installation.manifest.name, prompt: given === "" ? `${installation.manifest.name} 앱으로 할 일을 도와줘` : given };
    }

    if ((await config.store.listingBySlug(appId)) !== undefined)
    {
        return { kind: "store", slug: appId };
    }

    const connector = await config.store.connectorBySlug(appId);

    return connector !== undefined && connector.owner.kind === "platform" ? { kind: "store", slug: appId } : { kind: "missing" };
};

/** 설치한 앱이 지금 가진 권한(동의 ∩ 청한 것). 스토어의 「업데이트」가 기본으로 켤 권한이다 */
export const grantedFor = async (appId: string, manifest: Pick<AppManifest, "permissions">, config: KernelConfig): Promise<ReadonlyArray<string>> =>
    effectivePermissions(manifest.permissions, await config.store.getAppGrant(config.tenantId, appId));

export { isReviewer };
