import { fitsKind, type SkeletonFile, type Template, type TemplateIssue, type TemplateSchedule, type TemplateVariable } from "./template";

/**
 * 채울 칸을 템플릿에 넣는다(11단계). 넣는 조직이 채운 값이 자리표시(`{{이름}}`)에 들어간다.
 *
 * 넣는 자리는 팀원 에이전트 정의의 프롬프트(`system`)와 설명, 팀원의 첫 메시지, 팀 · 프로젝트 일정의 말, 팀 공간과 프로젝트의 파일 내용,
 * 프로젝트의 첫 메시지, 팀과 프로젝트의 목적이다. 경로 · 키 · 도구 · 모델처럼 기계가 읽는 칸에는 넣지 않는다.
 *
 * ⚠ **한 번에 넣는다.** 값 안에 `{{site}}` 가 있어도 다시 채우지 않는다. 넣는 조직이 적은 글이 다른 칸을 끌어오지 못하게 한다.
 * ⚠ **선언하지 않은 자리표시는 그대로 두고 알린다.** 팀 공간의 프레임에는 글쓴이 에이전트가 채울 자리가 있을 수 있다.
 * ⚠ 선언하지 않은 칸의 값은 받지 않는다. 칸 이름의 오타를 조용히 넘기면 그 칸은 빈 채로 넣어진다.
 * ⚠ 목적은 채운 뒤에 200자를 넘을 수 있다. 여기서는 채우기만 하고, 넘치는지는 넣을 계획(`planInjection`)이 잰다.
 */
export type TemplateValues = Readonly<Record<string, string>>;

/** 선언하지 않은 자리표시 하나와 그 자리(`project/브리프.md` · `members.writer.system`) */
export interface Placeholder
{
    readonly name: string;
    readonly at: string;
}

export type Rendered =
    | { readonly kind: "rendered"; readonly template: Template; readonly values: Readonly<Record<string, string>>; readonly unknownPlaceholders: ReadonlyArray<Placeholder> }
    | { readonly kind: "invalid_values"; readonly issues: ReadonlyArray<TemplateIssue> };

const PLACEHOLDER = /\{\{\s*([\p{L}_][\p{L}\p{N}_]*)\s*\}\}/gu;

/** 글 안의 자리표시 이름. 나온 차례대로이고 겹친 이름도 그대로 둔다 */
export const placeholdersIn = (text: string): ReadonlyArray<string> => [...text.matchAll(PLACEHOLDER)].map((match) => match[1] ?? "");

/** 목록 칸의 값. 줄이나 쉼표로 나누고 빈 항목을 버린 뒤 쉼표로 잇는다 */
const listOf = (value: string): string => value.split(/[\n,]/).map((item) => item.trim()).filter((item) => item !== "").join(", ");

type Resolved = { readonly kind: "value"; readonly value: string } | { readonly kind: "issue"; readonly issue: TemplateIssue };

const resolve = (variable: TemplateVariable, given: string | undefined): Resolved =>
{
    const at = `variables.${variable.name}`;
    const typed = given === undefined ? "" : variable.kind === "list" ? listOf(given) : given.trim();
    const value = typed !== "" ? typed : (variable.default ?? "").trim();

    if (value === "")
    {
        return variable.required ? { kind: "issue", issue: { kind: "missing_value", at } } : { kind: "value", value: "" };
    }

    return fitsKind(variable, value) ? { kind: "value", value } : { kind: "issue", issue: { kind: "invalid_value", at } };
};

/** 채운 값을 칸마다 정한다. 비운 칸은 기본값으로 채우고, 고칠 곳을 모두 모은다 */
const resolveValues = (variables: ReadonlyArray<TemplateVariable>, values: TemplateValues): { readonly values: Record<string, string>; readonly issues: ReadonlyArray<TemplateIssue> } =>
{
    const declared = new Set(variables.map((variable) => variable.name));
    const outcomes = variables.map((variable) => [variable.name, resolve(variable, values[variable.name])] as const);
    const unknown = Object.keys(values).filter((name) => !declared.has(name)).map((name): TemplateIssue => ({ kind: "unknown_variable", at: `variables.${name}` }));

    return {
        values: Object.fromEntries(outcomes.flatMap(([name, outcome]) => (outcome.kind === "value" ? [[name, outcome.value]] : []))),
        issues: [...outcomes.flatMap(([, outcome]) => (outcome.kind === "issue" ? [outcome.issue] : [])), ...unknown],
    };
};

/**
 * 채운 값을 템플릿에 넣는다. 고칠 값이 하나라도 있으면 아무것도 넣지 않고 그 이유를 모두 돌려준다.
 * 넣었으면 넣은 템플릿과, 기본값까지 채운 값과, 선언하지 않은 자리표시를 돌려준다.
 */
export const renderTemplate = (template: Template, given: TemplateValues): Rendered =>
{
    const { values, issues } = resolveValues(template.variables, given);

    if (issues.length > 0)
    {
        return { kind: "invalid_values", issues };
    }

    const unknown: Array<Placeholder> = [];
    const fill = (text: string, at: string): string =>
        text.replace(PLACEHOLDER, (whole: string, name: string) =>
        {
            const value = values[name];

            if (value === undefined)
            {
                unknown.push({ name, at });

                return whole;
            }

            return value;
        });
    const fillSchedule = (schedule: TemplateSchedule, at: string): TemplateSchedule => ({ ...schedule, message: fill(schedule.message, at) });
    const fillFile = (file: SkeletonFile, prefix: string): SkeletonFile => ({ ...file, content: fill(file.content, `${prefix}/${file.path}`) });

    const members = template.members.map((member) => ({
        ...member,
        agent: {
            ...member.agent,
            ...(member.agent.system === undefined ? {} : { system: fill(member.agent.system, `members.${member.key}.system`) }),
            ...(member.agent.description === undefined ? {} : { description: fill(member.agent.description, `members.${member.key}.description`) }),
        },
        ...(member.initialMessage === undefined ? {} : { initialMessage: fill(member.initialMessage, `members.${member.key}.initialMessage`) }),
    }));
    const schedules = template.schedules.map((schedule) => fillSchedule(schedule, `schedules.${schedule.member}`));
    const space = template.space.map((file) => fillFile(file, "space"));
    const project = {
        ...template.project,
        ...(template.project.purpose === undefined ? {} : { purpose: fill(template.project.purpose, "project.purpose") }),
        files: template.project.files.map((file) => fillFile(file, "project")),
        ...(template.project.firstMessage === undefined ? {} : { firstMessage: fill(template.project.firstMessage, "project.firstMessage") }),
        schedules: template.project.schedules.map((schedule, index) => fillSchedule(schedule, `project.schedules[${index}]`)),
    };

    return { kind: "rendered", template: { ...template, ...(template.purpose === undefined ? {} : { purpose: fill(template.purpose, "purpose") }), members, schedules, space, project }, values, unknownPlaceholders: unknown };
};
