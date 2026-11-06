import { Option, Schema } from "effect";

import { Template, type TemplateDiff, type TemplateIssue } from "@os-playground/collab";

import { paths } from "./paths";
import { json, read, send, type Sent } from "./request";
import { isIssueKind } from "./templates";

/**
 * 템플릿 창구를 부르는 함수들. 받은 JSON 은 Schema 로 읽는다.
 *
 * ⚠ 저장 · 계획 · 넣기가 422 로 답하면 고칠 곳(`issues`)을 함께 읽어 돌려준다. 화면은 그 자리 아래에 문구를 적는다.
 */
export const TemplateRow = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    description: Schema.optionalKey(Schema.String),
    version: Schema.Number,
    members: Schema.Number,
    updatedAt: Schema.String,
});

export type TemplateRow = typeof TemplateRow.Type;

const VersionRow = Schema.Struct({ version: Schema.Number, createdAt: Schema.String, content: Template });

export const TemplateDetail = Schema.Struct({
    template: Schema.Struct({ id: Schema.String, version: Schema.Number, content: Template, createdAt: Schema.String, updatedAt: Schema.String }),
    versions: Schema.Array(VersionRow),
});

export type TemplateDetail = typeof TemplateDetail.Type;

const Changes = Schema.Struct({ added: Schema.Array(Schema.String), removed: Schema.Array(Schema.String), changed: Schema.Array(Schema.String) });

const Diff = Schema.Struct({
    general: Schema.Array(Schema.Literals(["name", "description", "purpose"])),
    members: Schema.Struct({
        added: Schema.Array(Schema.String),
        removed: Schema.Array(Schema.String),
        changed: Schema.Array(Schema.Struct({ key: Schema.String, fields: Schema.Array(Schema.Literals(["role", "agent", "initialMessage", "budgetUsd"])) })),
    }),
    lead: Schema.optionalKey(Schema.Struct({ before: Schema.optionalKey(Schema.String), after: Schema.optionalKey(Schema.String) })),
    schedules: Changes,
    space: Changes,
    project: Schema.Struct({ folders: Changes, files: Changes, firstMessage: Schema.Boolean, purpose: Schema.Boolean, schedules: Changes }),
    apps: Changes,
    approvals: Changes,
    variables: Changes,
});

const Issue = Schema.Struct({ kind: Schema.String, at: Schema.String });

const Issues = Schema.Struct({ error: Schema.String, issues: Schema.Array(Issue) });

const Placeholder = Schema.Struct({ name: Schema.String, at: Schema.String });

const MissingApp = Schema.Struct({ appId: Schema.String, installed: Schema.Boolean, permissions: Schema.Array(Schema.String) });

export const PlanView = Schema.Struct({
    kind: Schema.Literal("planned"),
    team: Schema.Struct({ name: Schema.String, purpose: Schema.String }),
    /** 이 팀이 템플릿으로 여는 프로젝트의 목적. 칸을 채운 글이고, 없으면 빈 글이다 */
    projectPurpose: Schema.String,
    members: Schema.Array(Schema.Struct({
        key: Schema.String,
        role: Schema.String,
        name: Schema.String,
        model: Schema.String,
        lead: Schema.Boolean,
        schedule: Schema.optionalKey(Schema.Struct({ expression: Schema.String, timezone: Schema.String })),
        initialMessage: Schema.optionalKey(Schema.String),
    })),
    approvers: Schema.Array(Schema.Struct({ slot: Schema.String, label: Schema.String, userId: Schema.String, name: Schema.String })),
    spaceFiles: Schema.Array(Schema.String),
    missingApps: Schema.Array(MissingApp),
    unknownPlaceholders: Schema.Array(Placeholder),
    introductions: Schema.Array(Schema.Struct({ key: Schema.String, name: Schema.String, role: Schema.String, line: Schema.String, lead: Schema.Boolean })),
});

export type PlanView = typeof PlanView.Type;

const Person = Schema.Struct({ userId: Schema.String, name: Schema.String });

/** 넣을 수 있는 조직(지금 조직이 맨 앞)과 조직마다 승인자로 고를 사람. `people` 은 지금 조직의 사람이다 */
export const InjectContext = Schema.Struct({
    organizations: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String, people: Schema.optionalKey(Schema.Array(Person)) })),
    people: Schema.Array(Person),
});

export type InjectContext = typeof InjectContext.Type;

const Injected = Schema.Struct({ teamId: Schema.String, introduced: Schema.Number, missingApps: Schema.Array(MissingApp), unknownPlaceholders: Schema.Array(Placeholder) });

