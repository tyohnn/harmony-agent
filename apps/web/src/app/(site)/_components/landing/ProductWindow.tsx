import { Badge } from "@os-playground/ui/components/badge";

import type { LandingContent } from "@/content/landing";

/**
 * 첫 화면의 제품 창. 스크린숏 대신 앱의 모양을 컴포넌트로 그린다(사이드바 · 화면 제목 · 목록의 줄).
 *
 * ⚠ **그림이다.** 누를 수 없게 `inert` 로 막고, 스크린리더에는 `figure` 의 이름 하나만 들린다. 글은 `content/landing.ts` 의
 *    `preview` 에서 오므로 제품의 화면을 바꾸면 그 칸도 함께 고친다.
 * ⚠ 앱의 셸 컴포넌트를 부르지 않는다. 셸은 로그인한 사람의 데이터를 읽는 자리라서 공개 화면에 세우지 않는다.
 */
export function ProductWindow({ preview }: { readonly preview: LandingContent["preview"] })
{
    return (
        <figure aria-label={preview.label} className="landing-window">
            <div inert className="landing-window-frame">
                <div className="landing-window-bar">
                    <span className="landing-window-dot" />
                    <span className="landing-window-dot" />
                    <span className="landing-window-dot" />
                </div>
                <div className="landing-window-body">
                    <nav className="landing-window-nav">
                        {preview.nav.map((item, index) => (
                            <span key={item} data-active={index === 0 ? "" : undefined} className="landing-window-nav-item">{item}</span>
                        ))}
                    </nav>
                    <div className="landing-window-main">
                        <p className="landing-window-heading">{preview.heading}</p>
                        <PreviewRows rows={preview.rows} />
                    </div>
                </div>
            </div>
        </figure>
    );
}

/** 목록의 줄. 기능 칸의 넓은 카드도 같은 줄을 다시 보인다 */
export function PreviewRows({ rows }: { readonly rows: LandingContent["preview"]["rows"] })
{
    return (
        <ul className="landing-rows">
            {rows.map((row) => (
                <li key={row.title} className="landing-row">
                    <span className="landing-row-text">
                        <span className="landing-row-title">{row.title}</span>
                        <span className="landing-row-meta">{row.meta}</span>
                    </span>
                    {row.badge === undefined ? null : <Badge variant="outline">{row.badge}</Badge>}
                </li>
            ))}
        </ul>
    );
}
