import type { AppBundle } from "@os-playground/apps";

import { myPublisher } from "./connectors";
import type { KernelConfig } from "./config";

/**
 * 콘솔이 앱 하나를 볼 때의 첫 판정(7d). 호출한 사람의 개발자 프로필이 그 앱 번호의 패키지를 가졌을 때만 패키지를 준다. 아니면 없는 것(`undefined`)이다.
 * 애널리틱스 · 공유된 세션 · 평가가 모두 이 판정을 지난다.
 */
export const ownBundle = async (appId: string, config: KernelConfig): Promise<AppBundle | undefined> =>
{
    const [publisher, bundle] = await Promise.all([myPublisher(config), config.store.bundleByAppId(appId)]);

    return publisher === undefined || bundle === undefined || bundle.publisherId !== publisher.id ? undefined : bundle;
};
