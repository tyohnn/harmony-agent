import type { Metadata } from "next";

import { ConnectorsScreen } from "../_screens/ConnectorsScreen";

export const metadata: Metadata = { title: "커넥터" };

export default function Page()
{
    return <ConnectorsScreen />;
}
