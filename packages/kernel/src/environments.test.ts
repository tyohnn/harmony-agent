import { afterAll, describe, expect, it } from "vitest";

import { blankConfig, blankEnvironmentDraft, memoryStore, type Computer, type EnvironmentDraft } from "@os-playground/agents";

import { computerView, installComputerHost, localComputers, startComputer, type ComputerHost } from "./computers";
import { archiveEnvironment, createEnvironment, defaultEnvironmentOf, deleteEnvironment, environmentDeployments, listEnvironments, setDeploymentEnvironment, updateEnvironment } from "./environments";
import { createAgent, hire } from "./instances";
import { flushSession, startInstanceSession, startSession } from "./sessions";
import { tempRoot } from "./testing/root";
import { setDeploymentStatus } from "./wake";

/**
 * 환경과 고용한 에이전트의 컴퓨터(13단계 가운데 샌드박스 없이 하는 몫). DB 는 메모리 DB 이고, 세션은 녹화 없이 열어 곧 멈춘다. 이 테스트가 재는 것은
 * 세션의 턴이 아니라 세션과 고용한 에이전트가 적는 환경이다.
 */
const temp = tempRoot("kernel-environments-");
const config = { ...temp.config, store: memoryStore() };

afterAll(() =>
{
    installComputerHost(localComputers);
    temp.cleanup();
});

const draft = (name: string, patch: Partial<EnvironmentDraft> = {}): EnvironmentDraft => ({
    ...blankEnvironmentDraft(),
    name,
    config: { type: "cloud", networking: { type: "limited", allowed_hosts: ["api.example.com"] } },
    ...patch,
});

const made = async (name: string): Promise<string> =>
{
    const written = await createEnvironment(draft(name), config);

    if (written.kind !== "saved")
    {
        throw new Error("환경을 만들지 못했다");
    }

    return written.environment.id;
};

const deploy = async (name: string, environmentId?: string): Promise<string> =>
{
    const agent = await createAgent(blankConfig(name), config);
    const deployment = await hire(agent.id, { name, ...(environmentId === undefined ? {} : { environmentId }) }, config);

    return deployment?.id ?? "";
};

