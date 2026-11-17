import { preferenceSubject, type PreferenceSubject } from "@os-playground/apps";

import { grantedPermissions } from "./app-consent";
import { getApp } from "./apps";
import { personOf, type KernelConfig } from "./config";

/**
 * 사람이 선택한 「항상 이 앱으로 열기」를 모아 보고 삭제한다(2026-11-06, 「기본 앱」 화면). 기억은 사람 × (호스트 | 파일 형식)로 한 줄이다(`drive-links.ts`).
 *
 * ⚠ **그 사람의 줄만 다룬다.** 사람 없는 호출(시스템)은 아무것도 보지 않고 삭제하지 않는다. 다른 사람의 줄은 키를 알아도 건드리지 못한다(DB 가 사람으로 좁힌다).
 * ⚠ 앱을 삭제했거나 「드라이브 링크 열기」 동의를 거둔 줄도 목록에 선다(`usable: false`). 열 때는 그런 줄을 쓰지 않고 다시 선택하게 하지만, 사람이 보고 삭제할 수 있어야 한다.
 * `usable` 는 동의만 본다. 새 버전의 `opens` 가 그 주소를 더는 덮지 않아 열 때 다시 묻는 경우는 「쓸 수 있음」으로 남는다.
 */
export interface LinkDefault
{
    readonly key: string;
    readonly subject: PreferenceSubject;
    readonly appId: string;
    /** 설치돼 있으면 앱의 이름. 삭제한 앱이면 없다 */
    readonly appName?: string;
    /** 지금도 이 앱이 링크나 파일을 열 수 있는가(설치돼 있고 「드라이브 링크 열기」에 동의했다) */
    readonly usable: boolean;
    readonly updatedAt: string;
}

export const linkDefaultsOf = async (config: KernelConfig): Promise<ReadonlyArray<LinkDefault>> =>
{
    const person = personOf(config);

    if (person === undefined)
    {
        return [];
    }

    return Promise.all((await config.store.listLinkPreferences(config.tenantId, person.userId)).map(async (row): Promise<LinkDefault> =>
    {
        const app = await getApp(row.appId, config);
        const usable = app !== undefined && (await grantedPermissions(app, config)).includes("drive.open");

        return { key: row.key, subject: preferenceSubject(row.key), appId: row.appId, ...(app === undefined ? {} : { appName: app.name }), usable, updatedAt: row.updatedAt };
    }));
};

/** 그 사람의 기억 한 줄을 삭제한다. 삭제한 줄이 있었으면 `true` 다 */
export const clearLinkDefault = async (key: string, config: KernelConfig): Promise<boolean> =>
{
    const person = personOf(config);

    return person === undefined ? false : config.store.deleteLinkPreference(config.tenantId, person.userId, key);
};
