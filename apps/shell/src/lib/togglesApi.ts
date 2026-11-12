import { Schema } from "effect";

import { paths } from "./paths";
import { ChannelToggles } from "./toggles";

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

/* 채널에서 하나를 켜거나 끄는 것은 Server Action 이다(`(app)/_lib/toggleActions.ts`, 2026-11-12). DM 의 목록 읽기와 켜고 끄기는 세션 · 첫 말 화면이 서버에서 읽고(`sessions/_lib`), `sessionActions.ts` 가 바꾼다 */
