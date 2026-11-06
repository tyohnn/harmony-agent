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

export const SkillVersionRow = Schema.Struct({
    version: Schema.Number,
    status: Schema.Literals(["approved", "proposed", "rejected"]),
    description: Schema.String,
    content: Schema.String,
    authoredBy: NamedActor,
    authoredAt: Schema.String,
    decidedBy: Schema.optionalKey(Schema.String),
    decidedAt: Schema.optionalKey(Schema.String),
});

export type SkillVersionRow = typeof SkillVersionRow.Type;

export const SkillDetail = Schema.Struct({ ...SkillRow.fields, createdBy: Schema.String, versions: Schema.Array(SkillVersionRow) });

export type SkillDetail = typeof SkillDetail.Type;

export const listSkills = (archived = false): Promise<ReadonlyArray<SkillRow> | undefined> => read(Schema.Array(SkillRow), paths.skillsApi(archived));

export const skillDetail = async (id: string): Promise<Sent<SkillDetail>> => send(SkillDetail, paths.skillApi(id));

export const createSkill = (name: string, content: string): Promise<Sent<SkillRow>> => send(SkillRow, paths.skillsApi(), json("POST", { name, content }));

export const addSkillVersion = (id: string, content: string): Promise<Sent<unknown>> => send(Schema.Unknown, paths.skillApi(id), json("POST", { content }));

export const decideSkillVersion = (id: string, version: number, decision: "approved" | "rejected"): Promise<Sent<unknown>> =>
    send(Schema.Unknown, paths.skillVersionApi(id, version), json("POST", { decision }));

export const archiveSkill = (id: string): Promise<Sent<unknown>> => send(Schema.Unknown, paths.skillApi(id), { method: "DELETE" });
