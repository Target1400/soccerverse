// "Da tenere d'occhio": una volta a settimana, il martedì, sceglie 5 giocatori (più 3 economici) che secondo i risultati reali di oggi potrebbero crescere più di quanto dice SoccerRatings.
// Uso: node tools/watch.mjs <cartella precedente> <cartella nuova>   (dopo projections.mjs, che scrive pool.gz e minutes/ nella cartella nuova)
// Segnale 1, base in salita: SoccerRatings calcola il rating base di un club dall'ultima stagione finita; qui si stima dalla classifica in corso.
// Segnale 2, minuti in crescita: minuti di oggi confrontati con quelli di un giro di almeno 6 giorni fa.
import {readFileSync, writeFileSync, appendFileSync, copyFileSync, existsSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {cifra} from './cifra.mjs';

const [, , PREV = 'prev', OUT = 'out'] = process.argv;
const BR = process.env.BR_BASE || 'https://baseratings.soccerratings.org';
const SV = process.env.SV_BASE || 'https://play.soccerverse.com';
const SR = process.env.SR_BASE || 'https://soccerratings.org';
const READ = +(process.env.READ || 40), READ_CHEAP = +(process.env.READ_CHEAP || 60); // schede singole lette per i migliori candidati delle due liste
const CHEAP = +(process.env.CHEAP || .03);         // prezzo massimo per influenza degli economici, in SVC
const PER_MIN = +(process.env.PER_MIN || 90);
const UA = {'User-Agent': 'SoccerverseTacticalAssistant/1.0 (+https://target1400.github.io/soccerverse/)'};
const today = Math.floor(Date.now() / 86400000), sleep = ms => new Promise(r => setTimeout(r, ms));
const say = t => { console.log(t); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, '- ' + t + '\n'); };
const json = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch (e) { return null; } };

// Regole di scelta: la priorità va ai giovani; dai 28 anni in su al massimo MAX_OLD su 5
const young = a => a <= 21 ? 4 : a <= 23 ? 3 : a <= 25 ? 1.5 : a < 28 ? 0 : -4 - (a - 28);
const MIN_GAMES = 8, MIN_GAIN = 3, MIN_EDGE = 2, MIN_UP = 3, MIN_MIN = 900, MAX_AGE = 33, OLD = 28, MAX_OLD = 1, MIN_OVR = 60, MIN_BUY = 500, STALE = 60, MAX_GAIN = 12; // un salto di base oltre MAX_GAIN è quasi sempre un dato sbagliato
const K = 10; // partite "medie" aggiunte alla classifica: con poche giornate i punti a partita contano meno

// la lista è cifrata (watch.bin): qui basta sapere di che giorno è. watch.json = formato vecchio, in chiaro
const chiaro = json(join(PREV, 'watch.json')), old = json(join(PREV, 'watch-day.json')) || (chiaro && {day: chiaro.day, ok: Array.isArray(chiaro.cheap)}), state = json(join(OUT, 'state.json')) || {};
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, "\n### Da tenere d'occhio\n");
const keepOld = async why => {
  if (chiaro && !existsSync(join(PREV, 'watch.bin'))) { writeFileSync(join(OUT, 'watch.bin'), await cifra(chiaro)); writeFileSync(join(OUT, 'watch-day.json'), JSON.stringify(old)); }
  for (const f of ['watch.bin', 'watch-day.json', 'standings.json']) if (existsSync(join(PREV, f))) copyFileSync(join(PREV, f), join(OUT, f)); say(why); process.exit(0); };
// Una lista a settimana: si rifà al primo giro utile da martedì (se martedì salta, il giorno dopo). Il giorno 0 del calendario Unix era un giovedì.
const tuesday = today - (today + 4 - 2 + 7) % 7, date = d => new Date(d * 86400000).toISOString().slice(0, 10);
if (old && old.day >= tuesday && old.ok && !process.env.FORCE) await keepOld('Lista della settimana già pronta (' + date(old.day) + '), prossima da martedì ' + date(tuesday + 7) + '.');
if (state.left?.length || !state.pages) await keepOld("Aspetto che l'elenco completo dei giocatori sia finito.");

