// Aggiorna le proiezioni dei rating da SoccerRatings per l'Assistente tattico Soccerverse.
// Gira in GitHub Actions: legge il file precedente, sceglie i giocatori da aggiornare e scrive il nuovo file.
// Uso: node tools/projections.mjs <cartella precedente> <cartella nuova>
// Ogni esecuzione ha un numero massimo di richieste, usate in quest'ordine:
//  1. elenco completo di SoccerRatings, 100 giocatori per richiesta (un giro intero al giorno, diviso su più esecuzioni se serve)
//  2. schede singole con le abilità (pulsante "i" del sito)
// Scrive projections.json (overall previsto), details/NN.json (schede, 100 file divisi per id % 100), pool.gz (club, minuti e ruolo
// di tutti, con gol e assist reali), stats/NN.json (statistiche reali degli ultimi 18 mesi, 100 file divisi per id % 100), minutes/<giorno>.gz (minuti alla fine di un giro, per vedere chi gioca di più) e state.json (pagine ancora da leggere).
import {readFileSync, writeFileSync, appendFileSync, mkdirSync, existsSync, readdirSync} from 'node:fs';
import {gzipSync, gunzipSync} from 'node:zlib';
import {join} from 'node:path';

const [, , PREVDIR = 'prev', OUTDIR = 'out'] = process.argv;
const SHARDS = 100;
const SV = process.env.SV_BASE || 'https://play.soccerverse.com';
const PACK = process.env.PACK_URL || 'https://downloads.soccerverse.com/svpack/packv2/default.json';
const SR = process.env.SR_BASE || 'https://soccerratings.org';
const MAX = +(process.env.MAX || 950);            // richieste massime a SoccerRatings per esecuzione (loro limite: circa 1000)
const PAR = +(process.env.PARALLEL || 3);          // richieste in parallelo
const PER_MIN = +(process.env.PER_MIN || 100);     // richieste al minuto in tutto (SoccerRatings si blocca a 120)
const WAIT = +(process.env.WAIT_MS || 65000);      // attesa dopo un HTTP 429, se il sito non ne indica una
const MAX_WAITS = +(process.env.MAX_WAITS || 3);   // dopo tante attese di fila senza risposta ci si ferma
const MARKET_DAYS = +(process.env.MARKET_DAYS || 7); // i giocatori in vendita si aggiornano almeno ogni N giorni
const OLD_DAYS = +(process.env.OLD_DAYS || 14);      // i giocatori già letti e non in vendita si rileggono dopo N giorni...
const OLD_MAX = +(process.env.OLD_MAX || 150);       // ...ma al massimo tanti per giro
const LIST_DAYS = +(process.env.LIST_DAYS || 1);      // l'elenco completo ricomincia dopo N giorni
const PP = 100;                                      // giocatori per pagina dell'elenco (massimo di SoccerRatings)
const ACCOUNT = (process.env.ACCOUNT || '').trim();  // account con la precedenza: suoi assistiti, influenze e rosa del club allenato
const UA = {'User-Agent': 'SoccerverseTacticalAssistant/1.0 (+https://target1400.github.io/soccerverse/)', 'Accept': 'application/json'};
const today = Math.floor(Date.now() / 86400000);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getJSON(url, tries = 3) {
  for (let k = 1; ; k++) {
    try {
      const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 20000);
      const r = await fetch(url, {headers: UA, signal: ctl.signal}); clearTimeout(tm);
      if (r.status === 404) return null;
      if (r.status === 429) { const e = new Error('HTTP 429'); e.limit = true; e.after = +r.headers.get('retry-after') || 0; throw e; } // limite raggiunto: decide chi chiama
      if (r.ok) return await r.json();
      if (k >= tries || (r.status < 500 && r.status !== 429)) throw new Error('HTTP ' + r.status);
    } catch (e) { if (e.limit || k >= tries) throw e; }
    await sleep(2000 * k);
  }
}

