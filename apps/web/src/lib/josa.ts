const HANGUL_FIRST = 0xac00;
const HANGUL_LAST = 0xd7a3;

/**
 * 끝 글자에 받침이 있는가. 한글은 글자로, 숫자는 읽는 소리로, 로마자는 l · m · n 으로 가린다. 대화의 「…이/가 전했어요」가 쓴다.
 * 팀 템플릿의 소개 글과 함께 있던 것을 템플릿을 걷으며(2026-11-20) 옮겼다.
 */
export const hasFinal = (word: string): boolean =>
{
    const last = word.trim().at(-1) ?? "";
    const code = last.codePointAt(0) ?? 0;

    if (code >= HANGUL_FIRST && code <= HANGUL_LAST)
    {
        return (code - HANGUL_FIRST) % 28 !== 0;
    }

    if (/[0-9]/.test(last))
    {
        return "013678".includes(last);
    }

    return /[lmn]/i.test(last);
};
