import { sameJson } from "./definition";
import type { Template, TemplateMember, TemplateSchedule } from "./template";

/**
 * 템플릿 두 버전의 차이(11단계). v1 을 넣은 조직이 올리기를 선택할 때 무엇이 바뀌는지 보이는 화면의 재료다.
 *
 * ⚠ 팀원과 팀 일정은 팀원의 키로 견준다. 키가 같으면 같은 팀원이고, 그 팀원의 기억과 고용한 에이전트는 올려도 이어진다. 키를 바꾸면
 *    뺀 팀원과 더한 팀원으로 읽힌다.
 * ⚠ 에이전트 정의는 칸의 차례와 비운 칸을 빼고 견준다(`sameJson`). 에이전트 정의의 버전 번호는 견주지 않는다. 버전 번호는 뽑아 온 출처일 뿐이고,
 *    설정이 같으면 같은 팀원이다.
 * ⚠ 프로젝트 일정은 한 팀원에게 여럿일 수 있어 팀원 · cron · 시간대를 함께 키로 쓴다. 말만 바뀌면 바뀐 것이다.
 * ⚠ 이름 · 설명 · 팀의 목적은 바뀐 칸의 이름만 준다(`general`). 넣은 팀의 일하는 방식은 바꾸지 않지만, 버전 내력에서 그 버전이 무엇을 고쳤는지 보인다.
 *    프로젝트 템플릿의 목적은 첫 메시지처럼 바뀌었는지만 준다.
 */
export interface KeyedChanges
{
    readonly added: ReadonlyArray<string>;
    readonly removed: ReadonlyArray<string>;
    readonly changed: ReadonlyArray<string>;
}

export type MemberField = "role" | "agent" | "initialMessage" | "budgetUsd";

export type GeneralField = "name" | "description" | "purpose";

export interface TemplateDiff
{
    /** 바뀐 이름 · 설명 · 목적 */
    readonly general: ReadonlyArray<GeneralField>;
    readonly members: { readonly added: ReadonlyArray<string>; readonly removed: ReadonlyArray<string>; readonly changed: ReadonlyArray<{ readonly key: string; readonly fields: ReadonlyArray<MemberField> }> };
    /** 팀장이 바뀌었을 때만 선다 */
    readonly lead?: { readonly before?: string; readonly after?: string };
    readonly schedules: KeyedChanges;
    readonly space: KeyedChanges;
    readonly project: { readonly folders: KeyedChanges; readonly files: KeyedChanges; readonly firstMessage: boolean; readonly purpose: boolean; readonly schedules: KeyedChanges };
    readonly apps: KeyedChanges;
    readonly approvals: KeyedChanges;
    readonly variables: KeyedChanges;
}

/** 키로 짝을 지어 더한 것 · 뺀 것 · 바뀐 것을 나눈다. 턴은 뒤 버전(뺀 것은 앞 버전)의 턴이다 */
const keyed = <T>(before: ReadonlyArray<T>, after: ReadonlyArray<T>, keyOf: (item: T) => string, same: (left: T, right: T) => boolean = sameJson): KeyedChanges =>
{
    const earlier = new Map(before.map((item) => [keyOf(item), item] as const));
    const later = new Map(after.map((item) => [keyOf(item), item] as const));

    return {
        added: [...later.keys()].filter((key) => !earlier.has(key)),
        removed: [...earlier.keys()].filter((key) => !later.has(key)),
        changed: [...later].flatMap(([key, item]) =>
        {
            const previous = earlier.get(key);

            return previous === undefined || same(previous, item) ? [] : [key];
        }),
    };
};

const MEMBER_FIELDS: ReadonlyArray<MemberField> = ["role", "agent", "initialMessage", "budgetUsd"];

const changedFields = (before: TemplateMember, after: TemplateMember): ReadonlyArray<MemberField> => MEMBER_FIELDS.filter((field) => !sameJson(before[field], after[field]));

const GENERAL_FIELDS: ReadonlyArray<GeneralField> = ["name", "description", "purpose"];

const projectScheduleKey = (schedule: TemplateSchedule): string => `${schedule.member} ${schedule.expression} ${schedule.timezone}`;

export const diffTemplates = (before: Template, after: Template): TemplateDiff =>
{
    const members = keyed(before.members, after.members, (member) => member.key, (left, right) => changedFields(left, right).length === 0);
    const previous = new Map(before.members.map((member) => [member.key, member] as const));

    return {
        general: GENERAL_FIELDS.filter((field) => before[field] !== after[field]),
        members: {
            added: members.added,
            removed: members.removed,
            changed: after.members.flatMap((member) =>
            {
                const earlier = previous.get(member.key);
                const fields = earlier === undefined ? [] : changedFields(earlier, member);

                return fields.length === 0 ? [] : [{ key: member.key, fields }];
            }),
        },
        ...(before.lead === after.lead ? {} : { lead: { ...(before.lead === undefined ? {} : { before: before.lead }), ...(after.lead === undefined ? {} : { after: after.lead }) } }),
        schedules: keyed(before.schedules, after.schedules, (schedule) => schedule.member),
        space: keyed(before.space, after.space, (file) => file.path),
        project: {
            folders: keyed(before.project.folders, after.project.folders, (folder) => folder),
            files: keyed(before.project.files, after.project.files, (file) => file.path),
            firstMessage: before.project.firstMessage !== after.project.firstMessage,
            purpose: before.project.purpose !== after.project.purpose,
            schedules: keyed(before.project.schedules, after.project.schedules, projectScheduleKey),
        },
        apps: keyed(before.apps, after.apps, (app) => app.appId),
        approvals: keyed(before.approvals, after.approvals, (slot) => slot.key),
        variables: keyed(before.variables, after.variables, (variable) => variable.name),
    };
};

const quiet = (changes: KeyedChanges): boolean => changes.added.length === 0 && changes.removed.length === 0 && changes.changed.length === 0;

/** 차이가 하나도 없는가. 올리기 화면이 「바뀐 것이 없어요」를 선택한다 */
export const isEmptyDiff = (diff: TemplateDiff): boolean =>
    diff.general.length === 0
    && diff.members.added.length === 0 && diff.members.removed.length === 0 && diff.members.changed.length === 0
    && diff.lead === undefined
    && [diff.schedules, diff.space, diff.project.folders, diff.project.files, diff.project.schedules, diff.apps, diff.approvals, diff.variables].every(quiet)
    && !diff.project.firstMessage
    && !diff.project.purpose;
