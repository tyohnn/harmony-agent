import { afterAll, describe, expect, it } from "vitest";

import { blankConfig, blankEnvironmentDraft, memoryStore, type EnvironmentDraft } from "@os-playground/agents";

import { sessionSummary } from "./catalog";
import { startComputer } from "./computers";
import { createEnvironment, deleteEnvironment, setDeploymentEnvironment, updateEnvironment } from "./environments";
import { createAgent, hire } from "./instances";
import { specHash } from "./session-spec";
import { flushSession, startInstanceSession, startSession } from "./sessions";
import { tempRoot } from "./testing/root";

/**
 * 세션이 어느 설정으로 실행됐는지(13단계의 남은 몫). 고용한 에이전트의 세션은 열 때 그 컴퓨터가 뜬 설정의 지문과 뜬 때를 세션의 머리에 남기고, 세션의
 * 요약(사이드 패널의 환경 줄)이 그것과 그 고용한 에이전트의 컴퓨터가 지금도 그 설정인지를 준다. 세션은 녹화 없이 열어 곧 멈춘다.
 */
const temp = tempRoot("kernel-session-spec-");
const config = { ...temp.config, store: memoryStore() };

afterAll(() =>
{
    temp.cleanup();
});

const draft = (name: string, vcpus = 2): EnvironmentDraft => ({ ...blankEnvironmentDraft(), name, computer: { ...blankEnvironmentDraft().computer, resources: { vcpus } } });

const made = async (name: string): Promise<string> =>
{
    const written = await createEnvironment(draft(name), config);

    if (written.kind !== "saved")
    {
        throw new Error("환경을 만들지 못했다");
    }

    return written.environment.id;
};

const deploy = async (name: string, environmentId: string): Promise<string> =>
{
    const agent = await createAgent(blankConfig(name), config);

    return (await hire(agent.id, { name, environmentId }, config))?.id ?? "";
};

const open = async (deployment: string): Promise<string> =>
{
    const started = await startInstanceSession(deployment, { text: "녹화 없는 말" }, config);

    await flushSession(started?.id ?? "");

    return started?.id ?? "";
};

describe("세션이 실행된 설정", () =>
{
    it("고용한 에이전트의 세션은 열 때 그 컴퓨터가 뜬 설정의 지문(설정 글의 SHA-256 앞 12자리)과 뜬 때를 머리에 남기고, 고용한 에이전트 없는 세션은 남기지 않는다", async () =>
    {
        const deployment = await deploy("지문", await made("지문의 환경"));
        const computer = await config.store.getComputer(config.tenantId, deployment);
        const byDeployment = await config.store.getSession(config.tenantId, await open(deployment));
        const bare = await startSession({ text: "배포 없는 말" }, config);

        await flushSession(bare.id);

        expect(byDeployment?.header.computer).toEqual({ environmentId: computer?.environmentId, spec: computer === undefined ? undefined : specHash(computer.spec), bootedAt: computer?.bootedAt });
        expect(byDeployment?.header.computer?.spec).toMatch(/^[0-9a-f]{12}$/);
        expect((await config.store.getSession(config.tenantId, bare.id))?.header.computer).toBeUndefined();
    });

    it("고용한 에이전트가 다른 환경을 가리켜도 다시 띄우기 전에 연 세션은 기록의 환경과 머리에 컴퓨터가 뜬 옛 환경과 그 지문을 적고, 다시 띄운 뒤에 연 세션은 새 환경과 새 지문을 적는다", async () =>
    {
        const first = await made("처음 환경");
        const next = await made("옮겨 갈 환경");
        const deployment = await deploy("옮기는 배포", first);

        await updateEnvironment(next, draft("옮겨 갈 환경", 4), config);
        await setDeploymentEnvironment(deployment, next, config);

        const before = await config.store.getSession(config.tenantId, await open(deployment));

        await startComputer(deployment, config, { fresh: true, now: new Date("2026-11-05T11:00:00.000Z") });

        const after = await config.store.getSession(config.tenantId, await open(deployment));

        expect(before?.environmentId).toBe(first);
        expect(before?.header.computer?.environmentId).toBe(first);
        expect((await sessionSummary(before?.id ?? "", config))?.environment).toMatchObject({ id: first, name: "처음 환경", computer: { current: false } });
        expect(after?.environmentId).toBe(next);
        expect(after?.header.computer).toMatchObject({ environmentId: next, bootedAt: "2026-11-05T11:00:00.000Z" });
        expect(after?.header.computer?.spec).not.toBe(before?.header.computer?.spec);
    });

    it("컴퓨터가 뜬 환경이 삭제됐으면 세션 기록의 환경은 고용한 에이전트가 가리키는 환경이고 사이드 패널은 그 환경을 보인다", async () =>
    {
        const gone = await made("삭제할 환경");
        const kept = await made("남는 환경");
        const deployment = await deploy("뜬 환경을 잃는 배포", gone);

        await setDeploymentEnvironment(deployment, kept, config);

        expect(await deleteEnvironment(gone, config)).toBe("deleted");

        const sessionId = await open(deployment);

        expect((await config.store.getSession(config.tenantId, sessionId))?.header.computer?.environmentId).toBe(gone);
        expect((await config.store.getSession(config.tenantId, sessionId))?.environmentId).toBe(kept);
        expect((await sessionSummary(sessionId, config))?.environment).toMatchObject({ id: kept, name: "남는 환경" });
    });

    it("세션의 요약은 환경의 이름과, 고용한 에이전트의 세션이면 연 때의 지문 · 뜬 때와 그 고용한 에이전트의 컴퓨터가 지금도 그 설정인지 준다(새 설정으로 다시 띄우면 지난 세션은 지난 설정이다)", async () =>
    {
        const environmentId = await made("요약의 환경");
        const deployment = await deploy("요약", environmentId);
        const sessionId = await open(deployment);
        const opened = (await config.store.getSession(config.tenantId, sessionId))?.header.computer;

        expect((await sessionSummary(sessionId, config))?.environment).toEqual({ id: environmentId, name: "요약의 환경", computer: { spec: opened?.spec, bootedAt: opened?.bootedAt, current: true } });

        await updateEnvironment(environmentId, draft("요약의 환경", 8), config);
        await startComputer(deployment, config, { fresh: true });

        expect((await sessionSummary(sessionId, config))?.environment).toMatchObject({ name: "요약의 환경", computer: { spec: opened?.spec, current: false } });
        expect((await sessionSummary((await startSession({ text: "배포 없는 말" }, config)).id, config))?.environment).toEqual({ id: expect.any(String), name: "기본" });
    });
});
