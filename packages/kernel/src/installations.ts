import type { AppInstallation } from "@os-playground/apps";

import { appOwnerOf, type KernelConfig } from "./config";

/**
 * 이 부름의 앱(2026-11-18, `docs/decisions/2026-11-18-앱과-연결은-사람마다이고-턴은-실행-주체의-것으로-돈다.md`). 앱은 사람마다 추가하고, 이 부름이 읽는 줄은
 * 실행 주체(`appOwnerOf`: 설정이 실은 실행 주체, 없으면 호출한 사람)의 것뿐이다. 실행 주체가 없으면(사람 없이 실행되는 길) 앱이 없다.
 *
 * ⚠ **사람이 조직 앱을 추가한 줄은 조직의 등록 줄로 바꿔 읽는다.** 사람의 줄은 「추가했다」만 들고, 매니페스트(커넥터를 이었는지) · 보관했는지는 조직에 하나인
 *    등록 줄(`getOrgApp`)이 정한다. 등록 줄이 없으면 그 줄은 읽지 않는다.
 * ⚠ 커널의 다른 모듈은 설치 줄을 DB 에서 바로 읽지 않고 이 두 함수로 읽는다. 다른 사람의 줄이 어느 길로도 섞이지 않게 하려는 것이다.
 */
const resolve = async (rows: ReadonlyArray<AppInstallation>, config: KernelConfig): Promise<ReadonlyArray<AppInstallation>> =>
{
    if (!rows.some((row) => row.source?.kind === "org"))
    {
        return rows;
    }

    const registered = new Map((await config.store.listOrgApps(config.tenantId)).map((row) => [row.manifest.id, row]));

    return rows.flatMap((row) =>
    {
        if (row.source?.kind !== "org")
        {
            return [row];
        }

        const found = registered.get(row.manifest.id);

        return found === undefined ? [] : [{ ...found, userId: row.userId ?? "", installedAt: row.installedAt }];
    });
};

/** 이 부름의 실행 주체가 추가한 앱의 줄. 처음 추가한 턴이다 */
export const myInstallations = async (config: KernelConfig): Promise<ReadonlyArray<AppInstallation>> =>
{
    const owner = appOwnerOf(config);

    return owner === undefined ? [] : resolve(await config.store.listAppInstallations(config.tenantId, owner), config);
};

/** 이 부름의 실행 주체가 추가한 앱 하나의 줄. 추가하지 않았으면 `undefined` 다 */
export const myInstallation = async (appId: string, config: KernelConfig): Promise<AppInstallation | undefined> =>
{
    const owner = appOwnerOf(config);
    const row = owner === undefined ? undefined : await config.store.getAppInstallation(config.tenantId, owner, appId);

    return row === undefined ? undefined : (await resolve([row], config))[0];
};

/** 그 조직에서 그 앱을 추가한 사람이 있는가. 스토어의 버전 따라가기 · 콘솔의 애널리틱스가 조직 단위로 묻는다 */
export const anyoneAdded = async (tenantId: string, appId: string, config: Pick<KernelConfig, "store">): Promise<boolean> =>
    (await config.store.listAppInstallers(tenantId, appId)).length > 0;
