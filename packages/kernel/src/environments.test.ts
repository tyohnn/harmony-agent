import { afterAll, describe, expect, it } from "vitest";

import { blankConfig, blankEnvironmentDraft, memoryStore, type EnvironmentDraft } from "@os-playground/agents";

import { archiveEnvironment, createEnvironment, defaultEnvironmentOf, deleteEnvironment, environmentDeployments, listEnvironments, updateEnvironment } from "./environments";
import { createAgent, hire } from "./instances";
import { flushSession, startInstanceSession, startSession } from "./sessions";
import { tempRoot } from "./testing/root";

/**
 * 환경(13단계 가운데 샌드박스 없이 하는 몫). 장부는 메모리 장부이고, 세션은 녹취 없이 열어 곧 멈춘다. 이 테스트가 재는 것은
 * 세션의 차례가 아니라 세션과 배포가 적는 환경이다.
 */
const temp = tempRoot("kernel-environments-");
const config = { ...temp.config, store: memoryStore() };

afterAll(() =>
{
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
    it("조직의 기본 환경은 처음 부를 때 한 번만 서고, 목록의 맨 앞에 선다", async () =>
    {
        const first = await defaultEnvironmentOf(config);
        const again = await defaultEnvironmentOf(config);

        expect(again.id).toBe(first.id);
        expect(first).toMatchObject({ name: "기본", isDefault: true, config: { networking: { type: "unrestricted" } } });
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

    it("환경을 고르지 않고 고용하면 조직의 기본 환경을 가리키고, 고른 환경으로 고용하면 그 환경을 가리킨다", async () =>
    {
        const environmentId = await made("고른 환경");
        const plain = await config.store.getInstance(config.tenantId, await deploy("기본으로"));
        const chosen = await config.store.getInstance(config.tenantId, await deploy("골라서", environmentId));

        expect(plain?.environmentId).toBe((await defaultEnvironmentOf(config)).id);
        expect(chosen?.environmentId).toBe(environmentId);
        expect((await environmentDeployments({ id: environmentId, isDefault: false }, config)).map((deployment) => deployment.name)).toEqual(["골라서"]);
    });

    it("보관한 환경이나 없는 환경으로는 새 배포를 만들지 못하고, 기본 환경은 보관하지 못한다", async () =>
    {
        const environmentId = await made("곧 보관");

        await archiveEnvironment(environmentId, config);

        const agent = await createAgent(blankConfig("보관"), config);

        expect(await hire(agent.id, { name: "보관한 환경", environmentId }, config)).toBeUndefined();
        expect(await hire(agent.id, { name: "없는 환경", environmentId: "00000000-0000-4000-8000-000000000000" }, config)).toBeUndefined();
        expect(await archiveEnvironment((await defaultEnvironmentOf(config)).id, config)).toBe("default");
        expect(await updateEnvironment(environmentId, draft("되살리기"), config)).toBe("archived");
    });

    it("배포가 연 세션은 그 배포의 환경을, 배포 없는 세션은 조직의 기본 환경을 기록한다", async () =>
    {
        const environmentId = await made("세션의 환경");
        const deployment = await deploy("세션을 여는 배포", environmentId);
        const byDeployment = await startInstanceSession(deployment, { text: "녹취 없는 말" }, config);
        const bare = await startSession({ text: "배포 없는 말" }, config);

        await flushSession(byDeployment?.id ?? "");
        await flushSession(bare.id);

        expect((await config.store.getSession(config.tenantId, byDeployment?.id ?? ""))?.environmentId).toBe(environmentId);
        expect((await config.store.getSession(config.tenantId, bare.id))?.environmentId).toBe((await defaultEnvironmentOf(config)).id);
    });

    it("가리키는 배포나 세션이 있는 환경은 지우지 못하고 보관은 되며, 아무도 가리키지 않는 환경은 지운다", async () =>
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
