import type { SpeakerRef } from "@os-playground/session";

/**
 * 승인 카드를 누가 누르나(12b). 공유 스레드의 승인은 그 차례를 시작한 사람만 하고 서버가 막는다. 다른 사람에게는 단추 없이 기다리는
 * 중으로만 보인다.
 *
 * - `answer`: 단추를 세운다. 내가 시작한 차례이거나 사람 없이 시작한 차례(에이전트가 전한 메시지 · 일정 · 웹훅)다.
 * - `wait`: 남이 시작한 차례다. 그 사람의 이름과 기다리는 중을 보인다.
 * - `unknown`: 들어온 사람을 아직 읽지 못했다. 단추를 잠가 두고 읽으면 다시 그린다.
 */
export type ApprovalSide = "answer" | "wait" | "unknown";

export const approvalSide = (startedBy: SpeakerRef | undefined, viewer: string | undefined): ApprovalSide =>
{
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
