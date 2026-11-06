import { connection } from "next/server";

import { DRIVE_FILE_LIMIT, plainMediaType } from "@os-playground/agents";
import { driveDownload, writeDriveFile } from "@os-playground/kernel";

import { NO_PATH, NO_SPACE, pathOf, spaceOf, UNREADABLE, callerOf, versionOf } from "../../_lib/drive";
import { asPerson } from "../../_lib/kernel";

/**
 * 파일의 바이트. `GET ?space=&path=[&version=]` 은 받기, `POST ?space=&path=&baseVersion=` 은 올리기(사람이 파일을 드라이브에 올린다)다.
 *
 * ⚠ **받기도 드라이브 API 의 판정을 먼저 지난다.** 버킷은 비공개다. Supabase Storage 면 60초짜리 서명한 주소로 보내고(302), 로컬이면 바이트를
 *    그대로 흘려보낸다.
 * ⚠ **같은 출처에서 그대로 보이는 것은 그림(PNG · JPEG · GIF · WebP · AVIF)뿐이다.** SVG · HTML · PDF 처럼 스크립트를 품을 수 있는 파일은
 *    내려받기(`attachment`)로 주고, 모든 응답에 `nosniff` 와 샌드박스 CSP 를 붙인다. 올린 HTML 이 창의 쿠키로 돌지 못하게 한다.
 * ⚠ 올리기의 본문은 바이트 그대로이고 형식은 `Content-Type` 이다. 4MB 를 넘으면 413 이다(창의 서버 함수가 받는 본문이 4.5MB 까지라).
 *    기준 판(`baseVersion`, 처음 올리면 0)이 지금 판과 다르면 덮지 않고 409 다.
 */
const SAFE_HEADERS = { "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'", "Cache-Control": "private, no-store" };

/** `Content-Disposition` 의 파일 이름. 한글 이름은 RFC 5987 의 `filename*` 로 싣는다 */
const disposition = (kind: "inline" | "attachment", path: string): string =>
{
    const name = path.split("/").at(-1) ?? path;
    const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, "_");

    return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
};

export const GET = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const space = spaceOf(request);
    const path = pathOf(request);

    if (space === undefined)
    {
        return NO_SPACE();
    }

    if (path === null)
    {
        return NO_PATH();
    }

    const download = await driveDownload(space, path, callerOf(kernel), kernel, versionOf(request));

    if (download === undefined)
    {
        return Response.json({ error: "파일을 찾지 못했어요." }, { status: 404 });
    }

    if (download.kind === "redirect")
    {
        return new Response(null, { status: 302, headers: { Location: download.url, "Cache-Control": "private, no-store" } });
    }

    return new Response(new Blob([download.bytes.slice()], { type: download.entry.mediaType }), {
        headers: {
            ...SAFE_HEADERS,
            "Content-Type": download.inline ? download.entry.mediaType : "application/octet-stream",
            "Content-Length": String(download.bytes.length),
            "Content-Disposition": disposition(download.inline ? "inline" : "attachment", path),
        },
    });
});

export const POST = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const space = spaceOf(request);
    const path = pathOf(request);
    const base = Number(new URL(request.url).searchParams.get("baseVersion") ?? "0");

    if (space === undefined)
    {
        return NO_SPACE();
    }

    if (path === null || path === "")
    {
        return NO_PATH();
    }

    if (Number(request.headers.get("content-length") ?? "0") > DRIVE_FILE_LIMIT)
    {
        return Response.json({ error: "파일은 4MB까지 올릴 수 있어요." }, { status: 413 });
    }

    const bytes = new Uint8Array(await request.arrayBuffer());

    if (bytes.length > DRIVE_FILE_LIMIT)
    {
        return Response.json({ error: "파일은 4MB까지 올릴 수 있어요." }, { status: 413 });
    }

    const type = plainMediaType(request.headers.get("content-type") ?? "");
    const written = await writeDriveFile(
        space,
        { path, content: bytes, ...(type === "" || type === "application/octet-stream" ? {} : { mediaType: type }), ...(Number.isInteger(base) && base >= 0 ? { baseVersion: base } : {}) },
        callerOf(kernel),
        kernel,
    );

    switch (written?.kind)
    {
        case undefined:
            return UNREADABLE();
        case "denied":
            return Response.json({ error: "이 공간에는 읽기만 할 수 있어요." }, { status: 403 });
        case "invalid":
            return Response.json({ error: written.reason ?? "경로나 파일 형식을 확인해 주세요." }, { status: 400 });
        case "conflict":
            return Response.json({ error: "같은 이름의 파일이 이미 있어요." }, { status: 409 });
        case "unchanged":
            return Response.json({ kind: "unchanged" });
        case "written":
            return Response.json({ kind: "written", version: written.version.version }, { status: 201 });
    }
});
