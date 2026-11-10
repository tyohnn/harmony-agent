/**
 * 팀 채널 시나리오를 뜬다(2026-11-10, `docs/decisions/2026-11-09-녹취는-모델-대리-창구에서-뜨고-재생은-도구를-진짜로-돌린다.md`).
 * 새 조직에 팀을 세우고 팀 코디네이터와 팀원을 배포로 둔 뒤, 말은 채널 본문에 남기고 「완료하기」 단계는 그 말의 스레드를 끝낸다.
 *
 * ⚠ **단계마다 조직의 모든 세션이 조용해질 때까지 기다린다**(`settled`). 스레드가 끝나면 코디네이터의 채널 세션이 뒤늦게 깨어나고, 그 차례의 모델 호출도
 *   테이프에 담겨야 재생에서 같은 말로 답한다.
 * ⚠ 비용은 세지 않는다. 차례가 여러 세션에 흩어져 세션마다의 누계를 모을 창구가 없다. 팀 채널 시나리오는 Haiku 로 짧게 짠다.
 */
import { sessionsSignature, settled } from "./tape-file.mjs";

const QUIET_MS = 15_000;
const LIMIT_MS = 10 * 60 * 1000;

const BLANK_TOOLS = [{ type: "agent_toolset_20260401", default_config: { enabled: true, permission_policy: { type: "auto" } } }];

/** 조직의 모든 세션이 조용해질 때까지 1초마다 목록을 읽는다 */
const untilSettled = async (call) =>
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

/** 배포 하나를 세운다. 이름은 시나리오의 이름 그대로라 멘션과 브리핑이 뜰 때와 재생할 때 같다 */
const deploy = async (call, name, modelId) =>
{
    const agent = await call("/api/agents", { method: "POST", body: JSON.stringify({ name, model: { id: modelId }, tools: BLANK_TOOLS, mcp_servers: [], skills: [], hooks: [] }) });
    const deployment = await call(`/api/agents/${agent.body.id}/instances`, { method: "POST", body: JSON.stringify({ name }) });

    return deployment.body?.id;
};

/** DM 시나리오의 팀(`teams`). 만든 사람(나)은 늘 팀원이고, `agent` 면 받는 배포도 팀원으로 더한다 */
export const addTeams = async ({ call, teams, instanceId }) =>
{
    for (const team of teams)
    {
        const made = await call("/api/teams", { method: "POST", body: JSON.stringify({ name: team.name, visibility: "public" }) });

        if (made.status >= 400)
        {
            return { ok: false, reason: `팀 ${team.name} 을 세우지 못했어요(${made.status})` };
        }

        if (team.members.includes("agent"))
        {
            const joined = await call(`/api/teams/${made.body.id}/members`, { method: "POST", body: JSON.stringify({ member: { type: "instance", instanceId } }) });

            if (joined.status >= 400)
            {
                return { ok: false, reason: `받는 이를 팀 ${team.name} 에 넣지 못했어요(${joined.status})` };
            }
        }
    }

    return { ok: true };
};

export const recordTeamChannel = async ({ call, scenario, modelId }) =>
{
    const { team: teamName, lead, members } = scenario.setup;
    const ids = new Map();

    for (const name of [lead, ...members])
    {
        const id = await deploy(call, name, modelId);

        if (id === undefined)
        {
            return { ok: false, reason: `배포 ${name} 을 세우지 못했어요` };
        }

        ids.set(name, id);
    }

    const team = await call("/api/teams", { method: "POST", body: JSON.stringify({ name: teamName, visibility: "public" }) });

    if (team.status >= 400)
    {
        return { ok: false, reason: `팀 ${teamName} 을 세우지 못했어요(${team.status})` };
    }

    for (const id of ids.values())
    {
        await call(`/api/teams/${team.body.id}/members`, { method: "POST", body: JSON.stringify({ member: { type: "instance", instanceId: id } }) });
    }

    await call(`/api/teams/${team.body.id}/lead`, { method: "PUT", body: JSON.stringify({ instanceId: ids.get(lead) }) });

    const posts = [];

    for (const [at, step] of scenario.messages.entries())
    {
        const sent = "complete" in step
            ? await call(`/api/threads/${posts[step.complete]}/done`, { method: "POST" })
            : await call(`/api/channels/team/${team.body.id}`, { method: "POST", body: JSON.stringify({ text: step.text }) });

        if (sent.status >= 400)
        {
            return { ok: false, reason: `${at + 1}번째 단계를 보내지 못했어요(${sent.status})` };
        }

        posts.push("complete" in step ? undefined : sent.body.id);

        const quiet = await untilSettled(call);

        if (!quiet.ok)
        {
            return quiet;
        }

        console.log(`단계 ${at + 1}/${scenario.messages.length} 끝`);
    }

    return { ok: true, costUsd: 0 };
};
