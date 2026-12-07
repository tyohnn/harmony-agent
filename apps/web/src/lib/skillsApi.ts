import { Schema } from "effect";

import { paths } from "./paths";
import { json, read, send, type Sent } from "./request";
import { AppLogoView, AppSkillView, type SkillListingRow } from "./store";

/**
 * 독립 스킬의 모양과, 브라우저가 호출하는 길로 남은 것. 받은 JSON 은 Schema 로 읽는다. 붙이기는 2026-11-11 에 걷었다(자리마다의 켜기 `togglesApi.ts` 로 갈음).
 *
 * ⚠ 이 모듈은 서버(`skills/_lib/loadSkills.ts`)도 읽는다. 클라이언트 모듈의 값을 서버가 import 하지 않도록 스킬 화면이 읽는 스키마는 여기에 둔다.
 * ⚠ 읽기와 바꾸기는 서버로 옮겼다(`(app)/_lib/skillActions.ts`). 남은 브라우저 길은 목록을 열 때 읽는 `listSkills` 와,
 *    바이트를 싣는 `createSkill` · `addSkillVersion` 의 multipart 갈래다(큰 몸 예외 — 서명한 업로드 주소로 옮길 몫).
 */
export const SkillRow = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    /** 스킬이 든 조직 앱 */
    appId: Schema.optionalKey(Schema.String),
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

/** 스킬 목록 위에 서는 「앱의 스킬」 패키지의 줄. 설치한 앱 목록(`/api/apps`)에서 스킬이 든 부분만 읽는다 */
export const InstalledSkills = Schema.Struct({ id: Schema.String, name: Schema.String, logo: Schema.optionalKey(AppLogoView), skills: Schema.optionalKey(Schema.Array(AppSkillView)) });

export type InstalledSkills = typeof InstalledSkills.Type;

/** 심사 대기의 줄. 업로드한 버전의 글을 함께 싣는다 */
export const ReviewQueue = Schema.Array(Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    description: Schema.String,
    categories: Schema.Array(Schema.String),
    files: Schema.Array(Schema.Struct({ path: Schema.String, content: Schema.String })),
}));

export type ReviewQueue = typeof ReviewQueue.Type;

/** 스토어 파일 창구(`/api/store/skills/:id/files`)의 답 */
export const StandaloneFiles = Schema.Struct({ name: Schema.String, version: Schema.Number, files: Schema.Array(Schema.Struct({ path: Schema.String, content: Schema.String })) });

export type StandaloneFiles = typeof StandaloneFiles.Type;

/**
 * 이 스킬로 업로드한 게시 줄 가운데 지금 살아 있는 것(심사 중 · 게시됨). 거절 · 거둔 줄은 배지를 세우지 않는다.
 * 게시 목록 창구는 조직의 줄 전체를 주므로 서버가 이 스킬의 것만 걸러 화면에 넘긴다.
 */
export const activeListing = (rows: ReadonlyArray<SkillListingRow>, skillId: string): SkillListingRow | undefined =>
    rows.find((each) => each.sourceSkillId === skillId && (each.status === "submitted" || each.status === "published"));

/** 버전으로 올릴 것. `SKILL.md` 글 하나이거나 폴더(폴더 안의 경로와 파일)다 */
export type SkillSource =
    | { readonly kind: "text"; readonly content: string }
    | { readonly kind: "folder"; readonly files: ReadonlyArray<{ readonly path: string; readonly file: Blob }> };

/** 폴더는 `path` 와 `file` 을 같은 차례로 거듭 싣는다. 파일 이름의 `/` 는 떼어질 수 있어 경로를 따로 싣는다 */
const sourceBody = (source: SkillSource, name?: string, appId?: string): RequestInit =>
{
    if (source.kind === "text")
    {
        return json("POST", { ...(name === undefined ? {} : { name }), ...(appId === undefined ? {} : { appId }), content: source.content });
    }

    const form = new FormData();

    if (name !== undefined)
    {
        form.append("name", name);
    }

    if (appId !== undefined)
    {
        form.append("appId", appId);
    }

    for (const each of source.files)
    {
        form.append("path", each.path);
        form.append("file", each.file);
    }

    return { method: "POST", body: form };
};

/** 스킬을 만든다. `appId` 는 스킬이 들 조직 앱이고, 비우면 스킬 이름으로 조직 앱을 새로 세운다 */
export const createSkill = (name: string, source: SkillSource, appId?: string): Promise<Sent<SkillRow>> => send(SkillRow, paths.skillsApi(), sourceBody(source, name, appId));

export const addSkillVersion = (id: string, source: SkillSource): Promise<Sent<unknown>> => send(Schema.Unknown, paths.skillApi(id), sourceBody(source));
