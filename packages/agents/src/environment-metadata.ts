import { Schema } from "effect";

/**
 * 환경의 호스팅과 메타데이터. Console 의 만들기 양식(Hosting 「Cloud | Self-hosted」 · Metadata 「Key-value pairs」)에서 온 두 칸이다.
 *
 * ⚠ **호스팅은 만든 뒤에 바꾸지 못한다**(Console 의 「Can't be changed after creation」). 고치는 쪽(`updateEnvironment`)이 막는다.
 * ⚠ **지금 컴퓨터(로컬 어댑터)는 호스팅을 기록만 한다.** 직접 호스팅이라고 적어도 컴퓨터는 같은 방식으로 뜬다.
 * ⚠ 메타데이터는 사람의 기록용이고 에이전트에게 보이지 않는다(Managed Agents 와 같다). 열쇠는 소문자로 겹쳐도 같은 열쇠로 본다.
 * ⚠ 열쇠가 없는 줄과 겹치는 열쇠는 `Record` 로 담을 수 없어서, 양식의 줄(순서가 있는 쌍)을 `metadataEntryIssues` 로 먼저 잰다.
 */
export const HOSTINGS = ["cloud", "self_hosted"] as const;

export type Hosting = (typeof HOSTINGS)[number];

export const Hostings = Schema.Literals(HOSTINGS);

export const Metadata = Schema.Record(Schema.String, Schema.String);

export type Metadata = typeof Metadata.Type;

/** Managed Agents 의 메타데이터 한도: 쌍 16개 · 열쇠 64자 · 값 512자 */
export const METADATA_LIMIT = 16;

export const METADATA_KEY_LIMIT = 64;

export const METADATA_VALUE_LIMIT = 512;

/** 열쇠는 영문 · 숫자로 시작하고 영문 · 숫자 · `_ . : -` 만 쓴다 */
const KEY = /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/;

export type MetadataIssueKind = "empty_metadata_key" | "invalid_metadata_key" | "duplicate_metadata_key" | "metadata_value_too_long" | "too_many_metadata";

/** 줄 하나의 고칠 곳. `index` 는 쌍의 차례이고, 줄 수를 넘은 것은 `-1` 이다 */
export interface MetadataEntryIssue
{
    readonly kind: MetadataIssueKind;
    readonly index: number;
}

/** 순서가 있는 쌍의 고칠 곳. 겹치는 열쇠는 뒤의 것에 건다 */
export const metadataEntryIssues = (entries: ReadonlyArray<readonly [string, string]>): ReadonlyArray<MetadataEntryIssue> =>
{
    const seen = new Set<string>();
    const rows = entries.flatMap(([key, value], index): ReadonlyArray<MetadataEntryIssue> =>
    {
        if (key.trim() === "")
        {
            return [{ kind: "empty_metadata_key", index }];
        }

        if (key.length > METADATA_KEY_LIMIT || !KEY.test(key))
        {
            return [{ kind: "invalid_metadata_key", index }];
        }

        const lower = key.toLowerCase();
        const again = seen.has(lower);

        seen.add(lower);

        if (again)
        {
            return [{ kind: "duplicate_metadata_key", index }];
        }

        return value.length > METADATA_VALUE_LIMIT ? [{ kind: "metadata_value_too_long", index }] : [];
    });

    return entries.length > METADATA_LIMIT ? [...rows, { kind: "too_many_metadata", index: -1 }] : rows;
};
