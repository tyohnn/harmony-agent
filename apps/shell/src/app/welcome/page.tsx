import type { Metadata } from "next";

import { Welcome } from "./Welcome";

export const metadata: Metadata = { title: "시작하기" };

/** 온보딩. 셸 밖의 화면이다. 들어왔지만 어느 조직의 구성원도 아닌 사람이 온다 */
export default function WelcomePage()
{
    return <Welcome />;
}
