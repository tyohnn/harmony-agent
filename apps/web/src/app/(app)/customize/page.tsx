import { redirect } from "next/navigation";

import { paths } from "@/lib/paths";

/** 「사용자 지정」의 처음은 깃허브다. 스킬 · 커넥터는 「앱」 한 곳으로 옮겼다(2026-11-16) */
export default function CustomizePage(): never
{
    redirect(paths.github());
}
