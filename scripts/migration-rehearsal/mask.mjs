/**
 * 스냅샷의 개인정보 마스킹. 순수 함수이고 salt 는 호출하는 쪽이 스냅샷마다 새로 뽑는다
 */

import { createHash } from "node:crypto";

// ---------------------------------------------------------------------------------------------------------------------------------
// 개인정보 마스킹
// ---------------------------------------------------------------------------------------------------------------------------------

const CLASSES = [
    { test: (code) => code >= 0x30 && code <= 0x39, base: 0x30, size: 10 },
    { test: (code) => code >= 0x61 && code <= 0x7a, base: 0x61, size: 26 },
    { test: (code) => code >= 0x41 && code <= 0x5a, base: 0x41, size: 26 },
    { test: (code) => code >= 0xac00 && code <= 0xd7a3, base: 0xac00, size: 11172 },
];

/**
 * 날짜 · 연월 · 시각 꼴의 문자열. 청구월(`2026-09`) 같은 칸에 형식 CHECK 가 걸려 있어 숫자를 바꾸면 달이 13이 된다.
 * 날짜는 사람을 가리키지 않으므로 그대로 둔다
 */
const CALENDAR = /^\d{4}-\d{2}(-\d{2}([ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?([+-]\d{2}(:?\d{2})?|Z)?)?)?$/;

/**
 * 문자열 하나를 같은 꼴의 다른 값으로 바꾼다. 같은 값은 같은 salt 에서 항상 같은 값이 되어 이메일로 잇는 관계와 유일 제약이
 * 살아남는다. 길이를 지키고 숫자는 숫자로, 영문은 같은 대소문자로, 한글 음절은 한글 음절로 바꾸며 기호와 공백은 그 위치에 둔다.
 * 바뀐 글자는 원래 글자와 항상 다르다. 그 밖의 글자(한자 · 가나 등)는 `x` 가 된다
 */
export const maskString = (value, salt) =>
{
    if (typeof value !== "string" || value === "" || CALENDAR.test(value))
    {
        return value;
    }

    let stream = createHash("sha256").update(salt).update("\0").update(value).digest();
    let cursor = 0;
    const next = () =>
    {
        if (cursor + 4 > stream.length)
        {
            stream = createHash("sha256").update(stream).digest();
            cursor = 0;
        }

        const number = stream.readUInt32BE(cursor);
        cursor += 4;

        return number;
    };

    return Array.from(value).map((char) =>
    {
        const code = char.codePointAt(0);
        const kind = CLASSES.find((candidate) => candidate.test(code));

        if (kind !== undefined)
        {
            const shift = 1 + (next() % (kind.size - 1));

            return String.fromCodePoint(kind.base + ((code - kind.base + shift) % kind.size));
        }

        return /\p{L}/u.test(char) ? "x" : char;
    }).join("");
};

/**
 * 가리지 않는 코드 칸. 값이 정해진 목록에서 나오는 칸이라 사람의 정보가 들지 않고, 가리면 CHECK 와 앱의 분기가 깨진다.
 * 이름만으로 판단하기 어려운 칸은 가린다. 가린 값도 꼴은 같으므로 대개는 해가 없다. `source` · `domain` · `result` 처럼
 * 코드일 때도 자유 텍스트일 때도 있는 이름은 넣지 않는다. 코드라면 목록 CHECK 가 걸려 있어 그쪽으로 남는다
 */
export const KEEP_NAME = /^(status|state|kind|type|role|stage|category|channel|provider|method|mode|scope|plan|tier|currency|locale|timezone|tz|mime_type|content_type|bucket_id|aal|aud|factor_type|unit|level|priority|visibility|jurisdiction|lang|language|country|format|event_type|operation|grade|direction|phase|step|reason_code|service_code|package_code|product|billing_type|deal_type|codes)$|_(status|kind|type|role|stage|mode|scope|unit|codes)$/;

const TEXT_TYPES = new Set(["text", "character varying", "character", "citext", "name"]);

/** 사람이 쓴 텍스트가 들 수 없는 타입. 여기 없는 타입은 문자열로 보고 가린다 */
const SAFE_TYPES = new Set(["smallint", "integer", "bigint", "numeric", "real", "double precision", "boolean", "date", "interval", "uuid",
    "time without time zone", "time with time zone", "timestamp without time zone", "timestamp with time zone", "money", "oid", "bit", "bit varying",
    "int4range", "int8range", "numrange", "daterange", "tsrange", "tstzrange"]);

/**
 * 칸 하나를 어떻게 다룰지 정한다. 돌려주는 값은 셋이다.
 *
 *   keep   그대로 둔다. 숫자 · 날짜 · 호출되언 · uuid · enum, 코드 칸, 값을 목록으로 묶는 CHECK 가 걸린 문자 칸
 *   mask   글자를 가린다. 문자 칸과 문자 배열, 그리고 모르는 타입
 *   json   안의 문자열을 가린다. jsonb · json
 *   blank  모양만 남긴다. bytea · inet · tsvector · vector
 *
 * `column` 은 `{ name, type, base?, isEnum?, enumCheck }` 다. `type` 은 `format_type` 의 꼴이고 `base` 는 도메인의 바탕 타입이다.
 * `enumCheck` 는 이 칸 하나만 보는 `= ANY (ARRAY[...])` 꼴의 CHECK 가 걸렸는가다. 칸 여럿을 묶은 CHECK 는 세지 않는다.
 * 그런 CHECK 가 자유 텍스트 칸을 함께 묶으면 그 칸까지 남게 되기 때문이다
 */
export const columnAction = (column) =>
{
    // 도메인은 바탕 타입으로 본다(`base`). 배열은 원소의 타입으로 본다
    const base = (column.base ?? column.type).replace(/\(.*?\)/g, "").replace(/(\[\])+$/, "").replace(/^extensions\./, "").trim();

    if (base === "jsonb" || base === "json")
    {
        return "json";
    }

    if (base === "bytea" || base === "inet" || base === "cidr" || base === "tsvector" || base.startsWith("vector") || base.endsWith(".vector"))
    {
        return "blank";
    }

    if (column.isEnum || SAFE_TYPES.has(base))
    {
        return "keep";
    }

    if (!TEXT_TYPES.has(base))
    {
        return "mask";
    }

    return KEEP_NAME.test(column.name) || column.enumCheck ? "keep" : "mask";
};

/** jsonb 안의 문자열을 가린다. 키는 남기고, 키가 코드 칸 이름이면 그 값도 남긴다 */
export const maskJson = (value, salt, keyName = "") =>
{
    if (typeof value === "string")
    {
        return KEEP_NAME.test(keyName) ? value : maskString(value, salt);
    }

    if (Array.isArray(value))
    {
        return value.map((item) => maskJson(item, salt, keyName));
    }

    if (value !== null && typeof value === "object")
    {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, maskJson(item, salt, key)]));
    }

    return value;
};

