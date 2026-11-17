import { paths } from "@/lib/paths";
import { shellViewOf, type ShellBodies, type ShellBody, type ShellSnapshot } from "@/lib/shellView";

import { GET as inboxGet } from "../inbox/route";
import { GET as instancesGet } from "../instances/route";
import { GET as projectsGet } from "../projects/route";
import { GET as sessionsGet } from "../sessions/route";
import { GET as teamsGet } from "../teams/route";
import { channelDigest } from "./channelDigest";
import type { RouteCaller } from "./channelSnapshot";

/**
 * 셸 둘레가 그리는 값 한 세트(사이드바 목록 넷 · 받은편지함 · 읽지 않은 알림)과 그 지문. 레이아웃의 첫 읽기와 「바뀌었다」 신호(`/api/changes`)가 함께 쓴다.
 *
 * ⚠ 창구의 처리기를 그대로 호출한다(`call`). 호출하는 쪽이 들어온 사람의 쿠키를 담는 경로를 준다. 그래서 관문 · 판정이 브라우저에서 호출할 때와 같다.
 * ⚠ 지문은 창구 답의 몸으로 짓되, 세션의 고친 때만 제거한다(`withoutUpdatedAt`). 지문이 같으면 다시 그려도 셸이 같다.
 */
const bodyOf = async (response: Response): Promise<ShellBody> => ({ status: response.status, text: await response.text() });

export const shellBodies = async (call: RouteCaller): Promise<ShellBodies> =>
{
    const [sessions, projects, teams, instances, inbox, unread] = await Promise.all([
        call(sessionsGet, paths.sessionsApi(), {}).then(bodyOf),
        call(projectsGet, paths.projectsApi(), {}).then(bodyOf),
        call(teamsGet, paths.teamsApi(), {}).then(bodyOf),
        call(instancesGet, paths.instancesApi(), {}).then(bodyOf),
        call(inboxGet, paths.inboxApi(), {}).then(bodyOf),
        call(inboxGet, `${paths.inboxApi()}?unread=1`, {}).then(bodyOf),
    ]);

    return { sessions, projects, teams, instances, inbox, unread };
};

/**
 * 세션 목록의 몸에서 고친 때(`updatedAt`)를 제거한다. 실행되는 세션은 이벤트마다 고친 때가 바뀌는데, 셸이 그리는 것(사이드바 · 배지)은 그 값으로
 * 달라지지 않는다. 제거하지 않으면 턴이 실행되는 동안 조직의 모든 창이 1초마다 화면 전체를 다시 그린다. 읽지 못한 몸은 그대로 둔다.
 */
const withoutUpdatedAt = (body: ShellBody): ShellBody =>
{
    try
    {
        const parsed: unknown = JSON.parse(body.text);

        if (!Array.isArray(parsed))
        {
            return body;
        }

        const stripped = parsed.map((row: unknown) =>
        {
            if (typeof row !== "object" || row === null)
            {
                return row;
            }

            return Object.fromEntries(Object.entries(row).filter(([key]) => key !== "updatedAt"));
        });

        return { status: body.status, text: JSON.stringify(stripped) };
    }
    catch
    {
        return body;
    }
};

export const shellDigest = (bodies: ShellBodies): string => channelDigest([withoutUpdatedAt(bodies.sessions), bodies.projects, bodies.teams, bodies.instances, bodies.inbox, bodies.unread]);

export const shellSnapshot = async (call: RouteCaller): Promise<ShellSnapshot> =>
{
    const bodies = await shellBodies(call);

    return { ...shellViewOf(bodies), digest: shellDigest(bodies) };
};