export const TeamTemplateView = Schema.NullOr(Schema.Struct({
    source: Schema.Struct({ templateId: Schema.String, version: Schema.Number, local: Schema.Boolean, name: Schema.optionalKey(Schema.String) }),
    name: Schema.String,
    injectedAt: Schema.String,
    approvers: Schema.Array(Schema.Struct({ label: Schema.String, name: Schema.String })),
    project: Schema.Struct({ folders: Schema.Array(Schema.String), files: Schema.Array(Schema.String), firstMessage: Schema.optionalKey(Schema.String) }),
}));

export type TeamTemplateView = typeof TeamTemplateView.Type;

/** 고칠 곳이 함께 올 수 있는 답. 422 면 `issues` 가 선다 */
export type Checked<A> = { readonly ok: true; readonly value: A } | { readonly ok: false; readonly status: number; readonly error: string; readonly issues: ReadonlyArray<TemplateIssue> };

/** 창구가 `kind` 를 글자로 보낸다. 아는 종류만 도메인의 고칠 곳으로 받고 모르는 것은 버린다 */
const asIssues = (rows: ReadonlyArray<{ readonly kind: string; readonly at: string }>): ReadonlyArray<TemplateIssue> =>
    rows.flatMap((row): ReadonlyArray<TemplateIssue> => (isIssueKind(row.kind) ? [{ kind: row.kind, at: row.at }] : []));

/** 창구를 부르고, 422 면 고칠 곳을 함께 읽는다 */
const checked = async <A, I>(schema: Schema.Codec<A, I>, url: string, init: RequestInit): Promise<Checked<A>> =>
{
    try
    {
        const response = await fetch(url, init);
        const body: unknown = await response.json().catch(() => null);

        if (response.ok)
        {
            const decoded = Schema.decodeUnknownOption(schema)(body);

            return Option.isSome(decoded) ? { ok: true, value: decoded.value } : { ok: false, status: response.status, error: "답을 읽지 못했어요. 다시 해 주세요.", issues: [] };
        }

        const reason = Schema.decodeUnknownOption(Issues)(body);
        const message = Schema.decodeUnknownOption(Schema.Struct({ error: Schema.String }))(body);

        return {
            ok: false,
            status: response.status,
            error: Option.isSome(reason) ? reason.value.error : Option.isSome(message) ? message.value.error : "다시 해 주세요.",
            issues: Option.isSome(reason) ? asIssues(reason.value.issues) : [],
        };
    }
    catch
    {
        return { ok: false, status: 0, error: "연결이 끊겼어요. 잠시 뒤 다시 해 주세요.", issues: [] };
    }
};

export const listTemplates = (): Promise<ReadonlyArray<TemplateRow> | undefined> => read(Schema.Array(TemplateRow), paths.templatesApi());

export const templateDetail = (id: string): Promise<Sent<TemplateDetail>> => send(TemplateDetail, paths.templateApi(id));

const Saved = Schema.Struct({ id: Schema.String, version: Schema.Number });

/** 팀을 뽑아 버전 1 로 저장한다 */
export const templateFromTeam = (teamId: string): Promise<Checked<{ readonly id: string; readonly version: number }>> => checked(Saved, paths.templatesApi(), json("POST", { teamId }));

/** 내용을 그대로 새 템플릿으로 저장한다(복제) */
export const copyTemplate = (content: Template): Promise<Checked<{ readonly id: string; readonly version: number }>> => checked(Saved, paths.templatesApi(), json("POST", { content }));

/** 새 판으로 저장한다. 기준 판이 지금과 다르면 409 다 */
export const saveTemplate = (id: string, content: Template, version: number): Promise<Checked<{ readonly id: string; readonly version: number }>> =>
    checked(Saved, paths.templateApi(id), json("PATCH", { content, version }));

export const templateDiff = async (id: string, from: number, to: number): Promise<TemplateDiff | undefined> => read(Diff, paths.templateDiffApi(id, from, to));

export interface InjectDraft
{
    readonly version: number;
    readonly tenantId: string;
    readonly teamName: string;
    readonly values: Readonly<Record<string, string>>;
    readonly approvers: Readonly<Record<string, string>>;
}

export const injectContext = (id: string): Promise<InjectContext | undefined> => read(InjectContext, paths.templateInjectApi(id));

export const planInjection = (id: string, draft: InjectDraft): Promise<Checked<PlanView>> => checked(PlanView, paths.templatePlanApi(id), json("POST", draft));

export const inject = (id: string, draft: InjectDraft): Promise<Checked<typeof Injected.Type>> => checked(Injected, paths.templateInjectApi(id), json("POST", draft));

export const teamTemplateOf = (teamId: string): Promise<TeamTemplateView | undefined> => read(TeamTemplateView, paths.teamTemplateApi(teamId));

export const openFromTemplate = (teamId: string, name: string): Promise<Sent<{ readonly id: string }>> =>
    send(Schema.Struct({ id: Schema.String }), paths.teamTemplateProjectsApi(teamId), json("POST", { name }));
