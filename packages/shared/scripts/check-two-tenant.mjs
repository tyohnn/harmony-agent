import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";

/**
 * 조직(테넌트) · 범위를 받는 포트 메서드마다 두 조직 장면이 있는지 본다.
 *
 * 두 조직 장면은 A · B 두 조직의 행을 함께 심고 A 로 호출했을 때 B 의 행이 목록 · 건수 · 합계 · id 직접 조회
 * 어디에도 나오지 않는지 확인하는 테스트다. 한 테넌트만 심어 두면 테넌트 조건이 빠진 질의도 초록이다. 앱이 같은
 * 테이블을 읽고 접속 롤이 `bypassrls` 라, 질의의 테넌트 조건이 남의 테넌트 행을 막는 유일한 장치다.
 *
 * 무엇을 범위로 보나: 포트(`packages/<패키지>/src/ports/*.ts` 의 `Context.Service`, 그리고 이 저장소의 Store 포트인
 * `packages/<패키지>/src/store*.ts` 의 `…Store` 인터페이스)의 메서드 가운데, 매개변수의
 * 이름이나 매개변수 객체의 칸 이름이 `NAMES` 이거나 매개변수의 타입 이름이 `TYPES` 에 맞는 것이다. 같은 파일에 선언한
 * 타입은 펼쳐 본다. 모양을 같은 파일에서 읽지 못한 포트는 건너뛰지 않고 실패로 알린다.
 *
 * ⚠ **사람 하나의 범위(`accountId` · `memberId`)는 아직 보지 않는다.** 테넌트가 아니라 사람 사이의 경계라 장면의 꼴이
 *    다르다(두 사람 장면). 넣을 때는 이름을 따로 세운다.
 *
 * 장면은 이름으로 찾는다. 테스트 파일이나 계약(`contract-*.ts`)의 테스트 이름이 「두 조직: <포트>.<메서드>」로
 * 시작하면 그 메서드의 장면이다. 이름 헤더에 메서드를 여럿 적어도 된다(「두 조직: Store.getSession · Store.listProjects 는 …」).
 *
 * ⚠ **계약이 실제로 돌려지는지는 보지 않는다.** 계약 함수를 메모리와 Postgres 의 러너에서 호출하는 것은 계약을
 *    더하는 사람이 함께 한다.
 *
 * ⚠ **장면이 없는 메서드는 대장(`two-tenant-pending.json`)에 있어야만 지나간다.** 대장은 이 검사를 세운
 *    첫날의 빈칸이고 줄어들기만 한다. 새 메서드는 대장에 올릴 수 없고 장면부터 쓴다. 장면이 생긴
 *    메서드가 대장에 남아 있으면 실패하므로 `--write` 로 삭제한다. `--write` 는 대장에서 삭제하기만 하고 더하지 않는다.
 * ⚠ **대장에 있다고 장면이 없다는 뜻은 아니다.** 세울 때 이미 장면이 있었지만 이름이 이 꼴이 아니던 메서드도
 *    대장에 있다. 패키지를 손볼 때 장면을 더하거나 이름을 이 꼴로 고쳐 대장을 줄인다.
 * ⚠ **일부러 빼는 메서드는 `EXEMPT` 에 이유와 함께 적는다.** 대장과 달리 영구다.
 */
export const NAMES = new Set([
    "actor",
    "viewer",
    "companyId",
    "companyIds",
    "tenantId",
    "tenantIds",
    "orgId",
    "orgIds",
    "firmId",
    "scope",
]);

/** 범위를 담는 타입 이름. `Scope` · `TenantScope` · `CustomerScope` 같은 꼴과 행위자다 */
export const TYPES = /(?:Scope|^Actor)$/;

/** 일부러 장면을 두지 않는 메서드와 그 이유. 비어 있는 것이 기본이다 */
export const EXEMPT = {};

