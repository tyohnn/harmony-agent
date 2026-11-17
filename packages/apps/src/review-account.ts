import { Option, Schema } from "effect";

/**
 * 리뷰 계정(7c-3, ChatGPT 의 「Reviewer credentials」와 같다). 심사자가 앱에 들어가 테스트 케이스를 실행할 데모 계정이다.
 *
 * ⚠ **두 방식이다.** 아이디 · 비밀번호(로그인 주소 · 아이디 · 비밀번호, 워크스페이스 · 순서는 선택할 수 있다)와, 우리 심사용 메일(`OS_REVIEW_EMAIL`)을 개발자의
 *    데모 워크스페이스에 초대해 두는 메일 방식이다. 메일 방식은 심사용 메일이 정해져 있을 때만 선택할 수 있다.
 * ⚠ **봉인은 커널이 한다.** 여기는 읽고 판정만 한다. 비밀번호는 화면에 다시 내보내지 않으므로, 비운 채 저장하면 앞서 봉인한 비밀번호를 둔다(`mergeAccount`).
 * ⚠ 심사자가 읽는 텍스트는 `accountText` 하나다. 봉인 전의 옛 리뷰 계정(텍스트 한 줄)과 같은 위치에 선다.
 */
export const ReviewAccount = Schema.Struct({
    method: Schema.Literals(["password", "email"]),
    loginUrl: Schema.optionalKey(Schema.String),
    tenant: Schema.optionalKey(Schema.String),
    username: Schema.optionalKey(Schema.String),
    password: Schema.optionalKey(Schema.String),
    steps: Schema.optionalKey(Schema.String),
    /** 메일 방식: 심사용 메일을 데모 워크스페이스에 초대했다 */
    invited: Schema.optionalKey(Schema.Boolean),
});

export type ReviewAccount = typeof ReviewAccount.Type;

/** 화면에 다시 내보내는 리뷰 계정. 비밀번호는 담지 않고 저장됐는지만 적는다 */
export type ReviewAccountView = Omit<ReviewAccount, "password"> & { readonly hasPassword: boolean };

export const ACCOUNT_STEPS_LIMIT = 2000;

export const ACCOUNT_FIELD_LIMIT = 200;

export const ACCOUNT_URL_LIMIT = 2000;

export type AccountRead = { readonly ok: true; readonly value: ReviewAccount } | { readonly ok: false; readonly reason: string };

const trimmed = (value: string | undefined): string | undefined => (value === undefined || value.trim() === "" ? undefined : value.trim());

/** 화면이 보낸 리뷰 계정을 읽는다. 빈칸은 제거한다. 비밀번호를 비우면 `password` 가 없다(앞서 봉인한 것을 둘지는 `mergeAccount` 가 정한다) */
export const readReviewAccount = (input: unknown, reviewEmail: string | undefined): AccountRead =>
{
    const decoded = Schema.decodeUnknownOption(ReviewAccount)(input);

    if (Option.isNone(decoded))
    {
        return { ok: false, reason: "리뷰 계정을 읽지 못했어요. 다시 적어 주세요." };
    }

    const given = decoded.value;

    if (given.method === "email")
    {
        return reviewEmail === undefined
            ? { ok: false, reason: "아이디와 비밀번호 방식으로 적어 주세요." }
            : { ok: true, value: { method: "email", ...(given.invited === true ? { invited: true } : {}) } };
    }

    const value: ReviewAccount = {
        method: "password",
        ...Object.fromEntries((["loginUrl", "tenant", "username", "password", "steps"] as const).flatMap((key) =>
        {
            const text = key === "password" ? (given.password === "" ? undefined : given.password) : trimmed(given[key]);

            return text === undefined ? [] : [[key, text]];
        })),
    };

    if (value.loginUrl !== undefined && !value.loginUrl.startsWith("https://"))
    {
        return { ok: false, reason: "로그인 주소는 https:// 로 시작해 주세요." };
    }

    if (value.loginUrl !== undefined && value.loginUrl.length > ACCOUNT_URL_LIMIT)
    {
        return { ok: false, reason: `로그인 주소는 ${ACCOUNT_URL_LIMIT}자까지 적을 수 있어요.` };
    }

    if ([value.tenant, value.username, value.password].some((text) => text !== undefined && text.length > ACCOUNT_FIELD_LIMIT))
    {
        return { ok: false, reason: `워크스페이스 · 아이디 · 비밀번호는 ${ACCOUNT_FIELD_LIMIT}자까지 적을 수 있어요.` };
    }

    if (value.steps !== undefined && value.steps.length > ACCOUNT_STEPS_LIMIT)
    {
        return { ok: false, reason: `로그인 순서는 ${ACCOUNT_STEPS_LIMIT}자까지 적을 수 있어요.` };
    }

    return { ok: true, value };
};

/** 새로 적은 계정에 앞서 봉인한 비밀번호를 잇는다. 같은 방식이고 새 비밀번호를 비웠을 때만 잇는다 */
export const mergeAccount = (next: ReviewAccount, previous: ReviewAccount | undefined): ReviewAccount =>
    next.method === "password" && next.password === undefined && previous?.method === "password" && previous.password !== undefined
        ? { ...next, password: previous.password }
        : next;

/** 리뷰 계정에 빠진 것. 아이디 · 비밀번호 방식은 로그인 주소 · 아이디 · 비밀번호, 메일 방식은 초대했다는 확인이다 */
export const accountMissing = (account: Pick<ReviewAccount, "method" | "loginUrl" | "username" | "invited"> & { readonly password?: string; readonly hasPassword?: boolean } | undefined): string | undefined =>
{
    if (account === undefined)
    {
        return "리뷰 계정을 적어 주세요.";
    }

    if (account.method === "email")
    {
        return account.invited === true ? undefined : "심사용 메일을 데모 워크스페이스에 초대해 주세요.";
    }

    const missing = [account.loginUrl === undefined ? "로그인 주소" : undefined, account.username === undefined ? "아이디" : undefined, account.password === undefined && account.hasPassword !== true ? "비밀번호" : undefined]
        .filter((name): name is string => name !== undefined);

    return missing.length === 0 ? undefined : `리뷰 계정에 빈 칸이 있어요: ${missing.join(" · ")}`;
};

/** 화면에 다시 내보낼 모양. 비밀번호는 빼고 저장됐는지만 */
export const accountView = (account: ReviewAccount): ReviewAccountView =>
{
    const { password, ...rest } = account;

    return { ...rest, hasPassword: password !== undefined };
};

/** 심사자가 읽는 텍스트. 옛 리뷰 계정(텍스트 한 줄)과 같은 위치에 선다 */
export const accountText = (account: ReviewAccount, reviewEmail: string | undefined): string =>
    account.method === "email"
        ? `메일 로그인: ${reviewEmail ?? "심사용 메일"}을 워크스페이스에 초대해 뒀어요. 메일로 받은 링크나 코드로 들어가요.`
        : [
            `로그인 주소: ${account.loginUrl ?? ""}`,
            ...(account.tenant === undefined ? [] : [`워크스페이스: ${account.tenant}`]),
            `아이디: ${account.username ?? ""}`,
            `비밀번호: ${account.password ?? ""}`,
            ...(account.steps === undefined ? [] : [`로그인 순서:\n${account.steps}`]),
        ].join("\n");
