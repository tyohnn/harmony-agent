import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig } from "@os-playground/agents";

import { writeChannelFile } from "./channel-context";
import { DAILY_TEXT } from "./channel-wake";
import { LOCAL_USER, type KernelConfig } from "./config";
import { createAgent, hire } from "./instances";
import { tickClock } from "./scheduler";
import { addTeamMember, createTeam, setTeamLead } from "./teams";
import { tempRoot, type TempRoot } from "./testing/root";

/**
 * 시계 한 번(`tickClock`). 로컬은 창의 `instrumentation.ts` 가 30초마다, 배포한 서버는 Vercel Cron 이 매분 창구(`/api/cron/tick`)로
 * 부른다. 둘이 함께 불러도 장부가 실행을 먼저 잡아 같은 예약 시각 · 같은 하루는 한 번만 깨운다.
 *
 * 아침 정리: 서울 아침 9시에 도는 배포. 저녁 팀: 팀장이 코디네이터이고 그날 일지가 있으며, 하루가 UTC 저녁 6시에 끝난다.
 */
const TODAY = "오늘 할 일을 정리해 줘";
const HIRED = new Date("2026-11-04T00:00:00.000Z");
const NINE = new Date("2026-11-05T00:00:20.000Z");
const EVENING = new Date("2026-11-05T18:00:20.000Z");

let temp: TempRoot;
let config: KernelConfig;
const cast = { morning: "", lead: "" };

beforeAll(async () =>
{
    temp = tempRoot("kernel-scheduler-", [{ prompt: TODAY, result: "정리했어요." }, { prompt: DAILY_TEXT, result: "일지를 정리했어요." }]);
    config = temp.config;

    const morning = await createAgent(blankConfig("아침 정리"), config);
    const lead = await createAgent(blankConfig("저녁 팀장"), config);

    cast.morning = (await hire(morning.id, { name: "아침 정리", initialMessage: TODAY, schedule: { type: "cron", expression: "0 9 * * *", timezone: "Asia/Seoul" } }, config, HIRED))?.id ?? "";
    cast.lead = (await hire(lead.id, { name: "저녁 팀장" }, config, HIRED))?.id ?? "";

    const team = await createTeam("저녁", config);
    const scope = { kind: "team", teamId: team?.id ?? "" } as const;
    const me = { type: "user_actor", userId: LOCAL_USER.id } as const;

    await addTeamMember(team?.id ?? "", { type: "instance", instanceId: cast.lead }, config);
    await setTeamLead(team?.id ?? "", cast.lead, config);
    await writeChannelFile(scope, { path: ".channel/설정.json", content: JSON.stringify({ daily: { expression: "0 18 * * *", timezone: "UTC" } }) }, me, config, HIRED);
    await writeChannelFile(scope, { path: ".channel/요약/2026-11-05.md", content: "# 2026-11-05 채널 일지\n## 10:00 카피 · 초안" }, me, config, HIRED);
});

afterAll(() => temp.cleanup());

describe("시계 한 번", () =>
{
    it("배포의 일정과 채널의 하루를 차례로 깨우고 깨운 수를 돌려준다. 깨울 것이 없으면 모두 0 이다", async () =>
    {
        expect(await tickClock(config, NINE)).toEqual({ deployments: 1, channels: 0, woke: 1, rescanned: 0 });
        expect(await tickClock(config, EVENING)).toEqual({ deployments: 0, channels: 1, woke: 1, rescanned: 0 });
        expect(await tickClock(config, new Date("2026-11-05T12:00:00.000Z"))).toEqual({ deployments: 0, channels: 0, woke: 0, rescanned: 0 });
    });

    it("로컬 시계와 배포한 서버의 창구가 같은 때 함께 불러도 장부가 실행을 먼저 잡아 같은 예약 시각 · 같은 하루는 한 번만 깨운다", async () =>
    {
        const nextMorning = new Date("2026-11-06T00:00:10.000Z");
        const nextEvening = new Date("2026-11-06T18:00:10.000Z");
        const scope = { kind: "team", teamId: (await config.store.listTeams(config.tenantId))[0]?.id ?? "" } as const;

        await writeChannelFile(scope, { path: ".channel/요약/2026-11-06.md", content: "# 2026-11-06 채널 일지\n## 10:00 카피 · 고침" }, { type: "user_actor", userId: LOCAL_USER.id }, config, nextMorning);

        const mornings = await Promise.all([tickClock(config, nextMorning), tickClock(config, nextMorning)]);
        const evenings = await Promise.all([tickClock(config, nextEvening), tickClock(config, nextEvening)]);

        expect(mornings.map((each) => each.deployments).sort()).toEqual([0, 1]);
        expect(evenings.map((each) => each.channels).sort()).toEqual([0, 1]);
        expect((await config.store.listRuns(config.tenantId, cast.morning)).filter((run) => run.scheduledAt === "2026-11-06T00:00:00.000Z")).toHaveLength(1);
        expect((await config.store.listRuns(config.tenantId, cast.lead)).filter((run) => run.eventId?.endsWith("/daily/2026-11-06") === true)).toHaveLength(1);
    });
});
