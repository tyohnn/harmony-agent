import type { SkillFileRow } from "@/lib/skillsApi";

import type { AppDetail } from "./loadAppDetail";

/**
 * 앱 상세(`/apps/<번호>`, 2026-11-17)의 규칙. 머리(레이아웃)와 탭(페이지)이 같은 값으로 묻는다: 추가했는지 · 어느 탭이 서는지 · 「파일」 탭의 파일 나무 ·
 * 주소의 탭과 파일 · 커넥터 줄의 「로그인」 글.
 *
 * ⚠ 탭은 주소의 아래 마디다(`/permissions` · `/files/<경로>`). `?tab=` 은 쓰지 않는다.
 * ⚠ 「권한」은 추가한 앱 가운데 다룰 것(커넥터의 도구 · 허용한 권한 · 에이전트 계정)이 있는 앱에만 선다. 추가하기 전의 동의는 「추가」 창이 받는다.
 * ⚠ 「파일」은 파일이 있는 앱에만 서고 이름에 파일 수가 붙는다(「파일 · 13」).
 */
/** 조직의 깃허브 앱이 서는 커넥터 카탈로그의 슬러그(`packages/apps/src/connector-catalog.ts` 의 `github`, `paths.github()`) */
export const GITHUB_APP_SLUG = "github";

export type DetailTab = "overview" | "permissions" | "files";

export interface AppFile
{
    /** 앱 안의 경로(`skills/<이름>/SKILL.md`) */
    readonly path: string;
    /** 글이 함께 실려 왔으면 그 글이다(스토어 앱 · 독립 스킬) */
    readonly content?: string;
    /** 조직 앱의 스킬 파일이면 어느 스킬의 어느 버전인지. 글은 그 버전의 파일 창구가 준다 */
    readonly skill?: { readonly id: string; readonly name: string; readonly version: number; readonly file: SkillFileRow };
}

export interface AppFileSet
{
    /** 버전 줄의 글(「주간 브리핑 1.3.0 · 현재」) */
    readonly label: string;
    readonly files: ReadonlyArray<AppFile>;
}

export interface TabLink
{
    readonly tab: DetailTab;
    readonly label: string;
}

interface SkillVersions
{
    readonly id: string;
    readonly name: string;
    readonly archived: boolean;
    readonly current?: number;
    readonly versions: ReadonlyArray<{ readonly version: number; readonly files: ReadonlyArray<SkillFileRow> }>;
}

/** 스킬이 보일 버전. 지금 버전, 승인한 버전이 없으면 가장 새 버전이다 */
export const shownVersion = <V extends { readonly version: number }>(skill: { readonly current?: number; readonly versions: ReadonlyArray<V> }): V | undefined =>
{
    const version = skill.current ?? skill.versions.at(-1)?.version;

    return skill.versions.find((each) => each.version === version);
};

const byPath = (a: AppFile, b: AppFile): number => a.path.localeCompare(b.path);

/** 조직 앱의 파일 나무: 보관하지 않은 스킬마다 보일 버전의 파일을 `skills/<이름>/` 아래에 둔다 */
export const orgFiles = (appName: string, skills: ReadonlyArray<SkillVersions>): AppFileSet => ({
    label: `${appName} · 현재`,
    files: skills
        .filter((skill) => !skill.archived)
        .flatMap((skill) =>
        {
            const version = shownVersion(skill);

            return version === undefined ? [] : version.files.map((file): AppFile => ({ path: `skills/${skill.name}/${file.path}`, skill: { id: skill.id, name: skill.name, version: version.version, file } }));
        })
        .sort(byPath),
});

/** 독립 스킬의 파일은 스킬 폴더 하나라 `skills/<이름>/` 아래에 둔다(다른 앱의 나무와 같은 모양) */
export const standaloneFiles = (name: string, version: number, files: ReadonlyArray<{ readonly path: string; readonly content: string }>): AppFileSet => ({
    label: `${name} v${version} · 현재`,
    files: files.map((file): AppFile => ({ path: `skills/${name}/${file.path}`, content: file.content })).sort(byPath),
});

const nonEmpty = (set: AppFileSet | undefined): AppFileSet | undefined => (set === undefined || set.files.length === 0 ? undefined : set);

/** 「파일」 탭의 파일. 파일이 없거나 읽지 못했으면 `undefined` 이고 탭이 서지 않는다 */
export const filesOf = (detail: AppDetail): AppFileSet | undefined =>
{
    switch (detail.kind)
    {
        case "store":
            return nonEmpty(detail.files === undefined ? undefined : { label: `${detail.page.row.read.displayName} ${detail.files.version} · 현재`, files: [...detail.files.files].sort(byPath) });
        case "standalone":
            return nonEmpty(detail.files === undefined ? undefined : standaloneFiles(detail.files.name, detail.files.version, detail.files.files));
        case "org":
            return nonEmpty(orgFiles(detail.page.detail.name, detail.skills.map((skill) => skill.detail)));
        default:
            return undefined;
    }
};

/** 이 조직이 이미 추가한 앱인가. 조직 앱은 조직이 만든 것이라 늘 추가한 앱이다 */
export const addedOf = (detail: AppDetail): boolean =>
{
    switch (detail.kind)
    {
        case "store":
            return detail.page.row.installed !== undefined;
        case "connector":
            return detail.page.row.installed;
        case "standalone":
            return detail.row.added;
        case "missing":
            return false;
        default:
            return true;
    }
};

