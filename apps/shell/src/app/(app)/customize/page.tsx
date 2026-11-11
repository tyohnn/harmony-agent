import { redirect } from "next/navigation";

import { paths } from "@/lib/paths";

/** 「사용자 지정」의 처음은 스킬이다 */
export default function CustomizePage(): never
{
    redirect(paths.skills());
}
