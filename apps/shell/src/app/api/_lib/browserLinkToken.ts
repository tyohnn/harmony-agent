/**
 * 확장이 싣는 잇기 열쇠(`Authorization: Bearer osb_…`)를 꺼낸다. 없거나 꼴이 다르면 빈 글이고, 판정은 커널이 한다.
 * ⚠ 확장의 창구는 사람의 쿠키를 보지 않는다. 열쇠만이 그 사람을 가리킨다.
 */
export const bearerOf = (request: Request): string =>
{
    const header = request.headers.get("authorization") ?? "";

    return header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
};

export const UNAUTHORIZED = { error: "브라우저 잇기 열쇠가 맞지 않아요. 창에서 브라우저를 다시 이어 주세요." };
