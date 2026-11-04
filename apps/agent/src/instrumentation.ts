import { registerServer } from "@os-playground/monitoring/server";

/**
 * 서버가 뜰 때 Next 가 한 번 부른다. 오류 보고를 세운다(`@os-playground/monitoring`).
 *
 * `NEXT_PUBLIC_POSTHOG_TOKEN` 이 없으면 아무것도 하지 않는다. 로컬과 e2e 는 그 값을 넣지 않는다.
 */
export function register(): void
{
    registerServer("agent");
}

export { onRequestError } from "@os-playground/monitoring/server";
