import type { Metadata } from "next";

import { PreviewDocument } from "@/components/drive/preview/PreviewDocument";

/**
 * 드라이브 문서의 미리 보기 프레임. 데이터를 읽지 않는 정적 문서이고, 셸이 메시지로 넘긴 바이트만 그린다.
 *
 * ⚠ 응답에는 `next.config.ts` 의 `headers` 가 `sandbox allow-scripts` CSP 를 건다. 주소로 바로 열어도 출처가 없는 문서로 선다.
 * ⚠ 프록시를 지나지 않는다(`src/proxy.ts` 의 matcher). 프레임은 세션이 필요 없고, 바이트는 셸이 드라이브 창구의 판정을 지나 받는다.
 */
export const metadata: Metadata = { title: "미리 보기" };

export default function DrivePreviewPage()
{
    return <PreviewDocument />;
}