/** 「권한」 탭이 서는가: 추가한 앱 가운데 커넥터의 도구 · 허용한 권한 가운데 다룰 것이 있을 때 */
export const permissionsOf = (detail: AppDetail): boolean =>
{
    switch (detail.kind)
    {
        case "store":
        case "connector":
            return addedOf(detail);
        case "org":
            return detail.page.detail.connected;
        case "installed":
            return true;
        default:
            return false;
    }
};

/**
 * 개요에 조직의 「깃허브 앱」 카드가 서는가(2026-12-09, 옛 사용자 지정 › 깃허브). 운영 카탈로그의 `github` 커넥터의 상세일 때만이다.
 * 같은 슬러그를 개발자가 들고 있어도(`publisher`) 서지 않는다.
 */
export const githubAppOf = (connector: { readonly slug: string; readonly owner: { readonly kind: string } }): boolean =>
    connector.slug === GITHUB_APP_SLUG && connector.owner.kind === "platform";

/** 탭 줄. 개요는 늘 맨 앞이고, 권한 · 파일은 설 때만 선다 */
export const tabsFor = (input: { readonly permissions: boolean; readonly files: number | undefined }): ReadonlyArray<TabLink> => [
    { tab: "overview", label: "개요" },
    ...(input.permissions ? [{ tab: "permissions" as const, label: "권한" }] : []),
    ...(input.files === undefined ? [] : [{ tab: "files" as const, label: `파일 · ${input.files}` }]),
];

export const tabsOf = (detail: AppDetail): ReadonlyArray<TabLink> => tabsFor({ permissions: permissionsOf(detail), files: filesOf(detail)?.files.length });

/** 주소에서 지금 탭을 읽는다(`/apps/<번호>/permissions` · `/apps/<번호>/files/…`) */
export const tabOfPath = (pathname: string): DetailTab =>
{
    const [, , , tab] = pathname.split("/");

    return tab === "permissions" ? "permissions" : tab === "files" ? "files" : "overview";
};

const decoded = (segment: string): string =>
{
    try
    {
        return decodeURIComponent(segment);
    }
    catch
    {
        return segment;
    }
};

/** 주소의 파일 경로 마디를 앱 안의 경로로 잇는다. 적힌 마디(`%20`)는 풀고, 비면 `undefined` 다 */
export const pathOfSegments = (segments: ReadonlyArray<string> | undefined): string | undefined =>
    segments === undefined || segments.length === 0 ? undefined : segments.map(decoded).join("/");

/** 연 파일. 주소의 경로가 나무에 있으면 그것, 없으면 첫 `SKILL.md`, 그것도 없으면 첫 파일이다 */
export const chosenFile = (set: AppFileSet, path: string | undefined): AppFile | undefined =>
    set.files.find((file) => file.path === path) ?? set.files.find((file) => file.path.endsWith("/SKILL.md")) ?? set.files[0];

/** 경로가 든 스킬의 이름(`skills/<이름>/…`). 스킬 밖의 파일이면 `undefined` 다 */
export const skillNameOf = (path: string): string | undefined =>
{
    const [root, name, ...rest] = path.split("/");

    return root === "skills" && name !== undefined && name !== "" && rest.length > 0 ? name : undefined;
};

/** 스킬의 첫 파일 주소의 경로(개요의 스킬 줄이 간다) */
export const skillEntryPath = (name: string): string => `skills/${name}/SKILL.md`;

/** 커넥터 줄을 펼친 자리의 「로그인」: 필요 · 필요 없음. 연결 상태를 모르면 카탈로그의 인증 방식으로, 그것도 모르면 `undefined` 다 */
export const signInLabel = (info: { readonly protected: boolean } | undefined, auth?: "none" | "oauth"): string | undefined =>
{
    if (info === undefined)
    {
        return auth === undefined ? undefined : auth === "none" ? "필요 없음" : "필요";
    }

    return info.protected ? "필요" : "필요 없음";
};

/**
 * 「추가」한 뒤 곧바로 로그인으로 가는가(2026-11-17, 실물 Claude 의 Add). 로그인(OAuth)으로 잇는 커넥터면 추가하자마자 인가 화면으로 가고,
 * 돌아오지 않고 나와도 앱은 추가된 채 커넥터 줄에 「연결하기」가 선다. 연결이 필요 없으면 추가만 하고 끝난다.
 */
export const connectsOnAdd = (methods: ReadonlyArray<"oauth">): boolean => methods.includes("oauth");

/**
 * 스토어 앱을 「추가」한 뒤 곧바로 로그인으로 가는가. 커넥터와 같은 규칙(`connectsOnAdd`)을 서버가 실어 준 인증(이은 커넥터의 마지막 스캔)에 건다.
 * 스캔이 로그인을 읽었을 때(`oauth`)만 가고, 열린 서버(`none`)이거나 모르면(`unknown`) 추가만 한다.
 */
export const storeConnectsOnAdd = (auth: "none" | "oauth" | "unknown"): boolean => connectsOnAdd(auth === "oauth" ? ["oauth"] : []);
