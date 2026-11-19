/**
 * 팀 채널 시나리오를 뜬다(2026-11-10, `docs/decisions/2026-11-09-녹화는-모델-대리-창구에서-뜨고-재생은-도구를-진짜로-실행한다.md`).
 * 새 조직에 팀을 세우고 팀 코디네이터와 팀원을 배포된 에이전트로 둔 뒤, 말은 채널 본문에 남기고 「완료하기」 단계는 그 말의 스레드를 끝낸다.
 *
 * ⚠ **단계마다 조직의 모든 세션이 조용해질 때까지 기다린다**(`settled`). 스레드가 끝나면 코디네이터의 채널 세션이 뒤늦게 깨어나고, 그 턴의 모델 호출도
 *   테이프에 담겨야 재생에서 같은 말로 답한다.
 * ⚠ 비용은 세지 않는다. 턴이 여러 세션에 흩어져 세션마다의 누계를 모을 창구가 없다. 팀 채널 시나리오는 Haiku 로 짧게 짠다.
 * ⚠ 말은 재생과 같은 모델 · 노력 · 권한 방식(`turnOptions`, 커널의 `scenarioOptions` 와 짝)으로 남기고, 승인을 기다리는 세션(`waiting`)의 질문에는
 *   시나리오의 답(`approvals`, 없으면 허용)으로 답한다(2026-11-18). 승인 카드가 서는 프로젝트 채널의 장면을 뜨려는 것이다.
 */
import { sessionsSignature, settled } from "./tape-file.mjs";

const QUIET_MS = 15_000;
const LIMIT_MS = 10 * 60 * 1000;

/**
 * 팀 채널의 배포된 에이전트는 셸과 웹을 끈다(2026-11-10). 셸은 자리의 디스크(드라이브 거울)에 기대어 재생에서 다르게 실행되고, 웹은 재생이 바깥 주소를 호출하게 한다.
 * 채널 · 드라이브는 시스템 도구로 본다. e2e 도 같은 에이전트 정의로 세운다(`apps/shell/e2e/helpers.ts` 의 `CHANNEL_AGENT`)
 */
const BLANK_TOOLS = [{
    type: "agent_toolset_20260401",
    default_config: { enabled: true, permission_policy: { type: "auto" } },
    configs: [{ name: "bash", enabled: false }, { name: "web_fetch", enabled: false }, { name: "web_search", enabled: false }],
}];

/** 조직의 모든 세션이 조용해질 때까지 1초마다 목록을 읽는다. 승인을 기다리는 세션은 답을 넘긴다 */
const untilSettled = async (call, answerWaiting) =>
{
    const startedAt = Date.now();
    let signature = "";
    let quietSince = Date.now();

    while (Date.now() - startedAt < LIMIT_MS)
    {
        const listed = await call("/api/sessions");
        const sessions = Array.isArray(listed.body) ? listed.body : [];
        const now = Date.now();
        const next = sessionsSignature(sessions);

        for (const session of sessions.filter((each) => each.status === "waiting"))
        {
            await answerWaiting(session.id);
        }

        if (next !== signature)
        {
            signature = next;
            quietSince = now;
        }

        if (sessions.length > 0 && settled({ sessions, quietSince, now, quietMs: QUIET_MS }))
        {
            return sessions.find((session) => session.status === "failed") === undefined ? { ok: true } : { ok: false, reason: "실패한 세션이 있어요" };
        }

        await new Promise((resolve) => setTimeout(resolve, 1000));
    }

    return { ok: false, reason: "세션이 10분 안에 조용해지지 않았어요" };
};

