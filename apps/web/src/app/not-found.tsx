import Link from "next/link";

import { EmptyState } from "@os-playground/blocks/empty-state";

import { paths } from "@/lib/paths";

/**
 * 없는 주소에 왔을 때의 자리.
 */
export default function NotFound()
{
    return (
        <EmptyState
            title="페이지를 찾을 수 없어요"
            action={<Link className="text-sm underline underline-offset-4" href={paths.home()}>처음으로 가기</Link>}
        />
    );
}
