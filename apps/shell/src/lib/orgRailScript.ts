/**
 * 조직 레일을 숨겼는지 남기는 브라우저 저장소의 키와, 첫 그림 전에 그 값을 읽는 짧은 스크립트. 루트 레이아웃이 `<head>` 에 싣는다.
 *
 * ⚠ 키는 여기 하나다. 여닫는 쪽(`(app)/_components/orgRailToggle.ts`)도 이 키를 쓴다. 저장소가 막히면 아무것도 하지 않아 레일이 보인다.
 */
export const ORG_RAIL_KEY = "os-playground:org-rail";

export const ORG_RAIL_SCRIPT = `try{if(localStorage.getItem(${JSON.stringify(ORG_RAIL_KEY)})==="hidden")document.documentElement.dataset.orgRail="hidden"}catch(e){}`;
