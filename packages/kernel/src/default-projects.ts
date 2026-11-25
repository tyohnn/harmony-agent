import { randomUUID } from "node:crypto";

import { DEFAULT_PROJECT_NAME, DEFAULT_PROJECT_VISIBILITY, type Project } from "@os-playground/agents";

import { driveBackendOf, eachTenant, type KernelConfig, type KernelEnv } from "./config";
import { ensureHarmony } from "./harmony";

/**
 * 사람마다 하나인 기본 프로젝트(2026-11-20, `docs/decisions/2026-11-20-팀을-걷고-사람마다-기본-프로젝트를-둔다.md`). 하모니와 이야기하는 자리이고
 * 걷은 「전체」 팀 채널이 하던 일을 맡는다. 규칙은 도메인의 `default-project.ts` 다.
 *
 * ⚠ **조직을 세우거나 조직에 들어온 사람에게 하나 선다.** `foundTenant`(조직 만들기 · 시드)와 `acceptInvitation`(초대 받기)이 이 파일을 지난다.
 *    서버가 뜰 때(`ensureHarmonyAndDefaultProjects`)도 조직의 사람마다 맞춰, 마이그레이션이 채우지 못한 조직(하모니가 없던 조직 · 파일 DB)도 갖게 한다.
 * ⚠ 코디네이터는 그 조직의 하모니다. 하모니가 없으면 여기서 고용한다(`ensureHarmony`, 멱등). 다시 불러도 둘째가 서지 않는다(DB 가 지킨다).
 * ⚠ 사람의 턴이 아니라 커널이 세우는 길이라 `openProject`(호출한 사람이 만든 사람이다)를 지나지 않는다.
 */
export const ensureDefaultProject = async (config: KernelConfig, userId: string, now: Date): Promise<Project | undefined> =>
{
    const harmony = await ensureHarmony(config, now);

    if (harmony === undefined)
    {
        return undefined;
    }

    const project = await config.store.ensureDefaultProject(config.tenantId, {
        id: randomUUID(),
        name: DEFAULT_PROJECT_NAME,
        createdAt: now.toISOString(),
        createdBy: userId,
        pinned: true,
        coordinator: { type: "instance", instanceId: harmony.id },
        visibility: DEFAULT_PROJECT_VISIBILITY,
        ...driveBackendOf(config),
    });

    if (project === undefined)
    {
        return undefined;
    }

    await config.store.ensureSpace(config.tenantId, { id: randomUUID(), scope: { kind: "project", projectId: project.id }, createdAt: now.toISOString() });

    // ⚠ 비공개라 그 사람이 구성원이어야 본다. `openProject` 가 연 사람을 초대하는 것과 같고, 이미 초대했으면 그대로다.
    //    조직에서 빠졌다 다시 들어온 사람은 빠질 때 걷힌 초대를 여기서 다시 받는다

    return (await config.store.inviteToProject(config.tenantId, project.id, { type: "user", userId }, now.toISOString())) ?? project;
};

/** 조직의 사람 모두에게 기본 프로젝트를 맞춘다. 이미 있는 사람은 그대로다(멱등) */
export const ensureDefaultProjects = async (config: KernelConfig, now: Date): Promise<void> =>
{
    for (const member of await config.store.listMembers(config.tenantId))
    {
        await ensureDefaultProject(config, member.userId, now);
    }
};

/**
 * 서버가 뜰 때 조직마다 하모니와 사람마다의 기본 프로젝트를 맞춘다(2026-11-10, 기본 프로젝트는 2026-11-20). 하모니가 없는 옛 조직도 하모니를 갖고,
 * 기본 프로젝트가 없는 사람도 하나를 갖는다.
 *
 * ⚠ 한 조직에서 실패해도 다음 조직으로 넘어가고 로그만 남긴다. 서버의 기동을 막지 않는다.
 * ⚠ 사람 없이 실행되는 운영의 길이라 시스템(`script`)으로 호출한다.
 */
export const ensureHarmonyAndDefaultProjects = async (env: KernelEnv, now: Date): Promise<void> =>
{
    await eachTenant(env, "script", async (config) =>
    {
        await ensureDefaultProjects(config, now).catch((error: unknown) => console.error(`[kernel] 하모니와 기본 프로젝트를 맞추지 못했어요(${config.tenantId})`, error));
    });
};
