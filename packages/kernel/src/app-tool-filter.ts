import type { AppManifest } from "@os-playground/apps";

import type { KernelConfig } from "./config";

/**
 * 스토어의 목록으로 설치한 앱의 보일 도구(7c-4). 하루 한 번의 다시 스캔에서 검사에 걸린 새 도구는 보류되어, 모델 길과 화면 길 모두에서 보이지 않는다
 * (`app-listings.ts` 의 `rescanListings`).
 *
 * ⚠ 이 파일은 장부만 읽는다. `apps.ts` · `widget-calls.ts` · `app-turn.ts` 가 함께 쓰므로 그 모듈들을 들이지 않는다(돌고 도는 들임을 막는다).
 * ⚠ 목록으로 설치하지 않았거나 목록에 보일 도구가 없으면 거르지 않는다(`undefined`).
 */
export const toolFilterOf = async (app: Pick<AppManifest, "id">, config: KernelConfig): Promise<((name: string) => boolean) | undefined> =>
{
    const installation = await config.store.getAppInstallation(config.tenantId, app.id);

    if (installation?.source?.kind !== "listing")
    {
        return undefined;
    }

    const listing = await config.store.getListing(installation.source.listingId);
    const approved = listing?.approvedTools;

    return approved === undefined ? undefined : (name) => approved.includes(name);
};
