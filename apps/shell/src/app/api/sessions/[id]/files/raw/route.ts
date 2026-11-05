import { readFileSync } from "node:fs";

import { sessionFilePath } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/**
 * 작업 폴더의 파일을 바이트 그대로 낸다. 대화에 붙인 그림을 보이는 데 쓴다. `?path=` 가 작업 폴더 밖이면 403
 */
const TYPES: Readonly<Record<string, string>> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml" };

export const GET = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const path = new URL(request.url).searchParams.get("path") ?? "";
    const full = await sessionFilePath((await params).id, path, kernel);

    if (full === undefined)
    {
        return new Response("작업 폴더 밖의 파일이에요.", { status: 403 });
    }

    try
    {
        const extension = path.split(".").at(-1)?.toLowerCase() ?? "";

        return new Response(readFileSync(full), { headers: { "content-type": TYPES[extension] ?? "application/octet-stream", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'", "x-content-type-options": "nosniff" } });
    }
    catch
    {
        return new Response("파일이 없어요.", { status: 404 });
    }
});
