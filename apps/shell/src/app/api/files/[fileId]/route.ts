import { readFileSync } from "node:fs";

import { connection } from "next/server";

import { openDownload } from "@os-playground/kernel";

import { localSystem } from "../../_lib/kernel";

/**
 * 서명한 내려받기 주소(`?session=` · `expires=` · `signature=`). 화면과 앱 서버가 이 주소로 파일을 받는다(7b).
 *
 * ⚠ 서명이 틀리면 403, 때가 지났으면 410, 파일이 없으면 404 다. 주소 자체가 자격이라 로그인을 묻지 않는다.
 * ⚠ 받은 파일은 문서로 열리지 않게 내려받기로 내고(`attachment`), 종류를 짐작하지 않게 한다(`nosniff`). 앱 서버와 화면이 부를 수
 *    있게 모든 출처에 연다. 쿠키는 싣지 않는다.
 */
const STATUS = { forbidden: 403, expired: 410, missing: 404 } as const;

const MESSAGE = { forbidden: "내려받기 주소가 맞지 않아요.", expired: "내려받기 주소가 끝났어요. 새 주소를 받아 주세요.", missing: "파일이 없어요." } as const;

export async function GET(request: Request, { params }: { params: Promise<{ fileId: string }> }): Promise<Response>
{
    await connection();

    const query = new URL(request.url).searchParams;
    const opened = await openDownload((await params).fileId, { session: query.get("session") ?? "", expires: query.get("expires") ?? "", signature: query.get("signature") ?? "" }, localSystem("download"));

    if (!opened.ok)
    {
        return Response.json({ error: MESSAGE[opened.reason] }, { status: STATUS[opened.reason], headers: { "access-control-allow-origin": "*" } });
    }

    return new Response(readFileSync(opened.path), {
        headers: {
            "content-type": opened.mediaType,
            "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(opened.name)}`,
            "cache-control": "private, no-store",
            "x-content-type-options": "nosniff",
            "content-security-policy": "default-src 'none'; sandbox",
            "access-control-allow-origin": "*",
        },
    });
}
