import { connection } from "next/server";

import { listingLogoFile } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/**
 * 스토어 앱의 로고(게시된 지금 버전에 담긴 그림). 셸은 `<img>` 로만 호출한다.
 *
 * ⚠ 개발자가 업로드한 SVG 가 이 주소를 문서로 열어도 아무것도 실행되지 않게 샌드박스 CSP 를 건다. 형식을 짐작하지 못하게 `nosniff` 도 건다.
 * ⚠ 주소의 `?v=` 는 버전 번호다. 같은 버전이면 같은 바이트라 한 시간 둔다.
 */
type Params = { params: Promise<{ slug: string }> };

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const file = await listingLogoFile((await params).slug, kernel);

    if (file === undefined)
    {
        return Response.json({ error: "로고가 없어요." }, { status: 404 });
    }

    return new Response(Buffer.from(file.bytes), {
        headers: {
            "Content-Type": file.contentType,
            "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, max-age=3600",
        },
    });
});
