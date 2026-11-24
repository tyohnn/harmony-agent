import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { emptyLedger, memoryStore } from "@os-playground/agents";

import { signIn } from "../auth/gate";
import { seedLocalAuth } from "../auth/seed";
import { kernelEnv, LOCAL_TENANT, type KernelEnv } from "../config";
import { DEMO_PROJECT_NAME, seedDemo, type DemoSeed } from "./seed";

/**
 * 개발 서버의 데모 데이터(캠프라인). 시드 계정 위에 한 번 채우고, 다시 호출해도 늘지 않으며, 세션을 하나도 열지 않는다.
 */
const NOW = new Date("2026-11-08T05:00:00.000Z");
const previous = { workspaces: process.env.KERNEL_WORKSPACES, homes: process.env.KERNEL_HOMES };
let root = "";
let env: KernelEnv;
let first: DemoSeed;

beforeAll(async () =>
{
    root = mkdtempSync(join(tmpdir(), "demo-seed-"));
    process.env.KERNEL_WORKSPACES = join(root, "workspaces");
    process.env.KERNEL_HOMES = join(root, "homes");
    writeFileSync(join(root, "turbo.json"), "{}");
    mkdirSync(join(root, "examples", "sample-project"), { recursive: true });
    writeFileSync(join(root, "examples", "sample-project", "README.md"), "# 본보기\n");
    mkdirSync(join(root, "recordings"));
    const store = memoryStore(emptyLedger());

    env = { ...kernelEnv({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root), store };
    await seedLocalAuth(env, store, NOW);
    first = await seedDemo(env, NOW);
});

afterAll(() =>
{
    process.env.KERNEL_WORKSPACES = previous.workspaces;
    process.env.KERNEL_HOMES = previous.homes;
    rmSync(root, { recursive: true, force: true });
});

describe("데모 데이터", () =>
{
    it("마케팅의 에이전트 다섯을 고용해 「가을 캠페인」에 더하고, 코디네이터는 조직이 설 때 고용된 하모니다", async () =>
    {
        expect(first.kind).toBe("seeded");

        const deployments = await env.store.listAgentInstances(LOCAL_TENANT.id);
        const autumn = (await env.store.listProjects(LOCAL_TENANT.id)).find((project) => project.name === DEMO_PROJECT_NAME && project.isDefault !== true);
        const named = (id: string): string | undefined => deployments.find((deployment) => deployment.id === id)?.name;

        expect(deployments.map((deployment) => deployment.name).sort()).toEqual(["성과 분석가", "시장 리서처", "카피라이터", "캠페인 매니저", "콘텐츠 디자이너", "하모니"]);
        expect(named(autumn?.coordinator.instanceId ?? "")).toBe("하모니");
        expect(autumn?.invitees.flatMap((invitee) => (invitee.type === "instance" ? [named(invitee.instanceId)] : [])).sort()).toEqual(["성과 분석가", "시장 리서처", "카피라이터", "캠페인 매니저", "콘텐츠 디자이너"]);
    });

    it("공개 「가을 캠페인」과 비공개 「차박 매트 출시」를 열고 문서와 메모리를 쓴다", async () =>
    {
        const projects = await env.store.listProjects(LOCAL_TENANT.id);
        const autumn = projects.find((project) => project.name === "가을 캠페인" && project.isDefault !== true);
        const launch = projects.find((project) => project.name === "차박 매트 출시");

        expect(autumn?.visibility).toBe("public");
        expect(launch?.visibility).toBe("private");

        const space = await env.store.getSpace(LOCAL_TENANT.id, { kind: "project", projectId: autumn?.id ?? "" });
        const paths = (await env.store.listDriveFiles(LOCAL_TENANT.id, space?.id ?? "")).map((file) => file.path);

        expect(paths).toEqual(expect.arrayContaining(["캠페인-브리프.md", "브랜드-톤-가이드.md", "리서치/20대-캠핑-인구.md", "카피/메인-카피-초안.md", "memory/MEMORY.md", "memory/할인-조건.md", "memory/촬영-일정.md"]));
    });

    it("더한 두 사람이 시드 비밀번호로 들어온다", async () =>
    {
        const members = await env.store.listMembers(LOCAL_TENANT.id);

        expect(members.map((member) => member.name)).toEqual(expect.arrayContaining(["김지수", "이서연", "최도윤", "정하은"]));
        expect((await signIn("design@playground.local", "playground", env, NOW, { NODE_ENV: "development" })).kind).toBe("signed-in");
    });

    it("세션을 하나도 열지 않는다", async () =>
    {
        expect(await env.store.listSessions(LOCAL_TENANT.id)).toEqual([]);
    });

    it("다시 호출해도 아무것도 더하지 않는다", async () =>
    {
        const before = JSON.stringify([await env.store.listAgentInstances(LOCAL_TENANT.id), await env.store.listProjects(LOCAL_TENANT.id)]);

        expect(await seedDemo(env, NOW)).toEqual({ kind: "skipped" });
        expect(JSON.stringify([await env.store.listAgentInstances(LOCAL_TENANT.id), await env.store.listProjects(LOCAL_TENANT.id)])).toBe(before);
    });
});
