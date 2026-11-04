import { redirect } from "next/navigation";

import { paths } from "@/lib/paths";

/** 뿌리 주소. 세션 화면으로 보낸다 */
export default function RootPage()
{
    redirect(paths.home());
}
