import { Option, Schema } from "effect";

/**
 * 개발자 프로필(7c). 사람 하나에 하나이고, 커넥터와 앱 패키지는 프로필의 것이라 조직을 옮겨도 따라간다
 * (`docs/decisions/2026-11-05-앱-스토어는-커넥터-등록부와-ZIP-묶음과-개발자-프로필로-선다.md`).
 *
 * ⚠ 개인 · 사업자 확인은 칸(`verified`)만 두고 미룬다. 지금은 아무도 확인하지 않는다.
 */
export interface Publisher
{
    readonly id: string;
    /** 인증 어댑터의 사람 번호. 사람 하나에 프로필 하나다 */
    readonly userId: string;
    readonly displayName: string;
    readonly website?: string;
    readonly supportEmail?: string;
    readonly verified: boolean;
    readonly createdAt: string;
    readonly updatedAt: string;
}

export type NewPublisher = Omit<Publisher, "createdAt" | "updatedAt" | "verified"> & { readonly now: string };

const Input = Schema.Struct({
    displayName: Schema.String,
    website: Schema.optionalKey(Schema.String),
    supportEmail: Schema.optionalKey(Schema.String),
});

export type PublisherInput = { readonly displayName: string; readonly website?: string; readonly supportEmail?: string };

const decode = Schema.decodeUnknownOption(Input);

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const https = (url: string): boolean =>
{
    try
    {
        return new URL(url).protocol === "https:";
    }
    catch
    {
        return false;
    }
};

/** 프로필의 칸을 읽는다. 빈 칸은 뺀다. 읽지 못하면 이유를 해요체로 돌려준다 */
export const readPublisher = (input: unknown): { readonly ok: true; readonly value: PublisherInput } | { readonly ok: false; readonly reason: string } =>
{
    const decoded = decode(input);

    if (Option.isNone(decoded))
    {
        return { ok: false, reason: "표시 이름을 적어 주세요." };
    }

    const displayName = decoded.value.displayName.trim();
    const website = decoded.value.website?.trim() ?? "";
    const supportEmail = decoded.value.supportEmail?.trim() ?? "";

    if (displayName === "" || displayName.length > 60)
    {
        return { ok: false, reason: "표시 이름은 1자에서 60자 사이로 적어 주세요." };
    }

    if (website !== "" && !https(website))
    {
        return { ok: false, reason: "웹사이트는 https 로 시작해야 해요." };
    }

    if (supportEmail !== "" && !EMAIL.test(supportEmail))
    {
        return { ok: false, reason: "지원 메일의 모양을 확인해 주세요." };
    }

    return { ok: true, value: { displayName, ...(website === "" ? {} : { website }), ...(supportEmail === "" ? {} : { supportEmail }) } };
};
