import { notFound } from "next/navigation";

import { DocArticle } from "./_components/DocArticle";
import { pageOf } from "./_lib/nav";

/** 문서의 첫 페이지(`introduction`). 주소에 기다릴 값이 없어 미리 굽는다 */
export default function DocsHome()
{
    const page = pageOf([]);

    if (page === undefined)
    {
        notFound();
    }

    return <DocArticle page={page} />;
}
