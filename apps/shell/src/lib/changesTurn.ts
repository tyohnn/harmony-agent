import type { Turn } from "@os-playground/session";

export type ChangesTurn = Extract<Turn, { kind: "changes" }>;

/** 「변경 사항」 사이드 패널이 보일 차례. 누른 「바뀐 파일」 카드의 차례이고, 선택한 것이 없거나 사라졌으면 마지막 차례다 */
export const changesTurnOf = (turns: ReadonlyArray<Turn>, chosen: string | null): ChangesTurn | undefined =>
{
    const all = turns.filter((turn): turn is ChangesTurn => turn.kind === "changes");

    return all.find((turn) => turn.id === chosen) ?? all.at(-1);
};
