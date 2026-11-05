import { decodeManifest, type AppManifest } from "./manifest";

/**
 * 조직이 설치한 앱 한 줄. 장부의 포트(`@os-playground/agents` 의 `Store`)가 이 모양을 둔다. 테넌트 하나 · 앱 번호 하나에 한 줄이다.
 *
 * ⚠ 7 · 12단계에는 조직마다 파일 하나(`.sessions/apps.json` · `apps.<조직>.json`)였다. 배포한 창(Vercel)의 함수는 파일을 남기지 않아서
 *    장부로 옮겼다. 지난 파일은 커널이 처음 읽을 때 장부로 옮긴다(`legacyAppsOf` 가 그 파일을 읽는다).
 * ⚠ 매니페스트는 설치할 때 검사를 지난 그대로 둔다. 다시 설치하면 매니페스트와 고친 때만 바뀌고 처음 설치한 때는 남는다.
 */
export interface AppInstallation
{
    readonly tenantId: string;
    readonly manifest: AppManifest;
    /** 처음 설치한 때. 목록은 이 차례다 */
    readonly installedAt: string;
    readonly updatedAt: string;
}

/** 설치할 때 받는 칸 */
export interface NewAppInstallation
{
    readonly manifest: AppManifest;
    readonly now: string;
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * 지난 파일(`{ apps: [...] }`)의 앱. 읽지 못하는 줄은 버린다. 같은 번호가 여럿이면 뒤의 것(나중에 다시 설치한 것)을 그 자리에 둔다.
 * 지난 파일은 다시 설치하면 줄을 맨 뒤로 옮겼으므로, 적힌 차례가 곧 설치한 차례다.
 */
export const legacyAppsOf = (body: unknown): ReadonlyArray<AppManifest> =>
{
    const rows: ReadonlyArray<unknown> = isRecord(body) && Array.isArray(body.apps) ? body.apps : [];
    const manifests = rows.flatMap((row) =>
    {
        const result = decodeManifest(row);

        return result.ok ? [result.manifest] : [];
    });

    return manifests.filter((manifest, index) => !manifests.slice(index + 1).some((later) => later.id === manifest.id));
};
