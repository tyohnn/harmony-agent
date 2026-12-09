import Image from "next/image";

/**
 * 앱 · 커넥터의 로고 타일(스토어의 커넥터 · 앱, 설치한 앱의 목록). 로고는 늘 흰 타일에 올린다. svgl 에 어두운 색 한 버전만 있는 로고(센트리)와
 * 개발자가 업로드한 로고가 어두운 화면에서도 보이게 하려고 타일은 테마를 따르지 않는다. 로고가 없으면 이름의 첫 글자로 선다.
 *
 * ⚠ 로고는 꾸밈이다. 이름이 바로 옆에 서므로 대체 글을 비워 화면 읽기가 이름을 두 번 읽지 않게 한다.
 * ⚠ 로고는 `<img>` 로만 그린다. 개발자가 업로드한 SVG 가 문서로 열리지 않게 하려는 것이다(창구도 샌드박스 CSP 를 건다).
 */
export function LogoTile({ name, src }: { readonly name: string; readonly src?: string | undefined })
{
    return src === undefined
        ? <span aria-hidden data-slot="logo-tile" className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted font-semibold">{name.slice(0, 1)}</span>
        : (
            <span aria-hidden data-slot="logo-tile" className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white ring-1 ring-black/5">
                <Image src={src} alt="" width={20} height={20} unoptimized className="size-5 object-contain" />
            </span>
        );
}

/** 앱이 오기 전의 같은 크기 타일 */
export function LogoTilePending()
{
    return <span aria-hidden data-slot="skeleton" className="cn-skeleton flex size-9 shrink-0 animate-pulse rounded-lg" />;
}