// File compatto: id ordinati, a gruppi "differenza id,overall,giorni prima della data base" separati da ;
function load(path) {
  const m = new Map();
  try {
    const j = JSON.parse(readFileSync(path, 'utf8'));
    if (j && j.v === 1 && typeof j.d === 'string') {
      let id = 0;
      for (const g of j.d.split(';')) { if (!g) continue; const [di, o, dd] = g.split(',').map(Number); id += di; m.set(id, [o, j.base - dd]); }
    }
  } catch (e) {}
  return m;
}
function save(dir, m) {
  const ids = [...m.keys()].sort((a, b) => a - b); let prev = 0; const parts = [];
  for (const id of ids) { const [o, day] = m.get(id); parts.push((id - prev) + ',' + o + ',' + (today - day)); prev = id; }
  mkdirSync(dir, {recursive: true});
  writeFileSync(join(dir, 'projections.json'), JSON.stringify({v: 1, src: 'SoccerRatings.org', u: Date.now(), base: today, n: ids.length, d: parts.join(';')}));
}
// Dettagli: id -> [rating base, minuti, ruolo, [attuale gk,tk,ps,sh], [proiezione gk,tk,ps,sh], [[club, paese-divisione, minuti, rating base, gol, assist], ...], giorno di lettura, overall previsto quel giorno]
function loadDetails(dir) {
  const m = new Map();
  for (let k = 0; k < SHARDS; k++) {
    const f = join(dir, 'details', String(k).padStart(2, '0') + '.json');
    if (existsSync(f)) try { for (const [id, v] of Object.entries(JSON.parse(readFileSync(f, 'utf8')))) m.set(+id, v); } catch (e) {}
  }
  return m;
}
function saveDetails(dir, m) {
  mkdirSync(join(dir, 'details'), {recursive: true});
  const sh = Array.from({length: SHARDS}, () => ({}));
  for (const [id, v] of m) sh[id % SHARDS][id] = v;
  sh.forEach((o, k) => writeFileSync(join(dir, 'details', String(k).padStart(2, '0') + '.json'), JSON.stringify(o)));
}
// Elenco: id -> [proiezione, attuale, club, campionato, minuti, ruolo, 1 se senza dati di partita, segni: 1 club solo ipotizzato, 2 club già confermato, 4 codice cambiato, 8 svincolato o ritirato, tutti i ruoli come maschera (0 = non ancora letti), gol, assist (vuoti = non ancora letti)]
function loadPool(dir) {
  const m = new Map();
  try { for (const r of gunzipSync(readFileSync(join(dir, 'pool.gz'))).toString().split('\n')) { if (!r) continue; const a = r.split(','); m.set(+a[0], [+a[1], +a[2], +a[3], +a[4], +a[5], a[6], +a[7], +a[8] || 0, +a[9] || 0, a[10] ? +a[10] : null, a[11] ? +a[11] : null]); } } catch (e) {}
  return m;
}
const gz = (f, t) => writeFileSync(f, gzipSync(t, {level: 9}));
function savePool(dir, m) { gz(join(dir, 'pool.gz'), [...m.keys()].sort((a, b) => a - b).map(id => id + ',' + m.get(id).join(',')).join('\n')); }
// Ruoli secondo SoccerRatings, per il confronto con quelli del gioco: differenza di id (vuota se 1), ruolo principale (lettera A-P), tutti i ruoli in base 36 (vuoto se non ancora letti)
const RB = ['GK', 'LB', 'CB', 'RB', 'DML', 'DMC', 'DMR', 'LM', 'CM', 'RM', 'AML', 'AMC', 'AMR', 'FL', 'FC', 'FR'];
const mask = l => (Array.isArray(l) ? l : []).reduce((m, x) => { const i = RB.indexOf(x === 'AM' ? 'AMC' : x); return i < 0 ? m : m | 1 << i; }, 0);
function saveRoles(dir, m) {
  let prev = 0; const o = [];
  for (const id of [...m.keys()].sort((a, b) => a - b)) { const v = m.get(id), i = RB.indexOf(v[5] === 'AM' ? 'AMC' : v[5]); if (i < 0) continue; o.push((id - prev === 1 ? '' : id - prev) + String.fromCharCode(65 + i) + (v[8] ? v[8].toString(36) : '')); prev = id; }
  writeFileSync(join(dir, 'roles.json'), JSON.stringify({v: 1, u: Date.now(), d: o.join(';')}));
}
// Storico dei minuti: il giro appena finito più al massimo 5 giri precedenti, distanti almeno 3 giorni l'uno dall'altro
function saveMinutes(prev, dir, m, done) {
  const src = join(prev, 'minutes'), dst = join(dir, 'minutes'); mkdirSync(dst, {recursive: true});
  const days = existsSync(src) ? readdirSync(src).map(f => parseInt(f)).filter(d => d > 0 && (!done || d < today)).sort((a, b) => a - b) : [];
  const keep = []; days.forEach((d, i) => { if (!keep.length || d - keep.at(-1) >= 3 || (!done && i === days.length - 1)) keep.push(d); });
  for (const d of keep.slice(done ? -5 : -6)) writeFileSync(join(dst, d + '.gz'), readFileSync(join(src, d + '.gz')));
  if (done) gz(join(dst, today + '.gz'), [...m].filter(([, v]) => v[4] > 0).sort((a, b) => a[0] - b[0]).map(([id, v]) => id + ',' + v[2] + ',' + v[4]).join('\n'));
}
// Statistiche reali: id -> [minuti, gol, assist, % di pari ruolo dello stesso campionato con meno minuti, % con meno gol e assist al minuto (solo da 300 minuti, mai per i portieri)]
const LINE = {GK: 'P', LB: 'D', CB: 'D', RB: 'D', FL: 'A', FC: 'A', FR: 'A', AML: 'A', AMR: 'A'}, MINR = 300, MINQ = 20;
function saveStats(dir, m, day) {
  const G = new Map(), T = Array.from({length: SHARDS}, () => ({}));
  for (const v of m.values()) if (v[4] > 0) { const k = v[3] + (LINE[v[5]] || 'C'); let g = G.get(k); if (!g) G.set(k, g = {m: [], r: [], n: 0}); g.m.push(v[4]); if (v[9] != null) { g.n++; if (v[4] >= MINR) g.r.push((v[9] + v[10]) / v[4]); } }
  for (const g of G.values()) { g.m.sort((a, b) => a - b); g.r.sort((a, b) => a - b); }
  const below = (l, x) => { let a = 0, b = l.length; while (a < b) { const c = a + b >> 1; if (l[c] < x) a = c + 1; else b = c; } return Math.floor(a * 100 / l.length); };
  let n = 0;
  for (const [id, v] of m) {
    if (!(v[4] > 0) || v[9] == null) continue;
    const g = G.get(v[3] + (LINE[v[5]] || 'C')), full = v[3] && g.n >= g.m.length * .9;
    T[id % SHARDS][id] = [v[4], v[9], v[10], full && g.m.length >= MINQ ? below(g.m, v[4]) : null, full && v[5] !== 'GK' && v[4] >= MINR && g.r.length >= MINQ && v[9] + v[10] > 0 ? below(g.r, (v[9] + v[10]) / v[4]) : null, v[2] || 0]; n++;
  }
  mkdirSync(join(dir, 'stats'), {recursive: true});
  T.forEach((p, k) => writeFileSync(join(dir, 'stats', String(k).padStart(2, '0') + '.json'), JSON.stringify({v: 1, d: day || null, p})));
  return n;
}
const skills = r => r ? [r.goalkeeping, r.tackling, r.passing, r.shooting].map(v => typeof v === 'number' ? v : null) : null;

