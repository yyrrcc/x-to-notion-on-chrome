## 알아야 하는 것들
1,2는 확장 프로그램 input 창에 저장
1. 노션 API (프라이빗 API 통합 시크릿)
2. 노션 데이터베이스 ID (주소창의 32자?)
3은 background.js Hash 부분에 입력
3. 크롬 - F12 - 네트워크 - Bookmarks?variables=... - Header - General - Request URL - https://x.com/i/api/graphql/[이 부분]/Bookmarks?variables=%7B%22count%22%...


## 실제 저장된 데이터 직접 보는 법
chrome://extensions → Service Worker 콘솔에서:

```javascript
chrome.storage.local.get(null, (data) => console.log(data))
```
