import type { Metadata } from "next";

import { ProfileScreen } from "../_screens/ProfileScreen";

export const metadata: Metadata = { title: "개발자 프로필" };

export default function Page()
{
    return <ProfileScreen />;
}