const data = load(join(PREVDIR, 'projections.json')), details = loadDetails(PREVDIR), pool = loadPool(PREVDIR);
for (const [id, v] of details) if (v.length < 8) { v[6] = data.get(id)?.[1] ?? 0; v[7] = data.get(id)?.[0] ?? 0; } // file del formato precedente
let state = {}; try { state = JSON.parse(readFileSync(join(PREVDIR, 'state.json'), 'utf8')); } catch (e) {}
console.log('Proiezioni già salvate:', data.size);

const pack = await getJSON(PACK);
const all = (pack?.PackData?.PlayerData?.P || []).map(p => +p.id).filter(Boolean);
let listed = [];
try { listed = ((await getJSON(SV + '/v1/transfer-market/listed-ids?scope=all'))?.playerIds || []).map(Number); } catch (e) { console.log('Mercato non disponibile:', e.message); }
console.log('Giocatori nel gioco:', all.length, '· in vendita:', listed.length);

// Ritmo comune a tutti i canali: una richiesta ogni 60/PER_MIN secondi. Un 429 mette in pausa tutti.
let slot = 0, pauseUntil = 0, waits = 0, limited = 0;
async function turn() {
  for (;;) {
    const now = Date.now(), t = Math.max(now, slot, pauseUntil);
    slot = t + 60000 / PER_MIN;
    await sleep(t - now);
    if (Date.now() >= pauseUntil) return; // se nel frattempo è arrivato un 429, si rimette in coda
  }
}
// Esegue le letture in parallelo, al ritmo comune; un 429 rimette in coda la lettura, troppi errori fermano tutto
let stop = false, why = '', fail = 0, failRow = 0;
async function run(todo, one) {
  let k = 0;
  await Promise.all(Array.from({length: PAR}, async () => {
    while (!stop && k < todo.length) {
      const it = todo[k++];
      await turn();
      if (stop) break;
      const sent = Date.now();
      try { await one(it); failRow = 0; waits = 0; }
      catch (e) {
        if (e.limit) {
          limited++; todo.push(it);                    // si rilegge più tardi
          if (sent < pauseUntil || stop) continue;     // stessa ondata di 429: pausa già decisa
          const ms = e.after ? e.after * 1000 + 1000 : WAIT;
          if (++waits > MAX_WAITS || ms > 10 * 60000) { stop = true; why = 'SoccerRatings ha chiesto di fermarsi (HTTP 429)'; console.log(why + ': riprendo al prossimo giro.'); }
          else { pauseUntil = Date.now() + ms; console.log(`HTTP 429: aspetto ${Math.round(ms / 1000)} s e riprendo.`); }
          continue;
        }
        fail++; failRow++;
        if (failRow >= 25) { stop = true; why = 'troppi errori di fila: ' + e.message; console.log('Mi fermo,', why); }
      }
    }
  }));
}

