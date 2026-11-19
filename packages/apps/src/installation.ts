import type { BundleRead } from "./bundle";
import { decodeManifest, type AppManifest, type StoredManifest } from "./manifest";

/**
 * 설치의 출처(7c). 커넥터로 설치했으면 커넥터와 채운 주소를, 스토어의 앱이면 목록과 버전을, 개발자가 게시 전에 써 보는 버전이면 패키지와 버전을,
 * 조직 앱이면 만든 사람과 보관 여부를, 사람이 올린 플러그인(zip)이면 읽은 패키지와 스킬의 글을, 커스텀 커넥터면 그 주소를 든다.
 * 없으면 2026-11-18 전에 매니페스트를 붙여 넣은 사설 앱이다(그 길은 걷었다, `addedFrom`).
 *
 * ⚠ 매니페스트는 출처에서 지어 낸 것을 그대로 둔다. 커널은 매니페스트만 읽어 지금의 길(동의 · 금고 · 세션)로 실행된다.
 */
export type InstallationSource =
    /** `label` 은 같은 커넥터를 여러 계정으로 설치했을 때 사람이 붙인 연결 이름이다(`connection.ts`) */
    | { readonly kind: "connector"; readonly connectorId: string; readonly values?: Readonly<Record<string, string>>; readonly label?: string }
    | { readonly kind: "listing"; readonly listingId: string; readonly versionId: string }
    /** 개발자가 제 조직에 버전 하나를 설치해 써 보는 것(게시 전). 스토어의 목록과 따로 센다 */
    | { readonly kind: "version"; readonly bundleId: string; readonly versionId: string }
    /**
     * 조직 앱(2026-11-16, `@os-playground/agents` 의 `org-app.ts`). 조직이 만들고 구성원이 스킬을 고친다. 커넥터를 이으면 `connectorId` 와 채운 주소를 들고
     * 매니페스트에 서버가 선다. 보관하면 `archived` 이고 줄은 남는다(번호를 다시 쓰지 않는다).
     */
    | { readonly kind: "org"; readonly createdBy: string; readonly archived?: boolean; readonly connectorId?: string; readonly values?: Readonly<Record<string, string>> }
    /**
     * 사람이 올린 플러그인(zip, 2026-11-18). 스토어의 버전처럼 읽은 패키지(`read`)와 스킬의 글(`skillFiles`: 묶음 안의 경로 → 글)을 줄에 함께 둔다.
     * 그 사람의 줄에만 있고 다른 사람과 나누지 않는다. `hash` 는 ZIP 의 SHA-256 이고 스킬 폴더의 이름에 쓴다
     */
    | { readonly kind: "upload"; readonly hash: string; readonly read: BundleRead; readonly skillFiles: Readonly<Record<string, string>> }
    /** 사람이 원격 MCP 서버의 주소로 더한 커스텀 커넥터(2026-11-18). 매니페스트의 서버 주소와 같다 */
    | { readonly kind: "custom"; readonly url: string };

/**
 * 「앱」 화면에서 앱이 온 곳(2026-11-18, `docs/decisions/2026-11-18-앱은-스토어에서-오고-사람이-더하는-것은-업로드와-커스텀-커넥터뿐이다.md`).
 * 모든 앱은 스토어에서 오고, 사람이 직접 더하는 것은 플러그인 업로드(zip)와 커스텀 커넥터 둘뿐이다.
 *
 * ⚠ 조직이 만든 앱(등록 줄 `org`)도 스토어에서 온 앱이다. 조직 전체에 나눠 주는 일은 개발자 콘솔의 몫이라 이 화면에서는 가르지 않는다.
 * ⚠ 개발자가 게시 전에 써 보는 버전(`version`)은 콘솔이 세우는 줄이고, 이 화면에서는 스토어 앱처럼 선다.
 * ⚠ 출처가 없는 옛 줄(매니페스트를 붙여 넣은 앱)은 사람이 서버 주소로 더한 것이라 커스텀 커넥터로 본다.
 */
export type AddedFrom = "store" | "upload" | "custom";

/** 사람이 화면에서 직접 더하는 길. 「추가 ▾」 메뉴의 두 줄이 이 차례다 */
export const SELF_ADDED: ReadonlyArray<Exclude<AddedFrom, "store">> = ["upload", "custom"];

export const addedFrom = (source: InstallationSource | undefined): AddedFrom =>
{
    switch (source?.kind)
    {
        case "upload":
            return "upload";
        case "custom":
        case undefined:
            return "custom";
        default:
            return "store";
    }
};

/**
 * 사람이 추가한 앱 한 줄(2026-11-18, `docs/decisions/2026-11-18-앱과-연결은-사람마다이고-턴은-실행-주체의-것으로-돈다.md`). Store 포트
 * (`@os-playground/agents` 의 `Store`)가 이 모양을 둔다. (조직, 사람, 앱 번호)마다 한 줄이고 추가한 사람의 목록에만 선다.
 *
 * ⚠ 조직 앱(출처 `org`)의 등록 줄도 이 모양이다. 그 줄은 조직의 것이라 `userId` 가 없고 Postgres 는 옛 표(`os.app_installation`)에 둔다. 사람이 조직 앱을
 *    추가하면 그 사람의 줄이 따로 선다.
 *
 * ⚠ 7 · 12단계에는 조직마다 파일 하나(`.sessions/apps.json` · `apps.<조직>.json`)였다. 배포한 창(Vercel)의 함수는 파일을 남기지 않아서
 *    DB 로 옮겼다. 지난 파일은 커널이 처음 읽을 때 DB 로 옮긴다(`legacyAppsOf` 가 그 파일을 읽는다).
 * ⚠ 매니페스트는 설치할 때 검사를 지난 그대로 둔다. 다시 설치하면 매니페스트와 고친 때만 바뀌고 처음 설치한 때는 남는다.
 */
export interface AppInstallation
{
    readonly tenantId: string;
    /** 추가한 사람. 사람의 줄에는 늘 있고, 조직 앱의 등록 줄에는 없다 */
    readonly userId?: string;
    /** 서버가 없을 수 있다(조직 앱). MCP 의 길은 `decodeManifest` 를 지난 `AppManifest` 만 받는다 */
    readonly manifest: StoredManifest;
    readonly source?: InstallationSource;
    /** 처음 설치한 때. 목록은 이 턴이다 */
    readonly installedAt: string;
    readonly updatedAt: string;
}

/** 설치할 때 받는 칸 */
export interface NewAppInstallation
{
    readonly manifest: StoredManifest;
    /** 주지 않으면 사설 앱이다. 다시 설치하면 받은 것으로 바꾼다 */
    readonly source?: InstallationSource;
    readonly now: string;
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * 지난 파일(`{ apps: [...] }`)의 앱. 읽지 못하는 줄은 버린다. 같은 번호가 여럿이면 뒤의 것(나중에 다시 설치한 것)을 그 자리에 둔다.
 * 지난 파일은 다시 설치하면 줄을 맨 뒤로 옮겼으므로, 적힌 턴이 곧 설치한 턴이다.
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
