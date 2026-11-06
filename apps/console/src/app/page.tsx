import { redirect } from "next/navigation";

import { paths } from "@/lib/paths";

/** 콘솔의 첫 화면은 내 앱이다 */
export default function Page(): never
{
    redirect(paths.home());
}
