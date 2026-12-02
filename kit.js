/* EBS AI 5종 비교판 — 순수 로직 (브라우저·Node 공용, 네트워크 사용 없음)
 * 사실 근거: FACTS.md (EBS AI이솦 이용 안내·FAQ, 2026-12-02 07:38 KST 확인)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Kit = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 공식 FAQ의 모델 목록 순서 그대로
  const MODELS = [
    { id: 'chatgpt', name: 'ChatGPT', maker: 'OpenAI', files: true, imageGen: false },
    { id: 'gemini', name: 'Gemini', maker: 'Google', files: true, imageGen: true },
    { id: 'claude', name: 'Claude', maker: 'Anthropic', files: true, imageGen: false },
    { id: 'exaone', name: 'EXAONE', maker: 'LG', files: true, imageGen: false },
    { id: 'solar', name: 'Solar', maker: 'Upstage', files: false, imageGen: false },
  ];

  const LIMITS = {
    dailyTokens: 40000,          // 이용 안내·FAQ: 1인 하루, 모든 모델 합산
    maxFiles: 3,                 // 이용 안내: 최대 3개
    guideMB: 2,                  // 이용 안내: 파일당 2MB
    faqMB: 10,                   // FAQ: 파일당 10MB (공식 페이지끼리 불일치)
    exts: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'pdf'],
    keepDays: 90,
  };

  const MB = 1024 * 1024;

  // 같은 질문을 5개 모델에 그대로 붙여 넣기 위한 틀 (우리가 만든 문구)
  const PURPOSES = {
    summary: { label: '요약', task: '아래 글을 요약해 주세요.', format: '3줄 요약 → 핵심 숫자·날짜 목록 → 글에 없는 내용은 쓰지 않기' },
    explain: { label: '쉽게 설명', task: '아래 개념을 중학생도 이해하게 설명해 주세요.', format: '한 줄 정의 → 일상 비유 1개 → 흔한 오해 1개' },
    write: { label: '글쓰기', task: '아래 주제로 글 초안을 써 주세요.', format: '제목 3개 → 400자 본문 → 고칠 점 3개' },
    idea: { label: '아이디어', task: '아래 조건으로 아이디어를 내 주세요.', format: '아이디어 5개 표(이름·한 줄 설명·바로 할 첫 행동)' },
    code: { label: '코딩', task: '아래 요구를 만족하는 코드를 짜 주세요.', format: '코드 → 실행 방법 → 예상 오류 2개' },
    image: { label: '이미지 생성', task: '아래 설명으로 이미지를 만들어 주세요.', format: '이미지 1장 + 쓴 프롬프트 한 줄', geminiOnly: true },
  };

  function buildPrompt(purposeKey, topic) {
    const p = PURPOSES[purposeKey];
    if (!p) throw new Error('unknown purpose: ' + purposeKey);
    const t = String(topic || '').trim();
    if (!t) throw new Error('topic is empty');
    const lines = [
      '[비교 실험용 질문 — 5개 모델에 똑같이 붙여 넣기]',
      p.task,
      '',
      '답변 형식: ' + p.format,
      '확실하지 않은 내용은 "확실하지 않음"이라고 표시해 주세요.',
      '',
      '---',
      t,
      '---',
    ];
    return {
      text: lines.join('\n'),
      chars: lines.join('\n').length,
      targets: p.geminiOnly ? ['gemini'] : MODELS.map(m => m.id),
      note: p.geminiOnly ? '이미지 생성은 Gemini 모델에서만 됩니다(이용 안내).' : '',
    };
  }

  function ext(name) {
    const i = String(name).lastIndexOf('.');
    return i < 0 ? '' : String(name).slice(i + 1).toLowerCase();
  }

  // files: [{name, size(bytes)}], modelId
  function checkFiles(files, modelId) {
    const model = MODELS.find(m => m.id === modelId);
    if (!model) throw new Error('unknown model: ' + modelId);
    const out = { ok: true, model: model.name, items: [], notes: [] };
    if (!model.files && files.length) {
      out.ok = false;
      out.notes.push('Solar 모델에서는 파일을 첨부할 수 없습니다. 다른 모델을 고르세요(이용 안내).');
    }
    if (files.length > LIMITS.maxFiles) {
      out.ok = false;
      out.notes.push(`한 번에 최대 ${LIMITS.maxFiles}개까지입니다. 지금 ${files.length}개.`);
    }
    files.forEach(f => {
      const e = ext(f.name);
      const mb = f.size / MB;
      let status = 'ok', msg = '첨부 가능';
      if (!LIMITS.exts.includes(e)) { status = 'fail'; msg = `형식 불가(.${e || '없음'}). 이미지(png·jpg·jpeg·gif·webp)·PDF만`; }
      else if (mb > LIMITS.faqMB) { status = 'fail'; msg = `${mb.toFixed(1)}MB — 공식 안내의 두 기준(2MB·10MB)을 모두 넘음`; }
      else if (mb > LIMITS.guideMB) { status = 'warn'; msg = `${mb.toFixed(1)}MB — 이용 안내 2MB 초과(FAQ는 10MB). 2MB 이하로 줄이기 권장`; }
      else { msg = `${mb.toFixed(2)}MB — 2MB 이하`; }
      if (!model.files) { status = 'fail'; msg = 'Solar는 첨부 불가'; }
      if (status !== 'ok') out.ok = out.ok && status !== 'fail';
      if (status === 'fail') out.ok = false;
      out.items.push({ name: f.name, sizeMB: +mb.toFixed(2), status, msg });
    });
    return out;
  }

  // 결정적 셔플 (같은 seed면 같은 순서 → 테스트 가능)
  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }

  // answers: {modelId: text}
  function makeBlind(answers, seed) {
    const ids = Object.keys(answers).filter(k => String(answers[k] || '').trim());
    if (ids.length < 2) throw new Error('need at least 2 answers');
    const r = rng(seed == null ? Date.now() : seed);
    const order = ids.slice();
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    return order.map((id, i) => ({ label: String.fromCharCode(65 + i), modelId: id, text: String(answers[id]).trim() }));
  }

  const CRITERIA = ['정확', '형식 지킴', '쓸모'];

  // scores: {label: [n,n,n]} 1~5
  function reveal(blind, scores) {
    const rows = blind.map(b => {
      const s = (scores[b.label] || []).map(Number);
      if (s.length !== CRITERIA.length || s.some(v => !(v >= 1 && v <= 5))) throw new Error('scores 1~5 required for ' + b.label);
      const total = s.reduce((a, v) => a + v, 0);
      const m = MODELS.find(x => x.id === b.modelId);
      return { label: b.label, model: m.name, maker: m.maker, scores: s, total, chars: b.text.length };
    });
    rows.sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));
    rows.forEach((r, i) => { r.rank = i > 0 && r.total === rows[i - 1].total ? rows[i - 1].rank : i + 1; });
    return rows;
  }

  // 사용량 메모: 화면 위 「오늘 사용량(%)」을 질문 전·후로 적으면, 내 질문 길이 기준으로 남은 횟수를 어림
  // log: [{before, after}] (0~100)
  function usage(log) {
    const valid = log.filter(x => x.after >= x.before && x.after <= 100 && x.before >= 0);
    if (!valid.length) return { perQuestion: null, used: null, left: null };
    const per = valid.reduce((a, x) => a + (x.after - x.before), 0) / valid.length;
    const used = valid[valid.length - 1].after;
    const left = per > 0 ? Math.floor((100 - used) / per) : null;
    return {
      perQuestion: +per.toFixed(2),
      used,
      left,
      tokensPerQuestion: +(per / 100 * LIMITS.dailyTokens).toFixed(0), // 하루 40,000 × 비율 (화면 % 기준 환산)
    };
  }

  function toMarkdown(prompt, rows, date) {
    const head = `# EBS AI 5종 블라인드 비교 결과 (${date})\n\n질문:\n\n\`\`\`\n${prompt}\n\`\`\`\n\n`;
    const tbl = ['| 순위 | 가린 이름 | 모델 | ' + CRITERIA.join(' | ') + ' | 합계 | 답변 글자 수 |',
      '|---|---|---|' + CRITERIA.map(() => '---').join('|') + '|---|---|']
      .concat(rows.map(r => `| ${r.rank} | ${r.label} | ${r.model} (${r.maker}) | ${r.scores.join(' | ')} | ${r.total} | ${r.chars} |`));
    return head + tbl.join('\n') + '\n\n점수는 내가 매긴 주관 점수입니다. 모델 버전은 공식 페이지에 나와 있지 않습니다.\n';
  }

  // 복사 결과를 항상 사람이 읽는 문장으로 돌려줌. clipboard: navigator.clipboard 모양의 객체(없을 수 있음),
  // fallback: 글을 선택해 execCommand('copy')를 시도하는 함수(성공하면 true). 둘 다 안 되면 직접 복사 안내.
  const COPY_MSG = {
    ok: '복사됐어요. AI이솦 입력 칸에 붙여 넣으세요.',
    empty: '먼저 「질문 만들기」를 눌러 주세요.',
    manual: '이 브라우저는 자동 복사가 안 돼요. 위 글을 길게 눌러 직접 복사하세요.',
  };
  async function copyText(text, clipboard, fallback) {
    if (!text || !String(text).trim()) return { ok: false, reason: 'empty', msg: COPY_MSG.empty };
    if (clipboard && typeof clipboard.writeText === 'function') {
      try {
        // 권한 창이 안 닫히거나 응답이 없으면 1.5초 뒤 실패로 보고 선택 복사·직접 복사 안내로 넘어감
        await Promise.race([clipboard.writeText(text), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 1500))]);
        return { ok: true, reason: 'clipboard', msg: COPY_MSG.ok };
      } catch (e) { /* 권한 거부·시간 초과 → 아래로 */ }
    }
    try { if (fallback && fallback() === true) return { ok: true, reason: 'fallback', msg: COPY_MSG.ok }; } catch (e) { /* 무시 */ }
    return { ok: false, reason: 'manual', msg: COPY_MSG.manual };
  }

  return { MODELS, LIMITS, PURPOSES, CRITERIA, buildPrompt, checkFiles, makeBlind, reveal, usage, toMarkdown, ext, copyText, COPY_MSG };
});
