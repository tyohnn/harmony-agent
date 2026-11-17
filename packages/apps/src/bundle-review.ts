import type { TestCase } from "./submission";

/**
 * 패키지가 정하는 리뷰와 게시의 칸(ChatGPT 의 제출과 같다). `plugin.json` 의 `extensions["com.openai"].review` 와 `.publication` 을 그대로 읽는다
 * (<https://developers.openai.com/plugins/deploy/submission>). ChatGPT 용으로 만든 ZIP 이 고치지 않고 올라와야 해서 우리 칸에 두지 않는다.
 *
 * ⚠ **케이스는 모자라거나 칸이 비어도 ZIP 이 올라간다.** ChatGPT 도 덜 된 목록을 받고 제출에서 막는다. 막는 일은 `reviewInfoOf` 가 한다.
 * ⚠ **리뷰 계정은 패키지에 두지 않는다.** `test_credentials` · `reviewer_instructions` 가 있으면 거절한다. 계정은 제출 화면에서만 받아 봉인한다.
 * ⚠ 나라와 번역은 적어 두고 보이기만 한다. 스토어는 아직 나라로 거르지 않고 번역으로 텍스트를 바꾸지 않는다(ChatGPT 도 번역은 아직 표시에 쓰지 않는다).
 */
export interface Translation
{
    readonly subtitle?: string;
    readonly description?: string;
}

export interface BundlePublication
{
    /** 받을 나라(대문자 두 글자). 비어 있으면 나라 제한이 없다 */
    readonly countries: ReadonlyArray<string>;
    /** 로캘 → 부제 · 설명 */
    readonly translations: Readonly<Record<string, Translation>>;
    readonly releaseNotes?: string;
    readonly demoRecordingUrl?: string;
}

export interface BundleReview
{
    readonly positive: ReadonlyArray<TestCase>;
    readonly negative: ReadonlyArray<TestCase>;
}

export interface ReviewPackageIssue
{
    readonly field: string;
    readonly reason: string;
}

/** 번역의 부제는 한 줄 30자, 설명은 4000자까지(ChatGPT 와 같다) */
export const SUBTITLE_LIMIT = 30;

export const TRANSLATION_DESCRIPTION_LIMIT = 4000;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

const str = (value: unknown): string | undefined => (typeof value === "string" && value.trim() !== "" ? value.trim() : undefined);

const tools = (value: unknown): string | undefined =>
{
    const names = Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter((item) => item !== "") : [];

    return names.length === 0 ? str(value) : names.join(", ");
};

const casesOf = (value: unknown, kind: "positive" | "negative"): ReadonlyArray<TestCase> =>
    (Array.isArray(value) ? value : []).filter(isRecord).map((entry) =>
    {
        const description = str(entry.description);
        const tool = kind === "positive" ? tools(entry.tools_triggered) : undefined;

        return {
            ...(description === undefined ? {} : { description }),
            prompt: str(entry.prompt) ?? "",
            ...(tool === undefined ? {} : { tool }),
            expected: kind === "positive" ? str(entry.expected_behavior) ?? "" : "",
        };
    });

const PREFIX = "extensions.com.openai";

/** `com.openai` 칸에서 리뷰와 게시의 칸을 읽는다. 걸린 것은 `issues` 에 더한다 */
export const readReviewPackage = (openai: Readonly<Record<string, unknown>>, issues: Array<ReviewPackageIssue>): { readonly review: BundleReview; readonly publication: BundlePublication } =>
{
    const review = isRecord(openai.review) ? openai.review : {};
    const publication = isRecord(openai.publication) ? openai.publication : {};
    const testCases = isRecord(review.test_cases) ? review.test_cases : {};

    for (const key of ["test_credentials", "reviewer_instructions"])
    {
        if (review[key] !== undefined)
        {
            issues.push({ field: `${PREFIX}.review.${key}`, reason: "리뷰 계정은 패키지에 두지 말고 제출 화면에 적어 주세요." });
        }
    }

    const demo = str(review.demo_recording_url);

    if (demo !== undefined && !demo.startsWith("https://"))
    {
        issues.push({ field: `${PREFIX}.review.demo_recording_url`, reason: "영상 주소는 https 로 시작해야 해요." });
    }

    const rawCountries = publication.countries;
    const countries = Array.isArray(rawCountries) ? rawCountries.filter((item): item is string => typeof item === "string") : [];

    if (rawCountries !== undefined && rawCountries !== null && !Array.isArray(rawCountries))
    {
        issues.push({ field: `${PREFIX}.publication.countries`, reason: "나라는 [\"KR\", \"US\"] 처럼 목록으로 적어 주세요." });
    }

    const unknown = (Array.isArray(rawCountries) ? rawCountries : []).filter((item) => typeof item !== "string" || !/^[A-Z]{2}$/.test(item));

    if (unknown.length > 0)
    {
        issues.push({ field: `${PREFIX}.publication.countries`, reason: `대문자 두 글자 나라 코드로 적어 주세요: ${unknown.map(String).join(", ")}` });
    }

    const translations: Record<string, Translation> = {};

    for (const [locale, entry] of Object.entries(isRecord(publication.translations) ? publication.translations : {}))
    {
        if (!isRecord(entry))
        {
            continue;
        }

        const subtitle = str(entry.subtitle);
        const description = str(entry.description);

        if (subtitle !== undefined && (subtitle.length > SUBTITLE_LIMIT || subtitle.includes("\n")))
        {
            issues.push({ field: `${PREFIX}.publication.translations.${locale}.subtitle`, reason: `부제는 한 줄 ${SUBTITLE_LIMIT}자까지예요.` });
        }

        if (description !== undefined && description.length > TRANSLATION_DESCRIPTION_LIMIT)
        {
            issues.push({ field: `${PREFIX}.publication.translations.${locale}.description`, reason: `설명은 ${TRANSLATION_DESCRIPTION_LIMIT}자까지예요.` });
        }

        translations[locale] = { ...(subtitle === undefined ? {} : { subtitle }), ...(description === undefined ? {} : { description }) };
    }

    const releaseNotes = str(publication.release_notes);

    return {
        review: { positive: casesOf(testCases.positive, "positive"), negative: casesOf(testCases.negative, "negative") },
        publication: {
            countries: unknown.length > 0 ? [] : [...new Set(countries)],
            translations,
            ...(releaseNotes === undefined ? {} : { releaseNotes }),
            ...(demo === undefined ? {} : { demoRecordingUrl: demo }),
        },
    };
};
