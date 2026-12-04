# Plans

개인 이동 일정과 위치를 행정구역 지도와 히스토리 그래프로 요약하는 웹앱입니다. 주소: https://plans.iseohyun.com

- 일정 데이터는 이 저장소에 없습니다. Firebase Firestore에 있고, 로그인한 본인만 읽고 쓸 수 있습니다(`firestore/plans.rules`).
- 오른쪽 사이드바에서 같은 데이터를 「위치로 보기」(국내 › 서울, 국외)와 「날짜로 보기」(2026, 2027)로 고릅니다.
- 화면: 지도 · 히스토리(GitHub 기여 그래프 모양) · 목록(추가 · 삭제).

## 개발

```powershell
npm.cmd install
npm.cmd run dev     # http://localhost:5180
npm.cmd run build
```

`main`에 푸시하면 GitHub Actions가 GitHub Pages로 배포합니다.
