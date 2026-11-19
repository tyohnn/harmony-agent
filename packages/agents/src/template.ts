import { AppPermission, validAppId } from "@os-playground/apps";
import { Schema } from "effect";

import { parseCron, validTimezone } from "./cron";
import { PURPOSE_LIMIT } from "./channel-purpose";
import { AgentConfig, sameJson, type UpdateOutcome } from "./definition";
import { fitsText, validDrivePath } from "./drive";

/**
 * 팀 템플릿(11단계). 다른 조직이 넣어 바로 실행되는 팀을 얻는 단위다
 * (`docs/decisions/2026-11-05-앱의-데이터와-에이전트의-컴퓨터와-프로젝트-드라이브의-모양.md` 4번).
 *
 * 들어가는 것은 이렇다.
 * - 팀원: 에이전트 정의(Managed Agents 모양의 설정과 그 버전 번호)와 역할. 팀장은 그 가운데 하나다(`lead`).
 * - 필요한 앱(앱 매니페스트의 번호)과 그 앱에 줄 권한.
 * - 팀 일정: 팀원의 배포된 에이전트마다 cron 과 IANA 시간대와 그때 보낼 말.
 * - 승인 자리: 넣는 조직이 사람에게 주는 이름 붙은 자리.
 * - 팀 공간의 프레임: 경로와 내용(지침 · 프레임).
 * - 프로젝트 템플릿: 새 프로젝트를 열 때 생길 폴더 · 파일 · 첫 메시지 · 일정.
 * - 팀의 목적과 프로젝트 템플릿의 목적(2026-11-06): 넣으면 만든 팀 · 연 프로젝트의 목적이 된다. 200자까지다(`channel-purpose.ts`).
 * - 채울 칸: 이름 · 표시 이름 · 종류 · 필수 · 기본값. 프롬프트 · 첫 메시지 · 일정의 말 · 파일 내용 · 목적의 `{{이름}}` 에 들어간다(`template-render.ts`).
 *
 * ⚠ **기억 · 프레임 밖의 드라이브 파일 · 대화는 들어가지 않는다.** 템플릿은 일하는 방식이고, 그 조직이 쌓은 것은 그 조직의 것이다.
 * ⚠ **템플릿은 에이전트 정의처럼 버전이 쌓이고 지난 버전은 고치지 않는다.** v1 을 넣은 조직은 올리기로 선택할 때까지 v1 을 실행한다.
 * ⚠ 팀원 · 팀장 · 일정은 템플릿 안에서 팀원의 키(`key`)로 서로를 가리킨다. 넣을 때 그 키가 새 에이전트 정의와 배포된 에이전트의 번호로 바뀐다.
 * ⚠ 목적은 없어도 된다(`optionalKey`). 목적 칸이 서기 전에 저장한 버전도 그대로 읽히고, 넣으면 목적이 빈 팀 · 프로젝트가 선다.
 */
export const VariableKind = Schema.Literals(["text", "url", "list", "choice"]);

export type VariableKind = typeof VariableKind.Type;

/** 넣는 조직이 채우는 칸. 선택하는 칸(`choice`)은 선택할 것(`options`)을 둔다 */
export const TemplateVariable = Schema.Struct({
    name: Schema.String,
    label: Schema.String,
    kind: VariableKind,
    required: Schema.Boolean,
    default: Schema.optionalKey(Schema.String),
    options: Schema.optionalKey(Schema.Array(Schema.String)),
    description: Schema.optionalKey(Schema.String),
});

export type TemplateVariable = typeof TemplateVariable.Type;

/** 팀원 하나. 넣으면 에이전트 정의 하나와 그 에이전트 정의를 고정한 배포된 에이전트 하나가 선다. 배포된 에이전트의 이름은 역할이다 */
export const TemplateMember = Schema.Struct({
    key: Schema.String,
    role: Schema.String,
    agent: AgentConfig,
    /** 이 설정을 뽑아 온 에이전트 정의의 버전 번호. 넣는 조직에서는 새 에이전트 정의의 1 버전이 된다 */
    definitionVersion: Schema.Number,
    /** 일정 없이 「지금 실행」으로 보낼 첫 메시지. 일정이 있는 팀원은 일정의 말이 첫 메시지이다 */
    initialMessage: Schema.optionalKey(Schema.String),
    budgetUsd: Schema.optionalKey(Schema.Number),
});

export type TemplateMember = typeof TemplateMember.Type;

