import { Schema } from "effect";

import { paths } from "./paths";
import { ChannelToggles, Toggles, type ToggleKind } from "./toggles";

/** 그 배포와의 DM 이 싣는 커넥터 · 스킬과 켜짐. 읽지 못하면 `undefined` 다 */
export const readToggles = async (instanceId?: string): Promise<Toggles | undefined> =>
{
    try
    {
        const response = await fetch(paths.togglesApi(instanceId));

        return response.ok ? Schema.decodeUnknownSync(Toggles)(await response.json()) : undefined;
    }
    catch
    {
        return undefined;
    }
};

/** 채널의 켜기 설정. 읽지 못하면 `undefined` 다 */
export const readChannelToggles = async (kind: "team" | "project", id: string): Promise<ChannelToggles | undefined> =>
{
    try
    {
        const response = await fetch(paths.channelTogglesApi(kind, id));

        return response.ok ? Schema.decodeUnknownSync(ChannelToggles)(await response.json()) : undefined;
    }
    catch
    {
        return undefined;
    }
};

/** 채널에서 하나를 켜거나 끈다. 받았으면 `true` 다 */
export const saveChannelToggle = async (kind: "team" | "project", id: string, item: { readonly kind: ToggleKind; readonly id: string }, on: boolean): Promise<boolean> =>
{
    try
    {
        const response = await fetch(paths.channelTogglesApi(kind, id), { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...item, on }) });

        return response.ok;
    }
    catch
    {
        return false;
    }
};

/** 그 배포와의 DM 에서 하나를 켜거나 끈다. 받았으면 `true` 다 */
export const saveToggle = async (instanceId: string, item: { readonly kind: ToggleKind; readonly id: string }, on: boolean): Promise<boolean> =>
{
    try
    {
        const response = await fetch(paths.togglesApi(), { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ instanceId, ...item, on }) });

        return response.ok;
    }
    catch
    {
        return false;
    }
};
