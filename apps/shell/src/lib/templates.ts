import type { Introduction, Template, TemplateIssue, TemplateIssueKind } from "@os-playground/agents";
import { PERMISSION_COPY, PERMISSIONS } from "@os-playground/apps";

/**
 * 템플릿 화면의 순수 규칙. 고칠 곳(`TemplateIssue`)을 사람이 읽는 말과 자리로 옮기고, 저장 전에 초안을 다듬고, 넣기 마법사의 걸음마다
 * 보일 고칠 곳을 선택하고, 넣은 팀원의 소개 글을 짓는다.
 *
 * ⚠ 고칠 곳은 도메인이 `kind` 와 자리(`at`)로만 준다. 문구는 여기 `kind` 마다 하나이고, 칸 · 승인 자리의 이름은 템플릿에서 찾는다.
 * ⚠ 소개 글은 그 고용한 에이전트가 팀 채널에 쓰는 말이라 해요체 화면 글이다. 이름 뒤의 조사(이에요 · 예요)는 받침으로 선택한다.
 */
export type TemplateTab = "config" | "members" | "schedules" | "space";

export interface IssueView
{
    /** 고칠 곳이 있는 탭 */
    readonly tab: TemplateTab;
    /** 사람이 읽는 자리(「채울 칸 · 회사 이름」) */
    readonly where: string;
    readonly message: string;
}

const MESSAGES: Readonly<Record<TemplateIssueKind, string>> = {
    empty_name: "이름을 적어 주세요.",
    no_members: "팀원이 하나는 있어야 해요.",
    empty_key: "팀원의 키를 적어 주세요.",
    duplicate_member: "같은 키의 팀원이 둘이에요.",
    invalid_budget: "예산은 0보다 큰 수로 적어 주세요.",
    invalid_version: "에이전트 정의의 버전 번호를 확인해 주세요.",
    message_twice: "일정이 있는 팀원은 첫 메시지를 따로 두지 않아요. 일정 메시지를 고쳐 주세요.",
    unknown_lead: "팀 코디네이터는 팀원 가운데에서 선택해 주세요.",
    unknown_member: "일정을 받을 팀원을 다시 선택해 주세요.",
    duplicate_schedule: "팀원 하나에 일정은 하나예요.",
    invalid_cron: "cron을 다섯 칸으로 적어 주세요. 예: 0 9 * * 1",
    invalid_timezone: "시간대를 확인해 주세요. 예: Asia/Seoul",
    empty_message: "일정에 보낼 메시지를 적어 주세요.",
    invalid_path: "경로를 확인해 주세요. 예: 지침/톤.md",
    duplicate_path: "같은 경로가 둘이에요.",
    too_large: "파일이 1MB를 넘어요.",
    invalid_variable_name: "칸 이름은 글자로 시작하고 글자 · 숫자 · 밑줄만 써요.",
    duplicate_variable: "같은 이름의 칸이 둘이에요.",
    missing_options: "선택 칸에는 선택지을 적어 주세요.",
    invalid_default: "기본값이 칸의 종류와 맞지 않아요.",
    invalid_app_id: "앱 번호를 확인해 주세요. 예: search-console",
    duplicate_app: "같은 앱이 둘이에요.",
    duplicate_approval: "같은 승인 자리가 둘이에요.",
    purpose_too_long: "목적은 200자까지 적을 수 있어요.",
    missing_value: "채워 주세요.",
    invalid_value: "값을 확인해 주세요.",
    unknown_variable: "템플릿에 없는 칸이에요.",
    purpose_overflow: "채운 값을 넣으면 200자를 넘어요. 값을 줄이거나 템플릿의 목적을 고쳐 주세요.",
    empty_team_name: "팀 이름을 적어 주세요.",
    unassigned_approval: "이 자리를 맡을 사람을 선택해 주세요.",
    unknown_approval: "템플릿에 없는 승인 자리예요.",
    approver_outside: "이 조직의 사람을 선택해 주세요.",
    injector_outside: "이 조직의 사람만 넣을 수 있어요.",
    injector_cannot_write: "조직의 소유자이거나 승인자로 팀에 드는 사람만 넣을 수 있어요.",
};

