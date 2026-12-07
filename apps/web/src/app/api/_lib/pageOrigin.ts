/**
 * 화면을 띄울 창의 출처. 샌드박스 프록시 주소에 서명해 넣는 부모다. 브라우저가 실은 Referer 의 출처를 먼저 쓰고, 없으면 요청 주소의 출처를 쓴다.
 *
 * ⚠ 프록시 뒤에서는 요청 주소의 호스트가 사람이 연 주소와 다를 수 있다. 다른 사이트가 이 주소를 호출해도 답을 읽지 못하므로(CORS)
 *    Referer 를 믿어도 서명한 프록시 주소가 새지 않는다.
 */
export const pageOrigin = (request: Request): string =>
{
    try
    {
        return new URL(request.headers.get("referer") ?? request.url).origin;
    }
    catch
    {
        return new URL(request.url).origin;
    }
};
