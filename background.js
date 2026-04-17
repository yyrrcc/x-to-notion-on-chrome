chrome.runtime.onMessage.addListener((message) => {
  if (message.action === 'sync') {
    syncBookmarks(); // 응답 안 기다림, 그냥 실행
  }
});

// 팝업에 진행 상황 전송 (팝업 닫혀있으면 무시됨)
function sendProgress(text) {
  chrome.runtime.sendMessage({ action: 'progress', text }).catch(() => {});
}

async function syncBookmarks() {
  try {
    // 1. 저장된 설정 불러오기
    sendProgress('⏳ 설정 불러오는 중...');
    const { notionKey, dbId } = await chrome.storage.local.get(['notionKey', 'dbId']);
    if (!notionKey || !dbId) throw new Error('설정을 먼저 입력해주세요');

    // 2. X 쿠키에서 인증 토큰 가져오기
    sendProgress('⏳ X 로그인 확인 중...');
    const cookies = await chrome.cookies.getAll({ domain: '.x.com' });
    const authToken = cookies.find(c => c.name === 'auth_token')?.value;
    const ct0 = cookies.find(c => c.name === 'ct0')?.value;
    if (!authToken || !ct0) throw new Error('x.com에 먼저 로그인해주세요');

    // 3. X 내부 API로 북마크 가져오기
    sendProgress('⏳ 북마크 수집 중... (북마크 수에 따라 시간이 걸릴 수 있어요)');
    const bookmarks = await fetchXBookmarks(authToken, ct0, sendProgress);
    sendProgress(`📦 총 ${bookmarks.length}개 북마크 수집 완료. 노션에 저장 중...`);

    // 4. 노션에 저장 (중복 방지 포함)
    // 이전에 저장한 트윗 ID 목록 불러오기
    const { savedIds = [] } = await chrome.storage.local.get(['savedIds']);
    const savedSet = new Set(savedIds);

    let count = 0;
    const newIds = [];

    for (const tweet of bookmarks) {
      // 이미 저장한 트윗이면 건너뜀
      if (savedSet.has(tweet.tweetId)) continue;

      await saveToNotion({ ...tweet, tag: autoTag(tweet.text) }, notionKey, dbId);
      savedSet.add(tweet.tweetId);
      newIds.push(tweet.tweetId);
      count++;

      // 10개마다 진행 상황 업데이트
      if (count % 10 === 0) {
        sendProgress(`💾 노션 저장 중... ${count}개 완료`);
      }

      await new Promise(r => setTimeout(r, 300));
    }

    // 새로 저장한 ID들을 storage에 누적 저장
    if (newIds.length > 0) {
      await chrome.storage.local.set({ savedIds: [...savedIds, ...newIds] });
    }

    chrome.runtime.sendMessage({ action: 'done', success: true, count }).catch(() => {});
  } catch (e) {
    chrome.runtime.sendMessage({ action: 'done', success: false, error: e.message }).catch(() => {});
  }
}

async function fetchXBookmarks(authToken, ct0, sendProgress) {
  const BEARER = 'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';
  const HASH = 'REDACTED_HASH'; // F12에서 확인한 해시

  let allTweets = [];
  let cursor = null;
  let page = 1;

  while (true) {
    sendProgress(`⏳ 북마크 수집 중... ${page}페이지 (${allTweets.length}개 수집됨)`);

    const variables = {
      count: 20,
      includePromotedContent: false,
      ...(cursor && { cursor }) // cursor 있으면 추가
    };
    const features = {
      graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
      responsive_web_graphql_exclude_directive_enabled: true
    };

    const url = `https://x.com/i/api/graphql/${HASH}/Bookmarks?variables=${encodeURIComponent(JSON.stringify(variables))}&features=${encodeURIComponent(JSON.stringify(features))}`;

    const res = await fetch(url, {
      headers: {
        'authorization': `Bearer ${BEARER}`,
        'x-csrf-token': ct0,
        'cookie': `auth_token=${authToken}; ct0=${ct0}`,
        'x-twitter-active-user': 'yes',
        'x-twitter-auth-type': 'OAuth2Session',
        'x-twitter-client-language': 'ko'
      }
    });

    const data = await res.json();
    const instructions = data?.data?.bookmark_timeline_v2?.timeline?.instructions || [];
    const entries = instructions.find(i => i.type === 'TimelineAddEntries')?.entries || [];

    // 트윗 파싱
    const tweets = entries
      .filter(e => e.content?.entryType === 'TimelineTimelineItem')
      .map(e => {
        const tweet = e.content?.itemContent?.tweet_results?.result;
        const legacy = tweet?.legacy;
        const user = tweet?.core?.user_results?.result?.legacy;
        return {
          text: legacy?.full_text || '',
          author: user?.name || '',
          username: user?.screen_name || '',
          tweetId: legacy?.id_str || '',
          date: legacy?.created_at || ''
        };
      })
      .filter(t => t.tweetId);

    allTweets = allTweets.concat(tweets);

    // 다음 cursor 찾기
    const cursorEntry = entries.find(
      e => e.content?.entryType === 'TimelineTimelineCursor'
        && e.content?.cursorType === 'Bottom'
    );
    const nextCursor = cursorEntry?.content?.value;

    // cursor 없거나 트윗 0개면 종료
    if (!nextCursor || tweets.length === 0) break;
    cursor = nextCursor;
    page++;

    await new Promise(r => setTimeout(r, 500)); // 요청 간격
  }

  return allTweets;
}

async function saveToNotion(tweet, notionKey, dbId) {
  const tweetUrl = `https://x.com/${tweet.username}/status/${tweet.tweetId}`;
  
  // Author: 이름과 @아이디가 둘 다 있을 때만 @ 붙이기
  const authorText = tweet.author
    ? `${tweet.author} (@${tweet.username})`
    : `@${tweet.username}`;

  // Date: 시간까지 포함한 ISO 형식 (2024-03-15T14:32:00.000Z)
  const dateISO = tweet.date ? new Date(tweet.date).toISOString() : null;

  const res = await fetch('https://api.notion.com/v1/pages', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${notionKey}`,
      'Content-Type': 'application/json',
      'Notion-Version': '2022-06-28'
    },
    body: JSON.stringify({
      parent: { database_id: dbId },
      properties: {
        'Name': {
          title: [{ text: { content: tweet.text.slice(0, 2000) } }]
        },
        'Author': {
          rich_text: [{ text: { content: authorText } }]
        },
        'URL': { url: tweetUrl },
        'Date': {
          date: dateISO ? { start: dateISO } : null
        },
        'Tag': {
          multi_select: [{ name: tweet.tag || '미분류' }]
        },
      }
    })
  });

  // 추가: 실패하면 에러 던지기
  if (!res.ok) {
    const err = await res.json();
    console.error('Notion 저장 실패:', JSON.stringify(err));
    throw new Error(`Notion 오류: ${err.message}`);
  }
}

function autoTag(text) {
  const t = text.toLowerCase();
  if (t.includes('주식') || t.includes('연금') || t.includes('etf') || t.includes('코스피') || t.includes('나스닥') || t.includes('kodex') || t.includes('tiger') || t.includes('테슬라')) return '주식';
  if (t.includes('영어') || t.includes('english') || t.includes('해외') || t.includes('미국') || t.includes('호주') || t.includes('뉴질랜드') || t.includes('캐나다')) return '영어';
  if (t.includes('코딩') || t.includes('coding') || t.includes('개발') || t.includes('클로드') || t.includes('claude') || t.includes('gpt') || t.includes('gemini') || t.includes('openai')) return '코딩';
  return '미분류';
}