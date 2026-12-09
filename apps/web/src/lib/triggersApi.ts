import { Schema } from "effect";

/**
 * 프로젝트의 트리거(2026-11-18). 프로젝트 설정의 「트리거」 칸이 서버에서 읽어 받는 모양이다. 웹훅의 비밀은 싣지 않고 「비밀 보기」로만 읽는다.
 * 앱 이벤트 줄은 앱 · 이벤트 이름과 구독 상태를 싣고, 그 비밀은 앱에만 넘겨 화면에 보이지 않는다.
 */
const fields = {
    id: Schema.String,
    projectId: Schema.String,
    instanceId: Schema.String,
    kind: Schema.Literals(["schedule", "webhook", "app_event"]),
    message: Schema.String,
    cron: Schema.optionalKey(Schema.String),
    timezone: Schema.optionalKey(Schema.String),
    appId: Schema.optionalKey(Schema.String),
    eventName: Schema.optionalKey(Schema.String),
    subscription: Schema.optionalKey(Schema.Literals(["pending", "active"])),
    enabled: Schema.Boolean,
    fromTemplate: Schema.Boolean,
    createdAt: Schema.String,
    updatedAt: Schema.String,
};

/** 고친 뒤의 줄(고치기 창구의 답). 에이전트 이름은 싣지 않는다 */
export const SavedTrigger = Schema.Struct(fields);

export type SavedTrigger = typeof SavedTrigger.Type;

export const TriggerRow = Schema.Struct({ ...fields, agentName: Schema.String });

export type TriggerRow = typeof TriggerRow.Type;

export const ProjectTriggers = Schema.Struct({ triggers: Schema.Array(TriggerRow), editable: Schema.Boolean });

export type ProjectTriggers = typeof ProjectTriggers.Type;

export const TriggerSecret = Schema.Struct({ secret: Schema.String });

/** 고친 줄. 준 칸만 바꾼다 */
export interface TriggerPatch
{
    readonly enabled?: boolean;
    readonly message?: string;
    readonly cron?: string;
    readonly timezone?: string;
}