/** 창구가 글자로 보낸 종류가 아는 고칠 곳인가. 문구 표가 모든 종류를 들고 있어 그 표로 가린다 */
export const isIssueKind = (kind: string): kind is TemplateIssueKind => Object.hasOwn(MESSAGES, kind);

/** 종류에 맞지 않는 값의 문구. 주소와 선택 칸은 무엇을 적어야 하는지 알린다 */
const invalidValue = (template: Template | undefined, name: string): string =>
{
    switch (template?.variables.find((variable) => variable.name === name)?.kind)
    {
        case "url":
            return "https://로 시작하는 주소를 적어 주세요.";
        case "choice":
            return "선택지 가운데 하나를 선택해 주세요.";
        default:
            return MESSAGES.invalid_value;
    }
};

/** 자리(`at`)를 탭과 사람이 읽는 자리로 옮긴다. 칸 · 승인 자리 · 팀원은 템플릿에서 이름을 찾는다 */
const placeOf = (at: string, template: Template | undefined): { readonly tab: TemplateTab; readonly where: string; readonly name: string } =>
{
    const [head = "", ...rest] = at.split(".");
    const tail = rest.join(".");

    switch (head)
    {
        case "variables":
            return { tab: "config", where: `채울 칸 · ${template?.variables.find((variable) => variable.name === tail)?.label ?? tail}`, name: tail };
        case "approvals":
            return { tab: "config", where: `승인 자리 · ${template?.approvals.find((slot) => slot.key === tail)?.label ?? tail}`, name: tail };
        case "apps":
            return { tab: "config", where: `필요한 앱 · ${tail}`, name: tail };
        case "name":
            return { tab: "config", where: "일반 · 이름", name: "" };
        case "purpose":
            return { tab: "config", where: "일반 · 목적", name: "" };
        case "teamName":
            return { tab: "config", where: "팀 이름", name: "" };
        case "by":
            return { tab: "config", where: "넣는 사람", name: "" };
        case "lead":
            return { tab: "members", where: "팀 코디네이터", name: "" };
        case "schedules":
            return { tab: "schedules", where: `일정 · ${template?.members.find((member) => member.key === tail)?.role ?? tail}`, name: tail };
        default:
            break;
    }

    if (head.startsWith("members"))
    {
        const key = tail.split(".")[0] ?? "";

        return { tab: "members", where: key === "" ? "팀원" : `팀원 · ${template?.members.find((member) => member.key === key)?.role ?? key}`, name: key };
    }

    if (head.startsWith("project.schedules") || at.startsWith("project.schedules"))
    {
        return { tab: "space", where: "프로젝트 템플릿 · 일정", name: "" };
    }

    if (at === "project.purpose")
    {
        return { tab: "space", where: "프로젝트 템플릿 · 목적", name: "" };
    }

    if (at.startsWith("space/"))
    {
        return { tab: "space", where: `팀 공간 템플릿 · ${at.slice("space/".length)}`, name: "" };
    }

    return at.startsWith("project")
        ? { tab: "space", where: `프로젝트 템플릿 · ${at.replace(/^project(\.folders)?\/?/, "")}`, name: "" }
        : { tab: "config", where: at, name: "" };
};

/** 고칠 곳 하나를 사람이 읽는 자리와 문구로 옮긴다 */
export const issueView = (issue: TemplateIssue, template?: Template): IssueView =>
{
    const place = placeOf(issue.at, template);
    const message = issue.kind === "invalid_value" ? invalidValue(template, place.name) : MESSAGES[issue.kind];

    return { tab: place.tab, where: place.where, message };
};

/** 넣기 마법사의 걸음 */
export type WizardStep = "target" | "values" | "approvers" | "review";

