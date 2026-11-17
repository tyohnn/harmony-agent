import type { AgentConfig } from "./definition";
import { canWrite, type Roster } from "./drive";
import type { Instance } from "./store";
import type { Member, Team } from "./team";
import { purposeVerdict } from "./channel-purpose";
import { purposeOverLimit, validateTemplate, type SkeletonFile, type Template, type TemplateIssue, type TemplateSchedule } from "./template";
import { renderTemplate, type Placeholder, type TemplateValues } from "./template-render";

/**
 * 템플릿을 넣을 계획(11단계). 넣는 조직에 무엇이 생기는지와 무엇이 모자란지를 넣기 전에 정한다. 커널은 이 계획대로만 만든다.
 *
 * 생기는 것은 팀 하나, 팀원마다 정의 하나와 그 정의를 고정한 배포 하나, 팀장, 팀 일정(배포의 일정과 첫 메시지), 팀 공간의 템플릿 파일,
 * 승인 자리에 선택한 사람이다. 승인자는 사람 팀원으로 팀에 든다. 팀 채널에 올릴 팀원의 소개도 함께 셈하지만 올리지는 않는다.
 *
 * ⚠ **계획이 서지 않으면 아무것도 만들지 않는다.** 템플릿의 검사 · 채울 값 · 팀 이름 · 승인 자리 · 넣는 사람의 문제를 모두 돌려준다.
 * ⚠ **목적은 칸을 채운 뒤에 검사한다.** 템플릿의 텍스트는 200자 안이어도 채운 값이 길면 넘친다. 넘치면 그 칸(`purpose` · `project.purpose`)를
 *    `purpose_overflow` 로 알리고 계획을 세우지 않는다. 자르지 않는 것은 넣은 뒤에야 잘린 목적을 알게 되기 때문이다.
 * ⚠ **빠진 앱은 계획을 막지 않는다.** 앱은 넣은 뒤에 설치할 수 있으므로 무엇이 모자란지만 알린다.
 * ⚠ **넣는 사람은 새 팀 공간에 프레임을 쓸 수 있어야 한다.** 판정은 드라이브의 `canWrite` 하나이고, 서기 전의 팀으로 묻는다. 그래서
 *    소유자이거나 승인자로 팀에 드는 사람만 넣는다. 드라이브 API 가 같은 판정으로 프레임을 쓰므로 넣다가 멈추는 일이 없다.
 */
export interface InstalledApp
{
    readonly appId: string;
    readonly permissions: ReadonlyArray<string>;
}

export interface InjectionInput
{
    readonly values: TemplateValues;
    /** 승인 자리의 키마다 선택한 사람 */
    readonly approvers: Readonly<Record<string, string>>;
    /** 넣는 사람. 넣는 조직의 사람이다 */
    readonly by: string;
    /** 넣는 조직의 사람 */
    readonly people: ReadonlyArray<Pick<Member, "userId" | "role">>;
    /** 넣는 조직에 설치한 앱과 준 권한 */
    readonly installedApps: ReadonlyArray<InstalledApp>;
    readonly teamName?: string;
}

/** 모자란 앱. 설치하지 않았으면 필요한 권한 모두를, 설치했으면 아직 주지 않은 권한만 담는다 */
export interface MissingApp
{
    readonly appId: string;
    readonly installed: boolean;
    readonly permissions: ReadonlyArray<string>;
}

export interface PlannedMember
{
    readonly key: string;
    readonly role: string;
    readonly definition: AgentConfig;
    readonly definitionVersion: number;
    readonly deployment: {
        readonly name: string;
        readonly initialMessage?: string;
        readonly budgetUsd?: number;
        readonly schedule?: NonNullable<Instance["schedule"]>;
    };
}

/**
 * 넣은 뒤 팀 채널에서 팀원이 자기를 알릴 소개 하나. Block 의 Buzz 에서 기본 에이전트가 환영 채널에 자기를 소개하는 곳이다.
 *
 * ⚠ **넣는 일은 아무것도 올리지 않는다.** 배포는 세션을 열지 않고, 뒤에 화면이 이 목록을 받아 팀 채널에 올린다.
 */
