importScripts('tags.js');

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
    // 마지막으로 저장된 order 번호 불러오기
    const { savedIds = [], lastOrder = 0 } = await chrome.storage.local.get(['savedIds', 'lastOrder']);
    const savedSet = new Set(savedIds);
    const bookmarks = await fetchXBookmarks(authToken, ct0, savedSet, sendProgress);
    sendProgress(`📦 총 ${bookmarks.length}개 북마크 수집 완료. 노션에 저장 중...`);

    // 4. 노션에 저장 (중복 방지 + 병렬 처리)
    // 저장할 것만 먼저 필터링
    const toSave = bookmarks.filter(t => !savedSet.has(t.tweetId));
    toSave.reverse();

    const BATCH_SIZE = 5;
    const newIds = [];
    let count = 0;

    for (let i = 0; i < toSave.length; i += BATCH_SIZE) {
      const batch = toSave.slice(i, i + BATCH_SIZE);

      // 배치 내 5개 동시 저장
      await Promise.all(
        batch.map((tweet, j) => {
          const order = lastOrder + i + j + 1;
          return saveToNotion(
            { ...tweet, tag: autoTag(tweet.text), order },
            notionKey,
            dbId
          );
        })
      );

      // 성공한 배치 기록
      batch.forEach(tweet => {
        savedSet.add(tweet.tweetId);
        newIds.push(tweet.tweetId);
      });
      count += batch.length;

      sendProgress(`💾 노션 저장 중... ${count}/${toSave.length}개 완료`);
      await new Promise(r => setTimeout(r, 200)); // 배치 간 간격
    }

    // 새로 저장한 ID들을 storage에 누적 저장
    if (newIds.length > 0) {
      await chrome.storage.local.set({ savedIds: [...savedIds, ...newIds], lastOrder: lastOrder + count });
    }

    chrome.runtime.sendMessage({ action: 'done', success: true, count }).catch(() => {});
  } catch (e) {
    chrome.runtime.sendMessage({ action: 'done', success: false, error: e.message }).catch(() => {});
  }
}

async function fetchXBookmarks(authToken, ct0, savedSet = new Set(), sendProgress) {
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
        const user = tweet?.core?.user_results?.result;
        const mediaList = legacy?.entities?.media || legacy?.extended_entities?.media || [];
        const imageUrl = mediaList.find(m => m.type === 'photo')?.media_url_https || null;
        return {
          text: legacy?.full_text || '',
          author: user?.core?.name || '',
          username: user?.core?.screen_name || '',
          tweetId: legacy?.id_str || '',
          date: legacy?.created_at || '',
          imageUrl: imageUrl,
          lang: legacy?.lang || '',
        };
      })
      .filter(t => t.tweetId);

    // 이미 저장된 트윗이 나오면 새 것만 추려서 즉시 종료
    const STOP_THRESHOLD = 5; // 아는 ID가 5개 연속으로 나오면 중단
    let consecutiveSaved = 0;
    const newTweets = [];
    for (const tweet of tweets) {
      if (savedSet.has(tweet.tweetId)) {
        consecutiveSaved++;
        if (consecutiveSaved >= STOP_THRESHOLD) {
          break;
        }
      } else {
        consecutiveSaved = 0; // 아는 ID 나오면 카운트 리셋
        newTweets.push(tweet);
      }
    }
    allTweets = allTweets.concat(newTweets);
    if (consecutiveSaved >= STOP_THRESHOLD) break; // while 루프도 종료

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
      ...(tweet.imageUrl && {
        cover: {
          type: 'external',
          external: { url: tweet.imageUrl }
        }
      }),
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
          multi_select: tweet.tag.map(t => ({ name: t }))
        },
        'Language': {
          select: { name: tweet.lang || '미분류' }
        },
        'BookmarkOrder': {
          number: tweet.order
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