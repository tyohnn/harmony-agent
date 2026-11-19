import { appSkillKey, skillKey, type NewSkillCall } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import type { KernelConfig } from "./config";

/**
 * 스킬 호출 기록(2026-11-10). 모델이 Agent SDK 의 `Skill` 도구로 스킬을 호출하면 한 줄을 DB 에 적는다. 스킬 상세의 「도입률」 · 「활동」과
 * 탐색의 「많이 사용됨」이 센다.
 *
 * ⚠ 하위 에이전트의 호출(`parentToolUseId` 가 있는 것)은 적지 않는다. 사람이 부린 한 번에 한 줄이다.
 * ⚠ 앱의 스킬은 `<앱 번호>:<이름>` 이라 앱 키(`app:<앱 번호>`)로 적되, 이 조직에 설치한 앱이어야 하고 앱 번호는 `APP_ID_LIMIT` 자까지다.
 *    모델이 지어낸 이름이 모든 조직이 보는 「많이 사용됨」을 부풀리지 못하게 한다. 조직 앱의 스킬은 그 앱의 스킬을 이름으로 찾아 `skill:<번호>` 로 적는다(2026-11-16).
 *    어느 쪽도 아니면(SDK 가 기본으로 주는 스킬) 적지 않는다.
 * ⚠ 말이나 인자는 적지 않는다. 호출한 사람의 번호만 적고, 사람 없이 실행되는 길(일정)은 번호 없이 적는다.
 */
/** 앱 번호의 길이 상한 */
export const APP_ID_LIMIT = 128;

type Config = Pick<KernelConfig, "tenantId" | "principal"> & { readonly store: Pick<KernelConfig["store"], "listSkills" | "recordSkillCall" | "getOrgApp" | "listAppInstallers"> };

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

/**
 * 호출한 이름의 키. 조직 앱의 스킬(`<앱 번호>:<이름>`, 2026-11-16)은 앱이 아니라 그 스킬의 키(`skill:<번호>`)로 적는다. 스킬마다 도입률과 활동을 세기 때문이다.
 * 이름만 온 호출(옮기기 전의 세션)도 이름으로 찾는다.
 */
const keyOf = async (config: Config, called: string): Promise<string | undefined> =>
{
    const appKey = appSkillKey(called);
    const appId = appKey?.slice("app:".length);
    const known = appId !== undefined && appId.length <= APP_ID_LIMIT;
    const org = known ? await config.store.getOrgApp(config.tenantId, appId) : undefined;

    // ⚠ 앱은 사람마다 추가한다(2026-11-18). 그 조직의 누군가가 추가한 앱이면 앱의 키로 센다
    if (appKey !== undefined && org === undefined)
    {
        return known && (await config.store.listAppInstallers(config.tenantId, appId)).length > 0 ? appKey : undefined;
    }

    const name = appId === undefined ? called : called.slice(appId.length + 1);
    const skill = (await config.store.listSkills(config.tenantId, { archived: false })).find((each) => each.name === name && (appId === undefined || each.appId === appId));

    return skill === undefined ? undefined : skillKey({ kind: "skill", skillId: skill.id });
};

export const recordSkillCall = async (config: Config, event: SessionEvent, at: string): Promise<void> =>
{
    const called = calledSkill(event);

    if (called === undefined || event.kind !== "tool.called")
    {
        return;
    }

    const own = await keyOf(config, called);

    if (own === undefined)
    {
        return;
    }

    const call: NewSkillCall = { id: crypto.randomUUID(), skill: own, ...(config.principal.kind === "person" ? { userId: config.principal.userId } : {}), at };

    await config.store.recordSkillCall(config.tenantId, call);
};
