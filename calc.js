// 画面に依存しない計算・書き出し・読み込み。ブラウザでは Calc、Node のテストでは module.exports
const Calc = (() => {
  const DAY = 864e5;
  const CATS = ['食事', '交通', '手数料', 'その他'];
  // コード, 名前, 記号, 小数の桁
  const CUR = `JPY|日本円|¥|0
PHP|フィリピン・ペソ|₱|2
AUD|オーストラリア・ドル|A$|2
USD|米ドル|$|2
EUR|ユーロ|€|2
GBP|英ポンド|£|2
NZD|NZドル|NZ$|2
CAD|カナダ・ドル|C$|2
CHF|スイス・フラン|CHF |2
CNY|人民元|元|2
HKD|香港ドル|HK$|2
TWD|台湾ドル|NT$|1
KRW|韓国ウォン|₩|0
SGD|シンガポール・ドル|S$|2
THB|タイ・バーツ|฿|2
MYR|マレーシア・リンギット|RM |2
IDR|インドネシア・ルピア|Rp |0
VND|ベトナム・ドン|₫|0
INR|インド・ルピー|₹|2
AED|UAEディルハム|AED |2
SAR|サウジ・リヤル|SAR |2
BRL|ブラジル・レアル|R$|2
MXN|メキシコ・ペソ|MX$|2
SEK|スウェーデン・クローナ|SEK |2
PLN|ポーランド・ズウォティ|PLN |2
TRY|トルコ・リラ|₺|2`.split('\n').map(l => { const [code, name, sign, digits] = l.split('|'); return { code, name, sign, digits: +digits }; });
  const byCode = new Map(CUR.map(c => [c.code, c]));

  function parseAmount(text) {
    let s = String(text ?? '').normalize('NFKC').replace(/\s/g, '');
    if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.'); // 12,50 は欧州式の小数
    s = s.replace(/,/g, '');
    return /^(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
  }

  const two = n => String(n).padStart(2, '0');
  const isoDate = d => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  const dayNum = iso => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) / DAY; };
  const isDate = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && new Date(dayNum(s) * DAY).toISOString().slice(0, 10) === s;
  const tripDays = t => dayNum(t.end) - dayNum(t.start) + 1;

  function defaultTrip(trips, today) {
    const by = [...trips].sort((a, b) => a.start < b.start ? -1 : a.start > b.start ? 1 : 0);
    return by.find(t => t.start <= today && today <= t.end) ?? by.find(t => t.start > today) ?? by.at(-1) ?? null;
  }

  // rates は「1円あたりの外貨」
  const yenRate = (cur, rates) => cur === 'JPY' ? 1 : rates?.[cur] > 0 ? 1 / rates[cur] : null;
  const fillPending = (items, rates) => items.map(i => {
    const rate = i.yen === null ? yenRate(i.cur, rates) : null;
    return rate === null ? i : { ...i, rate, yen: Math.round(i.amt * rate) };
  });

  function summary(trip, items, today) {
    const mine = items.filter(i => i.trip === trip.id), done = mine.filter(i => i.yen !== null);
    const sum = a => a.reduce((n, i) => n + i.yen, 0);
    const days = tripDays(trip), day = dayNum(today) - dayNum(trip.start) + 1;
    const phase = day < 1 ? 'before' : day > days ? 'after' : 'during';
    const spent = sum(done), left = trip.total - spent;
    let todayLeft = null, nextDaily = null;
    if (phase === 'during') {
      const rest = days - day, past = sum(done.filter(i => i.date < today)), now = sum(done.filter(i => i.date === today));
      todayLeft = Math.floor((trip.total - past) / (rest + 1) - now);
      if (rest) nextDaily = Math.floor((trip.total - past - now) / rest);
    }
    return { phase, days, day, spent, left, pending: mine.length - done.length, todayLeft, nextDaily, perDay: Math.floor(left / days),
      byCat: Object.fromEntries(CATS.map(c => [c, sum(done.filter(i => i.cat === c))])) };
  }

  function toCsv(trips, items) {
    const names = new Map(trips.map(t => [t.id, t.name]));
    const cell = v => {
      let s = String(v ?? '');
      if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; // Excel で式として実行させない
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = [...items].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0)
      .map(i => [names.get(i.trip), i.date, i.cat, i.amt, i.cur, i.yen, i.rate, i.memo]);
    return '\uFEFF' + [['出張', '日付', '分類', '金額', '通貨', '円', '1単位あたりの円', 'メモ'], ...rows].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
  }

  // 保存データとバックアップの両方をここで検査する
  function check(d) {
    const need = ok => { if (!ok) throw Error('データの形式が正しくありません'); };
    const num = n => Number.isFinite(n) && n >= 0;
    const ids = a => new Set(a.map(x => x.id)).size === a.length;
    const id = s => typeof s === 'string' && /^[\w-]{1,64}$/.test(s);
    need(d && Array.isArray(d.trips) && Array.isArray(d.items));
    const trips = d.trips.map(t => {
      need(t && id(t.id) && typeof t.name === 'string' && isDate(t.start) && isDate(t.end) && t.start <= t.end && num(t.daily) && num(t.total) && byCode.has(t.cur));
      return { id: t.id, name: t.name, start: t.start, end: t.end, daily: t.daily, total: t.total, cur: t.cur };
    });
    const known = new Set(trips.map(t => t.id));
    const items = d.items.map(i => {
      need(i && id(i.id) && known.has(i.trip) && isDate(i.date) && num(i.amt) && byCode.has(i.cur) && CATS.includes(i.cat) && typeof i.memo === 'string');
      need(i.yen === null ? i.rate === null : num(i.yen) && num(i.rate));
      return { id: i.id, trip: i.trip, date: i.date, amt: i.amt, cur: i.cur, cat: i.cat, yen: i.yen, rate: i.rate, memo: i.memo };
    });
    need(ids(trips) && ids(items));
    return { trips, items };
  }
  const toBackup = d => JSON.stringify({ app: 'nittou', v: 1, trips: d.trips, items: d.items }, null, 1);
  function readBackup(text) {
    const d = JSON.parse(text);
    if (d?.app !== 'nittou' || d.v !== 1) throw Error('このアプリのバックアップではありません');
    return check(d);
  }

  return { CATS, CUR, byCode, parseAmount, isoDate, isDate, tripDays, defaultTrip, yenRate, fillPending, summary, toCsv, toBackup, readBackup };
})();
if (typeof module !== 'undefined') module.exports = Calc;
