import { canSeeChannel, canSeeSession, type PermissionRule } from "@os-playground/agents";

import { rosterOf, seatOf, type FullRoster } from "./access";
import { personOf, type KernelConfig } from "./config";

/**
 * 사람이 제 「항상 허용」 규칙을 보고 거둔다(2026-11-11, 계정 메뉴의 「항상 허용한 것」,
 * `docs/decisions/2026-11-11-턴은-작업-폴더의-설정을-읽지-않고-항상-허용은-DB에-자리와-사람마다-둔다.md`).
 *
 * ⚠ **사람 번호는 늘 호출한 설정(`config.principal`)에서 온다.** 창구가 남의 번호를 실을 길이 없어, 읽기도 거두기도 제 줄만 닿는다.
 * ⚠ **지금 볼 수 없게 된 자리의 이름은 싣지 않는다.** 빠진 비공개 채널 · 보관한 배포된 에이전트 · 삭제한 팀처럼 지금 그 사람이 볼 수 없는 자리의 규칙은
 *    `place: { kind: "hidden" }` 로만 서고, 그래도 거둘 수 있다. 제 줄이라 거두는 것은 막지 않는다.
 * ⚠ 거둔 규칙은 따로 할 일이 없다. 턴을 열 때마다 DB 를 읽으므로(`permission-rules.ts`) 그 사람이 시작한 다음 턴이 다시 묻는다.
 */
export type RulePlace =
    | { readonly kind: "dm"; readonly agent: string }
    | { readonly kind: "team"; readonly agent: string; readonly name: string }
    | { readonly kind: "project"; readonly agent: string; readonly name: string }
    | { readonly kind: "session"; readonly name: string }
    | { readonly kind: "hidden" };

export interface MyRule extends PermissionRule
{
    readonly seat: string;
    readonly createdAt: string;
}

export interface MyRules
{
    readonly rules: ReadonlyArray<MyRule>;
    /** 자리마다 그 이름. `rules` 의 자리마다 하나다 */
    readonly places: Readonly<Record<string, RulePlace>>;
}

const HIDDEN: RulePlace = { kind: "hidden" };

/** 배포된 에이전트 없는 세션의 이름이 없을 때 */
const UNTITLED = "제목 없는 세션";

/** 자리 하나의 이름. 그 사람이 지금 볼 수 없으면 `hidden` 이다 */
const placeOf = async (seat: string, userId: string, roster: FullRoster, config: KernelConfig): Promise<RulePlace> =>
{
    const slash = seat.indexOf("/");
    const [head, rest] = slash < 0 ? [seat, ""] : [seat.slice(0, slash), seat.slice(slash + 1)];

    if (head === "session")
    {
        const record = await config.store.getSession(config.tenantId, rest);

        return record === undefined || !canSeeSession(config.principal, await seatOf(record, config), roster) ? HIDDEN : { kind: "session", name: record.title ?? (record.header.prompt.trim() === "" ? UNTITLED : record.header.prompt.slice(0, 60)) };
    }

    const instance = await config.store.getAgentInstance(config.tenantId, head);

    if (instance === undefined || instance.status === "archived")
    {
        return HIDDEN;
    }

    const colon = rest.indexOf(":");
    const [kind, id] = colon < 0 ? [rest, ""] : [rest.slice(0, colon), rest.slice(colon + 1)];

    switch (kind)
    {
        case "dm":
            return id === userId ? { kind: "dm", agent: instance.name } : HIDDEN;
        case "team":
        {
            const team = roster.teams.find((each) => each.id === id);

            return team === undefined || !canSeeChannel(config.principal, { kind: "team", teamId: id }, roster) ? HIDDEN : { kind: "team", agent: instance.name, name: team.name };
        }
        case "project":
        {
            const project = roster.projects.find((each) => each.id === id);

            return project === undefined || !canSeeChannel(config.principal, { kind: "project", projectId: id }, roster) ? HIDDEN : { kind: "project", agent: instance.name, name: project.name };
        }
        default:
            return HIDDEN;
    }
};

/** 호출한 사람이 이 조직에서 허락한 규칙과 자리의 이름. 사람이 아니면 빈 목록이다 */
export const myPermissionRules = async (config: KernelConfig): Promise<MyRules> =>
{
    const person = personOf(config);

    if (person === undefined)
    {
        return { rules: [], places: {} };
    }

    const rows = await config.store.listPersonPermissionRules(config.tenantId, person.userId);
    const roster = rows.length === 0 ? undefined : await rosterOf(config);
    const seats = [...new Set(rows.map((row) => row.seat))];
    const places = roster === undefined ? [] : await Promise.all(seats.map(async (seat) => [seat, await placeOf(seat, person.userId, roster, config)] as const));

    return {
        rules: rows.map((row) => ({ seat: row.seat, toolName: row.toolName, ...(row.ruleContent === undefined ? {} : { ruleContent: row.ruleContent }), createdAt: row.createdAt })),
        places: Object.fromEntries(places),
    };
};

/** 호출한 사람의 규칙 하나를 거둔다. 그 사람의 줄에 없으면(남의 규칙 · 없는 규칙) `missing` 이다 */
export const revokeMyPermissionRule = async (config: KernelConfig, target: { readonly seat: string } & PermissionRule): Promise<"revoked" | "missing"> =>
{
    const person = personOf(config);

    if (person === undefined)
    {
        return "missing";
    }

    const rule: PermissionRule = target.ruleContent === undefined ? { toolName: target.toolName } : { toolName: target.toolName, ruleContent: target.ruleContent };

    return (await config.store.forgetPermissionRule(config.tenantId, target.seat, person.userId, rule)) ? "revoked" : "missing";
};