const blankValue = (value, type) =>
{
    if (typeof value !== "string")
    {
        return value;
    }

    if (type.startsWith("bytea"))
    {
        return `\\x${"00".repeat(Math.max(0, (value.length - 2) / 2))}`;
    }

    if (type.startsWith("inet") || type.startsWith("cidr"))
    {
        return value.includes(":") ? "::1" : "10.0.0.1";
    }

    if (type.startsWith("tsvector"))
    {
        return "";
    }

    // vector 는 `[0.1,0.2,...]` 꼴의 문자열이다. 차원 수만 지킨다
    return `[${value.replace(/^\[|\]$/g, "").split(",").map(() => "0").join(",")}]`;
};

/**
 * 행 하나를 칸마다의 처리로 가린다. `actions` 는 칸 이름에서 `{ action, type }` 로 가는 Map 이다. `actions` 에 없는 칸은
 * 버린다. 생성 칸(`to_tsvector(title)` 같은 것)이 원래 텍스트를 담고 오기 때문이고, 붓는 쪽은 생성 칸을 다시 계산한다
 */
export const maskRow = (row, actions, salt) =>
    Object.fromEntries(Object.entries(row).filter(([name]) => actions.has(name)).map(([name, value]) =>
    {
        const plan = actions.get(name);

        if (value === null || plan.action === "keep")
        {
            return [name, value];
        }

        if (plan.action === "json")
        {
            return [name, maskJson(value, salt)];
        }

        if (plan.action === "blank")
        {
            return [name, blankValue(value, plan.type)];
        }

        const deep = (item) => (Array.isArray(item) ? item.map(deep) : typeof item === "string" ? maskString(item, salt) : item);

        return [name, deep(value)];
    }));

/**
 * 외래 키로 잇는 문자 칸은 부모 칸의 처리를 따른다. 부모가 코드 칸이라 남는데 자식만 가리면 관계가 끊기기 때문이다.
 * 양쪽을 다 가리면 같은 값이 같은 가린 값이 되므로 관계가 그대로 산다. `columns` 는 `schema.table.column` 에서 칸 정보로
 * 가는 Map 이고 `foreignKeys` 는 `{ child, parent }` 의 목록이다
 */
export const columnActions = (columns, foreignKeys) =>
{
    const actions = new Map([...columns].map(([key, column]) => [key, { action: columnAction(column), type: column.type }]));

    // 외래 키가 사슬로 이어질 수 있어 바뀌지 않을 때까지 되풀이한다
    for (let round = 0; round < 8; round += 1)
    {
        let changed = false;

        for (const { child, parent } of foreignKeys)
        {
            const from = actions.get(parent);
            const to = actions.get(child);

            if (from !== undefined && to !== undefined && to.action !== from.action && (to.action === "keep" || to.action === "mask")
                && (from.action === "keep" || from.action === "mask"))
            {
                to.action = from.action;
                changed = true;
            }
        }

        if (!changed)
        {
            break;
        }
    }

    return actions;
};
