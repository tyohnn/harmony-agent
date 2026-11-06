import type { Metadata } from "next";

import { SkillsScreen } from "../_components/SkillsScreen";

export const metadata: Metadata = { title: "스킬" };

export default function Page()
{
    return <SkillsScreen />;
}
