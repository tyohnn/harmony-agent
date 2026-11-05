import { statusRoute } from "../statusRoute";

/** 배포를 일시 중지한다. 일정과 웹훅이 더 깨우지 않는다 */
export const POST = statusRoute("pause");
