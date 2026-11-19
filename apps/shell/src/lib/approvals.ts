import { personName, type SpeakerRef } from "@os-playground/session";

/**
 * 승인 카드를 누가 누르나(12b). 공유 스레드의 승인은 그 턴을 시작한 사람만 하고 서버가 막는다. 다른 사람에게는 단추 없이 기다리는
 * 중으로만 보인다.
 *
 * - `answer`: 단추를 세운다. 내가 시작한 턴이거나 사람 없이 시작한 턴(에이전트가 전한 메시지 · 스케줄러 · 웹훅)다.
 * - `wait`: 남이 시작한 턴이다. 그 사람의 이름과 기다리는 중을 보인다.
 * - `unknown`: 들어온 사람을 아직 읽지 못했다. 단추를 잠가 두고 읽으면 다시 그린다.
 * - `view`: 다른 사람이 만든 프로젝트의 대화다(2026-11-18). 누가 시작했든 단추 없이 보기만 한다. 승인은 만든 사람만 한다.
 */
export type ApprovalSide = "answer" | "wait" | "unknown" | "view";

export const approvalSide = (startedBy: SpeakerRef | undefined, viewer: string | undefined, viewOnly = false): ApprovalSide =>
{
    if (viewOnly)
    {
        return "view";
    }

    if (startedBy === undefined)
    {
        return "answer";
    }

    if (viewer === undefined)
    {
        return "unknown";
    }

    return startedBy.userId === viewer ? "answer" : "wait";
};

/**
 * 단추 대신 카드에 설 한 줄. 단추가 서면 `undefined` 다. `what` 은 승인 카드면 「승인」, 객관식 질문이면 「답」이다.
 */
export const approvalNote = (side: ApprovalSide, startedBy: SpeakerRef | undefined, what: "승인" | "답"): string | undefined =>
{
    switch (side)
    {
        case "view":
            return "보기만 할 수 있어요.";
        case "wait":
            return startedBy === undefined ? undefined : `${personName(startedBy.name)}의 ${what}을 기다리고 있어요.`;
        case "answer":
        case "unknown":
            return undefined;
    }
};