/** 일정. 팀원(키)의 배포된 에이전트를 그 시간대의 cron(`expression`)에 실행하고 말을 보낸다. 배포된 에이전트의 일정과 같은 모양이다 */
export const TemplateSchedule = Schema.Struct({
    member: Schema.String,
    expression: Schema.String,
    timezone: Schema.String,
    message: Schema.String,
});

export type TemplateSchedule = typeof TemplateSchedule.Type;

/** 필요한 앱. 앱 매니페스트의 번호와 권한 이름(`conversation.read` · `memory.read`)으로 적는다(`@os-playground/apps`) */
export const RequiredApp = Schema.Struct({
    appId: Schema.String,
    permissions: Schema.Array(AppPermission),
    reason: Schema.optionalKey(Schema.String),
});

export type RequiredApp = typeof RequiredApp.Type;

/** 승인 자리. 넣는 조직이 그 조직의 사람 하나를 선택하고, 그 사람은 팀원이 된다 */
export const ApprovalSlot = Schema.Struct({
    key: Schema.String,
    label: Schema.String,
    description: Schema.optionalKey(Schema.String),
});

export type ApprovalSlot = typeof ApprovalSlot.Type;

export const SkeletonFile = Schema.Struct({ path: Schema.String, content: Schema.String });

export type SkeletonFile = typeof SkeletonFile.Type;

/** 새 프로젝트를 열 때 생길 것. 폴더는 드라이브에 폴더가 따로 없어서 `<폴더>/.keep` 파일로 세운다 */
export const ProjectTemplate = Schema.Struct({
    /** 연 프로젝트 채널의 목적. 채울 칸이 들어간다 */
    purpose: Schema.optionalKey(Schema.String),
    folders: Schema.Array(Schema.String),
    files: Schema.Array(SkeletonFile),
    firstMessage: Schema.optionalKey(Schema.String),
    schedules: Schema.Array(TemplateSchedule),
});

export type ProjectTemplate = typeof ProjectTemplate.Type;

export const Template = Schema.Struct({
    name: Schema.String,
    description: Schema.optionalKey(Schema.String),
    /** 넣어 만든 팀 채널의 목적. 채울 칸이 들어간다 */
    purpose: Schema.optionalKey(Schema.String),
    members: Schema.Array(TemplateMember),
    lead: Schema.optionalKey(Schema.String),
    apps: Schema.Array(RequiredApp),
    schedules: Schema.Array(TemplateSchedule),
    approvals: Schema.Array(ApprovalSlot),
    space: Schema.Array(SkeletonFile),
    project: ProjectTemplate,
    variables: Schema.Array(TemplateVariable),
});

export type Template = typeof Template.Type;

export const decodeTemplate = Schema.decodeUnknownOption(Template);

/** DB 의 템플릿. 에이전트 정의처럼 지금 버전과 그 내용을 함께 준다 */
export interface TemplateRecord
{
    readonly id: string;
    readonly tenantId: string;
    readonly version: number;
    readonly content: Template;
    readonly createdAt: string;
    readonly updatedAt: string;
}

export interface TemplateVersion
{
    readonly templateId: string;
    readonly version: number;
    readonly content: Template;
    readonly createdAt: string;
}

/**
 * 팀이 실행되는 템플릿. 템플릿을 넣어 만든 팀마다 하나다.
 *
 * ⚠ **넣을 때 채운 내용(`content`)을 그대로 둔다.** 출처는 다른 조직의 템플릿일 수 있어 번호만 적고(`source`), 그 조직의 행을
 *    가리키지 않는다. 출처의 템플릿이 새 버전을 내거나 사라져도 이 팀은 넣은 버전을 그대로 실행하고, 새 프로젝트는 이 내용의
 *    프로젝트 템플릿을 따른다.
 */
export interface TeamTemplate
{
    readonly teamId: string;
    readonly tenantId: string;
    readonly source: { readonly tenantId: string; readonly templateId: string; readonly version: number };
    /** 채운 값. 기본값으로 채운 칸까지 들어 있다 */
    readonly values: Readonly<Record<string, string>>;
    readonly approvers: ReadonlyArray<{ readonly slot: string; readonly userId: string }>;
    /** 팀원의 키마다 넣는 조직에 선 에이전트 정의와 배포된 에이전트 */
    readonly members: ReadonlyArray<{ readonly key: string; readonly agentId: string; readonly instanceId: string }>;
    readonly content: Template;
    readonly injectedAt: string;
}

export const sameTemplate = (left: Template, right: Template): boolean => sameJson(left, right);

