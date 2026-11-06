/** 이름 뒤의 「로 · 으로」. 받침이 없거나 ㄹ 받침이면 「로」다 */
export const withRo = (name: string): string =>
{
    const trimmed = name.trim();
    const last = trimmed.codePointAt(trimmed.length - 1) ?? 0;
    const batchim = last >= 0xac00 && last <= 0xd7a3 ? (last - 0xac00) % 28 : 0;

    return `${name}${batchim === 0 || batchim === 8 ? "로" : "으로"}`;
};
