import { connection } from "next/server";

import { driveFileHistory } from "@os-playground/kernel";

import { authorLabel } from "@/lib/drive";

import { NO_PATH, NO_SPACE, pathOf, spaceOf, UNREADABLE, callerOf } from "../../_lib/drive";
import { actorNames } from "../../_lib/people";
import { asPerson } from "../../_lib/kernel";

/**
 * 파일 하나의 내력(`?space=&path=`). 버전마다 번호 · 동작 · 쓴 이 · 시각 · 크기 · 형식을 준다. 새 버전이 맨 앞이다. 그 버전의 내용은
 * `/api/drive/file?…&version=` 으로 따로 읽는다(바이트는 바이트 저장소에 있어 버전마다 한 번씩 받는다).
 *
 * ⚠ 버전은 덧붙이기만 하므로 삭제한 버전도 서고, 쓴 배포된 에이전트가 사라졌어도 버전은 남는다.
 */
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

    const [versions, names] = await Promise.all([driveFileHistory(space, path, callerOf(kernel), kernel), actorNames(kernel)]);

    return versions === undefined
        ? UNREADABLE()
        : Response.json([...versions].sort((left, right) => right.version - left.version).map((version) => ({
            version: version.version,
            operation: version.operation,
            size: version.size,
            mediaType: version.mediaType,
            createdAt: version.createdAt,
            by: authorLabel(version.author, names),
        })));
});
