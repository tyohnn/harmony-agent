import type { Metadata } from "next";

import "./globals.css";

import { ORG_RAIL_SCRIPT } from "@/lib/orgRailScript";

// tyohnn:begin fonts
// Fonts of loam: geist · inherit · geist-mono · pretendard (sans · heading · mono · hangul), self-hosted by next/font.
import { Geist, Geist_Mono } from "next/font/google";
import localFont from "next/font/local";

const fontGeist = Geist({ variable: "--font-sans-geist", display: "swap", adjustFontFallback: false, subsets: ["latin"] });
const fontGeistMono = Geist_Mono({ variable: "--font-mono-geist-mono", display: "swap", adjustFontFallback: false, subsets: ["latin"] });
const fontPretendard = localFont({
    variable: "--font-sans-pretendard", display: "swap", adjustFontFallback: false,
    src: [
        { path: "../../../../node_modules/pretendard/dist/web/static/woff2/Pretendard-Regular.woff2", weight: "400", style: "normal" },
        { path: "../../../../node_modules/pretendard/dist/web/static/woff2/Pretendard-Medium.woff2", weight: "500", style: "normal" },
        { path: "../../../../node_modules/pretendard/dist/web/static/woff2/Pretendard-SemiBold.woff2", weight: "600", style: "normal" },
        { path: "../../../../node_modules/pretendard/dist/web/static/woff2/Pretendard-Bold.woff2", weight: "700", style: "normal" },
    ],
});

// <html>: dark mode (`dark` belongs on <html>: layer-2 values resolve on :root) · font-sans · next/font variables
const tyohnnHtmlClassName = ["dark", "font-sans", fontGeist.variable, fontGeistMono.variable, fontPretendard.variable].join(" ");
// tyohnn:end fonts

export const metadata: Metadata =
{
    // 탭 제목은 「화면 · OS Playground」 한 모양이다. 화면은 앞말만 적는다
    title: { default: "OS Playground", template: "%s · OS Playground" },
    robots: { index: false, follow: false },
};

export default function RootLayout(
    { children }: Readonly<{ children: React.ReactNode }>,
)
{
    return (
        // ⚠ `suppressHydrationWarning` 은 첫 그림 전에 스크립트가 `<html>` 에 다는 `data-org-rail` 때문이다(`orgRailScript`)
        <html className={tyohnnHtmlClassName} lang="ko" suppressHydrationWarning>
            <head>
                <script dangerouslySetInnerHTML={{ __html: ORG_RAIL_SCRIPT }} />
            </head>
            <body className="bg-background text-foreground antialiased">
                {children}
            </body>
        </html>
    );
}
