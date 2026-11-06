"use client";

import { use, type ReactNode } from "react";

import { AppFrame } from "./AppFrame";

export function AppFrameFromParams({ params, children }: { readonly params: Promise<{ appId: string }>; readonly children: ReactNode })
{
    return <AppFrame appId={use(params).appId}>{children}</AppFrame>;
}
