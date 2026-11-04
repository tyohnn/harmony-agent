import { cronMonitorFor } from "@os-playground/monitoring/server";

import vercel from "../../vercel.json";

/**
 * cron 의 창구를 감싸 회차마다 PostHog 에 체크인 이벤트(`cron_checkin`)를 남긴다(`@os-playground/monitoring` 의 `cronMonitor.ts`).
 *
 * 모니터의 일정은 이 앱의 `vercel.json` 에서 읽는다. 거기 없는 경로를 넘기면 모듈을 읽는 순간 던지므로, cron 의 시각을
 * 옮길 때는 `vercel.json` 한 곳만 고치면 된다. 새 cron 은 창구를 `monitoredCron("<경로>", <maxDuration>, handler)` 로
 * 감싼다. 빠뜨리면 `packages/monitoring/src/coverage.test.ts` 가 실패한다.
 */
export const monitoredCron = cronMonitorFor("web", vercel);
