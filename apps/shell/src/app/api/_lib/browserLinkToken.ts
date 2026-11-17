/**
 * 확장이 보내는 잇기 키(`Authorization: Bearer osb_…`)를 꺼낸다. 없거나 꼴이 다르면 빈 문자열이고, 판정은 커널이 한다.
 * ⚠ 확장의 창구는 사람의 쿠키를 보지 않는다. 키만이 그 사람을 가리킨다.
 */
export const bearerOf = (request: Request): string =>
{
    const header = request.headers.get("authorization") ?? "";

    return header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
};

export const UNAUTHORIZED = { error: "연결 코드가 맞지 않아요. OS Playground에서 브라우저를 다시 연결해 주세요." };
