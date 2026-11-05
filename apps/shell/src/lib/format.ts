/**
 * 화면에 서는 수의 모양. 클로드 코드 앱이 보이는 모양을 따른다(화면 사진, 2026-11-04).
 *
 * - 걸린 시간은 「1분 25초」 · 「12초」
 * - 토큰은 「648.8k」 · 「1.2M」 · 「950」
 */
export const elapsed = (ms: number): string =>
{
    const total = Math.max(0, Math.floor(ms / 1000));
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;

    if (minutes >= 60)
    {
        return `${Math.floor(minutes / 60)}시간 ${minutes % 60}분`;
    }

    return minutes === 0 ? `${seconds}초` : `${minutes}분 ${seconds}초`;
};

export const tokens = (count: number): string =>
{
    if (count >= 1_000_000)
    {
        return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
    }

    return count >= 1000 ? `${(count / 1000).toFixed(1).replace(/\.0$/, "")}k` : String(count);
};

/** 「5턴 · 16.8초 · $0.078」. 마지막 차례의 결과다. 실물 앱은 이 줄을 보이지 않아, 세션 정보의 컨텍스트를 펼친 자리에만 둔다 */
export const usageLine = (result: { readonly turns: number; readonly durationMs: number; readonly costUsd: number }): string =>
    `${result.turns}턴 · ${(result.durationMs / 1000).toFixed(1)}초 · $${result.costUsd.toFixed(3)}`;

/** 「7시간」 · 「6일」 · 「10월 26일」. 스레드 칸과 목록의 시각이다 */
export const ago = (iso: string, now: number): string =>
{
    const ms = now - Date.parse(iso);
    const minutes = Math.floor(ms / 60_000);

    if (minutes < 1)
    {
        return "방금";
    }

    if (minutes < 60)
    {
        return `${minutes}분`;
    }

    if (minutes < 60 * 24)
    {
        return `${Math.floor(minutes / 60)}시간`;
    }

    if (minutes < 60 * 24 * 7)
    {
        return `${Math.floor(minutes / (60 * 24))}일`;
    }

    const date = new Date(iso);

    return `${date.getMonth() + 1}월 ${date.getDate()}일`;
};

const STATUS_WORDS: Readonly<Record<string, string>> = { starting: "도는 중", running: "도는 중", waiting: "승인 대기", finished: "끝남", failed: "멈춤" };

/** 세션 상태의 우리말. 목록의 상태 칸이다. 모르는 상태는 빈 글이다 */
export const statusWord = (status: string): string => STATUS_WORDS[status] ?? "";

/** 이름 뒤의 「로」 · 「으로」. 받침이 없거나 ㄹ 받침이면 「로」다(「나로」 · 「이웃으로」 · 「서울로」). 한글이 아니면 「로」다 */
export const withRo = (name: string): string =>
{
    const trimmed = name.trim();
    const last = trimmed.codePointAt(trimmed.length - 1) ?? 0;
    const batchim = last >= 0xac00 && last <= 0xd7a3 ? (last - 0xac00) % 28 : 0;

    return `${name}${batchim === 0 || batchim === 8 ? "로" : "으로"}`;
};

/** 이름 뒤의 「을」 · 「를」. 받침이 있으면 「을」이다(「동료를」 · 「이웃을」). 한글이 아니면 「를」이다 */
export const withEul = (name: string): string =>
{
    const trimmed = name.trim();
    const last = trimmed.codePointAt(trimmed.length - 1) ?? 0;
    const batchim = last >= 0xac00 && last <= 0xd7a3 ? (last - 0xac00) % 28 : 0;

    return `${name}${batchim === 0 ? "를" : "을"}`;
};

/** 「11월 12일」. 초대가 끝나는 날처럼 날짜 하나를 짧게 적는다(보는 사람의 시간대) */
export const monthDay = (iso: string): string =>
{
    const date = new Date(iso);

    return `${date.getMonth() + 1}월 ${date.getDate()}일`;
};
