import { connection } from "next/server";

import { myBundles, uploadBundle, ZIP_LIMIT } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";

/**
 * 호출한 사람의 앱 패키지와 버전들(`GET`), 패키지 ZIP 업로드(`POST`, 7c-2). 본문은 ZIP 바이트 그대로다(`application/zip`).
 *
 * ⚠ 검사에 걸리면 400 과 고칠 곳(`issues`)을 사용자 메시지로 모두 준다. 다른 개발자가 쓰는 앱 번호면 409 다.
 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    return Response.json(await myBundles(kernel));
});

export const POST = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const length = Number(request.headers.get("content-length") ?? "0");

    if (length > ZIP_LIMIT)
    {
        return Response.json({ error: "ZIP이 너무 커요. 5MB 이하로 업로드해 주세요." }, { status: 413 });
    }

    const bytes = new Uint8Array(await request.arrayBuffer());
    const uploaded = await uploadBundle(bytes, kernel);

    return uploaded.ok
        ? Response.json({ bundle: uploaded.bundle, version: { ...uploaded.version, skillFiles: {} }, created: uploaded.created }, { status: uploaded.created ? 201 : 200 })
        : Response.json({ error: uploaded.reason, ...(uploaded.issues === undefined ? {} : { issues: uploaded.issues }) }, { status: uploaded.status });
});
