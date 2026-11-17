import type { BackgroundRow, BackgroundRows } from "@os-playground/session";

/**
 * 백그라운드 작업이 화면에 서는 문구와 그룹 나누기. 실물 앱의 화면 사진(2026-11-05)을 따른다.
 *
 * - 대화의 칩: 「백그라운드 명령어 1개 완료, 2개 실행 중」
 * - 하위 에이전트 줄 아래의 아코디언: 「작업 24개」 뒤에 빨간 「1개 실패」, 그 안에 실행되는 것 · 실패한 것 · 「종료됨 21개」
 * - 접힌 도구 호출 그룹의 줄 수: 「+1230 −0」
 */

/**
 * 대화의 칩에 적을 문구. 이번 턴(`since` 뒤)에 백그라운드로 실행한 명령만 센다. 셀 것이 없으면 칩을 세우지 않는다.
 *
 * ⚠ 앞에서 실행된 셸 명령(`command`)과 하위 에이전트(`agent`)는 세지 않는다. 칩의 이름이 「백그라운드 명령어」라서 실행해 둔 작업만 센다.
 *    앞에서 실행된 명령까지 세면 셸을 한 번이라도 쓴 턴마다 칩이 선다. 실물이 무엇을 세는지는 사진으로 확인하지 못했다(추측).
 * ⚠ 턴은 완료 · 실패 · 실행 중이다. 멈춘 작업은 더 실행되지 않으므로 완료로 센다.
 */
export const backgroundChip = (rows: BackgroundRows, since = 0): string | undefined =>
{
    const launched = [...rows.running, ...rows.done].filter((row) => row.kind === "task" && row.startedAt >= since);
    const running = launched.filter((row) => row.status === "running").length;
    const failed = launched.filter((row) => row.status === "failed").length;
    const finished = launched.length - running - failed;
    const parts = [
        ...(finished > 0 ? [`${finished}개 완료`] : []),
        ...(failed > 0 ? [`${failed}개 실패`] : []),
        ...(running > 0 ? [`${running}개 실행 중`] : []),
    ];

    return parts.length === 0 ? undefined : `백그라운드 명령어 ${parts.join(", ")}`;
};

export interface ChildTasks
{
    /** 「작업 24개」 */
    readonly label: string;
    /** 「1개 실패」. 실패한 것이 없으면 비운다 */
    readonly failedLabel?: string;
    readonly running: ReadonlyArray<BackgroundRow>;
    readonly failed: ReadonlyArray<BackgroundRow>;
    /** 「종료됨」 아코디언 안에 접히는 것. 끝났거나 멈춘 것이다 */
    readonly ended: ReadonlyArray<BackgroundRow>;
}

/** 하위 에이전트가 실행한 작업을 아코디언의 세 칸으로 나눈다. 작업이 하나도 없으면 아코디언을 세우지 않는다 */
export const childTasks = (children: BackgroundRows | undefined): ChildTasks | undefined =>
{
    const total = children === undefined ? 0 : children.running.length + children.done.length;

    if (children === undefined || total === 0)
    {
        return undefined;
    }

    const failed = children.done.filter((row) => row.status === "failed");

    return {
        label: `작업 ${total}개`,
        ...(failed.length === 0 ? {} : { failedLabel: `${failed.length}개 실패` }),
        running: children.running,
        failed,
        ended: children.done.filter((row) => row.status !== "failed"),
    };
};

/**
 * 접힌 도구 호출 그룹 뒤의 줄 수. 0 은 적지 않되, 더한 줄이 있으면 뺀 줄이 0 이어도 「−0」을 함께 적는다(화면 사진 「+1230 −0」).
 */
export const lineCounts = ({ added, removed }: { readonly added: number; readonly removed: number }): { readonly added?: string; readonly removed?: string } => ({
    ...(added > 0 ? { added: `+${added}` } : {}),
    ...(added > 0 || removed > 0 ? { removed: `−${removed}` } : {}),
});