/** 배포된 에이전트 하나를 세운다. 이름은 시나리오의 이름 그대로라 멘션과 브리핑이 뜰 때와 재생할 때 같다 */
const deploy = async (call, name, modelId) =>
{
    const agent = await call("/api/agents", { method: "POST", body: JSON.stringify({ name, model: { id: modelId }, tools: BLANK_TOOLS, mcp_servers: [], skills: [], hooks: [] }) });

    if (agent.status >= 400)
    {
        return { ok: false, reason: `에이전트 ${name} 을 만들지 못했어요(${agent.status})` };
    }

    const deployment = await call(`/api/agents/${agent.body.id}/instances`, { method: "POST", body: JSON.stringify({ name }) });

    return deployment.status >= 400 ? { ok: false, reason: `배포 ${name} 을 세우지 못했어요(${deployment.status})` } : { ok: true, id: deployment.body.id };
};

export const recordTeamChannel = async ({ call, scenario, modelId, turnOptions, pendingAsks }) =>
{
    const answerWaiting = async (sessionId) =>
    {
        for (const requestId of await pendingAsks(sessionId))
        {
            await call(`/api/sessions/${sessionId}/permissions`, { method: "POST", body: JSON.stringify({ requestId, decision: scenario.approvals ?? "allow" }) });
        }
    };

    const { team: teamName, lead, members } = scenario.setup;
    const ids = new Map();

    for (const name of [lead, ...members])
    {
        const deployed = await deploy(call, name, modelId);

        if (!deployed.ok)
        {
            return deployed;
        }

        ids.set(name, deployed.id);
    }

    const team = await call("/api/teams", { method: "POST", body: JSON.stringify({ name: teamName, visibility: "public" }) });

    if (team.status >= 400)
    {
        return { ok: false, reason: `팀 ${teamName} 을 세우지 못했어요(${team.status})` };
    }

    for (const [name, id] of ids)
    {
        const joined = await call(`/api/teams/${team.body.id}/members`, { method: "POST", body: JSON.stringify({ member: { type: "instance", instanceId: id } }) });

        if (joined.status >= 400)
        {
            return { ok: false, reason: `${name} 을 팀 ${teamName} 에 넣지 못했어요(${joined.status})` };
        }
    }

    const led = await call(`/api/teams/${team.body.id}/lead`, { method: "PUT", body: JSON.stringify({ instanceId: ids.get(lead) }) });

    if (led.status >= 400)
    {
        return { ok: false, reason: `${lead} 을 팀 코디네이터로 두지 못했어요(${led.status})` };
    }

    // ⚠ 프로젝트가 있으면 그 팀으로 연 프로젝트 채널에 남긴다. 프로젝트의 코디네이터는 하모니이고 팀원이 그 프로젝트의 에이전트다(2026-11-17).
    //    말에는 시나리오의 모델 · 노력 · 권한 방식을 실어(`turnOptions`) 하모니의 턴도 그 모델로 실행한다
    const project = scenario.setup.project === undefined
        ? undefined
        : await call("/api/projects", { method: "POST", body: JSON.stringify({ name: scenario.setup.project, originTeamId: team.body.id }) });

    if (project !== undefined && project.status >= 400)
    {
        return { ok: false, reason: `프로젝트 ${scenario.setup.project} 를 열지 못했어요(${project.status})` };
    }

    const channel = project === undefined ? `/api/channels/team/${team.body.id}` : `/api/channels/project/${project.body.id}`;
    const posts = [];

    for (const [at, step] of scenario.messages.entries())
    {
        const sent = "complete" in step
            ? await call(`/api/threads/${posts[step.complete]}/done`, { method: "POST" })
            : await call(channel, { method: "POST", body: JSON.stringify({ text: step.text, options: turnOptions }) });

        if (sent.status >= 400)
        {
            return { ok: false, reason: `${at + 1}번째 단계를 보내지 못했어요(${sent.status})` };
        }

        posts.push("complete" in step ? undefined : sent.body.id);

        const quiet = await untilSettled(call, answerWaiting);

        if (!quiet.ok)
        {
            return quiet;
        }

        console.log(`단계 ${at + 1}/${scenario.messages.length} 끝`);
    }

    return { ok: true, costUsd: 0 };
};
