import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { blankConfig, blankEnvironmentDraft, memoryStore, type RepositorySource } from "@os-playground/agents";

import { startComputer } from "./computers";
import { type KernelConfig } from "./config";
import { createEnvironment, defaultEnvironmentOf, updateEnvironment } from "./environments";
import { forgetGithubTokens } from "./github-app";
import { createAgent, hire } from "./instances";
import { seatKey } from "./runner/host";
import { seatPlaces } from "./seats";
import { fakeGithub } from "./testing/fake-github";
import { tempRoot } from "./testing/root";
import { prepareTurnFolders } from "./turn-folders";
import { workspacePath } from "./workspace";

/**
 * 실물 턴 앞의 작업 폴더(2026-11-08). 고용한 에이전트의 자리와 고용한 에이전트 없는 세션의 폴더가 처음 설 때 환경의 저장소로 서고, 받지 못하면 턴을 시작하지 않는다.
 * 깃허브는 가짜다.
 */
const temp = tempRoot("kernel-turn-folders-");
const store = memoryStore();
const config: KernelConfig = { ...temp.config, store };
const web: RepositorySource = { type: "github", owner: "pax-humana", name: "web" };
const api: RepositorySource = { type: "github", owner: "pax-humana", name: "api" };
const fake = fakeGithub();

fake.installations.set(9001, {
    account: "pax-humana",
    type: "Organization",
    repositories: [
        { owner: "pax-humana", name: "web", defaultBranch: "main", branches: { main: "1".repeat(40) }, files: { "web.txt": "웹\n" } },
        { owner: "pax-humana", name: "api", defaultBranch: "main", branches: { main: "2".repeat(40) }, files: { "api.txt": "API\n" } },
    ],
});

afterAll(() => temp.cleanup());

beforeEach(async () =>
{
    forgetGithubTokens();
    await store.saveGithubInstallation({ tenantId: config.tenantId, installationId: 9001, account: "pax-humana", accountType: "Organization", installedAt: "2026-11-08T00:00:00.000Z" });
});

const environmentWith = async (name: string, repository?: RepositorySource): Promise<string> =>
{
    const written = await createEnvironment({ ...blankEnvironmentDraft(), name, computer: { ...blankEnvironmentDraft().computer, ...(repository === undefined ? {} : { repository }) } }, config);

    return written.kind === "saved" ? written.environment.id : "";
};

const deploy = async (name: string, environmentId: string): Promise<string> =>
{
    const agent = await createAgent(blankConfig(name), config);

    return (await hire(agent.id, { name, environmentId }, config))?.id ?? "";
};

/** 고용한 에이전트의 DM 자리에서 연 세션의 요청 */
const dmTurn = (instanceId: string, person: string): { id: string; instanceId: string; home: true; cwd: string; seat: string } =>
{
    const seat = seatKey("s", instanceId, { openedBy: person });

    return { id: crypto.randomUUID(), instanceId, home: true, cwd: seatPlaces(seat)?.work ?? "", seat };
};

const firstCommit = (dir: string): string => execFileSync("git", ["log", "--format=%s"], { cwd: dir, encoding: "utf8" }).trim();

