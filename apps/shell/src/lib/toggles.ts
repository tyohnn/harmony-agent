import { Schema } from "effect";

/**
 * 입력칸 「+」 메뉴의 「커넥터 ▸」 · 「스킬 ▸」(2026-11-11,
 * `docs/decisions/2026-11-11-DM-의-커넥터와-스킬은-사람이-끈-것만-장부에-적고-그-사람의-DM-차례에서-뺀다.md`). 창구의 모양과 메뉴의 줄을 짓는 규칙이다.
 *
 * ⚠ 후보는 그 사람의 DM 차례가 싣는 것뿐이고(커널의 `dmToggles`), 기본은 켜짐이다. 끈 것은 그 사람의 모든 DM 에 함께 걸린다.
 * ⚠ 화면에서는 「플러그인」이 아니라 「스킬」이라 부른다.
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

/** 메뉴의 줄 하나. `connect` 면 스위치 대신 「연결 필요」가 서고 누르면 커넥터 관리로 간다 */
export interface MenuRow
{
    readonly kind: ToggleKind;
    readonly id: string;
    readonly name: string;
    readonly state: "on" | "off" | "connect";
}

/** 메뉴의 줄. 이름 차례이고, 연결이 필요한 앱은 켜짐과 상관없이 「연결 필요」다 */
export const menuRows = (rows: ReadonlyArray<ToggleRow>): ReadonlyArray<MenuRow> =>
    [...rows]
        .sort((left, right) => left.name.localeCompare(right.name, "ko") || left.id.localeCompare(right.id))
        .map((row) => ({ kind: row.kind, id: row.id, name: row.name, state: row.needsConnect === true ? "connect" : row.on ? "on" : "off" }));

/** 스위치 하나를 바꾼 목록. 창구의 답을 기다리지 않고 먼저 그린다. 연결이 필요한 줄 · 없는 줄이면 그대로다 */
export const withToggle = (toggles: Toggles, item: { readonly kind: ToggleKind; readonly id: string }, on: boolean): Toggles =>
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
