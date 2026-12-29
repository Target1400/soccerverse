// Nomi da controllare sul web per le "Scommesse": giovani per cui SoccerRatings non usa ancora statistiche vere (meno di 300 minuti),
// quindi stima solo da rating base del club, età e ruolo, in squadre dove i compagni le statistiche le hanno.
//   A: stanno accumulando minuti (vicini ai 300, o in crescita rispetto a una lettura precedente)
//   B: zero o pochissimi minuti: sul web si controlla se in realtà giocano
//   C: calo previsto e club forse sbagliato: solo da segnalare
// Qui non si decide niente: è una lista di lavoro. Uso: node tools/bets.mjs <cartella precedente> <cartella nuova>
import {readFileSync, writeFileSync, appendFileSync, copyFileSync, existsSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {cifra} from './cifra.mjs';
const [, , PREV = 'prev', OUT = 'out'] = process.argv;
const SV = process.env.SV_BASE || 'https://play.soccerverse.com', PACK = process.env.PACK_URL || 'https://downloads.soccerverse.com/svpack/packv2/default.json', BR = process.env.BR_BASE || 'https://baseratings.soccerratings.org';
const MAX_AGE = 23, MIN_OVR = 55, MIN_BUY = 500, MATES = 8, MIN_EDGE = 2, MIN_UP = 3, N = {A: 40, B: 40, C: 15}, FILES = ['candidati.bin', 'candidati-day.json'];   // elenco cifrato e, in chiaro, solo il giorno
const today = Math.floor(Date.now() / 86400000), monday = today - (today + 4 - 1 + 7) % 7, sleep = ms => new Promise(r => setTimeout(r, ms));
const say = t => { console.log(t); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, '- ' + t + '\n'); };
const json = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch (e) { return null; } }, gz = f => gunzipSync(readFileSync(f)).toString().split('\n').filter(Boolean).map(r => r.split(','));
const chiaro = json(join(PREV, 'candidati.json'));   // formato vecchio, in chiaro
const keep = async why => { if (chiaro && !existsSync(join(PREV, FILES[0]))) { writeFileSync(join(OUT, FILES[0]), await cifra(chiaro)); writeFileSync(join(OUT, FILES[1]), JSON.stringify({day: chiaro.day})); }
  for (const f of FILES) if (existsSync(join(PREV, f))) copyFileSync(join(PREV, f), join(OUT, f)); say('Scommesse: ' + why); process.exit(0); };
const get = async (url, text) => { for (let k = 1; ; k++) try { const r = await fetch(url, {signal: AbortSignal.timeout(60000), headers: {'User-Agent': 'SoccerverseTacticalAssistant/1.0'}}); if (!r.ok) throw new Error('HTTP ' + r.status); return text ? await r.text() : await r.json(); } catch (e) { if (k >= 3) throw e; await sleep(2000 * k); } };
const med = v => { v.sort((a, b) => a - b); return v[v.length >> 1]; };
const move = d => { d = Math.round(d); const x = Math.abs(d); return Math.sign(d) * (x <= 5 ? x : 5 + Math.ceil((x - 5) / 2)); }, back = m => Math.sign(m) * (Math.abs(m) <= 5 ? Math.abs(m) : 5 + (Math.abs(m) - 5) * 2 - 1);

