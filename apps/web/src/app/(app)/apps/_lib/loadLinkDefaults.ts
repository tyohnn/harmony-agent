import { GET as defaultsGet } from "@/app/api/drive/defaults/route";
import { LinkDefaultsPage, type LinkDefault } from "@/lib/linkApi";
import { paths } from "@/lib/paths";

import { readRoute } from "../../_lib/route";

/**
 * 「기본 앱」이 처음 그리는 값. 서버 컴포넌트가 창구를 그대로 호출해 읽고 클라이언트 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 * 읽지 못하면 `undefined` 이고 화면이 한 줄로 알린다.
 */
export const loadLinkDefaults = async (): Promise<ReadonlyArray<LinkDefault> | undefined> =>
{
    const sent = await readRoute(LinkDefaultsPage, defaultsGet, paths.linkDefaultsApi(), { params: {} });

    return sent.ok ? sent.value.rows : undefined;
};
