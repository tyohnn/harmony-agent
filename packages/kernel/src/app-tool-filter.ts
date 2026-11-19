import type { AppManifest, ToolPolicy } from "@os-playground/apps";

import type { KernelConfig } from "./config";
import { myInstallation } from "./installations";


/**
 * 스토어의 목록으로 설치한 앱의 보일 도구(7c-4)와 조직이 막은 도구(2026-11-08). 하루 한 번의 다시 스캔에서 검사에 걸린 새 도구는 보류되어, 모델 길과
 * 화면 길 모두에서 보이지 않는다(`app-listings.ts` 의 `rescanListings`). 조직의 소유자가 「막기」로 정한 도구(`tool-permissions.ts`)도 같은 길로 빠진다.
 *
 * ⚠ 앱을 삭제해도 도구 정책 줄은 남는다(`removeApp`). 같은 번호로 다시 설치하면 조직의 한계가 그대로 걸린다.
 * ⚠ 이 파일은 DB 만 읽는다. `apps.ts` · `widget-calls.ts` · `app-turn.ts` 가 함께 쓰므로 그 모듈들을 들이지 않는다(실행되고 실행되는 들임을 막는다).
 * ⚠ 목록으로 설치하지 않았거나 목록에 보일 도구가 없고 막은 도구도 없으면 거르지 않는다(`undefined`).
 */
export const toolFilterOf = async (app: Pick<AppManifest, "id">, config: KernelConfig, policies?: Readonly<Record<string, ToolPolicy>>): Promise<((name: string) => boolean) | undefined> =>
{
    const installation = await myInstallation(app.id, config);
    const blocked = new Set(Object.entries(policies ?? Object.fromEntries((await config.store.listToolPermissions(config.tenantId, app.id)).map((row) => [row.tool, row.policy]))).filter(([, policy]) => policy === "block").map(([tool]) => tool));
    const approved = installation?.source?.kind !== "listing" ? undefined : (await config.store.getListing(installation.source.listingId))?.approvedTools;

    if (approved === undefined && blocked.size === 0)
    {
        return undefined;
    }

    return (name) => !blocked.has(name) && (approved === undefined || approved.includes(name));
};
