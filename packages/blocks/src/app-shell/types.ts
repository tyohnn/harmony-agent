import type React from "react";

import type { IconComponent } from "@os-playground/ui/icons/names";

/**
 * 사이드바 항목 하나.
 *
 * ⚠ **주소를 문자열로 받지 않고 링크 요소를 받는다.** 블록은 Next 를 모르므로(`CLAUDE.md` 「역할과 경계」)
 *    `next/link` 를 여기서 호출할 수 없다. 앱이 `render={<Link href={...} />}` 로 넘기고 블록은 그 위치에
 *    끼운다 — Base UI 의 `render` 규약과 같은 모양이다.
 */
export interface AppShellNavItem
{
    readonly label: string;
    /** 지금 이 항목의 화면에 있는지를 판정하는 기준. 하위 화면까지 이 항목으로 묶인다 */
    readonly base: string;
    readonly icon: IconComponent;
    /** 이 항목을 그릴 요소. 앱이 `<Link href={...} />` 를 넘긴다 */
    readonly render: React.ReactElement;

    /**
     * 이 항목 아래에 서는 항목들.
     *
     * ⚠ **주소의 계층이 아니라 화면의 그룹이다.** 아래 항목의 `base` 가 위 항목의 `base` 로 시작할
     *    필요가 없다 — 「실행」은 `/runs` 이지만 사람에게는 「에이전트」 안의 일이다. 주소를 굳이 맞추면
     *    지난 링크가 깨지고, 그 값을 치를 이유가 화면의 그룹 하나뿐이다.
     *
     * ⚠ **두 겹까지다.** 세 겹이 필요해지면 그것은 메뉴가 아니라 화면 안의 항해다.
     */
    readonly children?: ReadonlyArray<AppShellNavItem>;
}

/** 사이드바 헤더의 브랜드 한 줄 */
export interface AppShellBrand
{
    /**
     * 네모 안에 들어가는 한 글자.
     *
     * ⚠ 글자 대신 조각도 받는다. 이름이 요청 시점 값(들어온 사람의 조직)이면 앱이 `<Suspense>` 로 감싼 조각을 넘기고, 기다리는 동안
     *    그 위치에 `PendingText` 를 세운다. 셸의 나머지는 이름을 기다리지 않는다.
     */
    readonly mark: React.ReactNode;
    /** 접히면 사라지는 이름. `mark` 와 같은 이유로 조각도 받는다 */
    readonly name: React.ReactNode;
    /** 이름을 감쌀 요소. 앱이 `<Link href={...} />` 를 넘긴다 */
    readonly render: React.ReactElement<React.AnchorHTMLAttributes<HTMLAnchorElement>>;
}

/** 지금 주소를 아는 두 조각이 함께 받는 것 */
export interface AppShellNavProps
{
    readonly groups: ReadonlyArray<ReadonlyArray<AppShellNavItem>>;
    /** 지금 주소. 빈 문자열이면 아무 항목도 켜지지 않는다 */
    readonly pathname: string;
}

export interface AppShellTitleProps extends AppShellNavProps
{
    readonly labels?: Partial<AppShellLabels>;
}

export interface AppShellProps
{
    readonly brand: AppShellBrand;
    /** 그룹마다 사이에 구분선이 선다. 기다리는 동안 그릴 목록을 셸이 이것으로 만든다 */
    readonly groups: ReadonlyArray<ReadonlyArray<AppShellNavItem>>;
    /**
     * 지금 주소를 아는 항목 목록. 앱이 `usePathname()` 을 읽어 `<AppShellNav>` 를 넘긴다.
     *
     * ⚠ **셸이 이것을 `<Suspense>` 로 감싼다.** 주소는 요청 시점 값이라 경계가 없으면 동적 라우트의
     *    프리렌더가 실패한다. 경계를 셸이 갖는 이유는 기다리는 동안 그릴 모습도 셸의 것이기 때문이다.
     */
    readonly nav: React.ReactNode;
    /** 상단 띠의 현재 위치. 앱이 `<AppShellTitle>` 을 넘긴다. 같은 이유로 셸이 감싼다 */
    readonly title: React.ReactNode;
    /** 사이드바 아래에 서는 계정 영역. 앱이 `<Suspense>` 로 감싸 넘긴다. 앱이 계정 영역를 사이드바 밖에 두면 비운다 */
    readonly user?: React.ReactNode;

