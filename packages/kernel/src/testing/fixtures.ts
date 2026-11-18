import { randomUUID } from "node:crypto";

import { blankConfig, type ChannelVisibility, type Project } from "@os-playground/agents";

import { ensureTenant, type KernelConfig } from "../config";
import { ensureHarmony } from "../harmony";
import { openProject } from "../projects";

/**
 * 커널 테스트가 함께 쓰는 받침. 팀 · 프로젝트 · 드라이브 테스트에 필요한 고용과 세션을 DB 에 바로 적는다.
 *
 * ⚠ 커널의 `hire` 는 홈 폴더에 본보기 저장소를 펼친다. 팀과 드라이브의 판정에는 홈이 필요 없어서 DB 에만 적는다.
 */
export const hireInLedger = async (config: KernelConfig, name: string): Promise<string> =>
{
    await ensureTenant(config);

    const agent = await config.store.createAgent(config.tenantId, { id: randomUUID(), config: blankConfig(name), now: "2026-11-05T00:00:00.000Z" });
    const memory = await config.store.createMemoryStore(config.tenantId, { id: randomUUID(), name, createdAt: "2026-11-05T00:00:00.000Z" });
    const instance = await config.store.hire(config.tenantId, { id: randomUUID(), agentId: agent.id, name, home: `/homes/${name}`, memoryStoreId: memory.id, hiredAt: "2026-11-05T00:00:00.000Z" });

    return instance?.id ?? "";
};

/** 세션 하나를 DB 에 연다. 배포된 에이전트를 주면 그 배포된 에이전트가 연 세션이다 */
export const sessionInLedger = async (config: KernelConfig, instanceId?: string, openedBy?: string): Promise<string> =>
{
    const id = randomUUID();

    await config.store.createSession({
        id,
        tenantId: config.tenantId,
        header: { kind: "header", version: 1, prompt: "결과를 드라이브에 써 줘", model: "m", recordedAt: "2026-11-05T00:00:00.000Z", sdkVersion: "0" },
        createdAt: "2026-11-05T00:00:00.000Z",
        ...(instanceId === undefined ? {} : { instanceId }),
        ...(openedBy === undefined ? {} : { openedBy }),
    });

    return id;
};

/** 팀장 에이전트 하나만 둔 팀을 DB 에 세운다. 사람은 팀원으로 세우지 않는다. 이 팀이 연 프로젝트는 그 팀장이 코디네이터를 맡는다 */
export const ledTeamInLedger = async (config: KernelConfig, name: string, visibility: ChannelVisibility = "public"): Promise<{ readonly teamId: string; readonly leadId: string }> =>
{
    const at = "2026-11-05T00:00:00.000Z";
    const leadId = await hireInLedger(config, `${name} 팀장`);
    const team = await config.store.createTeam(config.tenantId, { id: randomUUID(), name, createdAt: at, visibility });

    await config.store.addTeamMember(config.tenantId, team.id, { type: "instance", instanceId: leadId }, at);
    await config.store.setTeamLead(config.tenantId, team.id, leadId);

    return { teamId: team.id, leadId };
};

/**
 * 팀장이 있는 팀 하나와 함께 프로젝트를 연다. 코디네이터는 하모니가 맡는다(2026-11-17). 연 사람은 그 팀의 팀원이 아니므로 `openProject` 가 초대해 구성원으로 세운다.
 * 프로젝트는 늘 팀과 코디네이터 에이전트를 두므로(`docs/decisions/2026-11-06-프로젝트의-코디네이터는-에이전트만-맡는다.md`) 팀 없이 열던 자리를 이것으로 대신한다.
 */
export const projectInLedger = async (
    name: string,
    config: KernelConfig,
    options: { readonly now?: Date; readonly visibility?: ChannelVisibility; readonly purpose?: string } = {},
): Promise<Project> =>
{
    const { teamId } = await ledTeamInLedger(config, `${name} 팀`);
    const opened = await openProject({ name, teamIds: [], originTeamId: teamId, ...(options.visibility === undefined ? {} : { visibility: options.visibility }), ...(options.purpose === undefined ? {} : { purpose: options.purpose }) }, config, options.now);

    if (opened.kind !== "opened")
    {
        throw new Error(`프로젝트를 열지 못했다: ${opened.kind}`);
    }

    return opened.project;
};

/**
 * 주인 없는 옛 프로젝트를 DB 에 바로 세운다(2026-11-17). `openProject` 는 연 사람을 주인으로 초대해 그 사람만 보게 하므로(도메인의 `projectOwner`),
 * 여러 사람이 한 프로젝트를 보던 옛 장면(팀 사이의 파일 공유 · 공개 프로젝트)을 재는 시험이 이것으로 프로젝트를 세운다. 코디네이터는 하모니다.
 */
export const legacyProjectInLedger = async (
    name: string,
    config: KernelConfig,
    options: { readonly teamIds?: ReadonlyArray<string>; readonly originTeamId?: string; readonly visibility?: ChannelVisibility } = {},
): Promise<Project> =>
{
    const at = "2026-11-05T00:00:00.000Z";
    const harmony = await ensureHarmony(config, new Date(at));
    const origin = options.originTeamId ?? (await ledTeamInLedger(config, `${name} 팀`)).teamId;
    const teamIds = [origin, ...(options.teamIds ?? []).filter((id) => id !== origin)];
    const project = await config.store.createProject(config.tenantId, {
        id: randomUUID(),
        name,
        createdAt: at,
        pinned: false,
        teamIds,
        originTeamId: origin,
        coordinator: { type: "instance", instanceId: harmony?.id ?? "" },
        visibility: options.visibility ?? "public",
    });

    if (project === undefined)
    {
        throw new Error("옛 프로젝트를 세우지 못했다");
    }

    await config.store.ensureSpace(config.tenantId, { id: randomUUID(), scope: { kind: "project", projectId: project.id }, createdAt: at });

    return project;
};
