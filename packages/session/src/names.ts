/**
 * 화면 문구가 이름을 호출하는 법. 사람(조직의 구성원)은 「{이름} 님」으로 호출하고 조사는 「님」에 붙인다(「주환 님이」 · 「나 님의」).
 * 에이전트(배포)는 이름만 쓰고 조사는 이름의 받침을 따른다(「카피가」 · 「리서처가」).
 *
 * ⚠ 이름만 서는 목록 칸(구성원 목록의 이름, 얼굴 옆 이름)에는 님을 붙이지 않는다. 문장 안에서 사람을 가리킬 때만 붙인다.
 */

/** 문장 안에서 사람을 호출하는 이름. 「주환 님」이다 */
export const personName = (name: string): string => `${name.trim()} 님`;

/** 이름 뒤의 주격 조사. 한글 마지막 글자에 받침이 있으면 「이」, 없거나 한글이 아니면 「가」다. 「님」에도 맞는다(「주환 님이」) */
const hasFinal = (name: string): boolean =>
{
    const code = (name.trim().at(-1) ?? "").codePointAt(0) ?? 0;

    return code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 !== 0;
};

export const subjectOf = (name: string): string => `${name}${hasFinal(name) ? "이" : "가"}`;

/** 이름 뒤의 목적격 조사. 받침이 있으면 「을」, 없거나 한글이 아니면 「를」이다(「리서처를」 · 「카피 봇을」) */
export const objectOf = (name: string): string => `${name}${hasFinal(name) ? "을" : "를"}`;