describe("환경", () =>
{
    it("호출한 사람의 기본 환경은 처음 호출할 때 한 번만 그 사람의 것으로 서고, 목록의 맨 앞에 선다", async () =>
    {
        const first = await defaultEnvironmentOf(config);
        const again = await defaultEnvironmentOf(config);

        expect(again.id).toBe(first.id);
        expect(first).toMatchObject({ name: "기본", isDefault: true, createdBy: config.principal.kind === "person" ? config.principal.userId : "", config: { networking: { type: "unrestricted" } } });
        expect((await listEnvironments(config))[0]?.id).toBe(first.id);
    });

    it("검사에 걸리는 환경은 만들지도 고치지도 않고 고칠 곳을 돌려주며, 이름과 설명의 앞뒤 빈칸은 걷는다", async () =>
    {
        const invalid = await createEnvironment({ ...draft("패키지"), config: { type: "cloud", packages: { pip: ["pandas"] }, networking: { type: "limited" } } }, config);
        const saved = await createEnvironment({ ...draft("  분석  "), description: "  " }, config);
        const id = saved.kind === "saved" ? saved.environment.id : "";

        expect(invalid).toEqual({ kind: "invalid", issues: [{ kind: "packages_need_package_managers", at: "config.networking.allow_package_managers" }] });
        expect(saved).toMatchObject({ kind: "saved", environment: { name: "분석" } });
        expect(saved.kind === "saved" && "description" in saved.environment).toBe(false);
        expect(await updateEnvironment(id, { ...draft("분석"), config: { type: "cloud", networking: { type: "limited", allowed_hosts: ["https://x.com"] } } }, config))
            .toEqual({ kind: "invalid", issues: [{ kind: "invalid_host", at: "config.networking.allowed_hosts.0" }] });
    });

    it("환경을 선택하지 않고 고용하면 만든 사람의 기본 환경을 가리키고, 선택한 환경으로 고용하면 그 환경을 가리킨다", async () =>
    {
        const environmentId = await made("선택한 환경");
        const plain = await config.store.getAgentInstance(config.tenantId, await deploy("기본으로"));
        const chosen = await config.store.getAgentInstance(config.tenantId, await deploy("선택해서", environmentId));

        expect(plain?.environmentId).toBe((await defaultEnvironmentOf(config)).id);
        expect(chosen?.environmentId).toBe(environmentId);
        expect((await environmentDeployments({ id: environmentId }, config)).map((deployment) => deployment.name)).toEqual(["선택해서"]);
    });

    it("보관한 환경이나 없는 환경으로는 새 에이전트를 고용하지 못하고, 기본 환경은 보관하지 못한다", async () =>
    {
        const environmentId = await made("곧 보관");

        await archiveEnvironment(environmentId, config);

        const agent = await createAgent(blankConfig("보관"), config);

        expect(await hire(agent.id, { name: "보관한 환경", environmentId }, config)).toBeUndefined();
        expect(await hire(agent.id, { name: "없는 환경", environmentId: "00000000-0000-4000-8000-000000000000" }, config)).toBeUndefined();
        expect(await archiveEnvironment((await defaultEnvironmentOf(config)).id, config)).toBe("default");
        expect(await updateEnvironment(environmentId, draft("되살리기"), config)).toBe("archived");
    });

    it("고용한 에이전트가 연 세션은 그 고용한 에이전트의 컴퓨터가 뜬 환경을, 고용한 에이전트 없는 세션은 연 사람의 기본 환경을 기록한다. 고용한 에이전트의 환경을 바꿔도 다시 띄우기 전에는 옛 환경을, 다시 띄운 뒤에는 새 환경을 기록한다", async () =>
    {
        const environmentId = await made("세션의 환경");
        const deployment = await deploy("세션을 여는 배포", environmentId);
        const byDeployment = await startInstanceSession(deployment, { text: "녹화 없는 말" }, config);
        const bare = await startSession({ text: "배포 없는 말" }, config);

        await flushSession(byDeployment?.id ?? "");
        await flushSession(bare.id);

        expect((await config.store.getSession(config.tenantId, byDeployment?.id ?? ""))?.environmentId).toBe(environmentId);
        expect((await config.store.getSession(config.tenantId, bare.id))?.environmentId).toBe((await defaultEnvironmentOf(config)).id);

        const next = await made("옮겨 갈 세션의 환경");

        await setDeploymentEnvironment(deployment, next, config);

        const stale = await startInstanceSession(deployment, { text: "녹화 없는 말" }, config);

        await flushSession(stale?.id ?? "");
        await startComputer(deployment, config, { fresh: true });

        const fresh = await startInstanceSession(deployment, { text: "녹화 없는 말" }, config);

        await flushSession(fresh?.id ?? "");

        expect((await config.store.getSession(config.tenantId, stale?.id ?? ""))?.environmentId).toBe(environmentId);
        expect((await config.store.getSession(config.tenantId, fresh?.id ?? ""))?.environmentId).toBe(next);
    });

    it("가리키는 고용한 에이전트나 세션이 있는 환경은 삭제하지 못하고 보관은 되며, 아무도 가리키지 않는 환경은 삭제한다", async () =>
    {
        const used = await made("쓰는 환경");
        const unused = await made("안 쓰는 환경");

        await deploy("쓰는 배포", used);

        expect(await deleteEnvironment(used, config)).toBe("in_use");
        expect(await archiveEnvironment(used, config)).toMatchObject({ id: used });
        expect(await deleteEnvironment(unused, config)).toBe("deleted");
        expect(await deleteEnvironment((await defaultEnvironmentOf(config)).id, config)).toBe("default");
    });
});

