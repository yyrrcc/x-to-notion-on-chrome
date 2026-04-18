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
  status.textContent = '⏳ 동기화 시작...';
  // 진행 상황 실시간 수신
  chrome.runtime.onMessage.addListener(function listener(msg) {
    if (msg.action === 'progress') {
      status.textContent = msg.text;
    }
    if (msg.action === 'done') {
      chrome.runtime.onMessage.removeListener(listener);
      status.textContent = msg.success
        ? `✅ ${msg.count}개 북마크 저장 완료!`
        : `❌ 오류: ${msg.error}`;
    }
  });

  // 동기화 시작 신호만 보냄 (응답 안 기다림)
  chrome.runtime.sendMessage({ action: 'sync' });
});

document.getElementById('resetBtn').addEventListener('click', () => {
  chrome.storage.local.remove(['savedIds', 'lastOrder'], () => {
    status.textContent = '🗑️ 초기화 완료! 다시 동기화 하세요.';
  });
});