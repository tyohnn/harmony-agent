import type { Metadata } from "next";

import { BrowserLinkScreen } from "@/components/browser-link/BrowserLinkScreen";
import { PageTransition } from "@/components/screen/PageTransition";

export const metadata: Metadata = { title: "브라우저 잇기" };

export default function Page()
{
    return <PageTransition><BrowserLinkScreen /></PageTransition>;
}