// 1. Elenco completo, a pagine
let listOk = 0, listed100 = 0, pages = state.pages || 0;
async function readPage(pg) {
  const d = await getJSON(SR + `/api/players?per_page=${PP}&page=${pg}`);
  if (!Array.isArray(d?.players) || d.per_page !== PP || !d.total_pages) throw new Error('elenco in un formato inatteso');
  if (!d.players.length && pg <= d.total_pages) throw new Error('pagina vuota');
  pages = d.total_pages;
  for (const p of d.players) {
    const id = +p.player_id, o = p.projected_rating; if (!id) continue;
    data.set(id, [typeof o === 'number' && o > 0 ? o : 0, today]); listed100++;
    pool.set(id, [o || 0, p.current_rating || 0, p.team_id || 0, p.league_id || 0, p.minutes || 0, String(p.position || '').replace(/\W/g, ''), p.nodata ? 1 : 0,
      (p.club_fallback ? 1 : 0) | (p.real_life_club?.status === 'confirmed' ? 2 : 0) | (p.id_link?.includes('changed') ? 4 : 0) | (p.free_agent || p.retired ? 8 : 0), mask(p.multi_positions),
      typeof p.goals === 'number' ? p.goals : 0, typeof p.assists === 'number' ? p.assists : 0]);
  }
  listOk++;
}
let listDone = false;
if (state.r !== 2) state = {...state, left: [], start: 0};                                   // una volta sola: rilegge l'elenco per avere gol e assist
if (!state.left?.length && today - (state.start ?? 0) >= LIST_DAYS) {
  await run([1], readPage);                                                                // la prima pagina dice quante sono
  if (listOk) state = {r: 2, sd: state.sd, start: today, pages, left: Array.from({length: pages - 1}, (_, i) => i + 2)};
}
if (state.left?.length) {
  const left = new Set(state.left), first = state.left.slice(0, Math.max(0, MAX - listOk));
  console.log('Elenco:', left.size, 'pagine da leggere, in questa esecuzione', first.length);
  await run(first, async pg => { await readPage(pg); left.delete(pg); });
  state.left = [...left].filter(pg => pg <= pages); state.pages = pages;
  listDone = !state.left.length;
}
const room = stop ? 0 : Math.max(0, MAX - listOk - fail);
console.log(`Elenco: ${listOk} pagine lette, ${listed100} giocatori. Restano ${room} richieste per le schede.`);

