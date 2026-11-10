import { appSkillKey, skillKey, type NewSkillCall } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import type { KernelConfig } from "./config";

/**
 * 스킬 호출 기록(2026-11-10). 모델이 Agent SDK 의 `Skill` 도구로 스킬을 부르면 한 줄을 장부에 적는다. 스킬 상세의 「도입률」 · 「활동」과
 * 탐색의 「많이 사용됨」이 센다.
 *
 * ⚠ 하위 에이전트의 호출(`parentToolUseId` 가 있는 것)은 적지 않는다. 사람이 부린 한 번에 한 줄이다.
 * ⚠ 앱의 스킬은 `<앱 번호>:<이름>` 이라 앱 열쇠(`app:<앱 번호>`)로, 이름만 있으면 이 조직의 독립 스킬을 이름으로 찾아 `skill:<번호>` 로 적는다.
 *    어느 쪽도 아니면(SDK 가 기본으로 주는 스킬) 적지 않는다.
 * ⚠ 말이나 인자는 적지 않는다. 부른 사람의 번호만 적고, 사람 없이 도는 길(일정)은 번호 없이 적는다.
 */
type Config = Pick<KernelConfig, "tenantId" | "principal"> & { readonly store: Pick<KernelConfig["store"], "listSkills" | "recordSkillCall"> };

/** `Skill` 도구 호출이면 모델이 넘긴 스킬 이름 */
export const calledSkill = (event: SessionEvent): string | undefined =>
{
    if (event.kind !== "tool.called" || event.name !== "Skill" || event.parentToolUseId !== undefined)
    {
        return undefined;
    }

    const name = event.input.skill ?? event.input.command;

    return typeof name === "string" && name.trim() !== "" ? name.trim().replace(/^\//, "") : undefined;
};

export const recordSkillCall = async (config: Config, event: SessionEvent, at: string): Promise<void> =>
{
    const called = calledSkill(event);

    if (called === undefined || event.kind !== "tool.called")
    {
        return;
    }

    const own = appSkillKey(called) ?? await (async (): Promise<string | undefined> =>
    {
        const skill = (await config.store.listSkills(config.tenantId, { archived: false })).find((each) => each.name === called);

        return skill === undefined ? undefined : skillKey({ kind: "skill", skillId: skill.id });
    })();

    if (own === undefined)
    {
        return;
    }

    const call: NewSkillCall = { id: crypto.randomUUID(), skill: own, ...(config.principal.kind === "person" ? { userId: config.principal.userId } : {}), at };

    await config.store.recordSkillCall(config.tenantId, call);
};
