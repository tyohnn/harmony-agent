import { statusRoute } from "../statusRoute";

/** 고용한 에이전트를 보관한다. 끝이라 다시 시작할 수 없고, 스케줄러 · 웹훅 · 지금 실행 어느 것으로도 실행하지 않는다 */
export const POST = statusRoute("archive");
