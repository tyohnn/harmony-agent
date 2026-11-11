/**
 * 사람이 DM 의 「+」 메뉴에서 끈 커넥터(앱)와 스킬(2026-11-11,
 * `docs/decisions/2026-11-11-DM-의-커넥터와-스킬은-사람이-끈-것만-장부에-적고-그-사람의-DM-차례에서-뺀다.md`).
 *
 * ⚠ **기본은 켜짐이다.** 장부에는 끈 것만 (조직, 사람, 종류, 번호)로 적고, 적은 적 없는 것은 켜진 것이다. 새로 설치한 것은 켜진 채로 선다.
 * ⚠ 번호는 앱이면 앱 번호, 스킬이면 SDK 가 부르는 이름이다(설치한 앱의 스킬 `<앱 번호>:<스킬 이름>` · 독립 스킬 `org:<이름>`).
 * ⚠ 끈 목록은 그 사람의 DM · DM 스레드 차례만 좁힌다. 채널의 차례는 누가 무엇을 껐든 그대로 싣는다. 어느 차례에 거는지는 커널이 정한다.
 */
export type ToggleKind = "app" | "skill";

export interface ToggleItem
{
    readonly kind: ToggleKind;
    readonly id: string;
}

export interface TurnedOff
{
    readonly apps: ReadonlySet<string>;
    readonly skills: ReadonlySet<string>;
}

/** 번호의 상한. 마이그레이션(`20261111002000_turned_off.sql`)의 `turned_off_item_check` 와 짝이다 */
export const TOGGLE_ID_LIMIT = 400;

/** 끈 줄을 종류마다 모은다 */
export const turnedOffOf = (items: ReadonlyArray<ToggleItem>): TurnedOff => ({
    apps: new Set(items.flatMap((item) => (item.kind === "app" ? [item.id] : []))),
    skills: new Set(items.flatMap((item) => (item.kind === "skill" ? [item.id] : []))),
});

/**
 * 끈 스킬을 뺀 그 차례의 SDK 스킬 필터. `filter` 는 정의가 정한 필터(없으면 필터 없음), `loaded` 는 그 차례에 플러그인으로 실린 스킬의 이름이다.
 *
 * ⚠ 실린 스킬 가운데 끈 것이 없으면 필터를 그대로 돌려준다. 필터가 없던 차례에 필터를 새로 두면 실린 것 밖의 스킬까지 가려지기 때문이다.
 * ⚠ 필터가 없던 차례(하모니처럼 정의에 스킬이 없는 배포)는 실린 스킬에서 끈 것만 뺀 필터를 둔다. 끈 것이 모두라면 빈 필터다.
 */
export const narrowSkills = (filter: ReadonlyArray<string> | undefined, loaded: ReadonlyArray<string>, off: ReadonlySet<string>): ReadonlyArray<string> | undefined =>
{
    if (!loaded.some((name) => off.has(name)))
    {
        return filter;
    }

    return (filter ?? loaded).filter((name) => !off.has(name));
};
