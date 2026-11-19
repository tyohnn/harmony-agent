import { disconnectApp, forgetAppCredentials } from "./app-auth/connect";
import { forgetAppGrant } from "./app-consent";
import { uninstallApp } from "./apps";
import { type KernelConfig } from "./config";
import { myInstallation } from "./installations";
import { detachTriggerAppEvents } from "./trigger-app-events";

/**
 * 앱을 실행 주체의 목록에서 뺀다(2026-11-18). 그 사람의 연결과 동의를 걷고, 그 조직에서 마지막으로 뺀 사람이면 남은 연결도 걷는다.
 * 그 앱을 구독한 프로젝트의 앱 이벤트 트리거는 먼저 떼고 끈다(`trigger-app-events.ts`). 추가한 앱이 아니면 `false` 다.
 *
 * ⚠ 배포된 에이전트마다 두던 앱 이벤트 구독(8b)은 2026-11-18 에 프로젝트의 트리거로 옮겼다. 옛 표 `os.app_subscription` 은 `20261119004000` 이 지웠다.
 * ⚠ **도구 정책 줄은 삭제하지 않는다**(2026-11-08). 구성원도 앱을 삭제할 수 있으니, 삭제하면서 소유자가 건 「막기」 · 「승인 필요」가 사라지면 같은 번호로
 * 다시 설치해 한계를 벗는다. 정책을 삭제하는 길은 소유자의 도구 권한 창구(정하지 않음으로 되돌리기)뿐이다.
 */
/** 앱 하나의 연결 · 동의 · 앱 이벤트 트리거를 모두 걷는다. 삭제와 조직 앱의 보관(`org-apps.ts`)이 함께 쓴다 */
export const forgetAppAccess = async (appId: string, config: KernelConfig): Promise<void> =>
{
    await detachTriggerAppEvents({ appId }, config);
    await forgetAppGrant(appId, config);
    await forgetAppCredentials(appId, config);
};

export const removeApp = async (appId: string, config: KernelConfig): Promise<boolean> =>
{
    const installation = await myInstallation(appId, config);

    if (installation === undefined)
    {
        return false;
    }

    // ⚠ 조직 앱의 등록 줄은 보관으로만 걷는다(`archiveOrgApp`). 그 밖의 앱은 그 조직에서 마지막으로 빼는 사람이 조직에 남은 동의 · 트리거 · 연결을 걷는다.
    //   구독을 끊는다고 앱에 알리려면 아직 추가한 앱이어야 해서 줄을 빼기 전에 걷는다
    const last = installation.source?.kind !== "org" && (await config.store.listAppInstallers(config.tenantId, appId)).every((row) => row.userId === installation.userId);

    if (last)
    {
        await forgetAppAccess(appId, config);
    }
    else
    {
        // ⚠ 앱은 사람마다 추가한다(2026-11-18). 다른 사람이 아직 쓰면 내 연결과 내 동의만 걷고, 다른 사람의 줄 · 연결 · 동의는 그대로다.
        //   프로젝트의 트리거는 그 프로젝트를 만든 사람의 앱으로 돌아(`trigger-app-events.ts`), 내가 만든 프로젝트의 그 앱 트리거만 뗀다
        await detachTriggerAppEvents({ appId, createdBy: installation.userId }, config);
        await disconnectApp(appId, config);
        await forgetAppGrant(appId, config);
    }

    return uninstallApp(appId, config);
};
