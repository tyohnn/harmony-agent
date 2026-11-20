import { randomUUID } from "node:crypto";

import { blankConfig, type ChannelVisibility, type Project } from "@os-playground/agents";

import { ensureTenant, type KernelConfig } from "../config";
import { openProject } from "../projects";
import type { StartedSession } from "../turns";

/**
 * 커널 테스트가 함께 쓰는 받침. 팀 · 프로젝트 · 드라이브 테스트에 필요한 고용과 세션을 DB 에 바로 적는다.
 *
 * ⚠ 커널의 `hire` 는 홈 폴더에 본보기 저장소를 펼친다. 팀과 드라이브의 판정에는 홈이 필요 없어서 DB 에만 적는다.
 * ⚠ 정의와 고용한 에이전트의 주인은 설정의 사람이다(2026-11-20). 시스템의 설정으로 부르면 `owner` 를 준다. 둘 다 없으면 주인 없는 줄이 선다(하모니 밖에서는 테스트만).
 */
export const hireInLedger = async (config: KernelConfig, name: string, owner?: string): Promise<string> =>
{
    await ensureTenant(config);

    const by = owner ?? (config.principal.kind === "person" ? config.principal.userId : undefined);
    const mine = by === undefined ? {} : { createdBy: by };
    const agent = await config.store.createAgent(config.tenantId, { id: randomUUID(), config: blankConfig(name), now: "2026-11-05T00:00:00.000Z", ...mine });
    const memory = await config.store.createMemoryStore(config.tenantId, { id: randomUUID(), name, createdAt: "2026-11-05T00:00:00.000Z" });
    const instance = await config.store.hire(config.tenantId, {
        id: randomUUID(),
        agentId: agent.id,
        name,
        home: `/homes/${name}`,
        memoryStoreId: memory.id,
        hiredAt: "2026-11-05T00:00:00.000Z",
        ...(by === undefined ? {} : { hiredBy: by }),
    });

    return instance?.id ?? "";
};

/** 세션 하나를 DB 에 연다. 고용한 에이전트를 주면 그 고용한 에이전트가 연 세션이다 */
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
 * 그 사람이 만든 프로젝트를 DB 에 바로 세운다. 프로젝트 공간에 쓰는 사람은 만든 사람 하나라(2026-11-18), 공유받은 프로젝트의 사람이 고치는 장면은 그 사람이
 * 만든 프로젝트여야 한다. 그런데 `openProject` 는 여는 사람이 볼 수 있는 팀만 받아서, 만든 사람이 볼 수 없는 비공개 팀(공유하는 쪽)이 함께하는 프로젝트를
 * 열지 못한다. 그 장면의 받침이다. 참여한 팀의 맨 앞이 연 팀이다.
 */
export const projectMadeBy = async (
    maker: string,
    spec: { readonly name: string; readonly teamIds: ReadonlyArray<string>; readonly coordinator: string; readonly visibility?: ChannelVisibility },
    config: KernelConfig,
): Promise<string> =>
{
    const id = randomUUID();
    const now = new Date().toISOString();

    await config.store.createProject(config.tenantId, {
        id,
        name: spec.name,
        createdAt: now,
        createdBy: maker,
        pinned: true,
        teamIds: spec.teamIds,
        ...(spec.teamIds[0] === undefined ? {} : { originTeamId: spec.teamIds[0] }),
        coordinator: { type: "instance", instanceId: spec.coordinator },
        visibility: spec.visibility ?? "public",
        purpose: "",
    });
    await config.store.ensureSpace(config.tenantId, { id: randomUUID(), scope: { kind: "project", projectId: id }, createdAt: now });

    return id;
};

/** 「지금 실행」의 답에서 연 세션만 꺼낸다. 보기만 하는 사람이 누른 답(`view-only`)은 연 세션이 없다 */
export const startedOf = (result: StartedSession | "managed" | "view-only" | undefined): StartedSession | undefined => (typeof result === "string" ? undefined : result);
