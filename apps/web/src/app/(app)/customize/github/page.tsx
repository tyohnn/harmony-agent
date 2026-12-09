import { redirect } from "next/navigation";

import { paths } from "@/lib/paths";

/** 옛 사용자 지정 › 깃허브. 조직의 깃허브 앱은 앱 › 깃허브의 개요로 옮겼다(2026-12-09). 지난 링크와 즐겨찾기를 위해 그리로 보낸다 */
export default function GithubPage(): never
{
    redirect(paths.github());
}
