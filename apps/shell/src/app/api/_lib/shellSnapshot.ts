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
 * 셸 둘레가 그리는 값 한 벌(사이드바 목록 넷 · 받은편지함 · 읽지 않은 알림)과 그 지문. 레이아웃의 첫 읽기와 「바뀌었다」 신호(`/api/changes`)가 함께 쓴다.
 *
 * ⚠ 창구의 처리기를 그대로 부른다(`call`). 부르는 쪽이 들어온 사람의 쿠키를 싣는 길을 준다. 그래서 관문 · 판정이 브라우저에서 부를 때와 같다.
 * ⚠ 지문은 창구 답의 몸 그대로 짓는다. 화면이 그린 값과 같은 답이라, 지문이 같으면 다시 그려도 화면이 같다.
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

export const shellDigest = (bodies: ShellBodies): string => channelDigest([bodies.sessions, bodies.projects, bodies.teams, bodies.instances, bodies.inbox, bodies.unread]);

export const shellSnapshot = async (call: RouteCaller): Promise<ShellSnapshot> =>
{
    const bodies = await shellBodies(call);

    return { ...shellViewOf(bodies), digest: shellDigest(bodies) };
};
