import { elapsed } from "./format";

/**
 * 백그라운드 작업 사이드 패널의 걸린 시간. 실물 앱의 「7초」 · 「1분 27초」 · 「1시간 2분」을 따른다(화면 사진, 2026-11-05).
 *
 * ⚠ 1초가 안 되면 「0초」 대신 「1초 미만」으로 적는다. 0초라고 적으면 아무 일도 하지 않은 것처럼 읽힌다.
 */
export const taskDuration = (ms: number): string => (ms < 1000 ? "1초 미만" : elapsed(ms));
