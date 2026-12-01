const test = require('node:test');
const assert = require('node:assert');
const K = require('../kit.js');
const MB = 1024 * 1024;

test('공식 모델 5종, 만든 곳 포함', () => {
  assert.deepStrictEqual(K.MODELS.map(m => m.name), ['ChatGPT', 'Gemini', 'Claude', 'EXAONE', 'Solar']);
  assert.strictEqual(K.LIMITS.dailyTokens, 40000);
});

test('같은 질문은 5개 모델 대상, 이미지 생성은 Gemini만', () => {
  const p = K.buildPrompt('summary', '글');
  assert.strictEqual(p.targets.length, 5);
  assert.match(p.text, /확실하지 않음/);
  const img = K.buildPrompt('image', '고양이');
  assert.deepStrictEqual(img.targets, ['gemini']);
  assert.throws(() => K.buildPrompt('summary', '  '));
});

test('첨부: 2MB 이하 OK, 2~10MB 경고, 10MB 초과·형식 불가 실패', () => {
  const r = K.checkFiles([{ name: 'a.PNG', size: 1 * MB }, { name: 'b.pdf', size: 5 * MB }], 'claude');
  assert.strictEqual(r.items[0].status, 'ok');
  assert.strictEqual(r.items[1].status, 'warn');
  assert.strictEqual(r.ok, true);
  const bad = K.checkFiles([{ name: 'c.hwp', size: 1000 }, { name: 'd.jpg', size: 11 * MB }], 'gemini');
  assert.deepStrictEqual(bad.items.map(i => i.status), ['fail', 'fail']);
  assert.strictEqual(bad.ok, false);
});

test('첨부: 4개는 초과, Solar는 첨부 불가', () => {
  const four = Array.from({ length: 4 }, (_, i) => ({ name: i + '.png', size: 100 }));
  assert.strictEqual(K.checkFiles(four, 'chatgpt').ok, false);
  const s = K.checkFiles([{ name: 'a.png', size: 100 }], 'solar');
  assert.strictEqual(s.ok, false);
  assert.match(s.notes[0], /Solar/);
});

test('블라인드: 같은 seed면 같은 순서, 빈 답 제외, 라벨 A부터', () => {
  const ans = { chatgpt: 'x', gemini: 'y', claude: '', exaone: 'z', solar: 'w' };
  const a = K.makeBlind(ans, 42), b = K.makeBlind(ans, 42);
  assert.deepStrictEqual(a, b);
  assert.strictEqual(a.length, 4);
  assert.deepStrictEqual(a.map(x => x.label), ['A', 'B', 'C', 'D']);
  assert.ok(!a.some(x => x.modelId === 'claude'));
  assert.throws(() => K.makeBlind({ chatgpt: 'x' }, 1));
});

test('공개: 합계 순 정렬, 동점은 같은 순위, 점수 범위 검사', () => {
  const bl = K.makeBlind({ chatgpt: 'aa', gemini: 'bbb', solar: 'c' }, 3);
  const sc = {}; bl.forEach((x, i) => sc[x.label] = i === 0 ? [5, 5, 5] : [3, 3, 3]);
  const rows = K.reveal(bl, sc);
  assert.strictEqual(rows[0].total, 15);
  assert.strictEqual(rows[1].rank, rows[2].rank);
  assert.throws(() => K.reveal(bl, { A: [9, 1, 1] }));
  const md = K.toMarkdown('질문', rows, '2026-12-02');
  assert.match(md, /\| 1 \|/);
});

test('사용량 메모: 내 기록 평균으로 남은 횟수 어림', () => {
  const u = K.usage([{ before: 0, after: 4 }, { before: 4, after: 10 }]);
  assert.strictEqual(u.perQuestion, 5);
  assert.strictEqual(u.used, 10);
  assert.strictEqual(u.left, 18);
  assert.strictEqual(u.tokensPerQuestion, 2000);
  assert.strictEqual(K.usage([]).left, null);
  assert.strictEqual(K.usage([{ before: 5, after: 2 }]).perQuestion, null);
});