let slot = 0;
async function get(url, text) {
  for (let k = 1; ; k++) {
    const now = Date.now(), t = Math.max(now, slot); slot = t + 60000 / PER_MIN; await sleep(t - now);
    try {
      const r = await fetch(url, {headers: UA, signal: AbortSignal.timeout(30000)});
      if (r.ok) return text ? await r.text() : await r.json();
      if (r.status === 404) return null;
      if (r.status === 429) slot = Date.now() + (+r.headers.get('retry-after') || 60) * 1000;
      throw new Error('HTTP ' + r.status);
    } catch (e) { if (k >= 3) throw new Error(e.message + ' ' + url); await sleep(1500 * k); }
  }
}
function csv(t) {
  const rows = []; let row = [], c = '', q = false; t = t.replace(/^\uFEFF/, '');
  for (let i = 0; i < t.length; i++) { const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { row.push(c); c = ''; } else if (ch === '\n') { row.push(c.replace(/\r$/, '')); rows.push(row); row = []; c = ''; } else c += ch; }
  if (c || row.length) { row.push(c); rows.push(row); }
  const h = rows.shift(); return rows.filter(r => r.length === h.length).map(r => Object.fromEntries(h.map((k, i) => [k, r[i]])));
}

try {
  // Regola di ogni campionato: rating base in funzione dei punti a partita, ricavata dall'ultima stagione finita
  const base = csv(await get(BR + '/api/export/base-ratings', true)), seas = await get(BR + '/api/export/latest-complete');
  const by = new Map(); for (const r of base) if (r.ppg && r.new_base_rating && r.season) { const l = +r.league_id; if (!by.has(l)) by.set(l, []); by.get(l).push([+r.ppg, +r.new_base_rating, r]); }
  const rule = new Map(); let ok = 0, tot = 0;
  for (const [l, v] of by) {
    if (v.length < 8) continue;
    const n = v.length, mx = v.reduce((a, x) => a + x[0], 0) / n, my = v.reduce((a, x) => a + x[1], 0) / n;
    const sxx = v.reduce((a, x) => a + (x[0] - mx) ** 2, 0); if (!sxx) continue;
    const a = v.reduce((s, x) => s + (x[0] - mx) * (x[1] - my), 0) / sxx, f = x => my + a * (x - mx), err = Math.max(...v.map(x => Math.abs(f(x[0]) - x[1])));
    tot += n; ok += v.filter(x => Math.abs(f(x[0]) - x[1]) <= 1).length;
    if (err <= 1.5) rule.set(l, {f, a, lo: Math.min(...v.map(x => x[1])), hi: Math.max(...v.map(x => x[1])), cc: v[0][2].country_code, div: +v[0][2].division, name: v[0][2].league_name});
  }
  if (ok / tot < .95) throw new Error('la regola dei rating base non torna più (' + Math.round(ok / tot * 100) + '%)');

  // Campionati in corso
  const inGame = new Set(base.filter(r => r.in_game === 'Y').map(r => +r.league_id)), cur = [];
  for (const l of seas.leagues || []) for (const x of l.reasons || []) {
    const m = x.match(/^(\d+): (\d+) games, season end (\d{4}-\d\d-\d\d)/); if (!m || !rule.has(l.leagueId) || !inGame.has(l.leagueId)) continue;
    const end = Math.floor(Date.parse(m[3]) / 86400000), games = +m[2];
    if (+m[1] > l.latestComplete && end > today + 14 && games >= Math.max(MIN_GAMES, (l.maxGames || 0) / 3)) cur.push({id: l.leagueId, season: +m[1], end: m[3], total: l.maxGames, games});
  }
  const oldSt = json(join(PREV, 'standings.json')) || {}, st = {}, club = new Map(); let bad = 0, still = 0;
  for (const l of cur) {
    let d; try { d = await get(`${BR}/api/standings/${l.id}?season=${l.season}`); } catch (e) { bad++; if (bad > 25) throw new Error('classifiche non disponibili: ' + e.message); continue; }
    const best = new Map(); for (const r of d?.standings || []) if (r.played > 0 && (!best.has(r.team_id) || best.get(r.team_id).played < r.played)) best.set(r.team_id, r);
    const rows = [...best.values()], played = rows.reduce((a, r) => a + r.played, 0); if (rows.length < 6) continue;
    const o = oldSt[l.id]; st[l.id] = o && o[0] === played && o[2] === l.season ? o : [played, today, l.season];
    if (today - st[l.id][1] > STALE) { still++; continue; }                            // classifica ferma da troppo tempo
    const mean = rows.reduce((a, r) => a + r.points, 0) / played, R = rule.get(l.id);
    for (const r of rows) {
      if (r.played < MIN_GAMES || !(r.base_rating >= 40 && r.base_rating <= 99)) continue;
      const n = r.played, N = Math.max(l.total || n, n), skill = (r.points + K * mean) / (n + K), fin = (r.points + (N - n) * skill) / N; // punti a partita attesi a fine stagione
      const nb = Math.min(R.hi, Math.max(R.lo, Math.round(R.f(fin))));
      // Incertezza (1 deviazione): esito delle partite che mancano e forza vera della squadra, tradotti in punti di rating base
      const sd = Math.hypot(1.3 * Math.sqrt(N - n) / N, 1.3 / Math.sqrt(n + K) * (N - n) / N) * R.a;
      club.set(r.team_id, {sd: +Math.max(.5, sd).toFixed(1), name: r.team_name, lid: l.id, lg: R.name, cc: R.cc, div: R.div, rank: r.rank, teams: r.group_name ? rows.filter(x => x.group_name === r.group_name).length : rows.length, n, N, pts: r.points, base: r.base_rating, nb, end: l.end});
    }
  }

  // Giocatori: elenco completo e minuti di un giro precedente
  const pool = new Map(gunzipSync(readFileSync(join(OUT, 'pool.gz'))).toString().split('\n').filter(Boolean).map(r => { const a = r.split(','); return [+a[0], {proj: +a[1], cur: +a[2], team: +a[3], min: +a[5], pos: a[6], nodata: +a[7]}]; }));
  const mdir = join(OUT, 'minutes'), days = existsSync(mdir) ? readdirSync(mdir).map(f => parseInt(f)).filter(x => x > 0).sort((a, b) => a - b) : [];
  const last = days.at(-1), ref = days.filter(x => last - x >= 6).at(-1), before = new Map();
  if (ref) for (const r of gunzipSync(readFileSync(join(mdir, ref + '.gz'))).toString().split('\n')) { const a = r.split(',').map(Number); if (a[0]) before.set(a[0], a); }

  // Mercato delle influenze: chi si può comprare oggi, prezzo e rendimento
  const mk = new Map();
  for (let pg = 1, pages = 1; pg <= pages; pg++) {
    const d = await (async () => { for (let k = 1; ; k++) try { const r = await fetch(`${SV}/datacentre/dumps/player_earnings?threshold=20&limit=500&page=${pg}`, {headers: UA, signal: AbortSignal.timeout(60000)}); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); } catch (e) { if (k >= 3) throw new Error('mercato Soccerverse: ' + e.message); await sleep(2000 * k); } })();
    pages = d.meta.total_pages; const F = d.meta.fields; for (const a of d.data) { const o = Object.fromEntries(F.map((f, i) => [f, a[i]])); mk.set(o.player_id, o); }
  }

  // La proiezione di ogni abilità si avvicina all'obiettivo: fino a 5 punti tutto, oltre 5 metà del resto arrotondata per eccesso.
  // Qui si fa il conto al contrario (con l'obiettivo più basso possibile) e poi con la base nuova.
  const move = d => { d = Math.round(d); const x = Math.abs(d); return Math.sign(d) * (x <= 5 ? x : 5 + Math.ceil((x - 5) / 2)); }, back = m => Math.sign(m) * (Math.abs(m) <= 5 ? Math.abs(m) : 5 + (Math.abs(m) - 5) * 2 - 1);
  const PT = [[300, 4.5], [900, 6.2], [2500, 8.2], [Infinity, 12.4]], pts = m => PT.find(x => m < x[0])[1];   // punti medi sopra la base per fascia di minuti
  const cand = [];
  for (const [id, m] of mk) {
    const p = pool.get(id), c = p && club.get(p.team); if (!c || !p.proj || m.player_age > MAX_AGE || m.player_rating < MIN_OVR || !(m.buyable >= MIN_BUY)) continue;
    const ovr = m.player_rating, sig = []; let gain = 0, dm = 0;
    if (c.nb - c.base >= MIN_GAIN && c.nb - c.base <= MAX_GAIN && p.min >= MIN_MIN) { sig.push(1); gain += c.nb - c.base; }
    const b = before.get(id);
    if (ref && (!b || b[1] === p.team)) {
      dm = p.min - (b ? b[2] : 0); const w = (last - ref) / 7, soon = p.min + dm / w * 8;                    // stessa andatura per altre 8 settimane
      if (dm >= 150 * w / 2 && dm >= 150 && p.min < 2500 && pts(soon) > pts(p.min)) { sig.push(2); gain += (pts(soon) - pts(p.min)) / 2; } // metà della differenza media: stima prudente
    }
    if (!sig.length) continue;
    const est = Math.min(99, ovr + move(back(p.proj - ovr) + gain)), edge = est - p.proj, up = est - ovr;   // caso migliore: tutti i minuti con questo club
    if (edge < MIN_EDGE || up < MIN_UP) continue;
    const score = up + edge + (sig.length > 1 ? 1 : 0) + young(m.player_age) + Math.min(1, p.min / 2500);
    cand.push({id, score, gain, extra: score - up - edge, ovr, proj: p.proj, est, pos: p.pos, age: m.player_age, min: p.min, dm: sig.includes(2) ? dm : 0, dd: sig.includes(2) ? last - ref : 0, sig, team: p.team, ...c,
      gc: m.club_id, buy: m.buyable, avg: m.avg_price, pay: m.payback});
  }
  cand.sort((a, b) => b.score - a.score || b.ovr - a.ovr || a.id - b.id);
  // Il rating finale è la media dei club degli ultimi 18 mesi, pesata sui minuti: la base nuova conta solo per i minuti giocati con questo club.
  // La quota si legge nella scheda del giocatore, partendo dai candidati migliori.
  let read = 0, lost = 0;
  const refine = async (list, max) => { const good = [];
  for (const x of list.slice(0, max)) {
    if (good.length >= 12 && good.map(y => y.score).sort((a, b) => b - a)[9] >= x.score) break;   // gli altri non possono più superare i primi
    let d; try { d = await get(SR + '/api/player/' + x.id); } catch (e) { if (++lost > 10) break; continue; }
    read++; const cl = d?.club_minutes || [], all = cl.reduce((a, c) => a + (c.minutes || 0), 0), here = cl.filter(c => c.team_id === x.team).reduce((a, c) => a + (c.minutes || 0), 0);
    if (!all || !d.current_rating || !d.projected_rating || d.retired || d.free_agent) continue;
    const share = here / all, bg = x.sig.includes(1) ? x.nb - x.base : 0, eff = bg * share, other = x.gain - bg;
    const calc = g => Math.min(99, Math.max(...['goalkeeping', 'tackling', 'passing', 'shooting'].map(k => { const c = d.current_rating[k], q = d.projected_rating[k]; return typeof c === 'number' && typeof q === 'number' && q > 50 ? c + move(back(q - c) + g) : 0; })));
    x.est = calc(eff + other); const w = Math.max(.5, x.sd * share); x.lo = calc(eff + other - w); x.hi = calc(eff + other + w);
    if (x.hi - x.lo > 3) { x.lo = Math.max(x.lo, x.est - 2); x.hi = Math.min(x.hi, x.lo + 3); }                       // forbice di 3 punti al massimo, dalla parte prudente
    x.pn = [d.firstname, d.lastname].filter(Boolean).join(' ') || d.name || ''; x.here = here; x.all = all; x.eff = +eff.toFixed(1); x.proj = d.projected_rating.overall;
    const up = x.est - x.ovr, edge = x.est - x.proj; if (edge < MIN_EDGE || up < MIN_UP || (bg && here < 450)) continue;
    x.score = up + edge + x.extra; good.push(x);
  }
  return good.sort((a, b) => b.score - a.score || b.ovr - a.ovr || a.id - b.id); };
  const good = await refine(cand, READ), top = [], nt = {}, nl = {}; let olds = 0;
  for (const x of good) { if (top.length >= 5) break; if ((nt[x.team] || 0) >= 1 || (nl[x.lid] || 0) >= 2 || (x.age >= OLD && olds >= MAX_OLD)) continue; if (x.age >= OLD) olds++; nt[x.team] = 1; nl[x.lid] = (nl[x.lid] || 0) + 1; top.push(x); }
  const topR = good.filter(x => !top.includes(x)).slice(0, 5);   // riserve: entrano se il controllo sul web esclude un nome
  // Economici: stesse regole, influenza sotto CHEAP, chi non è già tra i migliori; 3 al massimo, uno per club e per campionato
  const inTop = new Set(top.map(x => x.id)), known = good.filter(x => x.avg / 1e4 < CHEAP && !inTop.has(x.id)), done = new Set(cand.slice(0, READ).map(x => x.id));
  const pool2 = [...known, ...await refine(cand.filter(x => x.avg / 1e4 < CHEAP && !inTop.has(x.id) && !known.includes(x) && !(x.all && done.has(x.id))), READ_CHEAP)].sort((a, b) => b.score - a.score || b.ovr - a.ovr || a.id - b.id), cheap = [], ct = {}, cl2 = {}; let co = 0;
  for (const x of pool2) { if (cheap.length >= 3) break; if (ct[x.team] || cl2[x.lid] || (x.age >= OLD && co >= MAX_OLD)) continue; if (x.age >= OLD) co++; ct[x.team] = cl2[x.lid] = 1; cheap.push(x); }
  const cheapR = pool2.filter(x => !cheap.includes(x)).slice(0, 5);
  for (const x of new Set([...top, ...cheap, ...topR, ...cheapR])) { delete x.lid; delete x.extra; delete x.gain; x.score = +x.score.toFixed(2); }
  // da quante settimane un nome è in lista lo dice il controllo settimanale (campo since di controllo.bin)
  writeFileSync(join(OUT, 'watch.bin'), await cifra({v: 1, u: Date.now(), day: today, next: tuesday + 7, leagues: cur.length - bad - still, clubs: club.size, up: [...club.values()].filter(c => c.nb - c.base >= MIN_GAIN).length, cand: good.length, ref: ref ? last - ref : 0, max: CHEAP, top, cheap, topR, cheapR}));
  writeFileSync(join(OUT, 'watch-day.json'), JSON.stringify({day: today, ok: true}));
  writeFileSync(join(OUT, 'standings.json'), JSON.stringify(st));
  say(`Classifiche lette: ${cur.length - bad} (non riuscite ${bad}, ferme ${still}) · club: ${club.size} · regola entro 1 punto: ${(ok / tot * 100).toFixed(1)}%`);
  say(`Candidati: ${cand.length}, schede lette ${read} (${lost} non riuscite), validi ${good.length} · scelti: ${top.length}`);
  say(`Economici sotto ${CHEAP} SVC: ${cheap.length}`);
  say(ref ? `Minuti confrontati con ${last - ref} giorni fa` : 'Minuti: serve almeno una settimana di storico');
} catch (e) { console.error(e); await keepOld('Non aggiornato, resta la lista precedente: ' + e.message); }