describe("실물 턴 앞의 작업 폴더", () =>
{
    it("저장소를 선택한 환경의 자리는 작업 폴더가 그 저장소로 선다", async () =>
    {
        const deployment = await deploy("웹 비서", await environmentWith("웹", web));
        const turn = dmTurn(deployment, "사람-1");
        const folders = await prepareTurnFolders(turn, config, fake.github, fake.deps);

        expect(folders.kind).toBe("ready");
        expect(folders.kind === "ready" ? folders.seed : undefined).toBeDefined();
        expect(readFileSync(join(turn.cwd, "web.txt"), "utf8")).toBe("웹\n");
        expect(existsSync(join(turn.cwd, "README.md"))).toBe(false);
        expect(firstCommit(turn.cwd)).toBe(`저장소 pax-humana/web@main (${"1".repeat(12)})`);
    });

    it("저장소를 선택하지 않은 환경은 지금처럼 본보기로 선다", async () =>
    {
        const deployment = await deploy("본보기 비서", await environmentWith("본보기"));
        const turn = dmTurn(deployment, "사람-1");
        const folders = await prepareTurnFolders(turn, config, fake.github, fake.deps);

        expect(folders).toMatchObject({ kind: "ready" });
        expect(folders.kind === "ready" ? folders.seed : "있다").toBeUndefined();
        expect(readFileSync(join(turn.cwd, "README.md"), "utf8")).toBe("# 본보기\n");
        expect(firstCommit(turn.cwd)).toBe("본보기 저장소");
    });

    it("설치가 풀렸거나 저장소에 닿지 못하면 턴을 시작하지 않고 해요체로 이유를 알린다", async () =>
    {
        const deployment = await deploy("비밀 비서", await environmentWith("비밀", { type: "github", owner: "pax-humana", name: "secret" }));
        const turn = dmTurn(deployment, "사람-1");

        expect(await prepareTurnFolders(turn, config, fake.github, fake.deps)).toEqual({ kind: "unavailable", reason: "깃허브 앱이 pax-humana/secret에 접근할 수 없어요. 사용자 지정 › 깃허브의 「저장소 선택하기」에서 이 저장소를 선택해 주세요." });
        expect(existsSync(turn.cwd)).toBe(false);

        await store.clearGithubInstallation(config.tenantId);

        expect(await prepareTurnFolders(dmTurn(await deploy("웹 비서 둘", await environmentWith("웹 둘", web)), "사람-1"), config, fake.github, fake.deps))
            .toEqual({ kind: "unavailable", reason: "조직에 깃허브 앱이 없어 저장소를 받지 못했어요. 사용자 지정 › 깃허브에서 설치해 주세요." });
    });

    it("컴퓨터가 뜬 설정의 저장소를 따르고, 다시 띄우면 새로 서는 자리부터 새 저장소이며 이미 선 자리는 그대로다", async () =>
    {
        const environmentId = await environmentWith("바뀌는", web);
        const deployment = await deploy("바뀌는 비서", environmentId);
        const first = dmTurn(deployment, "사람-1");

        await prepareTurnFolders(first, config, fake.github, fake.deps);
        await updateEnvironment(environmentId, { ...blankEnvironmentDraft(), name: "바뀌는", computer: { ...blankEnvironmentDraft().computer, repository: api } }, config);

        const beforeRestart = dmTurn(deployment, "사람-2");

        await prepareTurnFolders(beforeRestart, config, fake.github, fake.deps);

        expect(existsSync(join(beforeRestart.cwd, "web.txt"))).toBe(true);

        await startComputer(deployment, config, { fresh: true });

        const afterRestart = dmTurn(deployment, "사람-3");

        await prepareTurnFolders(afterRestart, config, fake.github, fake.deps);
        await prepareTurnFolders(first, config, fake.github, fake.deps);

        expect(existsSync(join(afterRestart.cwd, "api.txt"))).toBe(true);
        expect(existsSync(join(first.cwd, "web.txt"))).toBe(true);
        expect(existsSync(join(first.cwd, "api.txt"))).toBe(false);
    });

    it("고용한 에이전트 없는 세션은 연 사람의 기본 환경이 선택한 저장소로 세션의 폴더가 선다", async () =>
    {
        const fallback = await defaultEnvironmentOf(config);

        await updateEnvironment(fallback.id, { name: fallback.name, config: fallback.config, computer: { ...fallback.computer, repository: api } }, config);

        const id = crypto.randomUUID();

        expect(await prepareTurnFolders({ id, home: false, cwd: workspacePath(id), seat: `session/${id}` }, config, fake.github, fake.deps)).toMatchObject({ kind: "ready" });
        expect(readFileSync(join(workspacePath(id), "api.txt"), "utf8")).toBe("API\n");

        await updateEnvironment(fallback.id, { name: fallback.name, config: fallback.config, computer: fallback.computer }, config);
    });
});
