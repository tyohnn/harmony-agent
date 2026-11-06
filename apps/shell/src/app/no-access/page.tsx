import { redirect } from "next/navigation";

import { paths } from "@/lib/paths";

/** 예전 주소. 어느 조직의 구성원도 아닌 사람의 자리는 온보딩(`/welcome`)으로 옮겼다 */
export default function NoAccessPage(): never
{
    redirect(paths.welcome());
}
