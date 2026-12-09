import type { AppFailure } from "@os-playground/kernel";

/**
 * 앱 서버를 호출하다 실패한 이유를 HTTP 답으로 옮긴다. 앱 API 의 라우트들이 같은 말과 같은 상태를 쓴다.
 *
 * ⚠ OAuth 로 지켜지는 앱의 실패(연결하지 않음 · 다시 연결 · 범위 모자람)는 401 · 403 과 `connect: true` 로 답한다(7b-2). 화면은 그 자리에
 *    연결의 상태와 맺는 자리를 세운다. 범위 모자람은 그 도구만 막힌 것이라 연결은 그대로다.
 * ⚠ 보기만 하는 대화의 앱(`view-only`, 2026-11-18)은 다른 손잡이처럼 403 과 `reason: "view-only"` 다(`_lib/viewOnly.ts`).
 */
const STATUS: Readonly<Record<AppFailure, number>> = {
    "missing-app": 404,
    "not-found": 404,
    unreachable: 502,
    forbidden: 403,
    invalid: 422,
    cancelled: 499,
    "auth-required": 401,
    "needs-reconnect": 401,
    "insufficient-scope": 403,
    "view-only": 403,
};

const REASON: Readonly<Record<AppFailure, string>> = {
    "missing-app": "설치한 앱이 아니에요.",
    "not-found": "앱에 그 화면이나 도구가 없어요.",
    unreachable: "앱에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.",
    forbidden: "화면에서 호출할 수 없는 도구예요.",
    invalid: "도구에 넘길 파일을 찾지 못했어요.",
    cancelled: "도구 호출을 멈췄어요.",
    "auth-required": "앱에 연결해 주세요.",
    "needs-reconnect": "앱에 다시 연결해 주세요.",
    "insufficient-scope": "이 일을 하려면 앱의 권한을 더 받아 주세요.",
    "view-only": "보기만 할 수 있는 대화라 앱을 쓸 수 없어요.",
};

const CONNECT: ReadonlySet<AppFailure> = new Set(["auth-required", "needs-reconnect", "insufficient-scope"]);

export const failureResponse = (reason: AppFailure): Response =>
    Response.json({ error: REASON[reason], ...(CONNECT.has(reason) ? { connect: true } : {}), ...(reason === "view-only" ? { reason } : {}) }, { status: STATUS[reason] });

/** 흘려 보내는 답(NDJSON)의 마지막 줄에 싣는 실패 */
export const failureLine = (reason: AppFailure): { readonly type: "error"; readonly status: number; readonly error: string; readonly connect?: true } =>
    ({ type: "error", status: STATUS[reason], error: REASON[reason], ...(CONNECT.has(reason) ? { connect: true as const } : {}) });
