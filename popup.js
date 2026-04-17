const status = document.getElementById('status');

// 저장된 설정 불러오기
chrome.storage.local.get(['notionKey', 'dbId'], (data) => {
  if (data.notionKey) document.getElementById('notionKey').value = data.notionKey;
  if (data.dbId) document.getElementById('dbId').value = data.dbId;
});

// 설정 저장
document.getElementById('saveBtn').addEventListener('click', () => {
  const notionKey = document.getElementById('notionKey').value.trim();
  const dbId = document.getElementById('dbId').value.trim();
  chrome.storage.local.set({ notionKey, dbId }, () => {
    status.textContent = '✅ 설정이 저장되었습니다!';
  });
});

// 동기화 버튼
document.getElementById('syncBtn').addEventListener('click', () => {
  status.textContent = '⏳ 동기화 중...';
  chrome.runtime.sendMessage({ action: 'sync' }, (response) => {
    if (response.success) {
      status.textContent = `✅ ${response.count}개 북마크 저장 완료!`;
    } else {
      status.textContent = '❌ 오류: ' + response.error;
    }
  });
});