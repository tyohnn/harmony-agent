import { Suspense } from "react";
import type { Metadata } from "next";

import { BrowserLinkScreen } from "@/components/browser-link/BrowserLinkScreen";
import { PageTransition } from "@/components/screen/PageTransition";
import { ScreenFrame } from "@/components/screen/ScreenFrame";

import { loadBrowserLinks } from "./_lib/loadBrowserLinks";

export const metadata: Metadata = { title: "브라우저 연결" };

/** 브라우저 연결. 연결 코드를 만드는 양식은 프레임에 서고, 연결한 브라우저의 목록은 서버가 읽어 넘긴다 */
export default function Page()
{
    return (
        <PageTransition>
            <ScreenFrame title="브라우저 연결">
                <Suspense fallback={<BrowserLinkScreen view={null} />}>
                    <BrowserLinks />
                </Suspense>
            </ScreenFrame>
        </PageTransition>
    );
}

async function BrowserLinks()
{
    return <BrowserLinkScreen view={await loadBrowserLinks()} />;
}
