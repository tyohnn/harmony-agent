import { randomUUID } from "node:crypto";

import { blankConfig } from "@os-playground/agents";

import { ensureTenant, type KernelConfig } from "../config";

/**
 * 커널 테스트가 함께 쓰는 받침. 팀 · 프로젝트 · 드라이브 테스트에 필요한 고용과 세션을 장부에 바로 적는다.
 *
 * ⚠ 커널의 `hire` 는 홈 폴더에 본보기 저장소를 펼친다. 팀과 드라이브의 판정에는 홈이 필요 없어서 장부에만 적는다.
 */
export const hireInLedger = async (config: KernelConfig, name: string): Promise<string> =>
{
    await ensureTenant(config);

    const agent = await config.store.createAgent(config.tenantId, { id: randomUUID(), config: blankConfig(name), now: "2026-11-05T00:00:00.000Z" });
    const memory = await config.store.createMemoryStore(config.tenantId, { id: randomUUID(), name, createdAt: "2026-11-05T00:00:00.000Z" });
    const instance = await config.store.hire(config.tenantId, { id: randomUUID(), agentId: agent.id, name, home: `/homes/${name}`, memoryStoreId: memory.id, hiredAt: "2026-11-05T00:00:00.000Z" });

    return instance?.id ?? "";
};

/** 세션 하나를 장부에 연다. 배포를 주면 그 배포가 연 세션이다 */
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