/** 저장의 결과. 에이전트 정의의 고침(`updateOutcome`)과 같은 규칙이다 */
export const templateOutcome = (current: TemplateVersion, next: Template, expected?: number): UpdateOutcome =>
{
    if (expected !== undefined && expected !== current.version)
    {
        return { kind: "conflict", current: current.version };
    }

    return sameTemplate(current.content, next) ? { kind: "unchanged" } : { kind: "created", version: current.version + 1 };
};

/** 자리표시(`{{이름}}`)에 쓸 수 있는 칸 이름. 글자로 시작하고 글자 · 숫자 · 밑줄만 쓴다 */
export const validVariableName = (name: string): boolean => /^[\p{L}_][\p{L}\p{N}_]*$/u.test(name);

const URL_PATTERN = /^https?:\/\/[^\s/?#]+\.[^\s/?#]+([/?#]\S*)?$/i;

/** 그 칸의 종류로 받을 수 있는 값인가. 목록과 글은 무엇이든 받는다 */
export const fitsKind = (variable: Pick<TemplateVariable, "kind" | "options">, value: string): boolean =>
{
    switch (variable.kind)
    {
        case "url":
            return URL_PATTERN.test(value);
        case "choice":
            return (variable.options ?? []).includes(value);
        case "text":
        case "list":
            return true;
    }
};

export type TemplateIssueKind =
    | "empty_name"
    | "no_members"
    | "empty_key"
    | "duplicate_member"
    | "invalid_budget"
    | "invalid_version"
    | "message_twice"
    | "unknown_lead"
    | "unknown_member"
    | "duplicate_schedule"
    | "invalid_cron"
    | "invalid_timezone"
    | "empty_message"
    | "invalid_path"
    | "duplicate_path"
    | "too_large"
    | "invalid_variable_name"
    | "duplicate_variable"
    | "missing_options"
    | "invalid_default"
    | "invalid_app_id"
    | "duplicate_app"
    | "duplicate_approval"
    | "purpose_too_long"
    // 채운 값(`renderTemplate`)
    | "missing_value"
    | "invalid_value"
    | "unknown_variable"
    | "purpose_overflow"
    // 넣을 계획(`planInjection`)
    | "empty_team_name"
    | "unassigned_approval"
    | "unknown_approval"
    | "approver_outside"
    | "injector_outside"
    | "injector_cannot_write";

/**
 * 고칠 곳 하나. `at` 은 사람이 읽는 자리다(`members.writer` · `schedules.analyst` · `space/브랜드-톤-가이드.md` · `variables.site`).
 * 검사 · 채울 값 · 넣을 계획이 같은 모양으로 돌려준다. 화면은 `kind` 마다 문구 하나를 둔다.
 */
export interface TemplateIssue
{
    readonly kind: TemplateIssueKind;
    readonly at: string;
}

/** 앞에서 이미 본 값이면 `true`. 겹침을 가릴 때 쓴다 */
const seenBefore = (): ((value: string) => boolean) =>
{
    const seen = new Set<string>();

    return (value) =>
    {
        const again = seen.has(value);

        seen.add(value);

        return again;
    };
};

const memberIssues = (template: Template): ReadonlyArray<TemplateIssue> =>
{
    const repeated = seenBefore();
    const scheduled = new Set(template.schedules.map((schedule) => schedule.member));

    return template.members.flatMap((member, index): ReadonlyArray<TemplateIssue> =>
    {
        const at = member.key.trim() === "" ? `members[${index}]` : `members.${member.key}`;

        return [
            ...(member.key.trim() === "" ? [{ kind: "empty_key", at } as const] : repeated(member.key) ? [{ kind: "duplicate_member", at } as const] : []),
            ...(member.budgetUsd !== undefined && !(member.budgetUsd > 0) ? [{ kind: "invalid_budget", at } as const] : []),
            ...(!Number.isInteger(member.definitionVersion) || member.definitionVersion < 1 ? [{ kind: "invalid_version", at } as const] : []),
            ...(member.initialMessage !== undefined && scheduled.has(member.key) ? [{ kind: "message_twice", at } as const] : []),
        ];
    });
};

const scheduleIssues = (schedules: ReadonlyArray<TemplateSchedule>, keys: ReadonlySet<string>, where: (schedule: TemplateSchedule, index: number) => string, single: boolean): ReadonlyArray<TemplateIssue> =>
{
    const repeated = seenBefore();

    return schedules.flatMap((schedule, index): ReadonlyArray<TemplateIssue> =>
    {
        const at = where(schedule, index);

        if (!keys.has(schedule.member))
        {
            return [{ kind: "unknown_member", at }];
        }

        return [
            ...(single && repeated(schedule.member) ? [{ kind: "duplicate_schedule", at } as const] : []),
            ...(parseCron(schedule.expression) === undefined ? [{ kind: "invalid_cron", at } as const] : []),
            ...(validTimezone(schedule.timezone) ? [] : [{ kind: "invalid_timezone", at } as const]),
            ...(schedule.message.trim() === "" ? [{ kind: "empty_message", at } as const] : []),
        ];
    });
};

const fileIssues = (files: ReadonlyArray<SkeletonFile>, prefix: string): ReadonlyArray<TemplateIssue> =>
{
    const repeated = seenBefore();

    return files.flatMap((file): ReadonlyArray<TemplateIssue> =>
    {
        const at = `${prefix}/${file.path}`;

        if (!validDrivePath(file.path))
        {
            return [{ kind: "invalid_path", at }];
        }

        return repeated(file.path) ? [{ kind: "duplicate_path", at }] : fitsText(file.content) ? [] : [{ kind: "too_large", at }];
    });
};

const variableIssues = (variables: ReadonlyArray<TemplateVariable>): ReadonlyArray<TemplateIssue> =>
{
    const repeated = seenBefore();

    return variables.flatMap((variable): ReadonlyArray<TemplateIssue> =>
    {
        const at = `variables.${variable.name}`;

        if (!validVariableName(variable.name))
        {
            return [{ kind: "invalid_variable_name", at }];
        }

        if (repeated(variable.name))
        {
            return [{ kind: "duplicate_variable", at }];
        }

        if (variable.kind === "choice" && (variable.options ?? []).length === 0)
        {
            return [{ kind: "missing_options", at }];
        }

        return variable.default === undefined || fitsKind(variable, variable.default.trim()) ? [] : [{ kind: "invalid_default", at }];
    });
};

const appIssues = (apps: ReadonlyArray<RequiredApp>): ReadonlyArray<TemplateIssue> =>
{
    const repeated = seenBefore();

    return apps.flatMap((app): ReadonlyArray<TemplateIssue> =>
    {
        const at = `apps.${app.appId}`;

        return !validAppId(app.appId) ? [{ kind: "invalid_app_id", at }] : repeated(app.appId) ? [{ kind: "duplicate_app", at }] : [];
    });
};

/** 목적이 상한을 넘는가. 앞뒤 빈칸은 세지 않는다(`purposeVerdict` 와 같다) */
export const purposeOverLimit = (purpose: string | undefined): boolean => purpose !== undefined && [...purpose.trim()].length > PURPOSE_LIMIT;

const duplicates = (values: ReadonlyArray<string>, kind: TemplateIssueKind, prefix: string): ReadonlyArray<TemplateIssue> =>
{
    const repeated = seenBefore();

    return values.filter(repeated).map((value) => ({ kind, at: `${prefix}.${value}` }));
};

/**
 * 템플릿을 검사한다. 고칠 곳을 모두 돌려주고, 비어 있으면 저장하고 넣을 수 있다.
 *
 * ⚠ 선언하지 않은 자리표시는 고칠 곳이 아니다. 팀 공간의 프레임에는 글쓴이 에이전트가 채울 `{{제목}}` 같은 자리가 있을 수 있어서,
 *    채울 때 그대로 두고 알리기만 한다(`renderTemplate`).
 */
export const validateTemplate = (template: Template): ReadonlyArray<TemplateIssue> =>
{
    const keys = new Set(template.members.map((member) => member.key));

    return [
        ...(template.name.trim() === "" ? [{ kind: "empty_name", at: "name" } as const] : []),
        ...(template.members.length === 0 ? [{ kind: "no_members", at: "members" } as const] : []),
        ...(purposeOverLimit(template.purpose) ? [{ kind: "purpose_too_long", at: "purpose" } as const] : []),
        ...(purposeOverLimit(template.project.purpose) ? [{ kind: "purpose_too_long", at: "project.purpose" } as const] : []),
        ...memberIssues(template),
        ...(template.lead !== undefined && !keys.has(template.lead) ? [{ kind: "unknown_lead", at: "lead" } as const] : []),
        ...scheduleIssues(template.schedules, keys, (schedule) => `schedules.${schedule.member}`, true),
        ...scheduleIssues(template.project.schedules, keys, (_schedule, index) => `project.schedules[${index}]`, false),
        ...fileIssues(template.space, "space"),
        ...fileIssues(template.project.folders.map((path) => ({ path, content: "" })), "project.folders"),
        ...fileIssues(template.project.files, "project"),
        ...variableIssues(template.variables),
        ...appIssues(template.apps),
        ...duplicates(template.approvals.map((slot) => slot.key), "duplicate_approval", "approvals"),
    ];
};
