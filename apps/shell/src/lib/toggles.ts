import { Schema } from "effect";

/**
 * 입력칸 「+」 메뉴의 「앱 ▸」(2026-11-11,
 * `docs/decisions/2026-11-11-앱과-스킬은-설치-연결-켜기의-세-층이고-자리마다-끈-것만-적는다.md`). 창구의 모양과 메뉴의 줄을 짓는 규칙이다.
 * 설치하는 단위는 앱 하나이고 앱은 커넥터를 하나까지, 스킬을 여럿 든다. 메뉴는 앱마다 한 줄이고 켜진 앱의 줄 아래에 그 앱의 스킬이 선다(`appGroups`).
 *
 * ⚠ 후보는 조직이 설치한 것 모두이고(커널의 `dmToggles` · `channelToggles`) 기본은 켜짐이다. DM 에서 끈 것은 그 배포와의 DM 과 그 DM 의 스레드에만,
 *    채널에서 끈 것은 그 채널의 모든 턴에 걸린다. 채널의 줄은 채널 설정(팀 설정 · 프로젝트의 「연결」 창)에 서고 입력칸 「+」 메뉴에는 서지 않는다.
 * ⚠ 화면에서는 「플러그인」이 아니라 「스킬」이라 호출한다.
 */
export const ToggleKind = Schema.Literals(["app", "skill"]);

export type ToggleKind = typeof ToggleKind.Type;

export const ToggleRow = Schema.Struct({
    kind: ToggleKind,
    id: Schema.String,
    name: Schema.String,
    on: Schema.Boolean,
    needsConnect: Schema.optionalKey(Schema.Boolean),
    /** 스킬이 든 앱의 번호. 스킬 줄에만 있다 */
    appId: Schema.optionalKey(Schema.String),
});

export type ToggleRow = typeof ToggleRow.Type;

export const Toggles = Schema.Struct({
    instanceId: Schema.String,
    apps: Schema.Array(ToggleRow),
    skills: Schema.Array(ToggleRow),
});

export type Toggles = typeof Toggles.Type;

/** 채널의 켜기 설정. 채널 하나에 하나이고, 채널의 목적을 고칠 수 있는 사람만 바꾼다(`editable`) */
export const ChannelToggles = Schema.Struct({
    editable: Schema.Boolean,
    apps: Schema.Array(ToggleRow),
    skills: Schema.Array(ToggleRow),
});

export type ChannelToggles = typeof ChannelToggles.Type;

/** 메뉴의 줄 하나. `connect` 면 스위치 대신 「연결 필요」가 서고 누르면 커넥터 관리로 간다 */
export interface MenuRow
{
    readonly kind: ToggleKind;
    readonly id: string;
    readonly name: string;
    readonly state: "on" | "off" | "connect";
    /** 바꿀 수 없는 사람에게 선 줄. 스위치가 읽기 전용이다 */
    readonly locked: boolean;
}

/** 메뉴 · 채널 설정의 줄. 이름 차례이고, 연결이 필요한 앱은 켜짐과 상관없이 「연결 필요」다. `editable` 이 거짓이면 모두 읽기 전용이다 */
export const menuRows = (rows: ReadonlyArray<ToggleRow>, editable = true): ReadonlyArray<MenuRow> =>
    [...rows]
        .sort((left, right) => left.name.localeCompare(right.name, "ko") || left.id.localeCompare(right.id))
        .map((row) => ({ kind: row.kind, id: row.id, name: row.name, state: row.needsConnect === true ? "connect" : row.on ? "on" : "off", locked: !editable }));

/** 「앱 ▸」의 묶음 하나. 앱의 줄과 그 아래 스킬 줄이다. `app` 이 `null` 이면 든 앱의 줄이 없는 스킬을 모은 맨 끝 묶음이다 */
export interface AppGroup
{
    readonly app: MenuRow | null;
    readonly skills: ReadonlyArray<MenuRow>;
}

/**
 * 「앱 ▸」 메뉴 · 채널 설정의 묶음. 앱은 이름 차례이고, 스킬은 든 앱(`appId`)의 줄 아래에 이름 차례로 선다.
 *
 * ⚠ 끈 앱의 스킬은 서지 않는다. 창구도 켜진 앱의 스킬만 주지만, 앱을 끈 직후 먼저 그린 목록에는 스킬이 남아 있어 여기서도 거른다.
 *    「연결 필요」인 앱은 켜짐이 그대로라 스킬이 선다. 스킬은 커넥터의 연결 없이도 실린다.
 * ⚠ 든 앱의 줄이 없는 스킬은 맨 끝에 묶음 하나로 모인다.
 */
export const appGroups = (toggles: { readonly apps: ReadonlyArray<ToggleRow>; readonly skills: ReadonlyArray<ToggleRow> }, editable = true): ReadonlyArray<AppGroup> =>
{
    const skills = menuRows(toggles.skills, editable);
    const appOf = new Map(toggles.skills.map((row) => [row.id, row.appId]));
    const apps = new Map(toggles.apps.map((row) => [row.id, row]));
    const skillsOf = (appId: string): ReadonlyArray<MenuRow> => skills.filter((row) => appOf.get(row.id) === appId);
    const groups = menuRows(toggles.apps, editable).map((app): AppGroup => ({ app, skills: apps.get(app.id)?.on === true ? skillsOf(app.id) : [] }));
    const loose = skills.filter((row) =>
    {
        const appId = appOf.get(row.id);

        return appId === undefined || !apps.has(appId);
    });

    return loose.length === 0 ? groups : [...groups, { app: null, skills: loose }];
};

/** 스위치 하나를 바꾼 목록. 창구의 답을 기다리지 않고 먼저 그린다. 연결이 필요한 줄 · 없는 줄이면 그대로다 */
export const withToggle = <T extends { readonly apps: ReadonlyArray<ToggleRow>; readonly skills: ReadonlyArray<ToggleRow> }>(toggles: T, item: { readonly kind: ToggleKind; readonly id: string }, on: boolean): T =>
{
    const key = item.kind === "app" ? "apps" : "skills";
    const rows = toggles[key];
    const found = rows.find((row) => row.id === item.id);

    if (found === undefined || found.needsConnect === true)
    {
        return toggles;
    }

    return { ...toggles, [key]: rows.map((row) => (row.id === item.id ? { ...row, on } : row)) };
};
