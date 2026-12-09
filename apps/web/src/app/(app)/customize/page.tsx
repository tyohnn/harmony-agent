import { redirect } from "next/navigation";

import { paths } from "@/lib/paths";

/** 「사용자 지정」의 처음은 기본 앱이다. 스킬 · 커넥터는 「앱」 한 곳으로(2026-11-16), 깃허브는 앱 › 깃허브로(2026-12-09) 옮겼다 */
export default function CustomizePage(): never
{
    redirect(paths.linkDefaults());
}
