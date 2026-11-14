import type { Answers, Decision, SessionEvent } from "@os-playground/session";

/**
 * 실물 세션과 녹화 재생이 함께 따르는 모양. 둘 다 이벤트를 `emit` 으로 내고, 승인이 필요하면 `ask` 로 사람의 답을 기다린다.
 *
 * ⚠ 사람의 첫 메시지(`user.said`)는 여기서 내지 않는다. 세션을 여는 쪽(`sessions.ts`)이 어느 길이든 같은 자리에서 낸다.
 */
export interface RunContext
{
    readonly prompt: string;
    readonly cwd: string;
    readonly emit: (event: SessionEvent, raw?: unknown) => void;
    readonly ask: (requestId: string) => Promise<Decision>;
    /** 에이전트의 객관식 질문(`question.asked`)에 사람이 답하기를 기다린다. 건너뛰었거나 멈췄으면 `undefined` 다 */
    readonly askQuestion: (requestId: string) => Promise<Answers | undefined>;
    /** 맡겨 둔 승인 질문을 이 턴의 기다림에서 뺀다(`slice.ts`). 그 뒤의 사람의 답은 다음 조각이 받는다 */
    readonly forget?: (requestId: string) => void;
    /** 이 턴의 신호. 사람이 멈추면 선다 */
    readonly signal: AbortSignal;
}
