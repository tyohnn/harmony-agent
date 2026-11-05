import { permanentRedirect } from "next/navigation";

import { paths } from "@/lib/paths";

/** 「예약됨」은 사이드바에서 빠졌다. 일정은 에이전트 › 배포의 일정과 실행 기록에서 본다. 옛 주소는 배포 목록으로 보낸다 */
export default function Page(): never
{
    permanentRedirect(paths.deployments());
}
