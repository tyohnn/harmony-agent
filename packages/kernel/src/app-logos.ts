import type { AppListing, AppLogo, AppVersion, LogoType } from "@os-playground/apps";

import type { KernelConfig } from "./config";
import { myInstallations } from "./installations";

/**
 * 앱의 로고가 어디 있는지. 커널은 주소를 짓지 않고 자리(`AppLogo`)만 넘기며, 창이 주소로 바꾼다.
 *
 * - 커넥터로 설치한 앱은 그 커넥터의 로고(운영 카탈로그의 svgl 로고만 있다).
 * - 스토어의 앱은 게시된 버전에 담긴 묶음의 로고, 없으면 그 버전이 이은 커넥터의 로고.
 * - 사설 앱 · 써 보는 버전 · 로고가 없는 앱은 싣지 않아 화면이 이름의 첫 글자로 그린다.
 */
export const listingLogo = async (listing: AppListing, version: AppVersion, config: Pick<KernelConfig, "store">): Promise<AppLogo | undefined> =>
{
    if (version.logo !== undefined)
    {
        return { kind: "listing", slug: listing.slug, versionId: version.id };
    }

    const connector = version.connectorId === undefined ? undefined : await config.store.getConnector(version.connectorId);

    return connector?.logo === undefined ? undefined : { kind: "file", path: connector.logo };
};

/** 설치한 앱마다의 로고(앱 번호 → 자리) */
export const appLogos = async (config: KernelConfig): Promise<Readonly<Record<string, AppLogo>>> =>
{
    const rows = await myInstallations(config);
    const pairs = await Promise.all(rows.map(async (row): Promise<ReadonlyArray<readonly [string, AppLogo]>> =>
    {
        const source = row.source;

        if (source?.kind === "connector")
        {
            const connector = await config.store.getConnector(source.connectorId);

            return connector?.logo === undefined ? [] : [[row.manifest.id, { kind: "file", path: connector.logo }]];
        }

        if (source?.kind === "listing")
        {
            const listing = await config.store.getListing(source.listingId);
            const version = listing === undefined ? undefined : await config.store.getVersion(listing.versionId);
            const logo = listing === undefined || version === undefined ? undefined : await listingLogo(listing, version, config);

            return logo === undefined ? [] : [[row.manifest.id, logo]];
        }

        return [];
    }));

    return Object.fromEntries(pairs.flat());
};

/** 스토어 목록의 지금 버전에 담긴 로고의 바이트. 게시되지 않았거나 로고가 없으면 없다 */
export const listingLogoFile = async (slug: string, config: Pick<KernelConfig, "store">): Promise<{ readonly contentType: LogoType; readonly bytes: Uint8Array } | undefined> =>
{
    const listing = await config.store.listingBySlug(slug);
    const version = listing === undefined ? undefined : await config.store.getVersion(listing.versionId);

    return version?.logo === undefined ? undefined : { contentType: version.logo.contentType, bytes: Buffer.from(version.logo.base64, "base64") };
};
