import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig } from "@os-playground/agents";

import { type KernelConfig } from "./config";
import { createAgent, hire } from "./instances";
import { inviteToProject } from "./projects";
import { tickClock } from "./scheduler";
import { runTenantClock } from "./tenant-clock";
import { addTeamMember, createTeam, setTeamLead } from "./teams";
import { projectInLedger } from "./testing/fixtures";
import { tempRoot, type TempRoot } from "./testing/root";

/**
 * 시계 한 번(`tickClock`). 로컬은 창의 `instrumentation.ts` 가 30초마다, 배포한 서버는 Vercel Cron 이 매분 창구(`/api/cron/tick`)로
 * 호출한다. 둘이 함께 호출해도 DB 가 실행을 먼저 잡아 같은 예약 시각은 한 번만 실행한다.
 *
 * 아침 정리: 프로젝트에 더한, 에이전트 정의에 서울 아침 9시 스케줄러 트리거가 있는 에이전트. 저녁 팀: 팀장이 코디네이터인 팀(10c-5 부터 채널은 시계로 실행하지 않는다).
 */
const TODAY = "오늘 할 일을 정리해 줘";
const HIRED = new Date("2026-11-04T00:00:00.000Z");
const NINE = new Date("2026-11-05T00:00:20.000Z");
const MIDNIGHT = new Date("2026-11-05T14:50:20.000Z");

let temp: TempRoot;
let config: KernelConfig;
const cast = { morning: "", lead: "" };

beforeAll(async () =>
{
    temp = tempRoot("kernel-scheduler-", [{ prompt: TODAY, result: "정리했어요." }]);
    config = temp.config;

    const morning = await createAgent({ ...blankConfig("아침 정리"), triggers: [{ kind: "schedule", cron: "0 9 * * *", timezone: "Asia/Seoul", message: TODAY }] }, config);
    const lead = await createAgent(blankConfig("저녁 팀장"), config);

    cast.morning = (await hire(morning.id, { name: "아침 정리" }, config, HIRED))?.id ?? "";
    cast.lead = (await hire(lead.id, { name: "저녁 팀장" }, config, HIRED))?.id ?? "";

    const team = await createTeam("저녁", config);

    await addTeamMember(team?.id ?? "", { type: "instance", instanceId: cast.lead }, config);
    await setTeamLead(team?.id ?? "", cast.lead, config);

    // ⚠ 스케줄러는 프로젝트의 트리거다(2026-11-18). 아침 정리를 프로젝트에 더하면 그 에이전트 정의의 스케줄러 트리거가 줄로 복사된다
    const project = await projectInLedger("아침", config, { now: HIRED });

    await inviteToProject(project.id, { type: "instance", instanceId: cast.morning }, config, HIRED);
});

/** 아침 정리가 지금까지 연 세션의 수. 일정 시각 하나가 세션 하나를 연다(테스트는 차례대로 날을 넘긴다) */
const mornings = async (): Promise<number> => (await config.store.listSessions(config.tenantId, { instanceId: cast.morning })).length;

afterAll(() => temp.cleanup());

describe("시계 한 번", () =>
{
    it("프로젝트의 일정을 실행하고 실행한 수를 돌려준다. 실행할 것이 없으면 0 이다", async () =>
    {
        expect(await tickClock(config, NINE)).toEqual({ deployments: 1, woke: 1, rescanned: 0, sessions: 0, compiled: 0, reviewed: 0, queued: 0 });
        expect(await tickClock(config, new Date("2026-11-05T12:00:00.000Z"))).toEqual({ deployments: 0, woke: 0, rescanned: 0, sessions: 0, compiled: 0, reviewed: 0, queued: 0 });
    });

    it("하루 끝 정리를 걷어 채널은 시계로 실행하지 않는다. 서울의 밤 11시 50분에도 팀장의 실행이 서지 않는다", async () =>
    {
        expect(await tickClock(config, MIDNIGHT)).toEqual({ deployments: 0, woke: 0, rescanned: 0, sessions: 0, compiled: 0, reviewed: 0, queued: 0 });
        expect(await config.store.listRuns(config.tenantId, cast.lead)).toEqual([]);
    });

    it("로컬 시계와 배포한 서버의 창구가 같은 때 함께 호출해도 DB 가 실행을 먼저 잡아 같은 예약 시각은 한 번만 실행한다", async () =>
    {
        const nextMorning = new Date("2026-11-06T00:00:10.000Z");
        const ticks = await Promise.all([tickClock(config, nextMorning), tickClock(config, nextMorning)]);

        expect(ticks.map((each) => each.deployments).sort()).toEqual([0, 1]);
        expect(await mornings()).toBe(2);
    });

    it("큐로 나누는 시계는 일을 하지 않고 조직마다 한 건만 낸다. 맡은 쪽(runTenantClock)이 처리하고 턴이 끝날 때까지 기다린다", async () =>
    {
        const day = new Date("2026-11-07T00:00:10.000Z");
        const sent: Array<string> = [];
        const dispatched = await tickClock(config, day, async (tenantId) =>
        {
            sent.push(tenantId);
        });

        expect(dispatched).toMatchObject({ deployments: 0, woke: 0, sessions: 0, queued: 1 });
        expect(sent).toEqual([config.tenantId]);
        expect(await mornings()).toBe(2);

        expect(await runTenantClock(config.tenantId, config, day)).toEqual({ deployments: 1, sessions: 0 });
        expect(await runTenantClock(config.tenantId, config, day)).toEqual({ deployments: 0, sessions: 0 });
        expect(await runTenantClock("없는-조직", config, day)).toBeUndefined();
        expect(await mornings()).toBe(3);
    });
});
