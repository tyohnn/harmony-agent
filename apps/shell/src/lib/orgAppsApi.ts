import { Schema } from "effect";

import { SkillRow } from "./skillsApi";

/**
 * 조직 앱(2026-11-16)의 창구 모양. 서버의 첫 읽기와 화면이 함께 읽는다(`GET /api/org-apps` · `GET /api/org-apps/[id]`).
 * 조직 앱은 조직이 만들고 구성원이 스킬을 고치는 앱이고, 커넥터는 조직 소유자가 하나까지 잇는다.
 */
export const OrgAppView = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    createdBy: Schema.String,
    createdAt: Schema.String,
    archived: Schema.Boolean,
    /** 이은 커넥터의 번호. 잇지 않았으면 없다 */
    connectorId: Schema.optionalKey(Schema.String),
    /** 커넥터를 이어 매니페스트에 서버가 섰는가 */
    connected: Schema.Boolean,
    canArchive: Schema.Boolean,
    canAttach: Schema.Boolean,
    canAddSkills: Schema.Boolean,
    /** 든 스킬의 수 */
    skills: Schema.Number,
});

export type OrgAppView = typeof OrgAppView.Type;

/** 조직 앱 하나: 줄과 든 스킬(스킬 목록과 같은 모양) */
export const OrgAppDetail = Schema.Struct({ ...OrgAppView.fields, skillRows: Schema.Array(SkillRow) });

export type OrgAppDetail = typeof OrgAppDetail.Type;
