import { useSyncExternalStore } from "react";

const ignore = (): (() => void) => () => undefined;

/**
 * 이 조각이 브라우저에서 하이드레이션을 마쳤는가. 서버와 하이드레이션 중에는 `false`, 그 뒤에는 `true` 다.
 *
 * ⚠ 서버가 그린 단추는 화면의 자바스크립트가 붙기 전에도 보이고, 그때 누른 것은 아무 일도 하지 않는다. 동작이 붙은 칸에
 *    `data-hydrated` 를 달아 e2e 가 그 표시를 기다린 뒤 누른다(전체 e2e 에서 클릭이 사라지던 실패, 2026-11-08).
 */
export const useHydrated = (): boolean => useSyncExternalStore(ignore, () => true, () => false);
