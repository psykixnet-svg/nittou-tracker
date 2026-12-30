const test = require('node:test'), assert = require('node:assert/strict');
const C = require('./calc.js');
const trip = { id: 't1', name: 'ソウル', start: '2026-12-01', end: '2026-12-04', daily: 3000, total: 12000, cur: 'KRW' };
const it = (id, date, yen, o = {}) => ({ id, trip: 't1', date, amt: 1000, cur: 'KRW', cat: '食事', yen, rate: yen === null ? null : yen / 1000, memo: '', ...o });
const two = [it('a', '2026-12-01', 1350, { cat: '交通' }), it('b', '2026-12-02', 4100)];

test('金額の読み取り', () => {
  for (const [s, n] of [['38,000', 38000], ['３８０００', 38000], ['12,50', 12.5], ['12.50', 12.5], ['1,234.5', 1234.5], ['1,234,567', 1234567], ['.5', .5]]) assert.equal(C.parseAmount(s), n, s);
  for (const s of ['', '.', 'abc', '-5', '1.2.3', '1e5']) assert.ok(Number.isNaN(C.parseAmount(s)), s);
});
test('日付は端末の現地日付', () => assert.equal(C.isoDate(new Date(2026, 11, 2, 0, 5)), '2026-12-02'));
test('日数は両端を含み年をまたげる', () => {
  assert.equal(C.tripDays(trip), 4);
  assert.equal(C.tripDays({ start: '2026-12-30', end: '2027-01-02' }), 4);
});
test('使いすぎた日はマイナス、翌日からならす', () => {
  const s = C.summary(trip, two, '2026-12-02');
  assert.deepEqual([s.phase, s.day, s.days, s.spent, s.left, s.todayLeft, s.nextDaily], ['during', 2, 4, 5450, 6550, -550, 3275]);
  assert.deepEqual(s.byCat, { 食事: 4100, 交通: 1350, 手数料: 0, その他: 0 });
});
test('最終日は残り全部で、明日の額はない', () => {
  const s = C.summary(trip, two, '2026-12-04');
  assert.equal(s.todayLeft, 6550); assert.equal(s.nextDaily, null);
});
test('出発前の支払いは差し引く', () => {
  const pre = [it('p', '2026-11-30', 2000)];
  const b = C.summary(trip, pre, '2026-11-30');
  assert.deepEqual([b.phase, b.perDay], ['before', 2500]);
  assert.equal(C.summary(trip, pre, '2026-12-01').todayLeft, 2500);
});
test('帰国後は収支。終了日より後の支払いも含む', () => {
  const s = C.summary(trip, [...two, it('z', '2026-12-05', 9000)], '2026-12-10');
  assert.deepEqual([s.phase, s.left], ['after', -2450]);
});
test('円未確定は合計に入れず件数を出す。別の出張は混ぜない', () => {
  const s = C.summary(trip, [...two, it('n', '2026-12-02', null), it('x', '2026-12-02', 999, { trip: 't2' })], '2026-12-02');
  assert.deepEqual([s.spent, s.pending], [5450, 1]);
});
test('レートが取れたら未確定だけ換算する', () => {
  const r = C.fillPending([it('a', '2026-12-01', 1350), it('n', '2026-12-02', null, { amt: 38000 })], { KRW: 10 });
  assert.deepEqual(r.map(x => x.yen), [1350, 3800]);
  assert.equal(C.yenRate('JPY', null), 1); assert.equal(C.yenRate('USD', null), null);
});
test('最初に開く出張: 出張中 → 次の予定 → 直近の過去', () => {
  const a = { ...trip, id: 'a' }, b = { ...trip, id: 'b', start: '2027-01-10', end: '2027-01-12' }, c = { ...trip, id: 'c', start: '2027-03-01', end: '2027-03-02' };
  const f = d => C.defaultTrip([c, a, b], d)?.id;
  assert.deepEqual([f('2026-12-02'), f('2026-12-20'), f('2027-05-01')], ['a', 'b', 'c']);
  assert.equal(C.defaultTrip([], '2026-12-02'), null);
});
test('CSVは区切り文字と式を無害化する', () => {
  const csv = C.toCsv([trip], [it('a', '2026-12-01', 1350, { memo: '=1+1,"水"\n2本' })]);
  assert.ok(csv.startsWith('\uFEFF出張,'));
  assert.ok(csv.includes(`"'=1+1,""水""\n2本"`));
});
test('バックアップは往復でき、不正なら断る', () => {
  const d = { trips: [trip], items: [...two, it('n', '2026-12-02', null)] };
  assert.deepEqual(C.readBackup(C.toBackup(d)), d);
  const bad = f => { const x = JSON.parse(C.toBackup(d)); f(x); return JSON.stringify(x); };
  for (const s of ['', '{}', 'null', '[1]', bad(x => x.items[0].yen = '1'), bad(x => x.items[0].trip = 'none'), bad(x => x.trips[0].start = '2026-13-40'), bad(x => x.trips[0].end = '2026-11-01'), bad(x => x.trips[0].id = '"><img>'), bad(x => x.items[1].id = 'a'), bad(x => x.items[0].cur = 'ZZZ')])
    assert.throws(() => C.readBackup(s), undefined, s.slice(0, 80));
});
