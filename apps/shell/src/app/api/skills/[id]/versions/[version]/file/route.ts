import { connection } from "next/server";

import { inlineSafe, isTextMedia } from "@os-playground/agents";
import { orgSkillFile } from "@os-playground/kernel";

import { disposition, SAFE_HEADERS } from "../../../../../_lib/bytes";
import { asPerson } from "../../../../../_lib/kernel";

/**
 * 버전의 파일 하나의 바이트(2026-11-07). `GET ?path=` 이다. 스킬 목록을 보는 사람(조직의 사람)이면 본다.
 *
 * ⚠ **텍스트 파일은 `text/plain` 으로 준다.** 화면은 미리보기로 텍스트를 그대로 그린다. HTML · SVG 를 업로드한 형식대로 내주면 셸의 출처에서 실행될 수 있어서다.
 * ⚠ 같은 출처에서 그대로 보이는 것은 그림(`inlineSafe`)뿐이고 나머지는 다운로드다. 모든 응답에 `nosniff` 와 샌드박스 CSP 를 붙인다(드라이브의 받기와 같다).
 */
export const GET = asPerson(async (request, { params }: { params: Promise<{ id: string; version: string }> }, kernel): Promise<Response> =>
{
    await connection();

    const { id, version } = await params;
    const path = new URL(request.url).searchParams.get("path");
    const number = Number(version);

    if (path === null)
    {
        return Response.json({ error: "파일의 경로를 알려 주세요." }, { status: 400 });
    }

    const found = Number.isInteger(number) ? await orgSkillFile(id, number, path, kernel) : undefined;

    if (found === undefined)
    {
        return Response.json({ error: "파일을 찾지 못했어요." }, { status: 404 });
    }

    const text = isTextMedia(found.file.mediaType);
    const type = text ? "text/plain; charset=utf-8" : found.file.mediaType;
    const kind = text || inlineSafe(found.file.mediaType) ? "inline" : "attachment";

    return new Response(new Blob([found.bytes.slice()], { type }), { headers: { ...SAFE_HEADERS, "Content-Type": type, "Content-Disposition": disposition(kind, path) } });
});
