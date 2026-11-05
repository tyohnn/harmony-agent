/**
 * e2e 서버에만 넣는 시험용 값. 실제 비밀이 아니다. `playwright.config.ts` 가 서버의 환경 변수로 넘기고, 테스트가 같은 값으로 부른다.
 *
 * - `E2E_CRON_SECRET`: 배포한 서버의 시계 창구(`/api/cron/tick`)를 지키는 `CRON_SECRET`. Vercel Cron 이 `Authorization: Bearer` 로 싣는 값이다.
 */
export const E2E_CRON_SECRET = "e2e-only-cron-secret-not-a-real-one";
