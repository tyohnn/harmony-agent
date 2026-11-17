import Image from "next/image";

export type LogoTileSize = "default" | "xl";

/** `xl` 은 커넥터 상세의 헤더다(약 104px) */
const SIZES: Readonly<Record<LogoTileSize, { readonly box: string; readonly image: string; readonly pixels: number }>> = {
    default: { box: "size-9 rounded-lg", image: "size-5", pixels: 20 },
    xl: { box: "size-26 rounded-3xl", image: "size-12", pixels: 48 },
};

/**
 * 앱 · 커넥터의 로고 타일(스토어의 커넥터 · 앱, 설치한 앱의 목록). 로고는 항상 흰 타일에 올린다. svgl 에 어두운 색 한 버전만 있는 로고(센트리)와
 * 개발자가 업로드한 로고가 어두운 화면에서도 보이게 하려고 타일은 테마를 따르지 않는다. 로고가 없으면 이름의 첫 글자로 선다.
 *
 * ⚠ 로고는 꾸밈이다. 이름이 바로 옆에 서므로 대체 텍스트를 비워 화면 읽기가 이름을 두 번 읽지 않게 한다.
 * ⚠ 로고는 `<img>` 로만 그린다. 개발자가 업로드한 SVG 가 문서로 열리지 않게 하려는 것이다(창구도 샌드박스 CSP 를 건다).
 */
export function LogoTile({ name, src, size = "default" }: { readonly name: string; readonly src?: string | undefined; readonly size?: LogoTileSize })
{
    const { box, image, pixels } = SIZES[size];

    return src === undefined
        ? <span aria-hidden data-slot="logo-tile" className={`flex ${box} shrink-0 items-center justify-center bg-muted font-semibold`}>{name.slice(0, 1)}</span>
        : (
            <span aria-hidden data-slot="logo-tile" className={`flex ${box} shrink-0 items-center justify-center overflow-hidden bg-white ring-1 ring-black/5`}>
                <Image src={src} alt="" width={pixels} height={pixels} unoptimized className={`${image} object-contain`} />
            </span>
        );
}

/** 앱이 오기 전의 같은 크기 타일 */
export function LogoTilePending({ size = "default" }: { readonly size?: LogoTileSize })
{
    return <span aria-hidden data-slot="skeleton" className={`cn-skeleton flex ${SIZES[size].box} shrink-0 animate-pulse`} />;
}
