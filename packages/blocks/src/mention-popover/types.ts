import type { ReactNode } from "react";

/** 후보 한 줄. 같은 `group` 이 이어지면 한 그룹이고, 패키지의 첫 줄 위에 그 이름이 헤더로 선다. `group` 이 없으면 헤더를 세우지 않는다 */
export interface MentionPopoverItem
{
    readonly key: string;
    readonly label: string;
    /** 패키지의 헤더에 서는 이름. 없으면 헤더가 서지 않는다 */
    readonly group?: string;
    /** 줄 오른쪽에 흐리게 서는 설명(이름이 같은 후보를 구분하는 경로 등) */
    readonly detail?: string;
    /** 이름 앞의 작은 그림. 주지 않으면 이름의 첫 글자다 */
    readonly icon?: ReactNode;
    /** `muted` 면 흐리게 선다(선택하면 한 걸음 더 묻는 후보 등) */
    readonly tone?: "default" | "muted";
}

export interface MentionPopoverLabels
{
    /** 목록의 이름(`aria-label`) */
    readonly list: string;
}

export interface MentionPopoverProps
{
    /** 목록의 번호. 줄마다 `<번호>-<턴>` 이고 입력칸의 `aria-activedescendant` 가 가리킨다 */
    readonly id: string;
    readonly items: ReadonlyArray<MentionPopoverItem>;
    /** 키보드로 선택한 줄의 차례 */
    readonly highlight: number;
    /** 적는 `@` 가 선 줄의 왼쪽 위(감싼 상자 안의 좌표). 목록은 그 줄 바로 위에 선다. 주지 않으면 감싼 상자 위 왼쪽이다 */
    readonly anchor?: { readonly left: number; readonly top: number };
    /** 후보가 없을 때 서는 것 */
    readonly empty: ReactNode;
    readonly onPick: (item: MentionPopoverItem, index: number) => void;
    readonly labels?: Partial<MentionPopoverLabels>;
    readonly className?: string;
}
