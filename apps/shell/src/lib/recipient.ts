import type { TurnOptions } from "@os-playground/session";

import type { InstanceChoice } from "./agentsApi";

/**
 * 첫 메시지 화면의 받는 이(2026-11-12). 주소의 `?instance=<번호>` 가 배포된 에이전트를 가리키면 그 배포된 에이전트이고, 아니면 하모니, 하모니도 없으면 첫 배포된 에이전트다.
 *
 * ⚠ `picked` 는 사람이 받는 이를 선택했는지(주소가 가리킨 배포된 에이전트가 있는지)다. 저절로 선택한 하모니는 입력칸의 모델 · 노력 · 권한 방식을 건드리지 않는다.
 */
export const recipientOf = (asked: string | null, instances: ReadonlyArray<InstanceChoice>): { readonly instance: InstanceChoice | undefined; readonly picked: boolean } =>
{
    const picked = asked === null || asked === "" ? undefined : instances.find((instance) => instance.id === asked);

    return { instance: picked ?? instances.find((instance) => instance.harmony === true) ?? instances[0], picked: picked !== undefined };
};

/** 사람이 선택한 받는 이의 모델 · 노력 · 권한 방식을 입력칸의 값에 얹는다. 에이전트 정의가 정하지 않은 노력 · 권한 방식은 그대로 둔다 */
export const withRecipientOptions = (options: TurnOptions, instance: InstanceChoice): TurnOptions => ({
    ...options,
    model: instance.model,
    ...(instance.effort === undefined ? {} : { effort: instance.effort }),
    ...(instance.mode === undefined ? {} : { mode: instance.mode }),
});
