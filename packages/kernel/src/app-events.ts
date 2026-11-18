import { forgetAgentAccounts } from "./app-auth/agents";
import { forgetAppCredentials } from "./app-auth/connect";
import { forgetAppGrant } from "./app-consent";
import { getApp, uninstallApp } from "./apps";
import { type KernelConfig } from "./config";
import { detachTriggerAppEvents } from "./trigger-app-events";

/**
 * 앱을 삭제한다. 그 앱을 구독한 프로젝트의 앱 이벤트 트리거를 먼저 떼고 끄며(`trigger-app-events.ts`), 금고의 자격 증명을 철회하고 삭제한다(7b-2).
 * 설치한 앱이 아니면 `false` 다.
 *
 * ⚠ 배포된 에이전트마다 두던 앱 이벤트 구독(8b)은 2026-11-18 에 프로젝트의 트리거로 옮겼다. 옛 표 `os.app_subscription` 은 `20261118004000` 이 지웠다.
 * ⚠ **도구 정책 줄은 삭제하지 않는다**(2026-11-08). 구성원도 앱을 삭제할 수 있으니, 삭제하면서 소유자가 건 「막기」 · 「승인 필요」가 사라지면 같은 번호로
 * 다시 설치해 한계를 벗는다. 정책을 삭제하는 길은 소유자의 도구 권한 창구(정하지 않음으로 되돌리기)뿐이다.
 */
export const removeApp = async (appId: string, config: KernelConfig): Promise<boolean> =>
{
    if ((await getApp(appId, config)) === undefined)
    {
        return false;
    }

    await detachTriggerAppEvents({ appId }, config);
    await forgetAppGrant(appId, config);
    await forgetAgentAccounts({ appId }, config);
    await forgetAppCredentials(appId, config);

    return uninstallApp(appId, config);
};
