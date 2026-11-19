import { validHolder, type AppCredential, type AppInstallation } from "@os-playground/apps";

/**
 * 조직 단위로 남은 옛 줄을 걷기(2026-11-18, `docs/decisions/2026-11-18-앱과-연결은-사람마다이고-턴은-실행-주체의-것으로-돈다.md`). 파일 DB 가 열 때마다
 * 호출하고, Postgres 는 같은 일을 마이그레이션(`20261118003000_person_only_installs_and_vault.sql`)이 한다.
 *
 * ⚠ 설치 줄(`appInstallations`)은 조직 앱의 등록 줄(출처 `org`)만 남긴다. 조직이 설치하던 나머지 줄은 사람이 추가한 앱(`personApps`)이 갈음했다.
 * ⚠ 금고 줄(`appCredentials`)은 주인이 사람(`person:`)인 줄만 남긴다. 주인을 적기 전(7b-2)의 줄은 조직 공개였으므로 함께 걷는다.
 * ⚠ 두 번 호출해도 같다. 걷은 줄은 다음 쓰기에서 파일에서도 사라진다.
 */
/** 주인을 적기 전(7b-2)의 줄은 주인 칸이 없다 */
export type LegacyCredential = Omit<AppCredential, "holder"> & { readonly holder?: string };

export interface OrgScopedLedger
{
    readonly appInstallations: Readonly<Record<string, AppInstallation>>;
    readonly appCredentials: Readonly<Record<string, LegacyCredential>>;
}

const personal = (row: LegacyCredential): row is AppCredential => row.holder !== undefined && validHolder(row.holder);

export const withoutOrgScoped = (ledger: OrgScopedLedger): { readonly appInstallations: Record<string, AppInstallation>; readonly appCredentials: Record<string, AppCredential> } => ({
    appInstallations: Object.fromEntries(Object.entries(ledger.appInstallations).filter(([, row]) => row.source?.kind === "org")),
    appCredentials: Object.fromEntries(Object.entries(ledger.appCredentials).flatMap(([key, row]) => (personal(row) ? [[key, row]] : []))),
});
