import type { AgentConfig } from "./definition";

/**
 * 에이전트 정의의 스킬을 Agent SDK 의 스킬 필터(`Options.skills`)로 옮긴다.
 *
 * ⚠ **필터는 스킬을 싣지 않고 가리기만 한다.** 실리는 스킬은 설치한 앱의 버전이 플러그인으로 실은 것(`<앱 번호>:<스킬 이름>`)과 클로드 코드가 스스로
 *    찾은 것이다. 에이전트 정의의 목록은 그 가운데 모델에 보일 것을 선택한다. 파일은 디스크에 남아 셸로 읽을 수 있으므로 막는 장치로 쓰지 않는다.
 * ⚠ **에이전트 정의에 스킬이 없으면 필터를 두지 않는다.** 그러면 지금처럼 설치한 앱의 스킬이 모두 실린다. 하나라도 적었으면 적은 것만 보인다. 적은 것이
 *    모두 버려지면 빈 필터를 넘겨, 에이전트 정의가 적지 않은 스킬이 대신 보이지 않게 한다.
 * ⚠ `custom` 은 설치한 앱의 스킬을 `<앱 번호>:<스킬 이름>` 으로 가리킨다. 플러그인의 이름이 앱 번호라서 SDK 가 호출하는 이름과 같다. 이 턴에
 *    실리지 않은 스킬(앱을 설치하지 않았거나, 설치한 버전에 그 스킬이 없다)은 넘기지 않고 `not-installed` 로 돌려준다. 그 꼴이 아니면 `malformed` 다.
 * ⚠ `anthropic` 은 SDK 가 아는 이름(`pdf` 등)을 그대로 넘긴다. 설치한 앱과 상관이 없다.
 * ⚠ `version` 은 보지 않는다. 실리는 버전은 조직이 설치한 버전 하나다.
 */
export type AgentSkill = AgentConfig["skills"][number];

export type DroppedReason = "not-installed" | "malformed";

export interface DroppedSkill
{
    readonly skill: AgentSkill;
    readonly reason: DroppedReason;
}

export interface SkillFilter
{
    /** SDK 의 `skills` 에 넘길 이름. 없으면 필터를 두지 않는다 */
    readonly skills?: ReadonlyArray<string>;
    /** 넘기지 않은 스킬과 그 이유 */
    readonly dropped: ReadonlyArray<DroppedSkill>;
}

const CUSTOM = /^[^:\s]+:[^:\s]+$/;

/** 에이전트 정의의 스킬 하나가 가리키는 SDK 의 이름. 넘기지 않으면 이유를 돌려준다 */
const nameOf = (skill: AgentSkill, loaded: ReadonlySet<string>): { readonly name: string } | { readonly reason: DroppedReason } =>
{
    const id = skill.skill_id.trim();

    if (id === "" || (skill.type === "custom" && !CUSTOM.test(id)))
    {
        return { reason: "malformed" };
    }

    return skill.type === "custom" && !loaded.has(id) ? { reason: "not-installed" } : { name: id };
};

/**
 * 에이전트 정의의 스킬과 이 턴에 실린 설치한 앱의 스킬 이름으로 SDK 의 필터를 짓는다. 같은 이름은 한 번만 싣고 에이전트 정의에 적은 차례를 지킨다.
 */
export const skillFilter = (skills: ReadonlyArray<AgentSkill>, loaded: ReadonlyArray<string>): SkillFilter =>
{
    if (skills.length === 0)
    {
        return { dropped: [] };
    }

    const available = new Set(loaded);
    const names: Array<string> = [];
    const dropped: Array<DroppedSkill> = [];

    for (const skill of skills)
    {
        const named = nameOf(skill, available);

        if ("reason" in named)
        {
            dropped.push({ skill, reason: named.reason });
        }
        else if (!names.includes(named.name))
        {
            names.push(named.name);
        }
    }

    return { skills: names, dropped };
};
