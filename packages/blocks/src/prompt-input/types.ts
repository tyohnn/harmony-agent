import type React from "react";

export interface PromptInputProps
{
    readonly placeholder?: string;

    /** 주면 제어 모드다 */
    readonly value?: string;
    readonly defaultValue?: string;
    readonly onValueChange?: (value: string) => void;

    readonly onSubmit?: () => void;

    /** 파일을 붙이는 버튼. 주지 않으면 그 위치가 서지 않는다 */
    readonly onAttach?: () => void;

    /**
     * 칸 전체를 잠근다.
     *
     * 승인을 기다리는 동안처럼 **지금은 말을 보낼 수 없는 경우**가 쓴다. 감추지 않고 잠그는 것은,
     * 감추면 칸이 있던 영역이 비어서 화면이 고장 난 것처럼 보이기 때문이다.
     */
    readonly disabled?: boolean;

    /** 칸 아래 왼쪽에 함께 서는 버튼들. 도구 선택기처럼 이 위치에만 있는 것을 호출부가 넣는다 */
    readonly tools?: React.ReactNode;

    /** 칸 아래 한 줄. 무엇이 어떻게 되는지 알리는 위치다 */
    readonly hint?: React.ReactNode;

    /** 처음 높이. 비우면 세 줄이다 */
    readonly rows?: number;

    readonly labels?: Partial<PromptInputLabels>;
    readonly className?: string;
}

export interface PromptInputLabels
{
    /**
     * 칸의 이름.
     *
     * ⚠ **안내 문구(placeholder)이 이름을 대신하지 못한다.** 글자를 적기 시작하면 사라지고, 화면
     *    낭독기는 그것을 이름으로 읽지 않는 경우가 있다. 칸 위에 라벨을 세우지 않는 구조라
     *    이름을 여기서 준다.
     */
    readonly input: string;

    readonly attach: string;
    readonly send: string;
    /** 보내는 키 두 세트. 칸 오른쪽에 그대로 선다 */
    readonly shortcut: readonly [string, string];
}
