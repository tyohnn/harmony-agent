import { expect, it } from "vitest";

import type { NewComputer } from "./computer";
import { blankConfig } from "./definition";
import { blankEnvironmentDraft, defaultEnvironmentDraft, type EnvironmentDraft } from "./environment";
import type { NewEnvironment, Store } from "./store";

/**
 * DB 계약 가운데 환경과 고용한 에이전트의 컴퓨터(13단계). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ 누가 환경을 보고 고치는지(주인만), 고용한 에이전트 없는 세션이 어느 환경을 적는지는 커널이 정한다. DB 는 참조가 맞는지(그 테넌트의 환경인지, 보관하지
 *    않았는지)와 기본 환경이 (조직, 사람)마다 하나인지, 목록 · 기본 환경을 그 사람으로 좁히는 것만 지킨다(2026-11-19).
 */
const id = (): string => crypto.randomUUID();

/** 환경의 주인 둘(2026-11-19). 환경은 만든 사람의 것이다 */
const ME = "00000000-0000-4000-8000-000000000101";
const OTHER = "00000000-0000-4000-8000-000000000102";

const defaultFor = (createdBy: string, now: string, name?: string): NewEnvironment => ({ ...defaultEnvironmentDraft(), ...(name === undefined ? {} : { name }), id: id(), now, createdBy });

const draft = (name: string, patch: Partial<EnvironmentDraft> = {}): NewEnvironment => ({
    ...blankEnvironmentDraft(),
    name,
    config: { type: "cloud", packages: { pip: ["pandas"] }, networking: { type: "limited", allowed_hosts: ["api.example.com"], allow_package_managers: true } },
    ...patch,
    id: id(),
    now: "2026-11-05T01:00:00.000Z",
    createdBy: ME,
});

const header = { kind: "header", version: 1, prompt: "p", model: "m", recordedAt: "2026-11-05T00:00:00.000Z", sdkVersion: "0" } as const;

const hireWith = async (store: Store, tenantId: string, environmentId?: string): Promise<string | undefined> =>
{
    const agent = await store.createAgent(tenantId, { id: id(), config: blankConfig("비서"), now: "2026-11-05T00:00:00.000Z" });
    const memory = await store.createMemoryStore(tenantId, { id: id(), name: "비서", createdAt: "2026-11-05T00:00:00.000Z" });
    const hired = await store.hire(tenantId, {
        id: id(), agentId: agent.id, name: "비서", home: "/homes/env", memoryStoreId: memory.id, hiredAt: "2026-11-05T00:00:00.000Z",
        ...(environmentId === undefined ? {} : { environmentId }),
    });

    return hired?.id;
};

