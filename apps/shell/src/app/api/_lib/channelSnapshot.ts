import { channelSpace } from "@/lib/channel";
import { paths } from "@/lib/paths";

import { GET as channelGet } from "../channels/[kind]/[id]/route";
import { GET as driveGet } from "../drive/route";
import { GET as boardGet } from "../projects/[id]/tasks/route";
import { channelDigest, type RouteBody } from "./channelDigest";

/**
 * 채널 화면이 그리는 값 한 벌(본문 · 그 채널 공간의 파일 · 프로젝트의 보드, 2026-11-23 에 계획을 갈음)과 그 지문. 서버 컴포넌트의 첫 읽기와 「바뀌었다」 신호(`…/changes`)가 함께 쓴다.
 *
 * ⚠ 창구의 처리기를 그대로 호출한다(`call`). 호출하는 쪽이 들어온 사람의 쿠키를 싣는 길을 준다. 그래서 관문 · 판정 · 404 가 브라우저에서 호출할 때와 같다.
 */
export type ChannelKind = "project";

export type RouteCaller = <P>(handler: (request: Request, context: { readonly params: Promise<P> }) => Promise<Response>, path: string, params: P) => Promise<Response>;

export interface ChannelSnapshot
{
    readonly feed: RouteBody;
    readonly files: RouteBody;
    readonly board: RouteBody;
    readonly digest: string;
}

const bodyOf = async (response: Response): Promise<RouteBody> => ({ status: response.status, text: await response.text() });

export const channelSnapshot = async (call: RouteCaller, kind: ChannelKind, id: string): Promise<ChannelSnapshot> =>
{
    const [feed, files, board] = await Promise.all([
        call(channelGet, paths.channelApi(kind, id), { kind, id }).then(bodyOf),
        call(driveGet, paths.driveApi(channelSpace(kind, id)), {}).then(bodyOf),
        call(boardGet, paths.projectTasksApi(id), { id }).then(bodyOf),
    ]);

    return { feed, files, board, digest: channelDigest([feed, files, board]) };
};