export const WIZARD_STEPS: ReadonlyArray<{ readonly key: WizardStep; readonly label: string }> = [
    { key: "target", label: "조직" },
    { key: "values", label: "채울 칸" },
    { key: "approvers", label: "승인자" },
    { key: "review", label: "계획 보기" },
];

/** 고칠 곳이 어느 걸음의 것인가. 템플릿 자체의 문제(검사)는 계획 보기에서 보인다 */
export const stepOfIssue = (issue: TemplateIssue): WizardStep =>
{
    if (issue.at === "teamName" || issue.at === "by")
    {
        return "target";
    }

    if (issue.at.startsWith("variables.") && ["missing_value", "invalid_value", "unknown_variable"].includes(issue.kind))
    {
        return "values";
    }

    return issue.at.startsWith("approvals.") && ["unassigned_approval", "unknown_approval", "approver_outside"].includes(issue.kind) ? "approvers" : "review";
};

/** 걸음 하나에 보일 고칠 곳 */
export const issuesForStep = (step: WizardStep, issues: ReadonlyArray<TemplateIssue>): ReadonlyArray<TemplateIssue> => issues.filter((issue) => stepOfIssue(issue) === step);

/** 고칠 곳이 있는 첫 걸음. 없으면 `undefined` 다. 계획을 세우지 못하면 마법사가 그 걸음으로 돌아간다 */
export const firstBlockedStep = (issues: ReadonlyArray<TemplateIssue>): WizardStep | undefined =>
    WIZARD_STEPS.find((step) => issuesForStep(step.key, issues).length > 0)?.key;

/** 칸 하나에 걸린 고칠 곳의 문구. 마법사가 그 칸 아래에 적는다 */
export const fieldIssue = (issues: ReadonlyArray<TemplateIssue>, at: string, template?: Template): string | undefined =>
{
    const found = issues.find((issue) => issue.at === at);

    return found === undefined ? undefined : issueView(found, template).message;
};

const optionalText = (value: string | undefined): string | undefined => (value === undefined || value.trim() === "" ? undefined : value.trim());

/**
 * 저장 전에 초안을 다듬는다. 이름 · 키 · 경로의 앞뒤 빈칸을 걷고, 비운 선택 칸(설명 · 목적 · 기본값 · 첫 메시지 · 이유)은 칸째 뺀다.
 * 선택 칸이 아닌 칸의 선택지도 뺀다. 화면이 빈 글을 남기면 기본값 · 첫 메시지의 규칙에 걸리기 때문이다.
 */
export const cleanTemplate = (draft: Template): Template =>
{
    const description = optionalText(draft.description);
    const purpose = optionalText(draft.purpose);
    const firstMessage = optionalText(draft.project.firstMessage);
    const projectPurpose = optionalText(draft.project.purpose);
    const { description: _description, purpose: _purpose, ...rest } = draft;
    const { firstMessage: _firstMessage, purpose: _projectPurpose, ...project } = draft.project;

    return {
        ...rest,
        name: draft.name.trim(),
        ...(description === undefined ? {} : { description }),
        ...(purpose === undefined ? {} : { purpose }),
        members: draft.members.map(({ initialMessage, ...member }) =>
        {
            const message = optionalText(initialMessage);

            return { ...member, key: member.key.trim(), role: member.role.trim(), ...(message === undefined ? {} : { initialMessage: message }) };
        }),
        apps: draft.apps.map(({ reason, ...app }) =>
        {
            const why = optionalText(reason);

            return { ...app, appId: app.appId.trim(), ...(why === undefined ? {} : { reason: why }) };
        }),
        approvals: draft.approvals.map(({ description: about, ...slot }) =>
        {
            const text = optionalText(about);

            return { ...slot, key: slot.key.trim(), label: slot.label.trim(), ...(text === undefined ? {} : { description: text }) };
        }),
        space: draft.space.map((file) => ({ ...file, path: file.path.trim() })),
        project: {
            ...project,
            folders: project.folders.map((folder) => folder.trim()).filter((folder) => folder !== ""),
            files: project.files.map((file) => ({ ...file, path: file.path.trim() })),
            ...(firstMessage === undefined ? {} : { firstMessage }),
            ...(projectPurpose === undefined ? {} : { purpose: projectPurpose }),
        },
        variables: draft.variables.map(({ default: fallback, options, description: about, ...variable }) =>
        {
            const value = optionalText(fallback);
            const text = optionalText(about);
            const choices = (options ?? []).map((option) => option.trim()).filter((option) => option !== "");

            return {
                ...variable,
                name: variable.name.trim(),
                label: variable.label.trim(),
                ...(value === undefined ? {} : { default: value }),
                ...(variable.kind === "choice" ? { options: choices } : {}),
                ...(text === undefined ? {} : { description: text }),
            };
        }),
    };
};

