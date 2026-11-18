import { Schema } from "effect";

import type { TriggerEventChoiceFailure } from "@os-playground/kernel";

import type { Sent } from "./request";

/**
 * 앱이 보내는 이벤트(2026-11-18). 에이전트 정의의 앱 이벤트 트리거가 앱을 고르면 그 앱의 `events/list` 를 읽어(`GET /api/apps/[id]/events`)
 * 이벤트 이름을 선택 칸으로 고른다. 목록을 못 읽거나 비었으면 이름을 직접 적고 그 이유를 한 줄 보인다. 에이전트 실행 권한이 없는 앱도 목록은 오고
 * `canWake` 가 거짓이라 권한을 받아야 실행된다고 한 줄 덧붙인다.
 */
export const AppEventList = Schema.Struct({
    events: Schema.Array(Schema.Struct({ name: Schema.String, description: Schema.optionalKey(Schema.String) })),
    canWake: Schema.Boolean,
});

export type AppEventList = typeof AppEventList.Type;

/** 목록을 읽지 못한 이유의 상태와 글. 창구가 답에 싣고 화면은 그 글을 그대로 보인다 */
export const EVENT_LIST_FAILURE: Readonly<Record<TriggerEventChoiceFailure, { readonly status: number; readonly error: string }>> = {
    "missing-app": { status: 404, error: "설치한 앱이 아니에요." },
    unsupported: { status: 409, error: "이벤트를 보내지 않는 앱이에요." },
    "unknown-event": { status: 502, error: "앱의 이벤트 목록을 읽지 못했어요." },
    unreachable: { status: 502, error: "앱에 연결하지 못했어요." },
    callback: { status: 502, error: "앱의 이벤트 목록을 읽지 못했어요." },
    invalid: { status: 502, error: "앱의 이벤트 목록을 읽지 못했어요." },
    forbidden: { status: 502, error: "앱이 이벤트 목록을 보여 주지 않았어요." },
    rejected: { status: 502, error: "앱의 이벤트 목록을 읽지 못했어요." },
};

export interface EventOption
{
    readonly name: string;
    readonly label: string;
}

/**
 * 이벤트 이름 칸의 모양. 읽는 중이면 `loading`, 목록이 있으면 `pick`(고른 이름이 목록에 없으면 맨 앞에 그대로 둔다), 못 읽었거나 비었으면
 * 직접 적는 `type` 과 그 이유 한 줄이다. 에이전트 실행 권한이 없는 앱이면 `pick` 에 `notice` 를, `type` 의 이유 끝에 같은 글을 단다.
 */
export type EventChoice =
    | { readonly kind: "loading" }
    | { readonly kind: "pick"; readonly options: ReadonlyArray<EventOption>; readonly notice?: string }
    | { readonly kind: "type"; readonly note: string };

const TYPE_IT = "이벤트 이름을 직접 적어 주세요.";
const CANNOT_WAKE = "에이전트 실행 권한을 받아야 이 앱의 이벤트로 에이전트를 실행할 수 있어요.";

export const eventChoice = (listed: Sent<AppEventList> | undefined, current: string): EventChoice =>
{
    if (listed === undefined)
    {
        return { kind: "loading" };
    }

    if (!listed.ok)
    {
        return { kind: "type", note: `${listed.error} ${TYPE_IT}` };
    }

    const canWake = listed.value.canWake;

    if (listed.value.events.length === 0)
    {
        return { kind: "type", note: canWake ? `이 앱이 보내는 이벤트가 없어요. ${TYPE_IT}` : `이 앱이 보내는 이벤트가 없어요. ${TYPE_IT} ${CANNOT_WAKE}` };
    }

    const options = listed.value.events.map((event) => ({ name: event.name, label: event.description === undefined ? event.name : `${event.name} · ${event.description}` }));
    const stray = current !== "" && !options.some((option) => option.name === current);

    const picked = stray ? [{ name: current, label: `${current} · 앱이 보내지 않는 이벤트예요` }, ...options] : options;

    return canWake ? { kind: "pick", options: picked } : { kind: "pick", options: picked, notice: CANNOT_WAKE };
};
