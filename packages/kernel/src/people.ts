import type { Member, Membership } from "@os-playground/agents";

import { personOf, type KernelConfig } from "./config";

/**
 * 조직의 사람과 부른 사람의 소속(12단계). 창의 조직 고르기 · 템플릿 넣기의 조직 고르기 · 이름 붙이기가 쓴다.
 *
 * ⚠ 소속은 부른 사람의 것만 준다. 시스템이 부르면 빈 목록이다.
 */
export const membershipsOf = async (config: KernelConfig): Promise<ReadonlyArray<Membership>> =>
{
    const person = personOf(config);

    return person === undefined ? [] : config.store.listMemberships(person.userId);
};

/** 그 조직의 사람들. 사람 번호 차례다 */
export const listPeople = async (config: KernelConfig): Promise<ReadonlyArray<Member>> => config.store.listMembers(config.tenantId);
