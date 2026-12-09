import { createHmac } from "node:crypto";

import { expect, test } from "@playwright/test";

import { approveUntilIdle, BLANK, README, transcript } from "./helpers";

/**
 * 실행하기 · 프로젝트의 웹훅(2026-11-18). 「앱이 먼저 실행하기」: 사람이 호출하지 않았는데 들어온 웹훅이 프로젝트의 에이전트를 실행한다.
 * 스케줄러 · 웹훅 · 앱 이벤트는 고용한 에이전트가 아니라 프로젝트가 갖는다. 에이전트 정의에 웹훅 트리거가 있는 에이전트를 프로젝트에 더하면 그 트리거가 프로젝트의 트리거로 복사된다.
 *
 * ⚠ 서명은 보내는 쪽처럼 Standard Webhooks 로 이 테스트가 직접 만든다. 비밀은 프로젝트 화면 「예정됨」 탭의 「비밀 보기」에서 읽는다.
 * ⚠ 웹훅이 연 세션은 README 테이프로 실행되고 첫 승인에서 기다린다. 세션을 열어 「허용」을 눌러야 끝난다.
 * ⚠ 일정이 실행하는 길과 복사 · 빼기 · 꺼 둔 줄 · 한 번만 실행은 시계를 넣어 커널 테스트(`packages/kernel/src/project-triggers.test.ts`)가 잰다.
 *    여기서는 브라우저에서만 보이는 것(설정 창의 주소 · 비밀 · 켜기)과 실행한 세션이 프로젝트의 「세션」 탭에 서는 긴 흐름을 잰다.
 */
const sign = (secret: string, id: string, body: string): Record<string, string> =>
{
    const timestamp = String(Math.floor(Date.now() / 1000));
    const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
    const signature = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64");

    return { "content-type": "application/json", "webhook-id": id, "webhook-timestamp": timestamp, "webhook-signature": `v1,${signature}` };
};

const json = async <T>(response: Promise<{ json: () => Promise<unknown> }>): Promise<T> => (await (await response).json()) as T;

test.describe("실행하기", () =>
{
    test("에이전트 정의에 웹훅 트리거가 있는 에이전트를 프로젝트에 더하면 프로젝트의 「예정됨」 탭에 웹훅이 서고, 맞는 서명의 웹훅이 그 에이전트를 실행해 그 세션이 「세션」 탭에 서며, 틀린 서명과 꺼 둔 웹훅은 받지 않는다", async ({ page, request }) =>
    {
        const stamp = Date.now();
        const name = `웹훅 리뷰 ${stamp}`;
        const agent = await json<{ id: string }>(request.post("/api/agents", { data: { name, ...BLANK, triggers: [{ kind: "webhook", message: README }] } }));
        const deployment = await json<{ id: string }>(request.post(`/api/agents/${agent.id}/instances`, { data: { name } }));
        const project = await json<{ id: string }>(request.post("/api/projects", { data: { name: `웹훅 프로젝트 ${stamp}` } }));

        expect((await request.post(`/api/projects/${project.id}/invitees`, { data: { invitee: { type: "instance", instanceId: deployment.id } } })).status()).toBe(201);

        await page.goto(`/projects/${project.id}?tab=scheduled`);

        const item = page.getByRole("listitem", { name: `${name} 웹훅` });
        // 줄을 누르면 같은 칸이 그 트리거의 상세(「예약된 작업 › 제목」)가 되고, 웹훅의 주소와 비밀은 상세의 「트리거」 칸에 선다
        const row = page.getByRole("region", { name: `${name} 웹훅` });

        await expect(item).toContainText(README);
        // ⚠ 「예정됨」 탭은 서버가 그려 오므로 화면이 깨어나기 전에 누르면 놓친다. 상세가 열리고 비밀이 설 때까지 다시 누른다
        await expect(async () =>
        {
            if (!(await row.isVisible()))
            {
                await item.getByRole("button", { name: README }).click();
            }

            await row.getByRole("button", { name: "비밀 보기" }).click();
            await expect(row.getByLabel(`${name} 웹훅 비밀`)).toHaveText(/^whsec_/, { timeout: 2000 });
        }).toPass();

        // 주소의 앞(창의 출처)은 화면이 깨어난 뒤에 붙는다
        await expect(row.getByLabel(`${name} 웹훅 주소`)).toHaveText(/^http:\/\//);

        const secret = (await row.getByLabel(`${name} 웹훅 비밀`).textContent()) ?? "";
        const url = (await row.getByLabel(`${name} 웹훅 주소`).textContent()) ?? "";
        const body = JSON.stringify({ event: "push", ref: "main" });
        const toggle = row.getByRole("switch", { name: `${name} 웹훅 켜기` });

        expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/api\/triggers\/[0-9a-f-]{36}\/hooks$/);
        expect((await request.post(url, { headers: sign(`whsec_${Buffer.alloc(32).toString("base64")}`, `wrong_${stamp}`, body), data: body })).status()).toBe(401);

        await toggle.click();
        await expect(toggle).not.toBeChecked();
        expect((await request.post(url, { headers: sign(secret, `off_${stamp}`, body), data: body })).status()).toBe(409);
        await toggle.click();
        await expect(toggle).toBeChecked();

        const ran = await request.post(url, { headers: sign(secret, `push_${stamp}`, body), data: body });
        const { sessionId } = await ran.json() as { sessionId: string };

        expect(ran.status()).toBe(202);
        expect(await (await request.post(url, { headers: sign(secret, `push_${stamp}`, body), data: body })).json()).toEqual({ duplicate: true });

        // 「세션」 탭(오른쪽 칸의 처음 탭): 웹훅이 연 세션은 프로젝트의 스레드 세션이라 그 에이전트의 이름으로 선다
        await page.goto(`/projects/${project.id}`);
        await page.getByRole("button", { name: new RegExp(`^${README}.*${name}`) }).first().click();
        await expect(page).toHaveURL(new RegExp(`[?&]session=${sessionId}`));

        await page.goto(`/sessions/${sessionId}`);
        await expect(transcript(page)).toContainText(README);
        await expect(transcript(page)).toContainText("webhook.json");
        await approveUntilIdle(page);
    });
});