/** 쉼표나 줄로 적은 목록을 나눈다(선택지 · 폴더) */
export const splitList = (text: string): ReadonlyArray<string> => text.split(/[\n,]/).map((item) => item.trim()).filter((item) => item !== "");

/** 템플릿의 번호를 Console 의 꼴(`template_…`)로 적는다 */
export const templateLabel = (id: string): string => `template_${id.replace(/-/g, "").slice(0, 24)}`;

const HANGUL_FIRST = 0xac00;
const HANGUL_LAST = 0xd7a3;

/** 끝 글자에 받침이 있는가. 한글은 글자로, 숫자는 읽는 소리로, 로마자는 l · m · n 으로 가린다 */
export const hasFinal = (word: string): boolean =>
{
    const last = word.trim().at(-1) ?? "";
    const code = last.codePointAt(0) ?? 0;

    if (code >= HANGUL_FIRST && code <= HANGUL_LAST)
    {
        return (code - HANGUL_FIRST) % 28 !== 0;
    }

    if (/[0-9]/.test(last))
    {
        return "013678".includes(last);
    }

    return /[lmn]/i.test(last);
};

/** 「기획자예요」 · 「리서처예요」 · 「검수자예요」 · 「담당이에요」 */
const isWord = (word: string): string => `${word}${hasFinal(word) ? "이에요" : "예요"}`;

/** 「역할을」 · 「담당자를」 */
const objectOf = (word: string): string => `${word}${hasFinal(word) ? "을" : "를"}`;

/**
 * 넣은 팀원이 팀 채널에 올리는 소개. 이름과 맡은 일(이름과 다를 때) · 팀 코디네이터인지 · 하는 일 한 줄이다.
 * 하는 일은 에이전트 정의의 설명을 한 줄로 접은 것이고, 설명이 비어 역할과 같으면 적지 않는다.
 */
export const introductionText = (intro: Pick<Introduction, "name" | "role" | "line" | "lead">): string =>
{
    const greeting = intro.role === intro.name ? `안녕하세요, ${isWord(intro.name)}.` : `안녕하세요, ${objectOf(intro.role)} 맡은 ${isWord(intro.name)}.`;
    const lead = intro.lead ? " 이 팀의 팀 코디네이터예요." : "";
    const work = intro.line === intro.role ? "" : `\n하는 일: ${intro.line}`;

    return `${greeting}${lead}${work}`;
};

/** 앱 권한의 이름. 동의 화면 · 설치한 앱과 같은 말이다(`@os-playground/apps` 의 `PERMISSION_COPY`). 모르는 이름은 그대로 둔다 */
export const permissionLabel = (permission: string): string =>
{
    const known = PERMISSIONS.find((candidate) => candidate === permission);

    return known === undefined ? permission : PERMISSION_COPY[known].title;
};

/** 칸의 종류. 선택 칸은 선택지을 함께 받는다 */
export const VARIABLE_KINDS: ReadonlyArray<{ readonly key: Template["variables"][number]["kind"]; readonly label: string }> = [
    { key: "text", label: "글" },
    { key: "url", label: "주소" },
    { key: "list", label: "목록" },
    { key: "choice", label: "선택" },
];
