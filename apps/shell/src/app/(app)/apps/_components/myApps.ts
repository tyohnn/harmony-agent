import { keyAction, showsLogin, type ConnectionInfo } from "@/components/apps/connection";
import type { InstalledApp } from "@/lib/installedApps";
import type { OrgAppView } from "@/lib/orgAppsApi";
import { paths } from "@/lib/paths";

import { hostOf } from "./appMeta";

/**
 * 「앱」의 내 앱(2026-11-16, 2026-11-17 에 실물 Claude 의 플러그인 화면을 따라 다시 짰다)은 설치한 것을 한 목록으로 보인다:
 * 조직 앱(커넥터 없는 것도) · 커넥터 · 스토어 앱 · 붙여 넣은 앱.
 *
 * ⚠ 줄의 회색 글은 「무엇이 들었나 · 출처」다. 무엇이 들었나는 커넥터가 있는지와 스킬의 수로 정하고(`contentOf`), 출처는 스토어 앱이면 만든 곳의 이름,
 *    조직 앱이면 「우리 조직」(내가 만들었으면 「내가 만듦」), 커넥터면 「기본 제공」 · 「내 커넥터」, 붙여 넣은 앱이면 서버의 호스트다.
 * ⚠ 커넥터를 이은 조직 앱은 설치한 앱의 목록(`GET /api/apps`)에도 선다. 같은 번호는 조직 앱의 줄 하나로 접고, 설치한 줄의 연결 · 로고를 그 줄에 붙인다.
 * ⚠ 줄마다 형편(`Standing`)이 있다. 연결이 끝났으면 「확인이 필요해요」, 연결하지 않았으면 「비활성화」, 나머지는 「활성화」다.
 */
export type AppContent = "connector" | "skills" | "both" | "none";

export const CONTENT_LABELS: Readonly<Record<AppContent, string>> = {
    connector: "커넥터",
    skills: "스킬",
    both: "커넥터와 스킬",
    none: "앱",
};

/** 앱에 무엇이 들었나. 커넥터도 스킬도 없으면(커넥터를 잇지 않은 빈 조직 앱) `none` 이다 */
export const contentOf = (input: { readonly connector: boolean; readonly skills: number }): AppContent =>
{
    if (input.connector)
    {
        return input.skills > 0 ? "both" : "connector";
    }

    return input.skills > 0 ? "skills" : "none";
};

/** 갈래 칩(`?kind=`). 커넥터는 커넥터가 든 앱, 스킬은 스킬이 든 앱이고 둘 다 든 앱은 두 칩에 함께 선다 */
export type KindChip = "connectors" | "skills" | undefined;

export const matchesChip = (content: AppContent, chip: KindChip): boolean =>
{
    switch (chip)
    {
        case "connectors":
            return content === "connector" || content === "both";
        case "skills":
            return content === "skills" || content === "both";
        default:
            return true;
    }
};

const DOT = " · ";

const joined = (parts: ReadonlyArray<string | undefined>): string => parts.filter((part): part is string => part !== undefined && part.trim() !== "").join(DOT);

/** 줄의 회색 글: 「커넥터와 스킬 · 아크미」 */
export const appLine = (content: AppContent, source: string | undefined): string => joined([CONTENT_LABELS[content], source]);

/** 조직 앱의 출처. 보는 사람이 만들었으면 「내가 만듦」이다 */
export const orgSource = (createdBy: string, viewer: string | undefined): string => (viewer !== undefined && createdBy === viewer ? "내가 만듦" : "우리 조직");

/** 조직 앱 상세 머리의 회색 글: 「조직 앱 · 스킬 3개」. 스킬이 없으면 「조직 앱」이다 */
export const orgAppSubtitle = (skills: number): string => joined(["조직 앱", skills === 0 ? undefined : `스킬 ${skills}개`]);

export type Standing = "attention" | "on" | "off";

/**
 * 줄의 형편. 커넥터가 없거나 지켜지지 않는 앱(연결할 것이 없다) · 연결 상태를 읽지 못한 앱은 활성화이다.
 * 연결이 끝났으면(다시 연결해야 하면) 확인이 필요하고, 아직 연결하지 않았으면 비활성화이다.
 */
export const standingOf = (connector: boolean, info: Pick<ConnectionInfo, "state" | "protected"> | undefined): Standing =>
{
    if (!connector || info === undefined || !info.protected)
    {
        return "on";
    }

    return info.state === "needs-reconnect" ? "attention" : info.state === "not-connected" ? "off" : "on";
};

type Installed = { readonly app: InstalledApp; readonly connection: ConnectionInfo | undefined };

