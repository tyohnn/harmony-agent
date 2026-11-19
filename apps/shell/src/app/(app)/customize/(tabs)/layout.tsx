import type { ReactNode } from "react";

import { CustomizeFrame } from "@/components/customize/CustomizeFrame";

/** 팀 템플릿의 목록 화면이 쓰는 프레임. 상세 화면(`/customize/templates/<번호>` 등)은 이 그룹 밖이라 제 프레임을 쓴다 */
export default function CustomizeTabsLayout({ children }: { readonly children: ReactNode })
{
    return <CustomizeFrame>{children}</CustomizeFrame>;
}
