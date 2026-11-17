import { Schema } from "effect";

/**
 * 입력칸 「+」 메뉴의 「커넥터 ▸」 · 「스킬 ▸」(2026-11-11,
 * `docs/decisions/2026-11-11-앱과-스킬은-설치-연결-켜기의-세-층이고-자리마다-끈-것만-적는다.md`). 창구의 모양과 메뉴의 줄을 짓는 규칙이다.
 *
 * ⚠ 후보는 조직이 설치한 것 모두이고(커널의 `dmToggles` · `channelToggles`) 기본은 켜짐이다. DM 에서 끈 것은 그 배포와의 DM 과 그 DM 의 스레드에만,
 *    채널에서 끈 것은 그 채널의 모든 턴에 걸린다. 채널의 줄은 채널 설정(팀 설정 · 프로젝트의 「연결」 다이얼로그)에 서고 입력칸 「+」 메뉴에는 서지 않는다.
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