interface RowBase<I extends Installed>
{
    readonly id: string;
    readonly name: string;
    readonly content: AppContent;
    readonly line: string;
    /** 스토어 · 커넥터 카탈로그에서 받은 앱이라 이름 옆에 확인 표시가 선다 */
    readonly verified: boolean;
    readonly standing: Standing;
    /** 이름이 가는 상세: 조직 앱 · 스토어 앱 · 커넥터의 상세, 그 밖은 설치한 앱 하나(`/apps/installed/<번호>`) */
    readonly href: string;
    readonly installed: I | undefined;
}

export type MyAppRow<I extends Installed> =
    | (RowBase<I> & { readonly origin: "org"; readonly org: OrgAppView })
    | (RowBase<I> & { readonly origin: "installed"; readonly installed: I });

/** 출처의 이름을 지을 때 쓰는 값. 스토어 앱의 만든 곳(앱 번호 → 이름)과 보는 사람 */
export interface SourceHints
{
    readonly publishers: Readonly<Record<string, string>>;
    readonly viewer: string | undefined;
    /** 커넥터로 세운 연결의 앱 번호 → 커넥터의 슬러그. 없으면 설치한 앱 하나의 상세로 간다 */
    readonly connectorSlugs?: Readonly<Record<string, string>>;
}

/** 설치한 줄의 상세 주소 */
export const installedHref = (app: Pick<InstalledApp, "id" | "kind">, hints: SourceHints): string =>
{
    const slug = hints.connectorSlugs?.[app.id];

    switch (app.kind)
    {
        case "listing":
        case "version":
            return paths.app(app.id);
        case "connector":
            return slug === undefined ? paths.installedApp(app.id) : paths.connector(slug);
        default:
            return paths.installedApp(app.id);
    }
};

/** 설치한 줄의 출처 */
export const installedSource = (app: Pick<InstalledApp, "id" | "kind" | "server">, hints: SourceHints, mine: boolean): string | undefined =>
{
    switch (app.kind)
    {
        case "connector":
            return mine ? "내 커넥터" : "기본 제공";
        case "listing":
        case "version":
            return hints.publishers[app.id];
        default:
            return hostOf(app.server.url);
    }
};

const VERIFIED: ReadonlyArray<InstalledApp["kind"]> = ["connector", "listing", "version"];

/** 차례: 확인이 필요한 줄 → 활성화 → 비활성화. 같은 형편에서는 이름의 가나다(알파벳) 차례다(실물 Claude 의 플러그인 목록) */
const RANK: Readonly<Record<Standing, number>> = { attention: 0, on: 1, off: 2 };

export const byName = (a: { readonly name: string }, b: { readonly name: string }): number => a.name.localeCompare(b.name, "ko");

export const myAppRows = <I extends Installed>(installed: ReadonlyArray<I>, orgApps: ReadonlyArray<OrgAppView>, hints: SourceHints = { publishers: {}, viewer: undefined }, myConnectors: ReadonlySet<string> = new Set()): ReadonlyArray<MyAppRow<I>> =>
{
    const orgIds = new Set(orgApps.map((org) => org.id));
    const rows: ReadonlyArray<MyAppRow<I>> = [
        ...orgApps.map((org): MyAppRow<I> =>
        {
            const found = installed.find((row) => row.app.id === org.id);
            const content = contentOf({ connector: org.connected, skills: org.skills });

            return { origin: "org", id: org.id, name: org.name, content, line: appLine(content, orgSource(org.createdBy, hints.viewer)), verified: false, standing: standingOf(org.connected, found?.connection), href: paths.orgApp(org.id), org, installed: found };
        }),
        ...installed
            .filter((row) => !orgIds.has(row.app.id) && row.app.kind !== "org")
            .map((row): MyAppRow<I> =>
            {
                const content = contentOf({ connector: true, skills: row.app.skills?.length ?? 0 });

                return {
                    origin: "installed",
                    id: row.app.id,
                    name: row.app.name,
                    content,
                    line: appLine(content, installedSource(row.app, hints, myConnectors.has(row.app.id))),
                    verified: VERIFIED.includes(row.app.kind),
                    standing: standingOf(true, row.connection),
                    href: installedHref(row.app, hints),
                    installed: row,
                };
            }),
    ];

    return [...rows].sort((a, b) => RANK[a.standing] - RANK[b.standing] || byName(a, b));
};

