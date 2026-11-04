import { AppShell } from "./_components/AppShell";

/**
 * 셸을 쓰는 화면 전부의 레이아웃.
 *
 * ⚠ 로그인이 없다. 클론 코딩 단계(0~3)는 한 사람이 자기 컴퓨터에서 쓰는 창이고, 테넌트와 로그인은 DB 를
 *    설계하는 4단계에서 들어온다.
 */
export default function AppLayout({ children }: { readonly children: React.ReactNode })
{
    return <AppShell user={null}>{children}</AppShell>;
}
