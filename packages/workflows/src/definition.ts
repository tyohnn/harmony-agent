import { Option, Schema } from "effect";

/** 워크플로 정의에서 실행 전에 읽는 칸. `run` 은 해석기 안에만 있고 여기 오지 않는다 */
export type Trigger =
    | { readonly kind: "schedule"; readonly cron: string; readonly timeZone: string }
    | { readonly kind: "webhook" }
    | { readonly kind: "app_event"; readonly app: string; readonly event: string };

export interface Definition
{
    readonly name: string;
    readonly triggers: ReadonlyArray<Trigger>;
}

const NAME_LIMIT = 100;
const TRIGGER_LIMIT = 10;
const CRON_FIELD = /^(\*|[0-9]{1,2}(-[0-9]{1,2})?)(\/[0-9]{1,2})?(,(\*|[0-9]{1,2}(-[0-9]{1,2})?)(\/[0-9]{1,2})?)*$/;
const ZONE = /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$|^UTC$/;
const NAME = /^[A-Za-z_$][A-Za-z0-9_$-]{0,99}$/;

const RawTrigger = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("schedule"), cron: Schema.String, timeZone: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("webhook") }),
    Schema.Struct({ kind: Schema.Literal("app_event"), app: Schema.String, event: Schema.String }),
]);

const RawDefinition = Schema.Struct({ name: Schema.String, triggers: Schema.optionalKey(Schema.Array(Schema.Unknown)) });

const decodeDefinition = Schema.decodeUnknownOption(RawDefinition);
const decodeTrigger = Schema.decodeUnknownOption(RawTrigger);

/** cron 다섯 칸(분 시 일 월 요일)의 모양만 본다. 값의 범위와 시간대가 실제로 있는지는 일정을 거는 커널이 본다 */
export const isCron = (text: string): boolean =>
{
    const fields = text.trim().split(/\s+/);

    return fields.length === 5 && fields.every((field) => CRON_FIELD.test(field));
};

const readTrigger = (raw: unknown): Trigger | string =>
{
    const decoded = decodeTrigger(raw);
    if (Option.isNone(decoded))
    {
        return "트리거는 schedule() · webhook() · appEvent() 셋뿐이에요";
    }

    const trigger = decoded.value;
    switch (trigger.kind)
    {
        case "schedule":
            if (!isCron(trigger.cron))
            {
                return "schedule 의 cron 은 다섯 칸(분 시 일 월 요일)이어야 해요. 예: \"0 9 1 * *\"";
            }

            return ZONE.test(trigger.timeZone)
                ? { kind: "schedule", cron: trigger.cron.trim(), timeZone: trigger.timeZone }
                : "schedule 의 시간대는 \"Asia/Seoul\" 같은 IANA 이름이어야 해요";
        case "webhook":
            return { kind: "webhook" };
        case "app_event":
            return NAME.test(trigger.app) && trigger.event.length > 0 && trigger.event.length <= NAME_LIMIT
                ? { kind: "app_event", app: trigger.app, event: trigger.event }
                : "appEvent 는 앱 이름과 이벤트 이름(100자 이내)을 받아요";
    }
};

/**
 * 해석기가 모듈을 읽어 꺼낸 `export default` 의 이름과 트리거를 본다.
 * ⚠ 트리거는 10개까지 받는다. 앱 이벤트 트리거의 앱도 코드가 부르는 앱처럼 실행 주체가 추가한 앱이어야 하는지는 커널이 본다.
 */
export const parseDefinition = (raw: unknown): { readonly definition: Definition } | { readonly issue: string } =>
{
    const decoded = decodeDefinition(raw);
    if (Option.isNone(decoded))
    {
        return { issue: "모듈이 export default defineWorkflow({ name, run }) 를 내보내야 해요" };
    }

    const name = decoded.value.name.trim();
    if (name === "" || name.length > NAME_LIMIT)
    {
        return { issue: "defineWorkflow 의 name 은 100자 이내의 글이어야 해요" };
    }

    const rawTriggers = decoded.value.triggers ?? [];
    if (rawTriggers.length > TRIGGER_LIMIT)
    {
        return { issue: `triggers 는 ${TRIGGER_LIMIT}개까지 받아요` };
    }

    const triggers: Array<Trigger> = [];
    for (const raw of rawTriggers)
    {
        const trigger = readTrigger(raw);
        if (typeof trigger === "string")
        {
            return { issue: trigger };
        }

        triggers.push(trigger);
    }

    return { definition: { name, triggers } };
};