export interface Introduction
{
    /** 팀원의 키 */
    readonly key: string;
    /** 정의의 이름. 배포의 이름(역할)과 다를 수 있다 */
    readonly name: string;
    readonly role: string;
    /** 한 줄 소개. 정의의 설명을 한 줄로 접은 것이고, 설명이 비었으면 역할을 쓴다 */
    readonly line: string;
    readonly lead: boolean;
}

/** 상한 안의 목적을 앞뒤 빈칸을 없애 돌려준다. 목적이 없으면 빈 텍스트다. 넘치는 목적은 앞에서 막았다 */
const textOf = (purpose: string | undefined): string =>
{
    const verdict = purposeVerdict(purpose ?? "");

    return verdict.kind === "fits" ? verdict.purpose : "";
};

/** 줄바꿈과 겹친 빈칸을 빈칸 하나로 접는다 */
const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/**
 * 팀원마다 소개 하나. 팀장이 먼저 서고 나머지는 템플릿의 턴이다. 채운 템플릿을 넘기면 채운 값이 들어간 소개가 나온다.
 * 넣은 뒤에도 팀이 실행되는 템플릿의 내용으로 다시 셈할 수 있다.
 */
export const introductionsOf = (template: Template): ReadonlyArray<Introduction> =>
{
    const all = template.members.map((member): Introduction =>
    {
        const described = oneLine(member.agent.description ?? "");

        return { key: member.key, name: member.agent.name, role: member.role, line: described === "" ? member.role : described, lead: member.key === template.lead };
    });

    return [...all.filter((row) => row.lead), ...all.filter((row) => !row.lead)];
};

export type InjectionPlan =
    | {
        readonly kind: "planned";
        /** 만들 팀. 목적은 칸을 채우고 앞뒤 빈칸을 없앤 텍스트이고, 목적이 없는 템플릿이면 빈 텍스트다 */
        readonly team: { readonly name: string; readonly purpose: string };
        readonly members: ReadonlyArray<PlannedMember>;
        readonly lead?: string;
        /** 넣은 뒤 팀 채널에 올릴 소개. 넣는 일은 올리지 않는다 */
        readonly introductions: ReadonlyArray<Introduction>;
        readonly schedules: ReadonlyArray<TemplateSchedule>;
        readonly approvers: ReadonlyArray<{ readonly slot: string; readonly label: string; readonly userId: string }>;
        readonly spaceFiles: ReadonlyArray<SkeletonFile>;
        readonly missingApps: ReadonlyArray<MissingApp>;
        readonly unknownPlaceholders: ReadonlyArray<Placeholder>;
        /** 기본값까지 채운 값. 팀이 실행되는 템플릿에 함께 적는다 */
        readonly values: Readonly<Record<string, string>>;
        /** 채운 템플릿. 팀이 실행되는 템플릿의 내용이 된다 */
        readonly content: Template;
    }
    | { readonly kind: "invalid"; readonly issues: ReadonlyArray<TemplateIssue> };

const approvalIssues = (template: Template, input: InjectionInput): ReadonlyArray<TemplateIssue> =>
{
    const people = new Set(input.people.map((person) => person.userId));
    const slots = new Set(template.approvals.map((slot) => slot.key));
    const assigned = template.approvals.flatMap((slot): ReadonlyArray<TemplateIssue> =>
    {
        const userId = input.approvers[slot.key];
        const at = `approvals.${slot.key}`;

        return userId === undefined ? [{ kind: "unassigned_approval", at }] : people.has(userId) ? [] : [{ kind: "approver_outside", at }];
    });
    const unknown = Object.keys(input.approvers).filter((key) => !slots.has(key)).map((key): TemplateIssue => ({ kind: "unknown_approval", at: `approvals.${key}` }));

    return [...assigned, ...unknown];
};

