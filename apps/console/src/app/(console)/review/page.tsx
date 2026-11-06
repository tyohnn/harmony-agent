import type { Metadata } from "next";

import { ReviewScreen } from "../_screens/ReviewScreen";

export const metadata: Metadata = { title: "심사" };

export default function Page()
{
    return <ReviewScreen />;
}