/** 칩과 검색(이름)으로 거른다 */
export const filterRows = <R extends { readonly name: string; readonly content: AppContent }>(rows: ReadonlyArray<R>, chip: KindChip, query: string): ReadonlyArray<R> =>
{
    const needle = query.trim().toLowerCase();

    return rows.filter((row) => matchesChip(row.content, chip) && (needle === "" || row.name.toLowerCase().includes(needle)));
};

/** 「앱」 첫 화면의 「내 앱」에 서는 줄 수 */
export const INDEX_ROWS = 4;

/** 넘친 줄의 회색 한 줄: 「노션, 리니어, 버셀 외 12개」. 넘친 것이 없으면 `undefined` 다 */
export const overflowLine = (names: ReadonlyArray<string>, named = 3): string | undefined =>
{
    if (names.length === 0)
    {
        return undefined;
    }

    const shown = names.slice(0, named).join(", ");

    return names.length <= named ? shown : `${shown} 외 ${names.length - named}개`;
};

/** 「내 앱」 모두 보기의 묶음: 확인이 필요해요 · 활성화(커넥터만인 앱 · 다른 앱) · 비활성화 */
export interface MyAppSections<R>
{
    readonly attention: ReadonlyArray<R>;
    readonly connectors: ReadonlyArray<R>;
    readonly others: ReadonlyArray<R>;
    readonly off: ReadonlyArray<R>;
}

export const myAppSections = <R extends { readonly content: AppContent; readonly standing: Standing }>(rows: ReadonlyArray<R>): MyAppSections<R> => ({
    attention: rows.filter((row) => row.standing === "attention"),
    connectors: rows.filter((row) => row.standing === "on" && row.content === "connector"),
    others: rows.filter((row) => row.standing === "on" && row.content !== "connector"),
    off: rows.filter((row) => row.standing === "off"),
});

/** 스토어의 값에서 줄의 출처를 지을 힌트: 스토어 앱의 만든 곳(앱 번호 → 이름)과 내가 등록한 커넥터의 연결 번호 */
export const sourceHintsOf = (
    storeApps: ReadonlyArray<{ readonly listing: { readonly slug: string }; readonly publisherName: string }> | undefined,
    storeConnectors: ReadonlyArray<{ readonly mine: boolean; readonly connector: { readonly slug: string }; readonly connections: ReadonlyArray<{ readonly appId: string }> }> | undefined,
    viewer: string | undefined,
): { readonly hints: SourceHints; readonly myConnectors: ReadonlySet<string> } => ({
    hints: {
        publishers: Object.fromEntries((storeApps ?? []).map((row) => [row.listing.slug, row.publisherName])),
        viewer,
        connectorSlugs: Object.fromEntries((storeConnectors ?? []).flatMap((row) => row.connections.map((connection) => [connection.appId, row.connector.slug]))),
    },
    myConnectors: new Set((storeConnectors ?? []).filter((row) => row.mine).flatMap((row) => row.connections.map((connection) => connection.appId))),
});

/**
 * 줄의 오른쪽에 서는 것(2026-11-17, 실물 Claude 의 줄). 할 일이 있는 줄에만 배지 하나와 단추 하나가 선다:
 * 확인이 필요해요는 「로그인 만료」와 「다시 연결」, 비활성화은 「연결하기」. 단추는 로그인(OAuth)으로 연결하고, 키만 받는 앱이면 API 키 창을 연다.
 * 「API 키 넣기」 · 「API 키 바꾸기」와 「연결 끊기」는 `···` 에 선다. 조직 전체 연결을 맺고 끊을 수 없는 사람에게는 단추도 메뉴도 서지 않는다.
 */
export interface RowAction
{
    readonly badge?: "로그인 만료";
    readonly button?: { readonly label: "다시 연결" | "연결하기"; readonly via: "oauth" | "key" };
    /** `···` 의 키 항목 글 */
    readonly keyLabel?: string;
    /** `···` 에 「연결 끊기」가 서는가 */
    readonly disconnect: boolean;
}

export const rowActionOf = (standing: Standing, info: ConnectionInfo | undefined): RowAction =>
{
    if (info === undefined || !info.protected)
    {
        return { disconnect: false };
    }

    const badge = standing === "attention" ? { badge: "로그인 만료" as const } : {};

    if (info.manageable === false)
    {
        return { ...badge, disconnect: false };
    }

    const login = showsLogin(info);
    const key = keyAction(info);
    const button = standing === "on" ? {} : { button: { label: standing === "attention" ? "다시 연결" as const : "연결하기" as const, via: login ? "oauth" as const : "key" as const } };
    const keyLabel = key === undefined || (!login && standing !== "on") ? {} : { keyLabel: key };

    return { ...badge, ...button, ...keyLabel, disconnect: info.state === "connected" };
};
