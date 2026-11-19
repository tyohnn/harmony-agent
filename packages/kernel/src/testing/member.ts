import { ensureTenant, type KernelConfig } from "../config";

/**
 * 그 조직의 사람으로 세운 설정. 앱은 그 조직의 사람만 추가하므로(2026-11-18) 무작위 사람으로 호출하는 시험이 앱을 추가하기 전에 지난다.
 * 로컬 조직이면 조직도 함께 세운다.
 */
export const asMember = async (config: KernelConfig): Promise<KernelConfig> =>
{
    await ensureTenant(config);

    if (config.principal.kind === "person")
    {
        await config.store.ensureMember(config.tenantId, { userId: config.principal.userId, role: config.principal.role, name: config.principal.name });
    }

    return config;
};