const old = json(join(PREV, FILES[1])) || chiaro, state = json(join(OUT, 'state.json')) || {};
if (old && old.day >= monday && !process.env.FORCE) await keep('nomi della settimana già pronti.');
if (state.left?.length || !state.pages) await keep("aspetto che l'elenco completo sia finito.");
try {
  // Rating base, campionato e divisione di ogni club (le colonne si leggono dalla fine: i nomi possono contenere virgole)
  const T = new Map(); for (const r of (await get(BR + '/api/export/base-ratings', true)).replace(/^\uFEFF/, '').trim().split(/\r?\n/).slice(1)) {
    const a = r.split(','), n = a.length, name = r.match(/^\d+,("(?:[^"]|"")*"|[^,]*)/)?.[1].replace(/^"|"$/g, '').replace(/""/g, '"'); T.set(+a[0], {name, br: +a[n - 4] || 0, cc: a[n - 11], div: +a[n - 10] || 0}); }
  const pool = gz(join(OUT, 'pool.gz')).map(a => ({id: +a[0], proj: +a[1], cur: +a[2], team: +a[3], league: +a[4], min: +a[5], pos: a[6], f: +a[8] || 0})).filter(p => p.proj > 0 && !(p.f & 8));
  const mates = new Map(); for (const p of pool) if (p.min >= 300) mates.set(p.team, (mates.get(p.team) || 0) + 1);
  // Punti sopra il rating base di chi ha statistiche vere, 300-1200 minuti: valore tipico per campionato e reparto
  const line = s => s === 'GK' ? 'P' : /B$/.test(s) ? 'D' : /^F/.test(s) ? 'A' : 'C', G = new Map(), add = (k, v) => { if (!G.has(k)) G.set(k, []); G.get(k).push(v); };
  for (const p of pool) { const t = T.get(p.team); if (!t?.br || p.min < 300 || p.min > 1200) continue; const v = p.cur + back(p.proj - p.cur) - t.br; add(p.league + line(p.pos), v); add('*' + line(p.pos), v); }
  const PT = new Map([...G].map(([k, v]) => [k, v.length >= 15 ? med(v) : null])), pts = p => PT.get(p.league + line(p.pos)) ?? PT.get('*' + line(p.pos)) ?? 5;
  // Minuti di un giro di almeno 6 giorni fa
  const md = join(OUT, 'minutes'), days = existsSync(md) ? readdirSync(md).map(f => parseInt(f)).filter(x => x > 0).sort((a, b) => a - b) : [], last = days.at(-1), ref = days.filter(x => last - x >= 6).at(-1);
  const before = ref ? new Map(gz(join(md, ref + '.gz')).map(a => [+a[0], [+a[1], +a[2]]])) : null;
  const P = new Map(pool.filter(p => p.min < 300 && T.get(p.team)?.br).map(p => [p.id, p]));
  const names = new Map(((await get(PACK))?.PackData?.PlayerData?.P || []).map(p => [+p.id, [p.f, p.s].filter(Boolean).join(' ')]));
  const L = {A: [], B: [], C: []};
  for (let pg = 1, pages = 1; pg <= pages; pg++) {
    const d = await get(`${SV}/datacentre/dumps/player_earnings?threshold=20&limit=500&min_rating=${MIN_OVR}&max_age=${MAX_AGE}&min_buyable=${MIN_BUY}&page=${pg}`);
    pages = d.meta.total_pages; const F = d.meta.fields;
    for (const r of d.data) {
      const m = Object.fromEntries(F.map((f, i) => [f, r[i]])), p = P.get(m.player_id); if (!p) continue;
      const t = T.get(p.team), ovr = m.player_rating, mt = mates.get(p.team) || 0, est = Math.min(99, ovr + move(t.br + pts(p) - ovr)), b = before?.get(p.id), dm = before && (!b || b[0] === p.team) ? p.min - (b?.[1] || 0) : 0;
      const x = {id: p.id, name: names.get(p.id) || '', age: m.player_age, nat: m.player_nationality, pos: p.pos, ovr, proj: p.proj, est, club: t.name, cc: t.cc, div: t.div, br: t.br, min: p.min, dm, mates: mt, avg: m.avg_price, buy: m.buyable, flags: p.f};
      const young = (23 - x.age) * .4, gain = (est - ovr) + (est - p.proj);
      if (mt >= MATES && est - p.proj >= MIN_EDGE && est - ovr >= MIN_UP) {
        if (p.min >= 90 || dm >= 60) L.A.push({...x, score: gain + young + Math.min(3, p.min / 100) + Math.min(5, dm / 45)});
        else L.B.push({...x, score: gain + young + (t.div === 1 ? 1 : 0)});
      } else if (ovr - p.proj >= 5 && p.f & 5) L.C.push({...x, score: ovr - p.proj + young});
    }
  }
  const out = {}, tot = {}; for (const k in L) { L[k].sort((a, b) => b.score - a.score || a.id - b.id); tot[k] = L[k].length; out[k] = L[k].slice(0, N[k]).map(x => ({...x, score: +x.score.toFixed(1)})); }
  writeFileSync(join(OUT, FILES[0]), await cifra({v: 2, u: Date.now(), day: today, ref: ref ? last - ref : 0, tot, ...out})); writeFileSync(join(OUT, FILES[1]), JSON.stringify({day: today}));
  say(`Scommesse, nomi da controllare: ${tot.A} giovani che accumulano minuti, ${tot.B} valutati solo su club ed età, ${tot.C} con club forse sbagliato`);
} catch (e) { console.error(e); await keep('nomi non aggiornati: ' + e.message); }