describe("고용한 에이전트의 컴퓨터", () =>
{
    it("고용하면 고용한 에이전트의 컴퓨터가 그 환경의 설정으로 서고, 로컬 어댑터는 홈 폴더를 그대로 자리로 쓴다", async () =>
    {
        const environmentId = await made("컴퓨터의 환경");
        const deployment = await deploy("컴퓨터", environmentId);
        const view = await computerView(deployment, config);
        const home = (await config.store.getAgentInstance(config.tenantId, deployment))?.home;

        expect(view).toMatchObject({ kind: "full" });
        expect(view?.kind === "full" ? view.computer : undefined).toMatchObject({ environmentId, host: "local", location: home, status: "running", spec: { config: { networking: { allowed_hosts: ["api.example.com"] } } } });
        expect(view?.drift).toBe("current");
    });

    it("환경을 고치면 고용한 에이전트의 컴퓨터는 옛 설정이 되어 바뀐 자리를 알리고, 새 설정으로 다시 띄우면 지금 설정이 된다", async () =>
    {
        const environmentId = await made("고칠 환경");
        const deployment = await deploy("옛 설정", environmentId);
        const before = await config.store.getComputer(config.tenantId, deployment);

        await updateEnvironment(environmentId, { ...draft("고칠 환경"), config: { type: "cloud", networking: { type: "limited", allowed_hosts: ["api.example.com"], allow_package_managers: true } } }, config, new Date("2026-11-05T10:00:00.000Z"));

        expect(await computerView(deployment, config)).toMatchObject({ drift: "changed", changed: ["networking"], computer: { bootedAt: before?.bootedAt } });

        const restarted = await startComputer(deployment, config, { fresh: true, now: new Date("2026-11-05T11:00:00.000Z") });

        expect(restarted?.bootedAt).toBe("2026-11-05T11:00:00.000Z");
        expect(await computerView(deployment, config)).toMatchObject({ drift: "current", changed: [] });
    });

    it("고용한 에이전트가 가리키는 환경을 바꾸면 컴퓨터는 다시 뜨기 전까지 옛 환경이고, 보관한 환경으로는 바꾸지 않는다", async () =>
    {
        const first = await made("처음 환경");
        const next = await made("다음 환경");
        const archived = await made("보관한 환경");
        const deployment = await deploy("옮기는 배포", first);

        await archiveEnvironment(archived, config);

        expect(await setDeploymentEnvironment(deployment, next, config)).toMatchObject({ environmentId: next });
        expect(await setDeploymentEnvironment(deployment, archived, config)).toBe("environment_archived");
        expect(await setDeploymentEnvironment(deployment, "00000000-0000-4000-8000-000000000000", config)).toBe("environment_missing");
        expect(await computerView(deployment, config)).toMatchObject({ drift: "moved", environment: { id: next }, computer: { environmentId: first } });
    });

    it("고용한 에이전트를 보관하면 그 컴퓨터를 멈추고, 멈춘 컴퓨터를 다시 세우면 뜬 설정 그대로 이어 쓴다", async () =>
    {
        const calls: Array<string> = [];
        const host: ComputerHost = {
            kind: "local",
            start: async (request) =>
            {
                calls.push(`start:${request.existing === undefined ? "new" : request.existing.status}`);

                return { location: request.deployment.home };
            },
            stop: async (computer: Computer) =>
            {
                calls.push(`stop:${computer.status}`);
            },
        };

        installComputerHost(host);

        const environmentId = await made("이어 쓰는 환경");
        const deployment = await deploy("이어 쓰는 배포", environmentId);

        await setDeploymentStatus(deployment, "archive", config);

        const stopped = await config.store.getComputer(config.tenantId, deployment);

        await updateEnvironment(environmentId, { ...draft("이어 쓰는 환경"), computer: { ...blankEnvironmentDraft().computer, resources: { vcpus: 4 } } }, config);

        const resumed = await startComputer(deployment, config);

        expect(calls).toEqual(["start:new", "stop:running", "start:stopped"]);
        expect(stopped?.status).toBe("stopped");
        expect(resumed).toMatchObject({ status: "running", bootedAt: stopped?.bootedAt, spec: { computer: { resources: { vcpus: 2 } } } });
        installComputerHost(localComputers);
    });

    it("호스팅은 만들 때 정하고 고칠 때 바꾸지 못하며, 적지 않고 고치면 그대로 둔다. 메타데이터는 통째로 바뀌고 겹친 키는 거절한다", async () =>
    {
        const written = await createEnvironment(draft("직접 호스팅", { hosting: "self_hosted", metadata: { team: "ops" } }), config);

        if (written.kind !== "saved")
        {
            throw new Error("환경을 만들지 못했다");
        }

        const { id } = written.environment;

        expect(written.environment).toMatchObject({ hosting: "self_hosted", metadata: { team: "ops" } });
        expect(await updateEnvironment(id, draft("직접 호스팅", { hosting: "cloud" }), config)).toEqual({ kind: "invalid", issues: [{ kind: "hosting_locked", at: "hosting" }] });
        expect(await updateEnvironment(id, draft("직접 호스팅", { metadata: { team: "a", Team: "b" } }), config)).toEqual({ kind: "invalid", issues: [{ kind: "duplicate_metadata_key", at: "metadata.1" }] });
        expect(await updateEnvironment(id, draft("이름만 바꿈", { metadata: { owner: "me" } }), config)).toMatchObject({ kind: "saved", environment: { name: "이름만 바꿈", hosting: "self_hosted", metadata: { owner: "me" } } });
        expect(await updateEnvironment(id, draft("비움"), config)).toMatchObject({ kind: "saved", environment: { hosting: "self_hosted", metadata: {} } });
    });
});
