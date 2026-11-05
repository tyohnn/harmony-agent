import type { AppFailure } from "@os-playground/kernel";

/**
 * 앱 서버를 부르다 실패한 까닭을 HTTP 답으로 옮긴다. 앱 API 의 라우트들이 같은 말과 같은 상태를 쓴다.
 */
const STATUS: Readonly<Record<AppFailure, number>> = { "missing-app": 404, "not-found": 404, unreachable: 502, forbidden: 403, invalid: 422, cancelled: 499 };

const REASON: Readonly<Record<AppFailure, string>> = {
    "missing-app": "설치한 앱이 아니에요.",
    "not-found": "앱에 그 화면이나 도구가 없어요.",
    unreachable: "앱 서버에 닿지 않아요.",
    forbidden: "화면에서 부를 수 없는 도구예요.",
    invalid: "도구에 넘길 파일을 찾지 못했어요.",
    cancelled: "도구 호출을 멈췄어요.",
};

export const failureResponse = (reason: AppFailure): Response => Response.json({ error: REASON[reason] }, { status: STATUS[reason] });

/** 흘려 보내는 답(NDJSON)의 마지막 줄에 싣는 실패 */
export const failureLine = (reason: AppFailure): { readonly type: "error"; readonly status: number; readonly error: string } => ({ type: "error", status: STATUS[reason], error: REASON[reason] });
