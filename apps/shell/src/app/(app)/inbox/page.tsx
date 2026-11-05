import type { Metadata } from "next";

import { InboxList } from "@/components/inbox/InboxList";
import { ScreenFrame } from "@/components/screen/ScreenFrame";

export const metadata: Metadata = { title: "받은편지함" };

export default function Page()
{
    return (
        <ScreenFrame title="받은편지함">
            <InboxList />
        </ScreenFrame>
    );
}
