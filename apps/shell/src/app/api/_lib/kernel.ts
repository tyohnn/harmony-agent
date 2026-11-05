import { LOCAL_TENANT, localConfig, systemKernel, type KernelConfig } from "@os-playground/kernel";
import type { SystemPath } from "@os-playground/agents";

/**
 * 창의 창구가 커널을 부를 설정을 세운다. 창구는 이 함수로 감싸고, 커널의 연산마다 받은 설정(`kernel`)을 그대로 넘긴다.
 *
 * ⚠ **설정은 요청마다 경계에서 만들어 인자로 넘긴다.** 모듈 스코프나 커널의 기본값에 조직을 두지 않는다. 넘기지 않으면 타입 검사가 막는다.
 * ⚠ 지금은 로컬 조직의 소유자로 부른다. 로그인이 들어오면 이 함수 하나가 관문(세션 → 조직 소속)이 된다.
 */
export type PersonHandler<C> = (request: Request, context: C, kernel: KernelConfig) => Promise<Response>;

export const asPerson = <C>(handler: PersonHandler<C>) => async (request: Request, context: C): Promise<Response> => handler(request, context, localConfig());

/**
 * 사람의 쿠키 없이 들어오는 창구(웹훅 · 앱 이벤트 · 내려받기 · CIMD)의 설정.
 *
 * ⚠ 지금은 로컬 조직이다. 조직이 여럿이 되면 장부의 줄(배포 · 구독)이나 서명한 열쇠가 조직을 정한다.
 */
export const localSystem = (via: SystemPath): KernelConfig => systemKernel(LOCAL_TENANT.id, via);