// 2. Schede singole
const age = id => details.has(id) ? today - details.get(id)[6] : Infinity;
const old = id => { const v = details.get(id); return !!v && v[1] > 0 && v[5]?.length > 0 && v[5][0].length < 6; };  // scheda letta prima che si salvassero gol e assist
const noProj = id => data.get(id)?.[0] === 0;                                               // SoccerRatings non ha una proiezione: niente scheda
const seen = new Set(), queue = [];
const add = id => { if (!seen.has(id) && !noProj(id)) { seen.add(id); queue.push(id); } };
const oldest = (a, b) => { const x = age(a), y = age(b); return x === y ? 0 : y - x; };     // mai letti, poi i più vecchi

// Giocatori dell'account: dati pubblici del gioco
async function mine() {
  const rpc = async calls => {
    const r = await fetch(SV + '/v1/gsp', {method: 'POST', headers: {...UA, 'Content-Type': 'application/json'}, signal: AbortSignal.timeout(30000),
      body: JSON.stringify(calls.map(([method, params], id) => ({jsonrpc: '2.0', id, method, params})))});
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return (await r.json()).sort((x, y) => x.id - y.id).map(x => x?.result?.data);
  };
  const [ag, sh, mc] = await rpc([['get_agents_players', {agent_name: ACCOUNT}], ['get_user_share_balances', {name: ACCOUNT}], ['get_managers_club', {manager_name: ACCOUNT}]]);
  const squad = mc?.club_id ? (await rpc([['get_squad', {club_id: mc.club_id}]]))[0] : [];
  return [...new Set([...(ag || []).map(p => p.player_id), ...(sh || []).filter(b => b.share?.player != null && b.balance?.total > 0).map(b => b.share.player), ...(squad || []).map(p => p.player_id)].map(Number))];
}
const parts = [];
const group = (name, ids) => { const n = queue.length; ids.forEach(add); parts.push(name + ' ' + (Math.min(queue.length, room) - Math.min(n, room))); };

