import { Option, Schema } from "effect";

import type { InjectionPlan } from "@os-playground/agents";
import { kernelFor, listPeople, membershipsOf, personOf, type InjectionRequest, type KernelConfig, type TemplateIssue } from "@os-playground/kernel";

/**
 * 템플릿 창구들이 함께 쓰는 것. 넣기의 본문을 읽고, 도메인의 계획을 화면이 그릴 모양으로 옮긴다.
 *
 * ⚠ 넣을 수 있는 조직은 호출한 사람이 구성원인 조직들이고 지금 조직이 맨 앞이다(12단계). 구성원이 아닌 조직이면 커널이 `not_member` 로 막는다.
 * ⚠ 넣는 사람은 호출한 사람이다.
 */
export const InjectBody = Schema.Struct({
    version: Schema.Number,
    tenantId: Schema.String,
    values: Schema.Record(Schema.String, Schema.String),
    approvers: Schema.Record(Schema.String, Schema.String),
    teamName: Schema.optionalKey(Schema.String),
});

export type InjectBody = typeof InjectBody.Type;

export interface Person
{
    readonly userId: string;
    readonly name: string;
}

/** 넣을 수 있는 조직과 그 조직에서 승인자로 선택할 수 있는 사람. 지금 조직이 맨 앞이다 */
export const organizationsOf = async (kernel: KernelConfig): Promise<ReadonlyArray<{ readonly id: string; readonly name: string; readonly people: ReadonlyArray<Person> }>> =>
{
    const memberships = [...await membershipsOf(kernel)].sort((left, right) => Number(right.tenantId === kernel.tenantId) - Number(left.tenantId === kernel.tenantId));

    return Promise.all(memberships.map(async (membership) => ({
        id: membership.tenantId,
        name: membership.tenantName,
        // ⚠ 호출한 사람이 구성원인 조직만 읽는다. 위의 소속이 그것을 보장한다
        people: (await listPeople(kernelFor(membership.tenantId, kernel.principal, kernel))).map((member) => ({ userId: member.userId, name: member.name ?? "사람" })),
    })));
};

/** 한 조직의 사람의 이름. 호출한 사람이 구성원이 아닌 조직이면 비어 있다 */
export const peopleIn = async (kernel: KernelConfig, tenantId: string): Promise<ReadonlyMap<string, string>> =>
    new Map(((await organizationsOf(kernel)).find((organization) => organization.id === tenantId)?.people ?? []).map((person) => [person.userId, person.name]));

export type ReadInjection = { readonly kind: "ok"; readonly request: InjectionRequest } | { readonly kind: "bad"; readonly response: Response };

/** 넣기 · 계획의 본문을 커널의 요청으로 읽는다. 모양이 다르면 돌려줄 답을 함께 준다 */
export const readInjection = async (request: Request, templateId: string, kernel: KernelConfig): Promise<ReadInjection> =>
{
    const body = Schema.decodeUnknownOption(InjectBody)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return { kind: "bad", response: Response.json({ error: "넣을 내용을 다시 적어 주세요." }, { status: 400 }) };
    }

    const { teamName, ...rest } = body.value;

    return { kind: "ok", request: { templateId, ...rest, by: personOf(kernel)?.userId ?? "", ...(teamName === undefined || teamName.trim() === "" ? {} : { teamName }) } };
};

export const invalid = (issues: ReadonlyArray<TemplateIssue>): Response => Response.json({ error: "고칠 곳이 있어요.", issues }, { status: 422 });

export const NO_TEMPLATE = { error: "템플릿이 없어요." };

export const NOT_MEMBER = { error: "그 조직의 멤버가 아니라서 넣을 수 없어요." };

/** 세운 계획을 화면이 그릴 모양으로 옮긴다. 정의의 설정 전체는 담지 않고 이름 · 모델 · 일정만 담는다. 팀과 프로젝트의 목적은 칸을 채운 텍스트다. 승인자의 이름은 넣는 조직의 사람에서 찾는다 */
export const planView = (plan: Extract<InjectionPlan, { kind: "planned" }>, names: ReadonlyMap<string, string>) => ({
    kind: "planned" as const,
    team: plan.team,
    projectPurpose: (plan.content.project.purpose ?? "").trim(),
    members: plan.members.map((member) => ({
        key: member.key,
        role: member.role,
        name: member.definition.name,
        model: member.definition.model.id,
        lead: member.key === plan.lead,
        ...(member.deployment.schedule === undefined ? {} : { schedule: { expression: member.deployment.schedule.expression, timezone: member.deployment.schedule.timezone } }),
        ...(member.deployment.initialMessage === undefined ? {} : { initialMessage: member.deployment.initialMessage }),
    })),
    approvers: plan.approvers.map((approver) => ({ ...approver, name: names.get(approver.userId) ?? "사람" })),
    spaceFiles: plan.spaceFiles.map((file) => file.path),
    missingApps: plan.missingApps,
    unknownPlaceholders: plan.unknownPlaceholders,
    introductions: plan.introductions,
});
