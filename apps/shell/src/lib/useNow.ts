"use client";

import { useEffect, useState } from "react";

/**
 * 이 브라우저의 지금 시각(ms). 사이드 패널의 걸린 시간, 목록의 「3분 전」, 다음 실행 시각처럼 지금에 기대는 문구를 그릴 때 읽는다.
 *
 * ⚠ 렌더 중에 `Date.now()` 를 호출하지 않는다(`.claude/rules/next-react.md`). 효과 안에서 읽어 상태로 넘기므로, 첫 렌더에는
 *    `undefined` 이고 시각이 필요한 문구는 그때 서지 않는다.
 * ⚠ `active` 가 꺼져 있으면 한 번만 읽고 째깍거리지 않는다. 실행되는 작업이 없는 사이드 패널이 1초마다 다시 그려지지 않게 한다.
 */
export const useNow = (intervalMs: number, active: boolean): number | undefined =>
{
    const [now, setNow] = useState<number | undefined>(undefined);

    useEffect(() =>
    {
        setNow(Date.now());

        if (!active)
        {
            return undefined;
        }

        const timer = setInterval(() => setNow(Date.now()), intervalMs);

        return () => clearInterval(timer);
    }, [intervalMs, active]);

    return now;
};

/** 화면이 설 때 한 번 읽은 지금 시각(ms). 첫 렌더에는 0 이다. 목록의 「3분 전」처럼 째깍거리지 않아도 되는 문구가 쓴다 */
export const useNowOnce = (): number => useNow(60_000, false) ?? 0;
