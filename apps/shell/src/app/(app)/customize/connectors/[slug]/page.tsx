import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { ConnectorDetail } from "../../../apps/store/_components/ConnectorDetail";
import { ConnectorDetailPending } from "../../../apps/store/_components/StoreCardsPending";
import { loadConnector } from "../../../apps/_lib/loadConnectors";

export const metadata: Metadata = { title: "커넥터" };

/** `<Suspense>` 안의 서버 컴포넌트가 주소의 값을 기다려 커넥터와 연결 · 도구 권한을 함께 읽는다(`.claude/rules/data-fetching.md`) */
export default function Page({ params }: { readonly params: Promise<{ slug: string }> })
{
    return <PageTransition><Suspense fallback={<ConnectorDetailPending />}><Connector params={params} /></Suspense></PageTransition>;
}

async function Connector({ params }: { readonly params: Promise<{ slug: string }> })
{
    const { slug } = await params;

    return <ConnectorDetail page={await loadConnector(slug)} />;
}
