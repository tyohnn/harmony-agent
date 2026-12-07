/**
 * 줄 선택의 순수 규칙. 선택한 줄의 번호 집합을 갈아 끼우는 함수만 둔다.
 *
 * ⚠ 목록이 바뀌어 사라진 줄은 선택한 채로 두지 않는다(`prune`). 보관한 줄을 다시 보관하려는 일을 막는다.
 */
export const toggleId = (selected: ReadonlySet<string>, id: string): ReadonlySet<string> =>
{
    const next = new Set(selected);

    if (!next.delete(id))
    {
        next.add(id);
    }

    return next;
};

export type Checked = boolean | "mixed";

/** 머리 칸의 모양: 보이는 줄을 모두 선택했으면 켜짐, 일부면 섞임 */
export const headerState = (selected: ReadonlySet<string>, visible: ReadonlyArray<string>): Checked =>
{
    const count = visible.filter((id) => selected.has(id)).length;

    return count === 0 ? false : count === visible.length ? true : "mixed";
};

/** 머리 칸을 누르면 모두 선택하고, 이미 모두 선택했으면 모두 푼다 */
export const toggleAll = (selected: ReadonlySet<string>, visible: ReadonlyArray<string>): ReadonlySet<string> =>
    headerState(selected, visible) === true ? new Set() : new Set(visible);

export const prune = (selected: ReadonlySet<string>, visible: ReadonlyArray<string>): ReadonlySet<string> =>
{
    const keep = visible.filter((id) => selected.has(id));

    return keep.length === selected.size ? selected : new Set(keep);
};
