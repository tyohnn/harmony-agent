import { connection } from "next/server";

import { listSpace } from "@os-playground/kernel";

import { authorLabel } from "@/lib/drive";

import { NO_SPACE, spaceOf, UNREADABLE, WINDOW } from "../_lib/drive";
import { actorNames } from "../_lib/people";

/**
 * 공간 하나의 지금 파일(`?space=org` · `team:<번호>` · `project:<번호>`). 경로 차례이고 내용은 싣지 않는다.
 *
 * ⚠ 아직 아무도 쓰지 않은 공간은 빈 목록이다. 읽지 못하는 공간은 404 다.
 */
export async function GET(request: Request): Promise<Response>
{
    await connection();

    const space = spaceOf(request);

    if (space === undefined)
    {
        return NO_SPACE();
    }

    const [entries, names] = await Promise.all([listSpace(space, WINDOW), actorNames()]);

    return entries === undefined
        ? UNREADABLE()
        : Response.json(entries.map((entry) => ({ path: entry.path, version: entry.version, size: entry.size, updatedAt: entry.updatedAt, by: authorLabel(entry.author, names) })));
}
