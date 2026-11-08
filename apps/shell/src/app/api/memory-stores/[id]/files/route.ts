import { Option, Schema } from "effect";

import { isMemoryPath, MEMORY_INDEX } from "@os-playground/agents";
import { writeDriveFile } from "@os-playground/kernel";

import { callerOf } from "../../../_lib/drive";
import { asPerson } from "../../../_lib/kernel";

/**
 * 메모리 저장소의 파일 하나를 지운다(`DELETE ?path=memory/…`). 드라이브의 지우기(내용 없는 쓰기)를 그대로 부르므로 판정은 드라이브의 것이다
 * (주인 공간에 쓸 수 있는 사람만, 아니면 403).
 *
 * ⚠ 핵심 메모리(`MEMORY.md`)는 지우지 않는다. 메모리 폴더 밖의 경로는 400 이다.
 */
const Query = Schema.Struct({ path: Schema.String });

export const DELETE = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const { id } = await params;
    const query = Schema.decodeUnknownOption(Query)(Object.fromEntries(new URL(request.url).searchParams));

    if (Option.isNone(query) || !isMemoryPath(query.value.path) || query.value.path === MEMORY_INDEX)
    {
        return Response.json({ error: "지울 메모리 파일을 골라 주세요." }, { status: 400 });
    }

    const written = await writeDriveFile({ kind: "agent", instanceId: id }, { path: query.value.path, content: null }, callerOf(kernel), kernel);

    switch (written?.kind)
    {
        case undefined:
            return Response.json({ error: "메모리 저장소를 찾지 못했어요." }, { status: 404 });
        case "denied":
            return Response.json({ error: "조직 소유자만 지울 수 있어요." }, { status: 403 });
        case "invalid":
            return Response.json({ error: written.reason ?? "지울 수 없는 경로예요." }, { status: 400 });
        case "conflict":
            return Response.json({ error: "그사이 다른 곳에서 고쳤어요." }, { status: 409 });
        default:
            return Response.json({ kind: "deleted" });
    }
});
