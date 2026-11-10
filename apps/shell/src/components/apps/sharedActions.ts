import { externalLink, failure, initializeResult, reply, sharedViewAllows, type HostAction } from "@os-playground/apps";

import { initialMessages, type FrameSnapshot } from "./frameSync";
import { WIDGET_LABELS } from "./labels";
import { INLINE_MAX } from "./widgetActions";

/**
 * 공유한 화면(2026-11-10, 3a)이 다리로 청한 일을 받는 쪽. 대화 안의 화면(`widgetActions.ts`)과 달리 세션도 앱 서버도 없다.
 *
 * ⚠ **보기만 한다.** 무엇을 받는지는 도메인의 `sharedViewAllows` 가 정한다. 거절하는 요청에는 오류로 답하고, 답이 없는 알림(상태 저장 등)은 버린다.
 * ⚠ 바깥 링크는 앱이 적은 되돌아올 곳이어도 늘 사람에게 묻는다. 공유를 연 사람은 그 화면을 띄운 사람이 아니다.
 */
const INLINE_MIN = 96;

export interface SharedLive
{
    initialized: boolean;
}

export interface SharedContext
{
    readonly post: (message: unknown) => void;
    readonly live: SharedLive;
    readonly toolUseId: string;
    readonly tool: string;
    readonly meta: unknown;
    readonly permissions: Readonly<Record<string, Record<string, never>>>;
    readonly theme: "light" | "dark";
    readonly locale: string;
    readonly snapshot: FrameSnapshot;
    readonly setHeight: (height: number) => void;
    /** 바깥 링크를 열지 사람에게 묻는다 */
    readonly confirmLink: (url: string) => Promise<boolean>;
}

const idOf = (action: HostAction): string | number | undefined => ("id" in action ? action.id : undefined);

export const runSharedAction = async (action: HostAction, context: SharedContext): Promise<void> =>
{
    const { post, live } = context;
    const verdict = sharedViewAllows(action.kind);

    if (verdict === "deny")
    {
        const id = idOf(action);

        if (id !== undefined)
        {
            post(failure(id, -32000, WIDGET_LABELS.share.readOnly));
        }

        return;
    }

    switch (action.kind)
    {
        case "initialize":
            live.initialized = false;
            post(reply(action.id, initializeResult({
                toolUseId: context.toolUseId,
                tool: { name: context.tool },
                theme: context.theme,
                displayMode: "inline",
                maxHeight: INLINE_MAX,
                locale: context.locale,
                timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                permissions: context.permissions,
            })));

            return;
        case "initialized":
            live.initialized = true;

            for (const message of initialMessages(context.snapshot))
            {
                post(message);
            }

            return;
        case "ping":
            post(reply(action.id, {}));

            return;
        case "size":
            if (action.height !== undefined)
            {
                context.setHeight(Math.min(INLINE_MAX, Math.max(INLINE_MIN, Math.ceil(action.height))));
            }

            return;
        case "open-link":
        {
            const link = externalLink(action.url, context.meta, { redirect: false, returnUrl: window.location.href });

            if (link === undefined)
            {
                post(failure(action.id, -32602, "Invalid URL"));

                return;
            }

            const open = await context.confirmLink(link.url);

            if (open)
            {
                window.open(link.url, "_blank", "noopener,noreferrer");
            }

            post(open ? reply(action.id, {}) : failure(action.id, -32000, "The person did not open the link."));

            return;
        }
        default:
            return;
    }
};
