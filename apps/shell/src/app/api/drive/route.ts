import { connection } from "next/server";

import { listSpace } from "@os-playground/kernel";

import { authorLabel, spaceParam } from "@/lib/drive";

import { NO_SPACE, spaceOf, UNREADABLE, callerOf } from "../_lib/drive";
import { actorNames } from "../_lib/people";
import { asPerson } from "../_lib/kernel";

/**
 * 공간 하나의 지금 파일(`?space=org` · `project:<번호>` · `agent:<번호>`). 경로 차례이고 내용은 싣지 않는다.
 *
 * ⚠ 아직 아무도 쓰지 않은 공간은 빈 목록이다. 읽지 못하는 공간은 404 다.
 * ⚠ 그 공간이 공유받은 파일은 뒤에 서고 `shared`(주인 공간 · 그 이름 · 권한)가 붙는다. 그 파일은 주인 공간의 주소(`?space=<shared.space>`)로 읽고 고친다.
 * ⚠ 메모리 파일(`memory/*.md`)은 frontmatter 의 name · description(`meta`)을 싣는다(2026-11-06).
 */
export const GET = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const space = spaceOf(request);

    if (space === undefined)
    {
        return NO_SPACE();
    }

    const [entries, names] = await Promise.all([listSpace(space, callerOf(kernel), kernel), actorNames(kernel)]);

    return entries === undefined
        ? UNREADABLE()
        : Response.json(entries.map((entry) => ({
            path: entry.path,
            version: entry.version,
            size: entry.size,
            mediaType: entry.mediaType,
            updatedAt: entry.updatedAt,
            by: authorLabel(entry.author, names),
            ...(entry.shared === undefined ? {} : { shared: { space: spaceParam(entry.shared.owner), name: entry.shared.name, access: entry.shared.access } }),
            ...(entry.meta === undefined ? {} : { meta: entry.meta }),
        })));
});
