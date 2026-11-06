import type { KernelConfig } from "./config";

/**
 * 설치한 앱마다의 로고(앱 번호 → 창의 정적 파일 경로). 커넥터로 설치한 앱은 그 커넥터의 로고를 쓰고(운영 카탈로그만 로고가 있다),
 * 사설 앱 · 스토어의 앱 · 로고 없는 커넥터는 싣지 않아 화면이 이름의 첫 글자로 그린다.
 */
export const appLogos = async (config: KernelConfig): Promise<Readonly<Record<string, string>>> =>
{
    const rows = await config.store.listAppInstallations(config.tenantId);
    const pairs = await Promise.all(rows.map(async (row): Promise<ReadonlyArray<readonly [string, string]>> =>
    {
        const connector = row.source?.kind === "connector" ? await config.store.getConnector(row.source.connectorId) : undefined;

        return connector?.logo === undefined ? [] : [[row.manifest.id, connector.logo]];
    }));

    return Object.fromEntries(pairs.flat());
};
