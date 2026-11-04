import type { ReactNode } from "react";

import { AuthScreen } from "@os-playground/blocks/auth-screen";

/**
 * 로그인과 「허용되지 않은 계정」이 함께 쓰는 틀. 틀은 블록이 갖고 이 앱은 이름만 넘긴다.
 *
 * ⚠ **소개 문장을 두지 않는다.** 로그인 판의 제목과 단추가 할 일을 이미 말한다(`ux-writing` 「넣는 기준」).
 */
export function AuthShell({ children }: { readonly children: ReactNode })
{
    return (
        <AuthScreen
            brand={{ strong: "OS Playground", rest: "Agent" }}
        >
            {children}
        </AuthScreen>
    );
}
