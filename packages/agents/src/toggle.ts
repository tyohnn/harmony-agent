/**
 * 자리마다 끈 커넥터(앱)와 스킬(2026-11-11, `docs/decisions/2026-11-11-앱과-스킬은-설치-연결-켜기의-세-층이고-자리마다-끈-것만-적는다.md`).
 *
 * ⚠ **세 층이다.** 설치(이 조직에서 쓸 수 있다, 조직 소유자) · 연결(누구의 계정으로 들어가나) · 켜기(이 세션에서 쓰나). 이 파일은 켜기다.
 *    에이전트 정의(에이전트 정의의 MCP 서버 · 스킬 필터)는 그 에이전트의 일부라 켜기의 대상이 아니다.
 * ⚠ **기본은 켜짐이다.** DB 에는 끈 것만 (조직, 자리, 종류, 번호)로 적고, 적은 적 없는 것은 켜진 것이다. 새로 설치한 것은 켜진 채로 선다.
 * ⚠ 자리는 DM(고용한 에이전트 × 사람, 그 DM 의 스레드도)과 채널(팀 · 프로젝트, 채널 하나에 설정 하나)이다(`ToggleSeat`). 누가 바꾸는지는 커널이 정한다.
 * ⚠ 번호는 앱이면 앱 번호, 스킬이면 SDK 가 호출하는 이름이다(설치한 앱의 스킬 `<앱 번호>:<스킬 이름>` · 독립 스킬 `org:<이름>`).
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

/** 켜기의 자리. DM 은 (고용한 에이전트, 사람)마다, 채널은 채널마다 하나다 */
export type ToggleSeat =
    | { readonly kind: "dm"; readonly instanceId: string; readonly userId: string }
    | { readonly kind: "team"; readonly teamId: string }
    | { readonly kind: "project"; readonly projectId: string };

/** DB 에 적는 자리의 키(`dm:<고용한 에이전트>:<사람>` · `team:<팀>` · `project:<프로젝트>`). 마이그레이션의 `turned_off_seat_check` 와 짝이다 */
export const toggleSeatKey = (seat: ToggleSeat): string =>
{
    switch (seat.kind)
    {
        case "dm":
            return `dm:${seat.instanceId}:${seat.userId}`;
        case "team":
            return `team:${seat.teamId}`;
        case "project":
            return `project:${seat.projectId}`;
    }
};

/** 번호의 상한. 마이그레이션(`20261111003000_turned_off.sql`)의 `turned_off_item_check` 와 짝이다 */
export const TOGGLE_ID_LIMIT = 400;

/** 끈 줄을 종류마다 모은다 */
export const turnedOffOf = (items: ReadonlyArray<ToggleItem>): TurnedOff => ({
    apps: new Set(items.flatMap((item) => (item.kind === "app" ? [item.id] : []))),
    skills: new Set(items.flatMap((item) => (item.kind === "skill" ? [item.id] : []))),
});

/**
 * 끈 스킬을 뺀 그 턴의 SDK 스킬 필터. `filter` 는 에이전트 정의가 정한 필터(없으면 필터 없음), `loaded` 는 그 턴에 플러그인으로 실린 스킬의 이름이다.
 *
 * ⚠ **에이전트 정의가 필터를 적었으면 그대로 둔다.** 에이전트 정의는 그 에이전트의 일부라 켜기의 대상이 아니다.
 * ⚠ 필터가 없던 턴(하모니처럼 에이전트 정의에 스킬이 없는 고용한 에이전트)은 실린 스킬 가운데 끈 것이 있을 때만 끈 것을 뺀 필터를 둔다. 끈 것이 없는데 필터를 새로 두면
 *    실린 것 밖의 스킬(기본 제공)까지 가려진다.
 */
export const narrowSkills = (filter: ReadonlyArray<string> | undefined, loaded: ReadonlyArray<string>, off: ReadonlySet<string>): ReadonlyArray<string> | undefined =>
{
    if (filter !== undefined || !loaded.some((name) => off.has(name)))
    {
        return filter;
    }

    return loaded.filter((name) => !off.has(name));
};
