// Nomi da controllare a mano per le "Scommesse": giovani con pochi minuti per cui SoccerRatings prevede un calo: spesso il club è ipotizzato o non più attuale (per esempio un prestito finito).
// Se nella realtà giocano in un club più forte, la proiezione è sbagliata e il club si può segnalare. Qui non si decide niente: è una lista di lavoro.
// Uso: node tools/bets.mjs <cartella precedente> <cartella nuova>
import {readFileSync, writeFileSync, appendFileSync, copyFileSync, existsSync} from 'node:fs';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
const [, , PREV = 'prev', OUT = 'out'] = process.argv;
const SV = process.env.SV_BASE || 'https://play.soccerverse.com', PACK = process.env.PACK_URL || 'https://downloads.soccerverse.com/svpack/packv2/default.json';
const MAX_AGE = 25, MIN_OVR = 58, MIN_BUY = 500, MIN_DROP = 2, N = 60, FILE = 'candidati.json';
const today = Math.floor(Date.now() / 86400000), monday = today - (today + 4 - 1 + 7) % 7, sleep = ms => new Promise(r => setTimeout(r, ms));
const say = t => { console.log(t); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, '- ' + t + '\n'); };
const json = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch (e) { return null; } };
const keep = why => { if (existsSync(join(PREV, FILE))) copyFileSync(join(PREV, FILE), join(OUT, FILE)); say('Scommesse: ' + why); process.exit(0); };
const get = async url => { for (let k = 1; ; k++) try { const r = await fetch(url, {signal: AbortSignal.timeout(60000), headers: {'User-Agent': 'SoccerverseTacticalAssistant/1.0'}}); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); } catch (e) { if (k >= 3) throw e; await sleep(2000 * k); } };

const old = json(join(PREV, FILE)), state = json(join(OUT, 'state.json')) || {};
if (old && old.day >= monday && !process.env.FORCE) keep('nomi della settimana già pronti.');
if (state.left?.length || !state.pages) keep("aspetto che l'elenco completo sia finito.");
try {
  const pool = gunzipSync(readFileSync(join(OUT, 'pool.gz'))).toString().split('\n').filter(Boolean).map(r => r.split(','));
  if (!pool.some(a => +a[8] & 1)) keep("l'elenco non ha ancora i segni sul club: arrivano con il prossimo giro intero.");
  const P = new Map(); for (const a of pool) { const f = +a[8] || 0; if (!(f & 8) && +a[5] < 300 && +a[1] > 0 && +a[2] - +a[1] >= MIN_DROP) P.set(+a[0], {proj: +a[1], team: +a[3], league: +a[4], min: +a[5], pos: a[6], guess: f & 1, conf: f & 2 ? 1 : 0, changed: f & 4 ? 1 : 0, youth: +a[4] === 0 || +a[4] === 702 ? 1 : 0}); }
  const names = new Map(((await get(PACK))?.PackData?.PlayerData?.P || []).map(p => [+p.id, [p.f, p.s].filter(Boolean).join(' ')]));
  const list = [];
  for (let pg = 1, pages = 1; pg <= pages; pg++) {
    const d = await get(`${SV}/datacentre/dumps/player_earnings?threshold=20&limit=500&min_rating=${MIN_OVR}&max_age=${MAX_AGE}&min_buyable=${MIN_BUY}&page=${pg}`);
    pages = d.meta.total_pages; const F = d.meta.fields;
    for (const r of d.data) { const m = Object.fromEntries(F.map((f, i) => [f, r[i]])), p = P.get(m.player_id); if (!p) continue;
      const drop = m.player_rating - p.proj; if (drop < MIN_DROP) continue;
      list.push({id: m.player_id, name: names.get(m.player_id) || '', age: m.player_age, nat: m.player_nationality, ovr: m.player_rating, ...p, drop, avg: m.avg_price, buy: m.buyable, score: drop + Math.max(0, 25 - m.player_age) * .5 + p.guess * 3 + p.changed * 2 - p.youth * 6 + (m.player_rating - 58) * .15}); }
  }
  list.sort((a, b) => b.score - a.score || a.id - b.id);
  writeFileSync(join(OUT, FILE), JSON.stringify({v: 1, u: Date.now(), day: today, tot: list.length, list: list.slice(0, N).map(x => ({...x, score: +x.score.toFixed(1)}))}));
  say(`Scommesse: ${P.size} giocatori con pochi minuti e calo previsto, ${list.length} giovani acquistabili, ${Math.min(N, list.length)} nomi da controllare sul web`);
} catch (e) { console.error(e); keep('nomi non aggiornati: ' + e.message); }
