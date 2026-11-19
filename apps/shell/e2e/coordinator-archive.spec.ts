import { expect, test } from "@playwright/test";

import { deploy, ledTeam } from "./helpers";

/**
 * 코디네이터를 맡은 고용한 에이전트는 보관하지 못한다(2026-11-06, 사람의 결정). 창구는 409 와 해요체의 안내를 돌려주고, 코디네이터를 다른 에이전트로
 * 바꾸면 보관할 수 있다. 판정은 도메인의 `archiveVerdict`, 글은 창의 `archiveRefusal` 이다.
 */
test("팀 코디네이터인 고용한 에이전트를 보관하면 409 로 먼저 코디네이터를 바꾸라고 안내하고, 바꾼 뒤에는 보관한다", async ({ request }) =>
{
    const stamp = Date.now();
    const team = `보관 막기 ${stamp}`;
    const { teamId, leadId } = await ledTeam(request, team);

    const refused = await request.post(`/api/deployments/${leadId}/archive`);

    expect(refused.status()).toBe(409);
    expect(await refused.json()).toMatchObject({ error: `이 고용한 에이전트는 「${team}」 팀 코디네이터예요. 먼저 다른 에이전트로 코디네이터를 바꿔 주세요.` });

    const next = await deploy(request, `${team} 다음`);

    expect((await request.post(`/api/teams/${teamId}/members`, { data: { member: { type: "instance", instanceId: next } } })).ok()).toBe(true);
    expect((await request.put(`/api/teams/${teamId}/lead`, { data: { instanceId: next } })).ok()).toBe(true);
    expect(await (await request.post(`/api/deployments/${leadId}/archive`)).json()).toMatchObject({ status: "archived" });
});
