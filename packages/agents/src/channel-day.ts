import { localDay, type ChannelRhythm } from "./channel-memory";
import { latestRunIn } from "./cron";

/**
 * 채널의 하루(10c-4). 코디네이터의 「채널 세션」은 채널마다 하루에 하나이고, 그날 일지(`.channel/요약/<날짜>.md`)도 같은 날짜로 센다
 * (`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md` 「다시 정한 것」).
 *
 * ⚠ **날짜는 채널의 시간대로 센다**(`.channel/설정.json`, 기본 Asia/Seoul). 서버가 UTC 로 돌아도 서울의 아침 일은 서울의 날짜다.
 * ⚠ **하루 끝 정리가 그날의 마지막 차례다.** 정리(기본 23:50)가 돈 뒤에 온 말과 끝난 스레드는 다음 날로 센다. 정리한 일지에 줄이
 *    더 붙거나, 정리를 마친 채널 세션이 다시 깨어나지 않게 하려는 것이다. 정리를 끈 채널(`daily: null`)은 자정에 날이 바뀐다.
 */
const DAY_MS = 86_400_000;

/** 다음 날(`2026-12-31` → `2027-01-01`). 날짜 글만 셈하므로 시간대와 일광 절약 시간에 흔들리지 않는다 */
export const nextDay = (day: string): string =>
{
    const [year = 0, month = 1, date = 1] = day.split("-").map(Number);

    return new Date(Date.UTC(year, month - 1, date + 1)).toISOString().slice(0, 10);
};

/** 지금 온 말 · 끝난 스레드가 드는 채널의 날짜. 그날의 하루 끝 정리가 이미 돌았으면 다음 날이다 */
export const channelDay = (now: Date, rhythm: ChannelRhythm): string =>
{
    const today = localDay(now, rhythm.timezone);
    const closed = rhythm.daily === undefined ? undefined : latestRunIn(rhythm.daily, new Date(now.getTime() - DAY_MS), now);

    return closed !== undefined && localDay(closed, rhythm.timezone) === today ? nextDay(today) : today;
};

/** 채널 세션의 제목. 「마케팅 · 11월 5일」이다 */
export const channelSessionTitle = (name: string, day: string): string =>
{
    const [, month = 0, date = 0] = day.split("-").map(Number);

    return `${name} · ${month}월 ${date}일`;
};
