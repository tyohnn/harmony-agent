import { Schema } from "effect";

import type { AttachItem, AttachTarget } from "@os-playground/agents";

import { itemKey, targetKey } from "./attachKeys";
import { paths } from "./paths";
import { json, read, send, type Sent } from "./request";

/**
 * 붙이기와 독립 스킬 창구를 부르는 함수들. 받은 JSON 은 Schema 로 읽는다.
 *
 * ⚠ 붙이기와 떼기는 사람만 한다. 거절은 403 이고 까닭의 글이 함께 온다. 창구는 부른 사람이 붙일 수 있는지(`canAttach`)를 함께 줘서 화면이 단추를 미리 가린다.
 */
const AppOption = Schema.Struct({ id: Schema.String, name: Schema.String, connector: Schema.Boolean });

const SkillOption = Schema.Struct({ id: Schema.String, name: Schema.String, description: Schema.String, version: Schema.Number });

const AttachedItem = Schema.Struct({
    key: Schema.String,
    item: Schema.Union([
        Schema.Struct({ kind: Schema.Literal("app"), appId: Schema.String }),
        Schema.Struct({ kind: Schema.Literal("skill"), skillId: Schema.String }),
    ]),
    name: Schema.String,
    connector: Schema.Boolean,
    description: Schema.optionalKey(Schema.String),
    attachedAt: Schema.String,
    by: Schema.optionalKey(Schema.String),
});

export type AttachedItem = typeof AttachedItem.Type;

export const AttachedView = Schema.Struct({
    canAttach: Schema.Boolean,
    attached: Schema.Array(AttachedItem),
    options: Schema.Struct({ apps: Schema.Array(AppOption), skills: Schema.Array(SkillOption) }),
});

export type AttachedView = typeof AttachedView.Type;

/** 그 자리에 붙은 것과 붙일 수 있는 것. 읽지 못하면 `undefined` 다 */
export const attachedTo = (target: AttachTarget): Promise<AttachedView | undefined> => read(AttachedView, paths.attachmentsApi(targetKey(target)));

export const attachTo = (target: AttachTarget, item: AttachItem): Promise<Sent<unknown>> => send(Schema.Unknown, paths.attachmentsApi(), json("POST", { target, item }));

export const detachFrom = (target: AttachTarget, item: AttachItem): Promise<Sent<unknown>> =>
    send(Schema.Unknown, paths.attachmentsApi(targetKey(target), itemKey(item)), { method: "DELETE" });

export const SkillRow = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    archived: Schema.Boolean,
    createdAt: Schema.String,
    current: Schema.optionalKey(Schema.Number),
    description: Schema.optionalKey(Schema.String),
    pending: Schema.Number,
});

export type SkillRow = typeof SkillRow.Type;

const NamedActor = Schema.Union([
    Schema.Struct({ type: Schema.Literal("user"), userId: Schema.String, name: Schema.String }),
    Schema.Struct({ type: Schema.Literal("instance"), instanceId: Schema.String, name: Schema.String }),
]);

export const SkillFileRow = Schema.Struct({ path: Schema.String, size: Schema.Number, sha256: Schema.String, mediaType: Schema.String });

export type SkillFileRow = typeof SkillFileRow.Type;

export const SkillReviewRow = Schema.Struct({
    status: Schema.Literals(["passed", "flagged", "unreadable"]),
    summary: Schema.String,
    findings: Schema.Array(Schema.Struct({ path: Schema.optionalKey(Schema.String), severity: Schema.Literals(["high", "medium", "low"]), reason: Schema.String })),
    reviewer: Schema.String,
    reviewedAt: Schema.String,
});

export type SkillReviewRow = typeof SkillReviewRow.Type;

export const SkillVersionRow = Schema.Struct({
    version: Schema.Number,
    status: Schema.Literals(["approved", "proposed", "rejected"]),
    description: Schema.String,
    content: Schema.String,
    files: Schema.Array(SkillFileRow),
    authoredBy: NamedActor,
    authoredAt: Schema.String,
    decidedBy: Schema.optionalKey(Schema.String),
    decidedAt: Schema.optionalKey(Schema.String),
    review: Schema.optionalKey(SkillReviewRow),
});

export type SkillVersionRow = typeof SkillVersionRow.Type;

export const SkillDetail = Schema.Struct({ ...SkillRow.fields, createdBy: Schema.String, versions: Schema.Array(SkillVersionRow) });

export type SkillDetail = typeof SkillDetail.Type;

export const listSkills = (archived = false): Promise<ReadonlyArray<SkillRow> | undefined> => read(Schema.Array(SkillRow), paths.skillsApi(archived));

export const skillDetail = async (id: string): Promise<Sent<SkillDetail>> => send(SkillDetail, paths.skillApi(id));

/** 판으로 올릴 것. `SKILL.md` 글 하나이거나 폴더(폴더 안의 경로와 파일)다 */
export type SkillSource =
    | { readonly kind: "text"; readonly content: string }
    | { readonly kind: "folder"; readonly files: ReadonlyArray<{ readonly path: string; readonly file: Blob }> };

/** 폴더는 `path` 와 `file` 을 같은 차례로 거듭 싣는다. 파일 이름의 `/` 는 떼어질 수 있어 경로를 따로 싣는다 */
const sourceBody = (source: SkillSource, name?: string): RequestInit =>
{
    if (source.kind === "text")
    {
        return json("POST", name === undefined ? { content: source.content } : { name, content: source.content });
    }

    const form = new FormData();

    if (name !== undefined)
    {
        form.append("name", name);
    }

    for (const each of source.files)
    {
        form.append("path", each.path);
        form.append("file", each.file);
    }

    return { method: "POST", body: form };
};

export const createSkill = (name: string, source: SkillSource): Promise<Sent<SkillRow>> => send(SkillRow, paths.skillsApi(), sourceBody(source, name));

export const addSkillVersion = (id: string, source: SkillSource): Promise<Sent<unknown>> => send(Schema.Unknown, paths.skillApi(id), sourceBody(source));

export const decideSkillVersion = (id: string, version: number, decision: "approved" | "rejected"): Promise<Sent<unknown>> =>
    send(Schema.Unknown, paths.skillVersionApi(id, version), json("POST", { decision }));

export const archiveSkill = (id: string): Promise<Sent<unknown>> => send(Schema.Unknown, paths.skillApi(id), { method: "DELETE" });
