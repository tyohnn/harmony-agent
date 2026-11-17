/**
 * e2e 서버에만 넣는 시험용 값. 실제 비밀이 아니다. `playwright.config.ts` 가 서버의 환경 변수로 넘기고, 테스트가 같은 값으로 호출한다.
 *
 * - `E2E_CRON_SECRET`: 배포한 서버의 시계 창구(`/api/cron/tick`)를 지키는 `CRON_SECRET`. Vercel Cron 이 `Authorization: Bearer` 로 담는 값이다.
 * - `E2E_AUTH_SECRET`: 로컬 어댑터가 세션 쿠키를 서명하는 `AUTH_SECRET`(32바이트 이상). 프로덕션 빌드는 이 값이 있어야 로컬 어댑터를 켠다.
 */
export const E2E_CRON_SECRET = "e2e-only-cron-secret-not-a-real-one";

export const E2E_AUTH_SECRET = "e2e-only-auth-secret-not-a-real-secret!";
