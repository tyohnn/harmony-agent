import { Schema } from "effect";

import { GET as instancesGet } from "@/app/api/instances/route";
import { GET as togglesGet } from "@/app/api/me/toggles/route";
import { GET as mentionsGet } from "@/app/api/mentions/route";
import { GET as projectsGet } from "@/app/api/projects/route";
import { GET as sessionsGet } from "@/app/api/sessions/route";
import { InstanceChoice } from "@/lib/agentsApi";
import { MentionCandidate } from "@/lib/mentions";
import { navProjectsOf, navSessionsOf } from "@/lib/navLists";
import { paths } from "@/lib/paths";
import { recipientOf } from "@/lib/recipient";
import { Toggles } from "@/lib/toggles";

import { readRoute } from "../../_lib/route";
import type { NewSessionData } from "../_components/NewSession";

/**
 * 첫 메시지 화면이 처음 그리는 값(2026-11-12). 서버 컴포넌트가 창구를 그대로 호출해 읽고 클라이언트 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ 배포 목록을 먼저 읽어 받는 이를 정하고(`recipientOf`), 그 배포로 `@` 후보와 「+」 메뉴를 읽는다. 받는 이 없이 연 화면(`asked` 가 없음)만 세션 목록을 함께 읽는다.
 *    프로젝트 목록도 함께 읽어, 화면이 마지막 프로젝트(없으면 하모니와의 DM 세션)로 보낸다(`sessionsLanding`). 셸이 읽은 사이드바 목록은 레이아웃의 약속이라 페이지가 그 값을 받을 길이 없어 따로 읽는다.
 * ⚠ 읽지 못한 값은 조용히 비운다(목록 없음 · 후보 없음 · 메뉴 없음). 받는 이가 없으면 화면이 「보낼 에이전트가 없어요」를 보인다.
 */
export const loadNewSession = async (asked: string | null): Promise<NewSessionData> =>
{
    const landing = asked === null || asked === "";
    const [instances, sessions, projects] = await Promise.all([
        readRoute(Schema.Array(InstanceChoice), instancesGet, paths.instancesApi(), { params: {} }),
        landing ? readRoute(Schema.Unknown, sessionsGet, paths.sessionsApi(), { params: {} }) : undefined,
        landing ? readRoute(Schema.Unknown, projectsGet, paths.projectsApi(), { params: {} }) : undefined,
    ]);
    const listed = instances.ok ? instances.value : [];
    const { instance, picked } = recipientOf(asked, listed);
    const [mentions, toggles] = await Promise.all([
        readRoute(Schema.Array(MentionCandidate), mentionsGet, paths.mentionsApi(instance?.id), { params: {} }),
        instance === undefined ? undefined : readRoute(Toggles, togglesGet, paths.togglesApi(instance.id), { params: {} }),
    ]);

    return {
        asked,
        instances: listed,
        sessions: sessions?.ok === true ? navSessionsOf(sessions.value) : [],
        projects: projects?.ok === true ? navProjectsOf(projects.value) : [],
        recipient: instance,
        picked,
        mentions: mentions.ok ? mentions.value : [],
        toggles: toggles === undefined ? undefined : toggles.ok ? toggles.value : null,
    };
};