/** 서기 전의 팀으로 넣는 사람이 팀 공간에 쓸 수 있는지 묻는다. 승인자는 사람 팀원으로 든다 */
const injectorIssues = (template: Template, input: InjectionInput): ReadonlyArray<TemplateIssue> =>
{
    if (!input.people.some((person) => person.userId === input.by))
    {
        return [{ kind: "injector_outside", at: "by" }];
    }

    const approvers = template.approvals.flatMap((slot) => input.approvers[slot.key] ?? []);
    const planned: Team = { id: "planned", tenantId: "", name: "", slug: "", createdAt: "", members: [...new Set(approvers)].map((userId) => ({ type: "user", userId, joinedAt: "" })) };
    const roster: Roster = { members: input.people, instanceIds: [], teams: [planned], projects: [] };

    return canWrite(roster, { type: "user", userId: input.by }, { kind: "team", teamId: planned.id }) ? [] : [{ kind: "injector_cannot_write", at: "by" }];
};

const missingApps = (template: Template, installed: ReadonlyArray<InstalledApp>): ReadonlyArray<MissingApp> =>
    template.apps.flatMap((app): ReadonlyArray<MissingApp> =>
    {
        const found = installed.find((row) => row.appId === app.appId);

        if (found === undefined)
        {
            return [{ appId: app.appId, installed: false, permissions: app.permissions }];
        }

        const lacking = app.permissions.filter((permission) => !found.permissions.includes(permission));

        return lacking.length === 0 ? [] : [{ appId: app.appId, installed: true, permissions: lacking }];
    });

/** 칸을 채운 목적이 상한을 넘는 칸 */
const purposeIssues = (content: Template): ReadonlyArray<TemplateIssue> => [
    ...(purposeOverLimit(content.purpose) ? [{ kind: "purpose_overflow", at: "purpose" } as const] : []),
    ...(purposeOverLimit(content.project.purpose) ? [{ kind: "purpose_overflow", at: "project.purpose" } as const] : []),
];

/** 넣을 계획을 세운다. 무엇이 생기는지와 모자란 앱을, 서지 않으면 고칠 곳을 모두 돌려준다 */
export const planInjection = (template: Template, input: InjectionInput): InjectionPlan =>
{
    const broken = validateTemplate(template);

    if (broken.length > 0)
    {
        return { kind: "invalid", issues: broken };
    }

    const rendered = renderTemplate(template, input.values);
    const teamName = (input.teamName ?? template.name).trim();
    const overflow = rendered.kind === "rendered" ? purposeIssues(rendered.template) : [];
    const issues = [
        ...(rendered.kind === "invalid_values" ? rendered.issues : []),
        ...overflow,
        ...(teamName === "" ? [{ kind: "empty_team_name", at: "teamName" } as const] : []),
        ...approvalIssues(template, input),
        ...injectorIssues(template, input),
    ];

    if (rendered.kind === "invalid_values" || issues.length > 0)
    {
        return { kind: "invalid", issues };
    }

    const content = rendered.template;
    const scheduleOf = (key: string): TemplateSchedule | undefined => content.schedules.find((schedule) => schedule.member === key);
    const members = content.members.map((member): PlannedMember =>
    {
        const schedule = scheduleOf(member.key);
        const initialMessage = schedule?.message ?? member.initialMessage;

        return {
            key: member.key,
            role: member.role,
            definition: member.agent,
            definitionVersion: member.definitionVersion,
            deployment: {
                name: member.role,
                ...(schedule === undefined ? {} : { schedule: { type: "cron", expression: schedule.expression, timezone: schedule.timezone } }),
                ...(initialMessage === undefined ? {} : { initialMessage }),
                ...(member.budgetUsd === undefined ? {} : { budgetUsd: member.budgetUsd }),
            },
        };
    });

    return {
        kind: "planned",
        team: { name: teamName, purpose: textOf(content.purpose) },
        members,
        ...(content.lead === undefined ? {} : { lead: content.lead }),
        introductions: introductionsOf(content),
        schedules: content.schedules,
        approvers: content.approvals.map((slot) => ({ slot: slot.key, label: slot.label, userId: input.approvers[slot.key] ?? "" })),
        spaceFiles: content.space,
        missingApps: missingApps(content, input.installedApps),
        unknownPlaceholders: rendered.unknownPlaceholders,
        values: rendered.values,
        content,
    };
};
