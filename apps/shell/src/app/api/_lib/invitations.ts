import type { AcceptResult } from "@os-playground/kernel";

/** 초대를 받지 못한 까닭마다의 상태 번호(12c). 다른 이메일은 403, 없는 초대는 404, 취소 · 만료 · 이미 쓴 초대는 410 이다 */
export const REFUSAL_STATUS: Readonly<Record<Extract<AcceptResult, { kind: "refused" }>["verdict"], number>> = {
    "not-found": 404,
    "wrong-email": 403,
    revoked: 410,
    expired: 410,
    used: 410,
};