    /**
     * 사이드바 헤더 바로 아래의 도구 줄. 찾기(⌘K)와 만들기처럼 **어느 화면에서든 같은 위치에 서는 것**을 앱이 넘긴다.
     *
     * ⚠ 위 띠에 두지 않는다. 위 띠는 위치와 여닫는 버튼만 갖는다(`AppShell` 의 헤더 주석). 사이드바는 「어디로 가나」를,
     *    이 줄은 「어디서든 하는 일」을 맡는다. 접힌 사이드바에서는 앱이 아이콘만 남긴다.
     */
    readonly tools?: React.ReactNode;

    /**
     * 사이드바 발치의 메뉴(설정 · 문서처럼 가끔 가는 곳). 계정 영역 바로 위에 선다. `groups` 와 같은 모양이고,
     * 기다리는 동안 이것으로 아무것도 켜지 않은 목록을 그린다.
     */
    readonly footerGroups?: ReadonlyArray<ReadonlyArray<AppShellNavItem>>;
    /** 발치 메뉴 가운데 지금 주소를 아는 것. `nav` 와 같은 이유로 셸이 `<Suspense>` 로 감싼다 */
    readonly footerNav?: React.ReactNode;
    readonly children: React.ReactNode;

    /**
     * 본문이 셸의 프레임을 쓰는가.
     *
     * - `well`(기본) — 상단 띠가 서고 본문이 가운데 우물 안에 든다. 목록과 상세처럼 **화면 하나가
     *   한 덩이인** 위치의 모양이다.
     * - `full` — 띠도 우물도 없고 본문이 남은 위치를 통째로 쓴다. **기둥마다 제 헤더를 갖는**
     *   화면이 쓴다. 대화와 산출물과 상태가 나란히 서는 위치가 그렇고, 셸이 그 위에 띠를 하나 더
     *   그으면 어느 헤더가 어느 기둥의 것인지 읽히지 않는다.
     *
     * ⚠ **`full` 이면 사이드바 여닫기도 본문이 갖는다.** 셸이 띠를 그리지 않으므로 `SidebarTrigger`
     *    를 둘 위치가 본문뿐이다. 두지 않으면 접은 사이드바를 다시 펼 방법이 사라진다.
     *
     * ⚠ **`full` 이면 문서가 구르지 않는다.** 셸이 화면 높이에 묶이므로 넘치는 것은 본문이 제 안에서
     *    굴려야 한다. 굴리지 않으면 넘친 만큼 잘린다.
     */
    readonly layout?: "well" | "full";

    /**
     * 셸이 어디에 서는가.
     *
     * - `floating`(기본) — 화면에 묶이고, 사이드바와 본문이 바닥 위의 버전 둘로 선다.
     * - `framed` — 앱이 그린 버전 하나 안에 선다(Slack 의 배치: 위 띠 · 레일은 버전 밖, 사이드바와 본문은 한 버전). 사이드바는 버전의 왼쪽에
     *   테두리 한 줄로 붙고, 높이는 버전을 따른다. 버전의 테두리와 모서리는 앱이 그린다.
     */
    readonly frame?: "floating" | "framed";

    readonly labels?: Partial<AppShellLabels>;
    readonly className?: string;
}

export interface AppShellLabels
{
    /** 어느 항목에도 서 있지 않을 때 상단 띠에 적을 말 */
    readonly fallbackTitle: string;
    readonly signOut: string;
}

/** form 의 action 에 그대로 담기는 서버 액션. 블록은 그것이 무엇을 하는지 모른다 */
export type SignOutAction = (formData: FormData) => void | Promise<void>;

/**
 * 계정이 오기 전에는 `loading` 으로 세운다. 이름 위치만 막대이고 「로그아웃」 버튼은 같은 위치에 꺼진 채 선다.
 */
export type AppShellAccountProps =
    | AppShellAccountReady
    | { readonly loading: true; readonly labels?: Partial<AppShellLabels> };

export interface AppShellAccountReady
{
    readonly loading?: false;
    /** 지금 들어와 있는 계정. 앱이 세션에서 읽어 넘긴다 */
    readonly email: string;
    /** 사람이 정한 이름. 있으면 이메일 대신 적는다. 없으면 이메일이 그 위치에 선다 */
    readonly name?: string;
    /**
     * 어느 조직으로 들어와 있는지 한 줄. 여러 조직을 오가는 사람에게만 뜻이 있어서 주지 않으면 서지 않는다.
     * ⚠ 앱 이름을 넣지 않는다. 사이드바 헤더가 이미 앱 이름이다
     */
    readonly org?: string;
    readonly onSignOut: SignOutAction;
    readonly labels?: Partial<AppShellLabels>;
}
