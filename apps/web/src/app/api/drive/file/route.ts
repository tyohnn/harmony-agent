import { connection } from "next/server";
import { Option, Schema } from "effect";

import { readDriveFile, writeDriveFile } from "@os-playground/kernel";

import { authorLabel } from "@/lib/drive";

import { NO_PATH, NO_SPACE, pathOf, spaceOf, UNAVAILABLE, UNREADABLE, callerOf, versionOf } from "../../_lib/drive";
import { actorNames } from "../../_lib/people";
import { asPerson } from "../../_lib/kernel";

/**
 * 공간의 파일 하나. `GET ?space=&path=` 는 지금 버전을(`&version=` 을 주면 그 버전을) 읽고, `PUT ?space=` 는 새 버전을 글로 쓴다. 글이 아닌
 * 파일은 내용 없이(`content: null`) 크기와 형식을 주고, 바이트는 `/api/drive/raw` 가 준다.
 *
 * ⚠ 쓸 때는 기준 버전(`baseVersion`, 처음 쓰는 파일은 0)을 함께 받는다. 그사이 다른 곳에서 새 버전을 저장했으면 덮지 않고 409 로 답한다.
 *    여러 에이전트가 같은 공간에 쓰기 때문이다.
 * ⚠ 읽지 못하는 공간은 404, 읽기만 하는 공간은 403, 쓸 수 없는 경로나 4MB 를 넘는 내용은 400, 파일이 있는 Higgs 에 닿지 못하면 503 이다. 내용이 같으면
 *    버전을 쌓지 않는다.
 * ⚠ 공유받은 파일은 주인 공간의 주소로 읽고 고친다. 읽을 때 호출한 사람이 그 파일의 새 버전을 쓸 수 있는지(`writable`)를 함께 준다.
 */
const Body = Schema.Struct({ path: Schema.String, content: Schema.String, baseVersion: Schema.Number });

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

    const [file, names] = await Promise.all([readDriveFile(space, path, callerOf(kernel), kernel, versionOf(request)), actorNames(kernel)]);

    return file === undefined
        ? Response.json({ error: "파일을 찾지 못했어요." }, { status: 404 })
        : Response.json({ path: file.path, version: file.version, content: file.content, size: file.size, mediaType: file.mediaType, updatedAt: file.updatedAt, by: authorLabel(file.author, names), writable: file.writable });
});

export const PUT = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const space = spaceOf(request);
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (space === undefined)
    {
        return NO_SPACE();
    }

    if (Option.isNone(body))
    {
        return Response.json({ error: "저장할 파일의 경로와 내용을 보내 주세요." }, { status: 400 });
    }

    const written = await writeDriveFile(space, body.value, callerOf(kernel), kernel);

    switch (written?.kind)
    {
        case undefined:
            return UNREADABLE();
        case "denied":
            return written.viewOnly === true
                ? Response.json({ error: "프로젝트를 만든 사람만 이 공간에 쓸 수 있어요.", reason: "view-only" }, { status: 403 })
                : Response.json({ error: "이 공간은 읽기만 할 수 있어요." }, { status: 403 });
        case "invalid":
            return Response.json({ error: written.reason ?? "경로를 확인해 주세요. 파일은 4MB까지 저장할 수 있어요." }, { status: 400 });
        case "conflict":
            return Response.json({ error: "그사이 다른 곳에서 새 버전을 저장했어요." }, { status: 409 });
        case "unavailable":
            return UNAVAILABLE();
        case "unchanged":
            return Response.json({ kind: "unchanged" });
        case "written":
            return Response.json({ kind: "written", version: written.version.version }, { status: 201 });
    }
});
