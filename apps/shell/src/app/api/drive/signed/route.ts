import { connection } from "next/server";

import { readSignedDrive, systemKernel } from "@os-playground/kernel";

/**
 * 서명한 드라이브 파일의 내려받기 주소(`?tenant=&space=&path=&version=&expires=&signature=`, 2026-11-06). 파일을 열 수 있는 앱의 서버가 이 주소로
 * 바이트를 받는다.
 *
 * ⚠ 서명이 틀리면 403, 때가 지났으면 410, 파일이 없으면 404 다. 주소 자체가 자격이라 로그인을 묻지 않는다. 주소는 여는 사람이 드라이브 판정을 지난 뒤에만 지어지고
 *    그 판 하나에 묶이며 5분 뒤에 끝난다(`drive-signed.ts`).
 * ⚠ 받은 파일은 문서로 열리지 않게 내려받기로 내고(`attachment`), 종류를 짐작하지 않게 한다(`nosniff`). 앱 서버와 화면이 부를 수 있게 모든 출처에 연다. 쿠키는 싣지 않는다.
 */
const STATUS = { forbidden: 403, expired: 410, missing: 404 } as const;

const MESSAGE = { forbidden: "내려받기 주소가 맞지 않아요.", expired: "내려받기 주소가 끝났어요. 파일을 다시 열어 주세요.", missing: "파일이 없어요." } as const;

export async function GET(request: Request): Promise<Response>
{
    await connection();

    const query = new URL(request.url).searchParams;
    const read = await readSignedDrive(
        { app: query.get("app") ?? "", space: query.get("space") ?? "", path: query.get("path") ?? "", version: query.get("version") ?? "", expires: query.get("expires") ?? "", signature: query.get("signature") ?? "" },
        systemKernel(query.get("tenant") ?? "", "download"),
    );

    if (!read.ok)
    {
        return Response.json({ error: MESSAGE[read.reason] }, { status: STATUS[read.reason], headers: { "access-control-allow-origin": "*" } });
    }

    return new Response(new Blob([read.bytes as Uint8Array<ArrayBuffer>], { type: read.mediaType }), {
        headers: {
            "content-type": read.mediaType,
            "content-disposition": `attachment; filename="${read.name.replace(/[^\x20-\x7e]|["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(read.name).replace(/['()*!]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)}`,
            "content-length": String(read.bytes.length),
            "cache-control": "private, no-store",
            "x-content-type-options": "nosniff",
            "content-security-policy": "default-src 'none'; sandbox",
            "access-control-allow-origin": "*",
        },
    });
}