export const environmentContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    it("환경을 만들면 이름 · 설명 · config · computer 를 받은 그대로 돌려주고, 그 테넌트에서만 읽히며, 목록은 만든 차례다", async () =>
    {
        const store = await ready();
        const first = await store.createEnvironment(A, { ...draft("분석", { description: "판다스" }), now: "2026-11-05T01:00:00.000Z" });
        const second = await store.createEnvironment(A, { ...draft("웹"), now: "2026-11-05T02:00:00.000Z" });

        expect(first).toEqual({
            id: first.id,
            tenantId: A,
            name: "분석",
            description: "판다스",
            config: draft("분석").config,
            computer: blankEnvironmentDraft().computer,
            hosting: "cloud",
            metadata: {},
            secrets: { env_vars: [], network: [] },
            createdBy: ME,
            isDefault: false,
            createdAt: "2026-11-05T01:00:00.000Z",
            updatedAt: "2026-11-05T01:00:00.000Z",
        });
        expect(await store.getEnvironment(A, first.id)).toEqual(first);
        expect(await store.getEnvironment(B, first.id)).toBeUndefined();
        expect((await store.listEnvironments(A, ME)).map((row) => row.id)).toEqual([first.id, second.id]);
        expect(await store.listEnvironments(B, ME)).toEqual([]);
    });

    it("기본 환경은 (조직, 사람)마다 하나다: 처음 세우면 만들고, 다시 세우면 받은 칸은 버리고 있던 것을 돌려주며, 같은 조직의 다른 사람 · 다른 조직의 기본 환경과 따로다", async () =>
    {
        const store = await ready();

        expect(await store.defaultEnvironment(A, ME)).toBeUndefined();

        const made = await store.ensureDefaultEnvironment(A, defaultFor(ME, "2026-11-05T01:00:00.000Z"));
        const again = await store.ensureDefaultEnvironment(A, defaultFor(ME, "2026-11-05T02:00:00.000Z", "다른 이름"));
        const colleague = await store.ensureDefaultEnvironment(A, defaultFor(OTHER, "2026-11-05T03:00:00.000Z"));
        const elsewhere = await store.ensureDefaultEnvironment(B, defaultFor(ME, "2026-11-05T04:00:00.000Z"));

        expect(made).toMatchObject({ name: "기본", isDefault: true, createdBy: ME, config: { networking: { type: "unrestricted" } } });
        expect(again).toEqual(made);
        expect(await store.defaultEnvironment(A, ME)).toEqual(made);
        expect(colleague).toMatchObject({ isDefault: true, createdBy: OTHER });
        expect(new Set([made.id, colleague.id, elsewhere.id]).size).toBe(3);
        expect((await store.listEnvironments(A, ME)).filter((row) => row.isDefault)).toHaveLength(1);
    });

    it("두 조직: EnvironmentStore.listEnvironments · EnvironmentStore.defaultEnvironment 는 남의 조직의 환경을 싣지 않고, 같은 조직에서도 그 사람이 만든 환경만 돌려준다(두 사람)", async () =>
    {
        const store = await ready();
        const mine = await store.createEnvironment(A, draft("내 것"));
        const theirs = await store.createEnvironment(A, { ...draft("남의 것"), createdBy: OTHER });
        const myDefault = await store.ensureDefaultEnvironment(A, defaultFor(ME, "2026-11-05T02:00:00.000Z"));
        const neighbor = await store.createEnvironment(B, draft("이웃 조직의 것"));

        await store.ensureDefaultEnvironment(B, defaultFor(ME, "2026-11-05T03:00:00.000Z"));

        expect((await store.listEnvironments(A, ME)).map((row) => row.id)).toEqual([mine.id, myDefault.id]);
        expect((await store.listEnvironments(A, OTHER)).map((row) => row.id)).toEqual([theirs.id]);
        expect((await store.listEnvironments(B, ME)).map((row) => row.id)).not.toContain(mine.id);
        expect((await store.listEnvironments(B, ME)).map((row) => row.id)).toContain(neighbor.id);
        expect(await store.defaultEnvironment(A, OTHER)).toBeUndefined();
        expect((await store.defaultEnvironment(B, ME))?.id).not.toBe(myDefault.id);
        expect(await store.getEnvironment(B, mine.id)).toBeUndefined();
    });

    it("환경을 고치면 받은 칸만 바뀌고 고친 때가 바뀌며, 설명을 null 로 주면 삭제한다. 다른 테넌트의 환경은 고치지 못한다", async () =>
    {
        const store = await ready();
        const made = await store.createEnvironment(A, draft("분석", { description: "판다스" }));
        const networking = { type: "limited" as const, allowed_hosts: ["api.example.com", "*.example.org"], allow_package_managers: true };
        const changed = await store.updateEnvironment(A, made.id, { config: { ...made.config, networking } }, "2026-11-05T03:00:00.000Z");

        expect(changed).toEqual({ ...made, config: { ...made.config, networking }, updatedAt: "2026-11-05T03:00:00.000Z" });

        const { description: _removed, ...bare } = made;

        expect(await store.updateEnvironment(A, made.id, { name: "분석 2", description: null, computer: { ...made.computer, resources: { vcpus: 4 } } }, "2026-11-05T04:00:00.000Z"))
            .toEqual({ ...bare, name: "분석 2", config: { ...made.config, networking }, computer: { ...made.computer, resources: { vcpus: 4 } }, updatedAt: "2026-11-05T04:00:00.000Z" });
        expect(await store.updateEnvironment(B, made.id, { name: "남의 것" }, "2026-11-05T05:00:00.000Z")).toBeUndefined();
        expect((await store.getEnvironment(A, made.id))?.name).toBe("분석 2");
    });

    it("호스팅과 메타데이터를 받은 그대로 적고(비우면 클라우드 · 빈 쌍), 고칠 때 메타데이터는 통째로 바뀌며 호스팅은 그대로고, 다른 조직에는 보이지 않는다", async () =>
    {
        const store = await ready();
        const made = await store.createEnvironment(A, draft("직접", { hosting: "self_hosted", metadata: { team: "ops", "cost-center": "42" } }));

        expect(made).toMatchObject({ hosting: "self_hosted", metadata: { team: "ops", "cost-center": "42" } });
        expect(await store.getEnvironment(A, made.id)).toEqual(made);
        expect(await store.getEnvironment(B, made.id)).toBeUndefined();
        expect(await store.updateEnvironment(A, made.id, { metadata: { team: "data" } }, "2026-11-05T03:00:00.000Z")).toMatchObject({ hosting: "self_hosted", metadata: { team: "data" } });
        expect(await store.updateEnvironment(A, made.id, { name: "직접 2" }, "2026-11-05T04:00:00.000Z")).toMatchObject({ metadata: { team: "data" } });
        expect(await store.updateEnvironment(A, made.id, { metadata: {} }, "2026-11-05T05:00:00.000Z")).toMatchObject({ metadata: {} });
        expect(await store.updateEnvironment(B, made.id, { metadata: { 훔침: "x" } }, "2026-11-05T06:00:00.000Z")).toBeUndefined();
    });

    it("환경의 저장소를 적고 다시 읽으면 그대로다", async () =>
    {
        const store = await ready();
        const repository = { type: "github" as const, owner: "tyohnn", name: "os-playground", branch: "main" };
        const created = await store.createEnvironment(A, draft("저장소", { computer: { ...blankEnvironmentDraft().computer, repository } }));

        expect(created.computer.repository).toEqual(repository);
        expect((await store.getEnvironment(A, created.id))?.computer.repository).toEqual(repository);
        expect(await store.getEnvironment(B, created.id)).toBeUndefined();
    });

    it("환경을 고칠 때 저장소를 비우면 삭제한다", async () =>
    {
        const store = await ready();
        const repository = { type: "github" as const, owner: "tyohnn", name: "os-playground" };
        const created = await store.createEnvironment(A, draft("저장소 비우기", { computer: { ...blankEnvironmentDraft().computer, repository } }));
        const cleared = await store.updateEnvironment(A, created.id, { computer: blankEnvironmentDraft().computer }, "2026-11-05T03:00:00.000Z");

        expect(cleared === undefined || cleared === "archived" ? cleared : cleared.computer.repository).toBeUndefined();
        expect((await store.getEnvironment(A, created.id))?.computer).toEqual(blankEnvironmentDraft().computer);
    });

    it("보관한 환경은 고치지 못하고(archived), 다시 보관해도 처음 보관한 때를 두며, 기본 환경은 보관하지 못한다", async () =>
    {
        const store = await ready();
        const made = await store.createEnvironment(A, draft("옛 환경"));
        const fallback = await store.ensureDefaultEnvironment(A, defaultFor(ME, "2026-11-05T01:00:00.000Z"));
        const archived = await store.archiveEnvironment(A, made.id, "2026-11-05T02:00:00.000Z");

        expect(archived).toMatchObject({ id: made.id, archivedAt: "2026-11-05T02:00:00.000Z" });
        expect(await store.archiveEnvironment(A, made.id, "2026-11-05T03:00:00.000Z")).toMatchObject({ archivedAt: "2026-11-05T02:00:00.000Z" });
        expect(await store.updateEnvironment(A, made.id, { name: "되살리기" }, "2026-11-05T04:00:00.000Z")).toBe("archived");
        expect(await store.archiveEnvironment(A, fallback.id, "2026-11-05T05:00:00.000Z")).toBe("default");
        expect(await store.archiveEnvironment(B, made.id, "2026-11-05T05:00:00.000Z")).toBeUndefined();
        expect((await store.getEnvironment(A, fallback.id))?.archivedAt).toBeUndefined();
    });

    it("보관한 환경이나 다른 테넌트의 환경으로는 고용하지 못하고, 보관하기 전에 그 환경을 가리킨 고용한 에이전트는 그대로 읽힌다", async () =>
    {
        const store = await ready();
        const made = await store.createEnvironment(A, draft("곧 보관"));
        const elsewhere = await store.createEnvironment(B, draft("남의 환경"));
        const before = await hireWith(store, A, made.id);

        await store.archiveEnvironment(A, made.id, "2026-11-05T02:00:00.000Z");

        expect(await hireWith(store, A, made.id)).toBeUndefined();
        expect(await hireWith(store, A, elsewhere.id)).toBeUndefined();
        expect((await store.getAgentInstance(A, before ?? ""))?.environmentId).toBe(made.id);
        expect((await store.getAgentInstance(A, (await hireWith(store, A)) ?? ""))?.environmentId).toBeUndefined();
    });

    it("고용한 에이전트가 가리키는 환경을 바꾼다. 보관한 환경이나 다른 테넌트의 환경으로는 바꾸지 않고, 보관한 에이전트는 archived 다", async () =>
    {
        const store = await ready();
        const first = await store.createEnvironment(A, draft("처음"));
        const next = await store.createEnvironment(A, draft("다음"));
        const archived = await store.createEnvironment(A, draft("보관"));
        const elsewhere = await store.createEnvironment(B, draft("남의 환경"));
        const deployment = (await hireWith(store, A, first.id)) ?? "";

        await store.archiveEnvironment(A, archived.id, "2026-11-05T02:00:00.000Z");

        expect(await store.updateAgentInstance(A, deployment, { environmentId: next.id }, "2026-11-05T03:00:00.000Z")).toMatchObject({ environmentId: next.id });
        expect(await store.updateAgentInstance(A, deployment, { environmentId: archived.id }, "2026-11-05T04:00:00.000Z")).toBeUndefined();
        expect(await store.updateAgentInstance(A, deployment, { environmentId: elsewhere.id }, "2026-11-05T04:00:00.000Z")).toBeUndefined();
        expect((await store.getAgentInstance(A, deployment))?.environmentId).toBe(next.id);

        await store.updateAgentInstance(A, deployment, { status: "archived" }, "2026-11-05T05:00:00.000Z");

        expect(await store.updateAgentInstance(A, deployment, { environmentId: first.id }, "2026-11-05T06:00:00.000Z")).toBe("archived");
    });

    it("세션은 그 테넌트의 환경을 기록해 그대로 돌려준다", async () =>
    {
        const store = await ready();
        const made = await store.createEnvironment(A, draft("세션의 환경"));
        const opened = await store.createSession({ id: id(), tenantId: A, header, createdAt: "2026-11-05T01:00:00.000Z", environmentId: made.id });

        expect(opened.environmentId).toBe(made.id);
        expect((await store.getSession(A, opened.id))?.environmentId).toBe(made.id);
    });

    it("가리키는 고용한 에이전트나 세션이 있는 환경은 삭제하지 못하고(in_use), 기본 환경도 삭제하지 못하며(default), 아무도 가리키지 않으면 삭제한다", async () =>
    {
        const store = await ready();
        const byDeployment = await store.createEnvironment(A, draft("배포가 씀"));
        const bySession = await store.createEnvironment(A, draft("세션이 씀"));
        const unused = await store.createEnvironment(A, draft("아무도 안 씀"));
        const fallback = await store.ensureDefaultEnvironment(A, defaultFor(ME, "2026-11-05T01:00:00.000Z"));

        await hireWith(store, A, byDeployment.id);
        await store.createSession({ id: id(), tenantId: A, header, createdAt: "2026-11-05T01:00:00.000Z", environmentId: bySession.id });

        expect(await store.deleteEnvironment(A, byDeployment.id)).toBe("in_use");
        expect(await store.deleteEnvironment(A, bySession.id)).toBe("in_use");
        expect(await store.deleteEnvironment(A, fallback.id)).toBe("default");
        expect(await store.deleteEnvironment(B, unused.id)).toBeUndefined();
        expect(await store.deleteEnvironment(A, unused.id)).toBe("deleted");
        expect(await store.getEnvironment(A, unused.id)).toBeUndefined();
        expect(await store.deleteEnvironment(A, unused.id)).toBeUndefined();
    });

    it("고용한 에이전트의 컴퓨터는 고용한 에이전트마다 한 줄이다: 어느 환경의 어느 설정으로 언제 떴는지 적고, 다시 적으면 바꾸며, 다른 테넌트의 고용한 에이전트에는 적지 않는다", async () =>
    {
        const store = await ready();
        const made = await store.createEnvironment(A, draft("컴퓨터의 환경"));
        const deployment = (await hireWith(store, A, made.id)) ?? "";
        const computer: NewComputer = {
            deploymentId: deployment,
            environmentId: made.id,
            host: "local",
            location: "/homes/env",
            status: "running",
            spec: { config: made.config, computer: made.computer },
            bootedAt: "2026-11-05T01:00:00.000Z",
            updatedAt: "2026-11-05T01:00:00.000Z",
        };

        expect(await store.getComputer(A, deployment)).toBeUndefined();
        expect(await store.saveComputer(A, computer)).toEqual({ ...computer, tenantId: A });
        expect(await store.saveComputer(A, { ...computer, status: "stopped", updatedAt: "2026-11-05T02:00:00.000Z" })).toEqual({ ...computer, tenantId: A, status: "stopped", updatedAt: "2026-11-05T02:00:00.000Z" });
        expect(await store.getComputer(A, deployment)).toMatchObject({ status: "stopped", bootedAt: "2026-11-05T01:00:00.000Z" });
        expect(await store.getComputer(B, deployment)).toBeUndefined();
        expect(await store.saveComputer(B, computer)).toBeUndefined();
    });

    it("두 조직: EnvironmentStore.environmentSecrets · EnvironmentStore.updateEnvironment 는 남의 조직의 환경에 답하지도 고치지도 않는다. 봉인한 비밀은 environmentSecrets 로만 받은 그대로 돌아오고, 환경을 읽는 다른 연산은 이름 · 호스트 · 헤더만 실으며, 고칠 때 받으면 통째로 바꾼다", async () =>
    {
        const store = await ready();
        const sealedSecrets = { env_vars: [{ name: "MY_API_KEY", sealed: "v1.aaaaaaaa.iv.body" }], network: [{ host: "api.github.com", header: "Authorization", sealed: "v1.aaaaaaaa.iv.token" }] };
        const made = await store.createEnvironment(A, { ...draft("깃허브"), sealedSecrets });
        const shown = { env_vars: [{ name: "MY_API_KEY" }], network: [{ host: "api.github.com", header: "Authorization" }] };

        expect(made.secrets).toEqual(shown);
        expect(made.createdBy).toBe(ME);
        expect(JSON.stringify([made, await store.getEnvironment(A, made.id), await store.listEnvironments(A, ME)])).not.toContain("v1.");
        expect(await store.environmentSecrets(A, made.id)).toEqual(sealedSecrets);
        expect(await store.environmentSecrets(B, made.id)).toBeUndefined();
        expect(await store.listEnvironments(B, ME)).toEqual([]);

        const kept = await store.updateEnvironment(A, made.id, { name: "깃허브 2" }, "2026-11-05T02:00:00.000Z");
        const replaced = await store.updateEnvironment(A, made.id, { sealedSecrets: { env_vars: [], network: [] } }, "2026-11-05T03:00:00.000Z");

        expect(kept).toMatchObject({ secrets: shown });
        expect(await store.updateEnvironment(B, made.id, { sealedSecrets: { env_vars: [], network: [] } }, "2026-11-05T03:00:00.000Z")).toBeUndefined();
        expect(replaced).toMatchObject({ secrets: { env_vars: [], network: [] } });
        expect(await store.environmentSecrets(A, made.id)).toEqual({ env_vars: [], network: [] });
    });
};
