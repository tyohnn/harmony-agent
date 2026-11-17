/**
 * 화면 사이로 넘기는 쓰던 텍스트. 검색 다이얼로그의 「작성」(Tab)이 찾던 텍스트를 새 세션의 입력칸으로 넘긴다.
 *
 * ⚠ 이 탭에만 남긴다(`sessionStorage`). 읽으면 삭제한다. 저장소를 쓸 수 없으면 넘기지 못할 뿐이다.
 * ⚠ 새 세션 화면에서 검색 다이얼로그를 열고 「작성」하면 주소가 같아 화면이 다시 서지 않는다. 그래서 넘길 때 알림(`EVENT`)도 낸다.
 */
const KEY = "os-playground:draft";
const EVENT = "os-playground:draft";

export const putDraft = (text: string): void =>
{
    try
    {
        window.sessionStorage.setItem(KEY, text);
        window.dispatchEvent(new Event(EVENT));
    }
    catch
    {
        // 넘기지 못하면 빈 입력칸으로 연다
    }
};

export const takeDraft = (): string =>
{
    try
    {
        const text = window.sessionStorage.getItem(KEY) ?? "";

        window.sessionStorage.removeItem(KEY);

        return text;
    }
    catch
    {
        return "";
    }
};

/** 텍스트가 넘어올 때마다 호출한다. 돌려준 함수로 듣기를 그친다 */
export const onDraft = (listener: () => void): (() => void) =>
{
    window.addEventListener(EVENT, listener);

    return () => window.removeEventListener(EVENT, listener);
};