if (ACCOUNT) try { group('tuoi', (await mine()).filter(id => old(id) || age(id) >= MARKET_DAYS).sort(oldest)); } catch (e) { console.log('Account non letto:', e.message); }
group('in vendita', listed.filter(id => old(id) || age(id) >= MARKET_DAYS).sort(oldest));
const inSale = new Set(listed);
group('cambiati', [...details.keys()].filter(id => data.get(id)?.[0] > 0 && data.get(id)[0] !== details.get(id)[7]).sort(oldest)); // la proiezione non è più quella della scheda
group('riletti', [...details.keys()].filter(id => !inSale.has(id) && age(id) >= OLD_DAYS).sort(oldest).slice(0, OLD_MAX));
group('senza gol', [...details.keys()].filter(old).sort(oldest).slice(0, 300));
// Mai letti, dal più giovane al più vecchio: l'elenco arriva già ordinato e si legge solo quanto serve a riempire il giro
const young = [];
try {
  for (let pg = 1, pages = 1; pg <= pages && queue.length + young.length < room; pg++) {
    const d = await getJSON(SV + '/datacentre/players/detailed?per_page=1000&sort_by=dob&sort_order=desc&page=' + pg);
    pages = d?.total_pages || 0;
    for (const p of d?.items || []) if (!p.retired && !details.has(p.player_id) && !noProj(p.player_id) && !seen.has(p.player_id)) young.push(p.player_id);
  }
} catch (e) { console.log('Elenco per età non disponibile:', e.message); }
group('giovani', young);
group('altri', all.filter(id => !details.has(id)));
[...details.keys()].sort(oldest).forEach(add);                                               // se avanza posto: i più vecchi
console.log('Schede di questo giro:', parts.join(', '));
const todo = queue.slice(0, room);
console.log('Schede da leggere:', todo.length);

let ok = 0, none = 0;
await run(todo, async id => {
  const x = await getJSON(SR + '/api/player/' + id);
  const o = x?.projected_rating?.overall;
  if (typeof o === 'number' && o > 0) {
    data.set(id, [o, today]); ok++;
    const cl = Array.isArray(x.club_minutes) ? x.club_minutes.slice().sort((a, b) => (b.minutes || 0) - (a.minutes || 0)).slice(0, 4)
      .map(c => [c.team_name || '', (c.country_id || '') + '-' + (c.division ?? ''), c.minutes || 0, c.base_rating ?? null, c.goals || 0, c.assists || 0]) : [];
    if (/^\d{4}-\d\d-\d\d$/.test(x.match_data_updated_date || '') && x.match_data_updated_date > (state.sd || '')) state.sd = x.match_data_updated_date;
    details.set(id, [x.base_rating ?? null, x.total_minutes ?? 0, x.position || '', skills(x.current_rating), skills(x.projected_rating), cl, today, o]);
  } else { data.set(id, [0, today]); details.delete(id); none++; }
});
console.log(`Schede lette: ${ok} con proiezione, ${none} senza, ${fail} errori.`);
save(OUTDIR, data); saveDetails(OUTDIR, details); savePool(OUTDIR, pool); saveRoles(OUTDIR, pool); const nst = saveStats(OUTDIR, pool, state.sd); saveMinutes(PREVDIR, OUTDIR, pool, listDone);
writeFileSync(join(OUTDIR, 'state.json'), JSON.stringify(state));
console.log('Salvate:', data.size, 'proiezioni e', details.size, 'schede in', OUTDIR);
const has = [...data.values()].filter(v => v[0] > 0).length, inMarket = listed.filter(id => details.has(id)).length;
const report = [`Proiezioni salvate: **${has}** su ${all.length} giocatori`,
  `Elenco completo: ${listOk} pagine lette in questo giro` + (state.left?.length ? `, ne restano ${state.left.length} per il prossimo` : listDone ? ', giro intero finito' : ', già aggiornato oggi'),
  `Schede "i" lette: **${ok + none}** (${parts.join(', ')})`, `Schede salvate in tutto: **${details.size}** · in vendita coperti: ${inMarket} su ${listed.length}`,
  `Statistiche reali: ${nst} giocatori, aggiornate al ${state.sd || '?'}`,
  `Errori: ${fail} · risposte 429: ${limited}`, why ? `Fermato prima: ${why}` : 'Giro completato'];
console.log(report.join('\n').replaceAll('**', ''));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, '### Proiezioni\n' + report.map(x => '- ' + x).join('\n') + '\n');
if (!ok && !none && !listOk) process.exitCode = 1;
