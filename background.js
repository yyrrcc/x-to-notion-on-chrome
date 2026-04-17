chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'sync') {
    syncBookmarks().then(result => sendResponse(result));
    return true; // 비동기 응답 허용
  }
});

async function syncBookmarks() {
  try {
    // 1. 저장된 설정 불러오기
    const { notionKey, dbId } = await chrome.storage.local.get(['notionKey', 'dbId']);
    if (!notionKey || !dbId) throw new Error('설정을 먼저 입력해주세요');

    // 2. X 쿠키에서 인증 토큰 가져오기
    const cookies = await chrome.cookies.getAll({ domain: '.x.com' });
    const authToken = cookies.find(c => c.name === 'auth_token')?.value;
    const ct0 = cookies.find(c => c.name === 'ct0')?.value;
    if (!authToken || !ct0) throw new Error('x.com에 먼저 로그인해주세요');

    // 3. X 내부 API로 북마크 가져오기
    const bookmarks = await fetchXBookmarks(authToken, ct0);

    // 4. 노션에 저장
    let count = 0;
    for (const tweet of bookmarks) {
      await saveToNotion(tweet, notionKey, dbId);
      count++;
      await new Promise(r => setTimeout(r, 300)); // API 요청 간격
    }

    return { success: true, count };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

async function fetchXBookmarks(authToken, ct0) {
  // X 내부 GraphQL API 호출
  const variables = encodeURIComponent(JSON.stringify({
    count: 20,
    includePromotedContent: false
  }));
  const features = encodeURIComponent(JSON.stringify({
    graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
    responsive_web_graphql_exclude_directive_enabled: true
  }));

  const res = await fetch(
    `https://x.com/i/api/graphql/REDACTED_HASH/Bookmarks?variables=${variables}&features=${features}`,
    {
      headers: {
        'authorization': 'Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA',
        'x-csrf-token': ct0,
        'cookie': `auth_token=${authToken}; ct0=${ct0}`,
        'x-twitter-active-user': 'yes',
        'x-twitter-auth-type': 'OAuth2Session',
        'x-twitter-client-language': 'ko'
      }
    }
  );

  const data = await res.json();
  
  // 응답에서 트윗 데이터 추출
  const entries = data?.data?.bookmark_timeline_v2?.timeline?.instructions
    ?.find(i => i.type === 'TimelineAddEntries')?.entries || [];

  return entries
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
}

async function saveToNotion(tweet, notionKey, dbId) {
  const tweetUrl = `https://x.com/${tweet.username}/status/${tweet.tweetId}`;
  
  await fetch('https://api.notion.com/v1/pages', {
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
          title: [{ text: { content: tweet.text.slice(0, 100) } }]
        },
        'Author': {
          rich_text: [{ text: { content: `${tweet.author} (@${tweet.username})` } }]
        },
        'URL': { url: tweetUrl },
        'Date': {
          date: { start: new Date(tweet.date).toISOString().split('T')[0] }
        }
      }
    })
  });
}