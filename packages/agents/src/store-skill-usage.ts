/**
 * Store 포트 가운데 스킬 호출 기록(2026-11-10). 스킬을 호출한 때마다 한 줄을 적고, 「도입률」 · 「활동」 · 「많이 사용됨」을 센다. `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ 호출은 사람 · 조직 · 스킬 · 때만 적는다. 말이나 인자는 적지 않는다. 사람 없이 실행되는 길(배포된 에이전트의 일정)은 `userId` 가 없고 활동에만 센다.
 * ⚠ 스킬은 키 글이다: 앱의 스킬은 `app:<앱 번호>`, 독립 스킬은 `skill:<번호>`(`skillKey`).
 * ⚠ 「많이 사용됨」(`skillPopularity`)만 조직을 가로질러 센다. 앱의 스킬만 세고 조직별 값은 내지 않는다. 나머지는 모두 조직으로 좁힌다.
 */
export interface NewSkillCall
{
    readonly id: string;
    readonly skill: string;
    /** 호출한 사람. 사람 없이 실행되는 길이면 없다 */
    readonly userId?: string;
    readonly at: string;
}

export interface SkillUsage
{
    /** 기간 안에 한 번이라도 호출한 사람 수 */
    readonly adopters: number;
    /** 기간 안의 호출 수 */
    readonly runs: number;
}

export interface SkillUsageStore
{
    recordSkillCall(tenantId: string, call: NewSkillCall): Promise<void>;
    /** 이 조직에서 `since` 이후의 사용. 호출이 없는 스킬은 없다 */
    skillUsage(tenantId: string, skills: ReadonlyArray<string>, since: string): Promise<Readonly<Record<string, SkillUsage>>>;
    /** 모든 조직의 `since` 이후 호출 수. 앱의 스킬(`app:`)만 센다 */
    skillPopularity(since: string): Promise<Readonly<Record<string, number>>>;
}
