import { randomUUID } from "node:crypto";

import { blankConfig, type ChannelVisibility, type Project } from "@os-playground/agents";

import { driveBackendOf, ensureTenant, personOf, type KernelConfig } from "../config";
import { openProject } from "../projects";
import type { StartedSession } from "../turns";

/**
 * 커널 테스트가 함께 쓰는 받침. 프로젝트 · 드라이브 테스트에 필요한 고용과 세션을 DB 에 바로 적는다.
 *
 * ⚠ 커널의 `hire` 는 홈 폴더에 본보기 저장소를 펼친다. 프로젝트와 드라이브의 판정에는 홈이 필요 없어서 DB 에만 적는다.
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

/**
 * 프로젝트를 연다. 코디네이터는 하모니가 맡는다(2026-11-17). 연 사람은 `openProject` 가 초대해 구성원으로 세운다. 팀은 2026-11-20 에 걷어 프로젝트는 팀 없이 열린다.
 */
export const projectInLedger = async (
    name: string,
    config: KernelConfig,
    options: { readonly now?: Date; readonly visibility?: ChannelVisibility; readonly purpose?: string } = {},
): Promise<Project> =>
{
    const opened = await openProject({ name, ...(options.visibility === undefined ? {} : { visibility: options.visibility }), ...(options.purpose === undefined ? {} : { purpose: options.purpose }) }, config, options.now);

    if (opened.kind !== "opened")
    {
        throw new Error(`프로젝트를 열지 못했다: ${opened.kind}`);
    }

    return opened.project;
};

/**
 * 그 사람이 만든 프로젝트를 DB 에 바로 세운다. 프로젝트 공간에 쓰는 사람은 만든 사람 하나라(2026-11-18), 공유받은 프로젝트의 사람이 고치는 장면은 그 사람이
 * 만든 프로젝트여야 한다. `openProject` 는 창의 사람이 여는 길이라, 다른 사람이 만든 프로젝트와 하모니가 아닌 코디네이터의 옛 프로젝트를 세우는 받침이다.
 * 따로 더할 에이전트(`invitees`)도 함께 더한다.
 */
export const projectMadeBy = async (
    maker: string,
    spec: { readonly name: string; readonly coordinator: string; readonly visibility?: ChannelVisibility; readonly invitees?: ReadonlyArray<string> },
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
        coordinator: { type: "instance", instanceId: spec.coordinator },
        visibility: spec.visibility ?? "public",
        purpose: "",
        ...driveBackendOf(config),
    });
    await config.store.ensureSpace(config.tenantId, { id: randomUUID(), scope: { kind: "project", projectId: id }, createdAt: now });

    for (const instanceId of spec.invitees ?? [])
    {
        await config.store.inviteToProject(config.tenantId, id, { type: "instance", instanceId }, now);
    }

    return id;
};

/**
 * 호출하는 사람이 만든 프로젝트를, 그 고용한 에이전트를 코디네이터로 세워 DB 에 바로 연다. 코디네이터가 맡은 채널의 도구 · 테이프를 재는 장면의 받침이다.
 * `openProject` 는 늘 하모니에게 맡기므로(2026-11-17) 하모니가 아닌 코디네이터는 이 길로만 선다. 팀이 맡던 자리(팀장 · 팀원)를 2026-11-20 부터 이것이 대신한다.
 *
 * ⚠ 이 뒤에 `openProject` · `ensureHarmony` 를 부르면 이 프로젝트의 코디네이터가 하모니로 옮겨진다(옛 프로젝트를 맞추는 길). 그런 장면은 그 호출을 먼저 한다.
 */
export const ledProjectInLedger = async (
    config: KernelConfig,
    name: string,
    staffing: { readonly coordinator: string; readonly invitees?: ReadonlyArray<string>; readonly visibility?: ChannelVisibility },
): Promise<string> =>
{
    await ensureTenant(config);

    const maker = personOf(config)?.userId ?? "";
    const id = await projectMadeBy(maker, { name, ...staffing }, config);

    await config.store.inviteToProject(config.tenantId, id, { type: "user", userId: maker }, new Date().toISOString());

    return id;
};

/** 「지금 실행」의 답에서 연 세션만 꺼낸다. 보기만 하는 사람이 누른 답(`view-only`)은 연 세션이 없다 */
export const startedOf = (result: StartedSession | "managed" | "view-only" | undefined): StartedSession | undefined => (typeof result === "string" ? undefined : result);
