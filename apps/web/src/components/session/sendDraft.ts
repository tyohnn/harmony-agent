import { sendMessageAction, startSessionWithDraftAction } from "@/app/(app)/_lib/sessionActions";
import * as api from "@/lib/sessionApi";

import { inTransition } from "./inTransition";

/**
 * 입력칸의 말을 보낸다. 첨부가 없으면 Server Action 이고, 있으면 브라우저가 창구를 그대로 호출한다.
 *
 * ⚠ 큰 몸 예외 — 서명한 업로드 주소로 옮길 몫. 첨부는 base64 로 몸에 실려 파일 하나가 20MB 까지라 액션의 몸 한도(1MB)와 Vercel 의 4.5MB 를 넘는다.
 *    `next.config.ts` 의 액션 몸 한도를 올리지 않는다.
 * ⚠ 보내지 못하면 `undefined` 다. 호출하는 쪽이 사람에게 보일 말을 선택한다.
 */
export const sendDraft = async (sessionId: string, draft: api.OutgoingDraft): Promise<"sent" | "queued" | undefined> =>
{
    if (draft.uploads.length > 0)
    {
        return api.sendMessage(sessionId, draft);
    }

    const sent = await inTransition(() => sendMessageAction(sessionId, draft));

    return sent.ok ? sent.value.result : undefined;
};

/** 첫 메시지로 새 세션을 연다. 세션 번호를 돌려준다. 첨부가 있으면 브라우저가 창구를 호출한다(위와 같은 이유) */
export const startDraft = async (draft: api.OutgoingDraft): Promise<string | undefined> =>
{
    if (draft.uploads.length > 0)
    {
        return api.startSession(draft);
    }

    const sent = await inTransition(() => startSessionWithDraftAction(draft));

    return sent.ok ? sent.value.id : undefined;
};
