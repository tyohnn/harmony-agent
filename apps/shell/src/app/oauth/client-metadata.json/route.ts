import { connection } from "next/server";

import { clientMetadata } from "@os-playground/kernel";

import { localSystem } from "../../api/_lib/kernel";

/**
 * 우리 창의 OAuth Client ID Metadata Document(7b-2). CIMD 를 받는 인가 서버는 이 주소를 클라이언트 번호로 보고 이 문서를 가져온다.
 *
 * ⚠ 명세는 이 주소가 https 이고 경로가 있어야 한다고 한다. 창이 http 로 뜬 로컬에서는 커널이 CIMD 를 쓰지 않고 동적 등록으로 떨어진다.
 * ⚠ `redirect_uris` 는 설치한 앱마다의 콜백이다. 앱을 새로 설치하면 문서가 바뀐다.
 */
export async function GET(): Promise<Response>
{
    await connection();

    return Response.json(clientMetadata(localSystem("oauth-metadata")), { headers: { "cache-control": "public, max-age=300" } });
}
