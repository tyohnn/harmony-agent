/**
 * 디버그 모드(2026-11-17). 기본은 고객 모드이고, 사람이 계정 메뉴의 「디버그 모드」를 켜면 개발자가 보는 자리(세션 정보 레일: 환경 · 컨텍스트 ·
 * 메모리 · 커넥터)가 선다. 값은 그 사람의 브라우저에만 둔다(`components/screen/useDebugMode.ts`). 서버와 다른 사람에게는 가지 않는다.
 *
 * ⚠ 읽지 못하면(사생활 창 · 막힌 저장소) 고객 모드다.
 */
export const DEBUG_KEY = "os-playground:debug";

export const debugModeOf = (raw: string | null): boolean => raw === "on";

export const debugValue = (on: boolean): string => (on ? "on" : "off");
