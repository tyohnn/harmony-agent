import { ViewTransition, type ReactNode } from "react";

/**
 * 화면 하나를 감싸는 View Transition. 화면을 옮기면 옛 화면이 엷어지며 나가고 새 화면이 조금 아래에서 떠오른다(`transitions.css` 의 `page-*`).
 *
 * ⚠ **화면의 맨 바깥에 둔다.** React 는 새로 들어온 조각 가운데 맨 위의 경계만 움직인다. 화면 프레임(`ScreenFrame` 등)의 안쪽에 두면
 *    프레임의 `div` 가 먼저 들어와 아무것도 움직이지 않는다.
 * ⚠ **레이아웃에 두지 않는다.** 레이아웃은 화면을 옮겨도 그대로라 들고 나는 일이 없다. 화면마다 제 프레임이 이것으로 감싼다.
 * ⚠ 들고 날 때만 움직인다(`default="none"`). 화면 안의 상태가 바뀌거나 값이 올 때는 움직이지 않는다.
 */
export function PageTransition({ children }: { readonly children: ReactNode })
{
    return <ViewTransition enter="page-enter" exit="page-exit" default="none">{children}</ViewTransition>;
}