/**
 * 테스트 이름. `it` · `it.effect` · `test` 의 첫 인자가 「두 조직: 」로 시작해야 한다.
 *
 * ⚠ `it.skip` · `it.todo` 와 주석 속 문장은 장면이 아니다. 실행되지 않는 테스트가 빈칸을 메우면 안 된다.
 */
const SCENE = /\b(?:it|test)(?:\.(?:effect|live|scoped|only))?\(\s*["'`]두 조직: ([^"'`]*)/g;

/** 이름 헤더의 `포트.메서드` 목록. 「A.x · A.y 는 …」의 A.x 와 A.y 만 장면이고 뒤에 나오는 것은 아니다 */
const LEAD = /^\s*([A-Z][A-Za-z0-9]*\.[a-z][A-Za-z0-9]*(?:\s*[·,]\s*[A-Z][A-Za-z0-9]*\.[a-z][A-Za-z0-9]*)*)/;

/**
 * 타입 노드에 범위 칸이 있는가. 교차 · 합집합 · 객체 리터럴 · 배열 · 제네릭 인자를 따라 내려가고, 같은 파일에
 * 선언한 타입은 펼쳐 본다.
 *
 * ⚠ **다른 파일에서 가져온 타입은 이름으로만 본다.** 도메인의 `…Draft` 처럼 `companyId` 를 품은 타입을 받는
 *    `create` · `update` 는 여기서 잡히지 않는다. 그 타입을 펼치려면 저장소 전체의 타입 검사가 들어야 한다.
 */
const scopedIn = (type, named, seen = new Set()) =>
{
    if (type === undefined)
    {
        return false;
    }

    if (ts.isTypeReferenceNode(type))
    {
        const name = type.typeName.getText();

        if (TYPES.test(name) || (type.typeArguments ?? []).some((argument) => scopedIn(argument, named, seen)))
        {
            return true;
        }

        if (!named.has(name) || seen.has(name))
        {
            return false;
        }

        seen.add(name);

        return named.get(name).some((node) => scopedIn(node, named, seen));
    }

    if (ts.isExpressionWithTypeArguments(type))
    {
        // interface 의 `extends` 다. 같은 파일의 것이면 펼친다
        const name = type.expression.getText();

        if (TYPES.test(name) || !named.has(name) || seen.has(name))
        {
            return TYPES.test(name);
        }

        seen.add(name);

        return named.get(name).some((node) => scopedIn(node, named, seen));
    }

    if (ts.isIntersectionTypeNode(type) || ts.isUnionTypeNode(type))
    {
        return type.types.some((one) => scopedIn(one, named, seen));
    }

    if (ts.isArrayTypeNode(type))
    {
        return scopedIn(type.elementType, named, seen);
    }

    if (ts.isTypeOperatorNode(type) || ts.isParenthesizedTypeNode(type))
    {
        return scopedIn(type.type, named, seen);
    }

    if (ts.isTypeLiteralNode(type))
    {
        return membersScoped(type.members, named, seen);
    }

    return false;
};

const membersScoped = (members, named, seen) =>
    members.some((member) =>
        member.name !== undefined && ts.isIdentifier(member.name)
        && (NAMES.has(member.name.text) || (ts.isPropertySignature(member) && scopedIn(member.type, named, seen))));

/** `Context.Service<Self, Shape>()(…)` 의 `Shape` 를 찾는다 */
const shapesOf = (heritage) =>
{
    const found = [];

    const dig = (node) =>
    {
        if (ts.isCallExpression(node) && node.typeArguments?.length === 2)
        {
            found.push(node.typeArguments[1]);
        }

        ts.forEachChild(node, dig);
    };

    heritage.forEach(dig);

    return found;
};

/** 메서드의 함수 타입. 칸(`readonly x: (…) => …`)과 메서드 꼴(`x(…): …`)을 함께 받는다 */
const parametersOf = (member) =>
{
    if (ts.isMethodSignature(member))
    {
        return member.parameters;
    }

    if (ts.isPropertySignature(member) && member.type !== undefined && ts.isFunctionTypeNode(member.type))
    {
        return member.type.parameters;
    }

    return undefined;
};

/** 포트 파일 하나에서 범위를 받는 메서드를 `포트.메서드` 꼴로 낸다. 모양을 읽지 못한 포트는 `unread` 에 적는다 */
export const scopedMethods = (fileName, text) =>
{
    const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
    const named = new Map();

    for (const statement of source.statements)
    {
        if (ts.isInterfaceDeclaration(statement))
        {
            // 펼칠 때 한 덩어리로 보도록 칸들을 객체 리터럴 하나로 감싼다
            named.set(statement.name.text, [ts.factory.createTypeLiteralNode(statement.members), ...(statement.heritageClauses ?? []).flatMap((clause) => clause.types)]);
        }
        else if (ts.isTypeAliasDeclaration(statement))
        {
            named.set(statement.name.text, [statement.type]);
        }
    }

    const methods = [];
    const unread = [];

    const judge = (owner, members) =>
    {
        for (const member of members)
        {
            const parameters = parametersOf(member);

            if (parameters !== undefined && parameters.some((parameter) =>
                (ts.isIdentifier(parameter.name) && NAMES.has(parameter.name.text)) || scopedIn(parameter.type, named)))
            {
                methods.push(`${owner}.${member.name.getText(source)}`);
            }
        }
    };

    // 이 저장소의 Store 포트는 `…Store` 인터페이스다. 물려받은 포트는 제 이름으로 따로 센다
    for (const statement of source.statements)
    {
        if (ts.isInterfaceDeclaration(statement) && /Store$/.test(statement.name.text))
        {
            judge(statement.name.text, statement.members);
        }
    }

    for (const statement of source.statements)
    {
        if (!ts.isClassDeclaration(statement) || statement.name === undefined || statement.heritageClauses === undefined)
        {
            continue;
        }

        for (const shape of shapesOf(statement.heritageClauses))
        {
            const declared = ts.isTypeReferenceNode(shape) ? named.get(shape.typeName.getText())?.[0] : shape;

            if (declared === undefined || !ts.isTypeLiteralNode(declared))
            {
                unread.push(`${fileName} 의 ${statement.name.text}: 모양을 같은 파일에서 읽지 못했다. 포트 파일 안에 적는다`);

                continue;
            }

            judge(statement.name.text, declared.members);
        }
    }

    return { methods, unread };
};

/** 파일 하나에서 「두 조직: …」 테스트 이름의 헤더에 적힌 `포트.메서드` 를 모은다 */
export const scenesIn = (text) =>
{
    const scenes = new Set();

    for (const title of text.matchAll(SCENE))
    {
        const lead = LEAD.exec(title[1]);

        for (const member of lead === null ? [] : lead[1].split(/\s*[·,]\s*/))
        {
            scenes.add(member);
        }
    }

    return scenes;
};

/** 판정. 오류가 하나라도 있으면 실패다. `pending` 은 대장의 `Set` 이다 */
export const judgeTwoTenant = ({ methods, scenes, pending, exempt = EXEMPT }) =>
{
    const errors = [];
    const known = new Set(methods);

    for (const method of methods)
    {
        if (scenes.has(method) || method in exempt)
        {
            continue;
        }

        if (!pending.has(method))
        {
            errors.push(`${method}: 두 조직 장면이 없다. 「두 조직: ${method} …」 테스트를 계약에 더한다`);
        }
    }

    for (const method of pending)
    {
        if (!known.has(method))
        {
            errors.push(`${method}: 대장에 있지만 범위를 받는 메서드가 아니다. --write 로 대장에서 삭제한다`);
        }
        else if (scenes.has(method))
        {
            errors.push(`${method}: 장면이 생겼다. --write 로 대장에서 삭제한다`);
        }
    }

    for (const method of Object.keys(exempt))
    {
        if (!known.has(method))
        {
            errors.push(`${method}: EXEMPT 에 있지만 범위를 받는 메서드가 아니다. 삭제한다`);
        }
    }

    return errors;
};

/** 대장을 줄인다. 장면이 생겼거나 사라진 메서드만 삭제하고 더하지 않는다 */
export const shrinkPending = ({ methods, scenes, pending }) =>
{
    const known = new Set(methods);

    return [...pending].filter((method) => known.has(method) && !scenes.has(method)).sort();
};

const SKIP_DIRS = new Set(["node_modules", ".next", "dist", ".turbo", ".vercel"]);

const walk = (dir, accept, found = []) =>
{
    for (const entry of readdirSync(dir, { withFileTypes: true }))
    {
        const full = join(dir, entry.name);

        if (entry.isDirectory())
        {
            if (!SKIP_DIRS.has(entry.name))
            {
                walk(full, accept, found);
            }
        }
        else if (accept(full))
        {
            found.push(full);
        }
    }

    return found;
};

const collect = (repoRoot) =>
{
    const methods = [];
    const unread = [];
    const scenes = new Set();

    for (const pkg of readdirSync(join(repoRoot, "packages")))
    {
        const src = join(repoRoot, "packages", pkg, "src");
        const ports = join(src, "ports");
        const files = [
            ...(existsSync(ports) ? walk(ports, (path) => path.endsWith(".ts") && !path.endsWith(".test.ts")) : []),
            ...(existsSync(src) ? readdirSync(src).filter((name) => /^store(-[^/]+)?\.ts$/.test(name)).map((name) => join(src, name)) : []),
        ];

        for (const file of files)
        {
            const found = scopedMethods(relative(repoRoot, file), readFileSync(file, "utf8"));

            methods.push(...found.methods);
            unread.push(...found.unread);
        }
    }

    for (const top of ["packages", "apps"])
    {
        for (const ws of readdirSync(join(repoRoot, top)))
        {
            const src = join(repoRoot, top, ws, "src");

            if (!existsSync(src))
            {
                continue;
            }

            // 장면은 테스트 파일과 두 구현이 함께 실행되는 계약(`contract-*.ts`)에만 있다
            for (const file of walk(src, (path) => /\.test\.tsx?$/.test(path) || /\/contract(-[^/]+)?\.ts$/.test(path)))
            {
                for (const scene of scenesIn(readFileSync(file, "utf8")))
                {
                    scenes.add(scene);
                }
            }
        }
    }

    return { methods: [...new Set(methods)].sort(), unread, scenes };
};

const main = () =>
{
    const here = dirname(fileURLToPath(import.meta.url));
    const repoRoot = resolve(here, "../../..");
    const pendingPath = join(here, "two-tenant-pending.json");
    const pending = new Set(existsSync(pendingPath) ? JSON.parse(readFileSync(pendingPath, "utf8")) : []);
    const { methods, unread, scenes } = collect(repoRoot);

    if (process.argv.includes("--write"))
    {
        const next = shrinkPending({ methods, scenes, pending });

        writeFileSync(pendingPath, JSON.stringify(next, null, 4) + "\n");
        console.log(`대장을 다시 썼다 (${pending.size} → ${next.length}개).`);

        return;
    }

    const errors = [...unread, ...judgeTwoTenant({ methods, scenes, pending })];
    const covered = methods.filter((method) => scenes.has(method)).length;

    console.log(`범위를 받는 포트 메서드 ${methods.length}개 가운데 두 조직 장면 ${covered}개, 대장 ${pending.size}개, 제외 ${Object.keys(EXEMPT).length}개.`);

    if (errors.length === 0)
    {
        return;
    }

    for (const error of errors)
    {
        console.error(`  ✗ ${error}`);
    }

    process.exit(1);
};

if (process.argv[1] === fileURLToPath(import.meta.url))
{
    main();
}
