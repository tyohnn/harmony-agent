import { holderPerson, profileToolOf, readProfile, type AppManifest, type CredentialHolder } from "@os-playground/apps";

import { appToolList, withClient } from "../apps";
import { type KernelConfig } from "../config";
import { loggedAs } from "../failure";

/**
 * 연결한 계정. 그 주인의 줄의 토큰으로 `openai/profile` 이 붙은 읽기 전용 도구를 호출해 읽는다. 없거나 실패하면 `undefined` 다.
 *
 * ⚠ 계정은 화면에 이름을 보이는 데만 쓴다. 토큰의 주인을 판정하는 데 쓰지 않는다. 주인은 금고의 줄이 정한다.
 */
export const connectedAccount = async (app: AppManifest, holder: CredentialHolder, config: KernelConfig): Promise<{ readonly id: string; readonly label: string } | undefined> =>
{
    const person = holderPerson(holder);
    const scoped: KernelConfig = person === undefined ? config : { ...config, runner: { kind: "person", userId: person } };
    const listed = await appToolList(app, scoped);
    const tool = listed.ok ? profileToolOf(listed.value) : undefined;

    if (tool === undefined)
    {
        return undefined;
    }

    const profile = await withClient(app, scoped, async (client) => readProfile(await client.callTool({ name: tool.name, arguments: {} }))).catch(loggedAs(`앱 계정의 프로필을 읽지 못했어요(${app.id})`, undefined));

    return profile === undefined ? undefined : { id: profile.id, label: profile.label };
};
