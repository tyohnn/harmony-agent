import { tickChannelDays } from "./channel-wake";
import { startScheduler as startClock, tick } from "./wake";

/**
 * 서버 안의 시계(로컬 개발용). 30초마다 배포의 일정(`tick`)과 채널의 하루(`tickChannelDays`)를 차례로 깨운다.
 *
 * ⚠ 배포한 서버는 함수가 잠들어 시계가 서지 않으므로 Vercel Cron 이나 Workflow 가 같은 둘을 부르는 창구를 따로 둔다.
 */
export const startScheduler = (options: { readonly intervalMs?: number } = {}): (() => void) =>
    startClock({ ...options, jobs: [() => tick(), () => tickChannelDays()] });
