import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

import { type SpaceScope } from "@os-playground/agents";

import { ensureTenant, LOCAL_USER, localConfig, type KernelConfig } from "./config";
import { readDriveFile, writeDriveFile } from "./drive";
import { inviteToProject } from "./projects";
import { seatDrive, type SeatDrive } from "./seat-drive";
import { hireInLedger, projectInLedger } from "./testing/fixtures";
import { fakeHiggs } from "./testing/fake-higgs";

/**
 * Higgs 의 형식 엔진으로 합치는 턴 끝(`docs/decisions/2026-11-25-프로젝트-공간을-Higgs-에-둔다.md`). 커널이 재는 것은 Higgs 가 내용을 합쳐 주면 턴 끝이
 * 사본 없이 그 결과를 색인에 맞추는 흐름이다. 그래서 시험용 Higgs 에 줄 단위로 합치는 `merge` 를 주고, CSV 의 칸을 정말 합치는 엔진은
 * `@os-playground/higgs` 의 시험이 잰다. 실물 모델은 호출하지 않는다.
 *
 * 공개 프로젝트 「CSV 캠페인」은 로컬 소유자가 만들었고, 기획봇과 카피봇을 더했다. 둘은 그 채널의 스레드에서 일한다.
 */
const maker = { type: "user_actor", userId: LOCAL_USER.id } as const;
const places = { work: "/seat/work", drive: "/seat/drive", manifest: "/seat/drive-sync.json" };
/** 디스크에서 고친 파일 하나. 실행기가 보내는 모양이다 */
/** 줄 수가 같으면 줄마다 바뀐 쪽을 고른다. 두 쪽이 같은 줄을 다르게 고쳤으면 합치지 못한다 */
const byLine = (_path: string, base: Uint8Array, head: Uint8Array, mine: Uint8Array): Uint8Array | undefined =>
{
    const [b, h, m] = [base, head, mine].map((bytes) => new TextDecoder().decode(bytes).split("\n"));
    if (h.length !== b.length || m.length !== b.length)
    {
        return undefined;
    }
    const lines = b.map((line, index) => (h[index] === line ? m[index] : m[index] === line || m[index] === h[index] ? h[index] : undefined));
    return lines.includes(undefined) ? undefined : new TextEncoder().encode(lines.join("\n"));
};
const changed = (file: string, baseVersion: number, text: string) => ({ file, baseVersion, size: Buffer.byteLength(text), data: Buffer.from(text).toString("base64") });

describe("Higgs 의 형식 엔진으로 합치는 턴 끝", () =>
{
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
        config = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }), higgs: { spaces: fakeHiggs({ merge: byLine }), prefix: `csv-${randomUUID()}-` } };

        await ensureTenant(config);

        ids.project = (await projectInLedger("CSV 캠페인", config)).id;
        ids.planner = await hireInLedger(config, "기획봇");
        ids.copy = await hireInLedger(config, "카피봇");
        scope = { kind: "project", projectId: ids.project };
        await inviteToProject(ids.project, { type: "instance", instanceId: ids.planner }, config);
        await inviteToProject(ids.project, { type: "instance", instanceId: ids.copy }, config);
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
