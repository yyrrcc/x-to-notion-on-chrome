const TAG_RULES = [
  {
    name: '주식',
    keywords: ['주식', '연금', 'etf', '코스피', '나스닥', 'kodex', 'tiger', 's&p', '배당', '펀드', '투자', '증권', '공모주', '토스', '경제']
  },
  {
    name: '영어',
    keywords: ['영어', 'english', '해외', '이민', '워홀', '영주권', '미국', '호주', '뉴질랜드', '캐나다', '회화']
  },
  {
    name: '코딩',
    keywords: ['코딩', 'coding', '개발', '클로드', 'claude', '지피티', 'gpt', 'google', 'gemini', 'openai', 'openclaw', '오픈클로', '프로그래밍', '프엔', '풀스택', '프론트엔드', '백엔드']
  },
  {
    name: '독서',
    keywords: ['독서', '책', '도서', '소설', '에세이', '서평', '출판', '작가', '문학']
  },
  {
    name: '취업',
    keywords: ['취업', '면접', '이직', '경력', '연봉', '커리어', '회사', '직장', '구직', '자소서', '취준', '이력서', 'resume', 'cv', 'coverletter']
  },
  {
    name: '여행',
    keywords: ['여행', '항공', '호텔', '숙소', '비행기', '국내여행', '해외여행', '탐방', '맛집', '카페']
  },
  {
    name: '뷰티',
    keywords: ['뷰티', '스킨케어', '화장', '피부', '메이크업', '파운데이션', '립', '세럼', '선크림', '다이소', '올리브영', '올영']
  },
  {
    name: '요리',
    keywords: ['요리', '레시피', 'recipe', '음식', '맛집', '베이킹', '홈베이킹', '홈쿡']
  },
  // 태그 추가할 때 여기에 블록 하나 추가하면 끝!
  // {
  //   name: '여행',
  //   keywords: ['여행', '항공', '호텔', '숙소', '비행기']
  // },
];

function autoTag(text) {
  const t = text.toLowerCase();
  const matched = TAG_RULES
    .filter(rule => rule.keywords.some(keyword => t.includes(keyword.toLowerCase())))
    .map(rule => rule.name);

  return matched.length > 0 ? matched : ['미분류'];
}