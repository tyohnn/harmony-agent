import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type SpaceScope } from "@os-playground/agents";

import { ensureTenant, LOCAL_USER, localConfig, type KernelConfig } from "./config";
import { readDriveFile, writeDriveFile } from "./drive";
import { higgsHttp } from "./higgs";
import { inviteToProject } from "./projects";
import { seatDrive, type SeatDrive } from "./seat-drive";
import { hireInLedger, projectInLedger } from "./testing/fixtures";
import { higgsBin, HIGGS_SERVICE_KEY, startHiggsServer, type HiggsServer } from "./testing/higgs-server";

/**
 * Higgs 의 형식 엔진으로 합치는 턴 끝(`docs/decisions/2026-11-25-프로젝트-공간을-Higgs-에-둔다.md`). 시험용 Higgs 는 파일 단위 3-way 만 해서 CSV 의 칸을 합치지 못하므로,
 * 이 시험은 진짜 서버(`HIGGS_BIN`)로만 돈다. 실물 모델은 호출하지 않는다.
 *
 * 공개 프로젝트 「CSV 캠페인」은 로컬 소유자가 만들었고, 기획봇과 카피봇을 더했다. 둘은 그 채널의 스레드에서 일한다.
 */
const bin = higgsBin();
const maker = { type: "user_actor", userId: LOCAL_USER.id } as const;
const places = { work: "/seat/work", drive: "/seat/drive", manifest: "/seat/drive-sync.json" };
/** 디스크에서 고친 파일 하나. 실행기가 보내는 모양이다 */
const changed = (file: string, baseVersion: number, text: string) => ({ file, baseVersion, size: Buffer.byteLength(text), data: Buffer.from(text).toString("base64") });

// ⚠ `HIGGS_BIN` 이 없으면 건너뛴다. 저장소는 Rust 를 짓지 않으므로 CI 에서는 건너뛴 것으로 보인다
describe.skipIf(bin === undefined)("진짜 Higgs 서버로 합치는 턴 끝(HIGGS_BIN 이 없으면 건너뛴다)", () =>
{
    let server: HiggsServer | undefined;
    let config: KernelConfig;
    const ids = { project: "", planner: "", copy: "" };
    let scope: SpaceScope = { kind: "org" };

    /** 그 에이전트가 프로젝트 채널의 스레드에서 연 세션의 드라이브 */
    const threadDrive = async (instanceId: string, name: string): Promise<SeatDrive> =>
    {
        const root = await config.store.addChannelMessage(config.tenantId, { id: randomUUID(), channel: { kind: "project", projectId: ids.project }, author: { type: "user", userId: LOCAL_USER.id }, text: `@${name} 표를 고쳐 줘`, at: "2026-11-25T01:00:00.000Z" });
        const id = randomUUID();

        await config.store.createSession({
            id,
            tenantId: config.tenantId,
            header: { kind: "header", version: 1, prompt: "표를 고쳐 줘", model: "m", recordedAt: "2026-11-25T01:00:00.000Z", sdkVersion: "0" },
            createdAt: "2026-11-25T01:00:00.000Z",
            instanceId,
            threadId: root?.id ?? "",
            openedBy: LOCAL_USER.id,
        });

        const drive = await seatDrive(id, { id: instanceId, name }, places, config);

        if (drive === undefined)
        {
            throw new Error("자리의 드라이브가 서지 않았다");
        }

        return drive;
    };

    beforeAll(async () =>
    {
        server = await startHiggsServer(bin ?? "");
        config = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }), higgs: { spaces: higgsHttp({ url: server.url, serviceKey: HIGGS_SERVICE_KEY }), prefix: `csv-${randomUUID()}-` } };

        await ensureTenant(config);

        ids.project = (await projectInLedger("CSV 캠페인", config)).id;
        ids.planner = await hireInLedger(config, "기획봇");
        ids.copy = await hireInLedger(config, "카피봇");
        scope = { kind: "project", projectId: ids.project };
        await inviteToProject(ids.project, { type: "instance", instanceId: ids.planner }, config);
        await inviteToProject(ids.project, { type: "instance", instanceId: ids.copy }, config);
    });

    afterAll(() =>
    {
        server?.stop();
    });

    it("두 에이전트가 같은 CSV 의 다른 칸을 고치면 사본 없이 함께 남는다", async () =>
    {
        await writeDriveFile(scope, { path: "예산.csv", content: "항목,수량,메모\n텐트,1,\n랜턴,2,\n", baseVersion: 0 }, maker, config);

        const planner = await (await threadDrive(ids.planner, "기획봇")).save([changed("project/예산.csv", 1, "항목,수량,메모\n텐트,10,\n랜턴,2,\n")]);
        const copy = await (await threadDrive(ids.copy, "카피봇")).save([changed("project/예산.csv", 1, "항목,수량,메모\n텐트,1,\n랜턴,2,충전식\n")]);

        expect(planner.answer.results).toEqual([{ file: "project/예산.csv", outcome: "written", version: 2 }]);
        expect(copy.answer.results).toEqual([{ file: "project/예산.csv", outcome: "written", version: 3 }]);
        expect(copy.event?.copied).toEqual([]);
        expect((await readDriveFile(scope, "예산.csv", maker, config))?.content).toBe("항목,수량,메모\n텐트,10,\n랜턴,2,충전식\n");

        const space = await config.store.getSpace(config.tenantId, scope);
        const files = await config.store.listDriveFiles(config.tenantId, space?.id ?? "");

        expect(files.map((entry) => entry.path)).toEqual(["예산.csv"]);
    });
});
