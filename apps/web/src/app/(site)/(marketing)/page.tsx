import Link from "next/link";

import { Badge } from "@os-playground/ui/components/badge";
import { buttonVariants } from "@os-playground/ui/components/button";
import { ArrowRight, Sparkles } from "@os-playground/ui/icons";

import { RELEASES } from "@/content/changelog";
import { newestFirst } from "@/content/collections";
import { LANDING, type LandingContent } from "@/content/landing";
import { siteLd } from "@/lib/discovery";
import { paths } from "@/lib/paths";
import { SITE_URL } from "@/lib/site";
import { SITE_INDEX } from "@/lib/siteIndex";

import { JsonLd } from "../_components/JsonLd";
import { Faq } from "../_components/landing/Faq";
import { PreviewRows, ProductWindow } from "../_components/landing/ProductWindow";

import "./landing.css";

/**
 * 첫 화면. 처음 온 사람이 이 제품이 무엇을 낫게 하는지 보고 시작하기로 넘어가면 된다. 차례는 제목과 제품 창 → 기능 → 세 걸음 →
 * 자주 묻는 질문 → 맺음이다.
 *
 * ⚠ **글은 `content/landing.ts` 하나에 있다.** 새 제품은 그 파일만 다시 써도 이 화면이 제 것이 된다(`/scaffold-fit` 5번). 이 파일과
 *    `landing.css` 는 짜임과 모양만 갖는다.
 * ⚠ **모두 빌드 때 굽는다.** 요청 값 · 조직의 데이터 · 시각을 읽지 않는다. 움직임은 CSS 만 쓰고(스크롤 타임라인), 줄인 움직임을
 *    고른 사람에게는 서지 않는다.
 */
const hrefOf = (target: "docs" | "login"): string => (target === "docs" ? paths.docs() : paths.login());

export default function LandingPage()
{
    const latest = newestFirst(RELEASES)[0];

    return (
        <div className="landing">
            <JsonLd data={siteLd(SITE_URL, SITE_INDEX.name, SITE_INDEX.description)} />
            <section className="landing-hero">
                <div aria-hidden className="landing-hero-glow" />
                <div aria-hidden className="landing-hero-grid" />
                <div className="landing-hero-inner">
                    {latest === undefined ? null : (
                        <Link href={paths.release(latest.version)} className="landing-rise">
                            <Badge variant="outline" className="landing-pill gap-1.5">
                                <Sparkles data-icon="inline-start" />
                                {latest.version} · {latest.title}
                                <ArrowRight data-icon="inline-end" />
                            </Badge>
                        </Link>
                    )}
                    <h1 className="landing-title landing-rise">
                        {LANDING.hero.title.map((line, index) => (
                            <span key={line} className={index === LANDING.hero.title.length - 1 ? "landing-title-accent" : undefined}>{line}</span>
                        ))}
                    </h1>
                    <p className="landing-lead landing-rise">{LANDING.hero.lead}</p>
                    <div className="landing-actions landing-rise">
                        <Link data-slot="button" className={buttonVariants({ size: "lg" })} href={hrefOf(LANDING.hero.primary.href)}>
                            {LANDING.hero.primary.label}<ArrowRight data-icon="inline-end" />
                        </Link>
                        <Link data-slot="button" className={buttonVariants({ size: "lg", variant: "outline" })} href={hrefOf(LANDING.hero.secondary.href)}>
                            {LANDING.hero.secondary.label}
                        </Link>
                    </div>
                </div>
                <div className="landing-stage">
                    <ProductWindow preview={LANDING.preview} />
                </div>
            </section>

            <Features features={LANDING.features} preview={LANDING.preview} />
            <Steps steps={LANDING.steps} />

            <section aria-labelledby="landing-faq" className="landing-section landing-faq-section">
                <h2 id="landing-faq" className="landing-heading landing-reveal">{LANDING.faq.title}</h2>
                <div className="landing-reveal">
                    <Faq items={LANDING.faq.items} />
                </div>
            </section>

            <section aria-labelledby="landing-closing" className="landing-section">
                <div className="landing-closing landing-reveal">
                    <div aria-hidden className="landing-closing-glow" />
                    <h2 id="landing-closing" className="landing-closing-title">{LANDING.closing.title}</h2>
                    <p className="landing-lead">{LANDING.closing.lead}</p>
                    <Link data-slot="button" className={buttonVariants({ size: "lg" })} href={hrefOf(LANDING.closing.cta.href)}>
                        {LANDING.closing.cta.label}<ArrowRight data-icon="inline-end" />
                    </Link>
                </div>
            </section>
        </div>
    );
}

/** 기능 칸. 첫 칸은 두 칸 너비로 서서 제품 창의 줄을 다시 보이고, 나머지는 아이콘과 두 줄이다 */
function Features({ features, preview }: { readonly features: LandingContent["features"]; readonly preview: LandingContent["preview"] })
{
    const [first, ...rest] = features.items;

    return (
        <section aria-labelledby="landing-features" className="landing-section">
            <div className="landing-section-head landing-reveal">
                <h2 id="landing-features" className="landing-heading">{features.title}</h2>
                <p className="landing-lead">{features.lead}</p>
            </div>
            <ul className="landing-bento">
                {first === undefined ? null : (
                    <li className="landing-card landing-card-wide landing-reveal">
                        <FeatureText item={first} />
                        <div inert className="landing-card-visual">
                            <PreviewRows rows={preview.rows.slice(0, 3)} />
                        </div>
                    </li>
                )}
                {rest.map((item) => (
                    <li key={item.title} className="landing-card landing-reveal">
                        <FeatureText item={item} />
                    </li>
                ))}
            </ul>
        </section>
    );
}

function FeatureText({ item }: { readonly item: LandingContent["features"]["items"][number] })
{
    const Icon = item.icon;

    return (
        <div className="landing-card-text">
            <span className="landing-card-icon"><Icon /></span>
            <h3 className="landing-card-title">{item.title}</h3>
            <p className="landing-card-body">{item.body}</p>
        </div>
    );
}

function Steps({ steps }: { readonly steps: LandingContent["steps"] })
{
    return (
        <section aria-labelledby="landing-steps" className="landing-section">
            <div className="landing-section-head landing-reveal">
                <h2 id="landing-steps" className="landing-heading">{steps.title}</h2>
            </div>
            <ol className="landing-steps">
                {steps.items.map((step, index) => (
                    <li key={step.title} className="landing-step landing-reveal">
                        <span aria-hidden className="landing-step-number">{String(index + 1).padStart(2, "0")}</span>
                        <h3 className="landing-card-title">{step.title}</h3>
                        <p className="landing-card-body">{step.body}</p>
                    </li>
                ))}
            </ol>
        </section>
    );
}
