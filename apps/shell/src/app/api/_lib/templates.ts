import { Option, Schema } from "effect";

import type { InjectionPlan } from "@os-playground/agents";
import { LOCAL_TENANT, LOCAL_USER, type InjectionRequest, type TemplateIssue } from "@os-playground/kernel";

/**
 * 템플릿 창구들이 함께 쓰는 것. 넣기의 본문을 읽고, 도메인의 계획을 화면이 그릴 모양으로 옮긴다.
 *
 * ⚠ 넣는 조직은 지금 창의 조직(로컬 테넌트) 하나다. 다른 조직을 주면 받지 않는다. 조직을 오가는 일은 12단계에서 열린다.
 * ⚠ 넣는 사람은 창의 사람(`LOCAL_USER`)이다. 로그인이 들어오면 세션의 사람이 된다.
 */
export const InjectBody = Schema.Struct({
    version: Schema.Number,
    tenantId: Schema.String,
    values: Schema.Record(Schema.String, Schema.String),
    approvers: Schema.Record(Schema.String, Schema.String),
    teamName: Schema.optionalKey(Schema.String),
});

export type InjectBody = typeof InjectBody.Type;

/** 넣을 수 있는 조직과 고를 수 있는 사람 */
export const ORGANIZATIONS: ReadonlyArray<{ readonly id: string; readonly name: string }> = [{ id: LOCAL_TENANT.id, name: LOCAL_TENANT.name }];

export const PEOPLE: ReadonlyArray<{ readonly userId: string; readonly name: string }> = [{ userId: LOCAL_USER.id, name: LOCAL_USER.name }];

export type ReadInjection = { readonly kind: "ok"; readonly request: InjectionRequest } | { readonly kind: "bad"; readonly response: Response };

/** 넣기 · 계획의 본문을 커널의 요청으로 읽는다. 모양이 다르거나 넣을 수 없는 조직이면 돌려줄 답을 함께 준다 */
export const readInjection = async (request: Request, templateId: string): Promise<ReadInjection> =>
{
    const body = Schema.decodeUnknownOption(InjectBody)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return { kind: "bad", response: Response.json({ error: "넣을 내용을 다시 적어 주세요." }, { status: 400 }) };
    }

    if (!ORGANIZATIONS.some((organization) => organization.id === body.value.tenantId))
    {
        return { kind: "bad", response: Response.json({ error: "그 조직에는 아직 넣을 수 없어요." }, { status: 400 }) };
    }

    const { teamName, ...rest } = body.value;

    return { kind: "ok", request: { templateId, ...rest, by: LOCAL_USER.id, ...(teamName === undefined || teamName.trim() === "" ? {} : { teamName }) } };
};

export const invalid = (issues: ReadonlyArray<TemplateIssue>): Response => Response.json({ error: "고칠 곳이 있어요.", issues }, { status: 422 });

export const NO_TEMPLATE = { error: "템플릿이 없어요." };

export const NOT_MEMBER = { error: "그 조직의 구성원이 아니라서 넣을 수 없어요." };

const personName = (userId: string): string => PEOPLE.find((person) => person.userId === userId)?.name ?? "사람";

/** 세운 계획을 화면이 그릴 모양으로 옮긴다. 정의의 설정 전체는 싣지 않고 이름 · 모델 · 일정만 싣는다 */
export const planView = (plan: Extract<InjectionPlan, { kind: "planned" }>) => ({
    kind: "planned" as const,
    team: plan.team,
    members: plan.members.map((member) => ({
        key: member.key,
        role: member.role,
        name: member.definition.name,
        model: member.definition.model.id,
        lead: member.key === plan.lead,
        ...(member.deployment.schedule === undefined ? {} : { schedule: { expression: member.deployment.schedule.expression, timezone: member.deployment.schedule.timezone } }),
        ...(member.deployment.initialMessage === undefined ? {} : { initialMessage: member.deployment.initialMessage }),
    })),
    approvers: plan.approvers.map((approver) => ({ ...approver, name: personName(approver.userId) })),
    spaceFiles: plan.spaceFiles.map((file) => file.path),
    missingApps: plan.missingApps,
    unknownPlaceholders: plan.unknownPlaceholders,
    introductions: plan.introductions,
});
