// Aggiorna le proiezioni dei rating da SoccerRatings per l'Assistente tattico Soccerverse.
// Gira in GitHub Actions: legge il file precedente, sceglie i giocatori da aggiornare e scrive il nuovo file.
// Uso: node tools/projections.mjs <cartella precedente> <cartella nuova>
// Scrive projections.json (overall previsto di ogni giocatore) e details/NN.json (dettagli, 100 file divisi per id % 100).
import {readFileSync, writeFileSync, appendFileSync, mkdirSync, existsSync} from 'node:fs';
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
// Dettagli: id -> [rating base, minuti, ruolo, [attuale gk,tk,ps,sh], [proiezione gk,tk,ps,sh], [[club, paese-divisione, minuti, rating base], ...]]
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
const skills = r => r ? [r.goalkeeping, r.tackling, r.passing, r.shooting].map(v => typeof v === 'number' ? v : null) : null;

const data = load(join(PREVDIR, 'projections.json')), details = loadDetails(PREVDIR);
console.log('Proiezioni già salvate:', data.size);

const pack = await getJSON(PACK);
const all = (pack?.PackData?.PlayerData?.P || []).map(p => +p.id).filter(Boolean);
let listed = [];
try { listed = ((await getJSON(SV + '/v1/transfer-market/listed-ids?scope=all'))?.playerIds || []).map(Number); } catch (e) { console.log('Mercato non disponibile:', e.message); }
console.log('Giocatori nel gioco:', all.length, '· in vendita:', listed.length);

const age = id => data.has(id) ? today - data.get(id)[1] : Infinity;
const seen = new Set(), queue = [];
const add = id => { if (!seen.has(id)) { seen.add(id); queue.push(id); } };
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
const group = (name, ids) => { const n = queue.length; ids.forEach(add); parts.push(name + ' ' + (Math.min(queue.length, MAX) - Math.min(n, MAX))); };

if (ACCOUNT) try { group('tuoi', (await mine()).filter(id => age(id) >= MARKET_DAYS).sort(oldest)); } catch (e) { console.log('Account non letto:', e.message); }
group('in vendita', listed.filter(id => age(id) >= MARKET_DAYS).sort(oldest));
const inSale = new Set(listed);
group('riletti', [...data.keys()].filter(id => !inSale.has(id) && age(id) >= OLD_DAYS).sort(oldest).slice(0, OLD_MAX));
// Mai letti, dal più giovane al più vecchio: l'elenco arriva già ordinato e si legge solo quanto serve a riempire il giro
const young = [];
try {
  for (let pg = 1, pages = 1; pg <= pages && queue.length + young.length < MAX; pg++) {
    const d = await getJSON(SV + '/datacentre/players/detailed?per_page=1000&sort_by=dob&sort_order=desc&page=' + pg);
    pages = d?.total_pages || 0;
    for (const p of d?.items || []) if (!p.retired && !data.has(p.player_id) && !seen.has(p.player_id)) young.push(p.player_id);
  }
} catch (e) { console.log('Elenco per età non disponibile:', e.message); }
group('giovani', young);
group('altri', all.filter(id => !data.has(id)));
[...data.keys()].sort(oldest).forEach(add);                                               // se avanza posto: i più vecchi
console.log('In questo giro:', parts.join(', '));
const todo = queue.slice(0, MAX);
console.log('Da leggere in questa esecuzione:', todo.length);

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
let k = 0, ok = 0, none = 0, fail = 0, failRow = 0, stop = false, why = '';
await Promise.all(Array.from({length: PAR}, async () => {
  while (!stop && k < todo.length) {
    const id = todo[k++];
    await turn();
    if (stop) break;
    const sent = Date.now();
    try {
      const x = await getJSON(SR + '/api/player/' + id);
      const o = x?.projected_rating?.overall;
      if (typeof o === 'number' && o > 0) {
        data.set(id, [o, today]); ok++;
        const cl = Array.isArray(x.club_minutes) ? x.club_minutes.slice().sort((a, b) => (b.minutes || 0) - (a.minutes || 0)).slice(0, 4)
          .map(c => [c.team_name || '', (c.country_id || '') + '-' + (c.division ?? ''), c.minutes || 0, c.base_rating ?? null]) : [];
        details.set(id, [x.base_rating ?? null, x.total_minutes ?? 0, x.position || '', skills(x.current_rating), skills(x.projected_rating), cl]);
      } else { data.set(id, [0, today]); details.delete(id); none++; }
      failRow = 0; waits = 0;
    } catch (e) {
      if (e.limit) {
        limited++; todo.push(id);                    // si rilegge più tardi
        if (sent < pauseUntil || stop) continue;     // stessa ondata di 429: pausa già decisa
        const ms = e.after ? e.after * 1000 + 1000 : WAIT;
        if (++waits > MAX_WAITS || ms > 10 * 60000) { stop = true; why = 'SoccerRatings ha chiesto di fermarsi (HTTP 429)'; console.log(why + ': riprendo al prossimo giro.'); }
        else { pauseUntil = Date.now() + ms; console.log(`HTTP 429 dopo ${ok + none} giocatori: aspetto ${Math.round(ms / 1000)} s e riprendo.`); }
        continue;
      }
      fail++; failRow++;
      if (failRow >= 25) { stop = true; why = 'troppi errori di fila: ' + e.message; console.log('Mi fermo,', why); }
    }
  }
}));
console.log(`Lette: ${ok} con proiezione, ${none} senza, ${fail} errori.`);
save(OUTDIR, data); saveDetails(OUTDIR, details);
console.log('Salvate:', data.size, 'proiezioni e', details.size, 'schede in', OUTDIR);
const inMarket = listed.filter(id => data.has(id)).length;
const report = [`Letti in questo giro: **${ok + none}** su ${Math.min(MAX, queue.length)}`, `Scelti: ${parts.join(', ')}`, `Proiezioni salvate in tutto: **${data.size}**`, `Giocatori in vendita coperti: **${inMarket}** su ${listed.length}`, `Errori: ${fail} · risposte 429: ${limited}`, why ? `Fermato prima: ${why}` : 'Giro completato'];
console.log(report.join('\n').replaceAll('**', ''));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, '### Proiezioni\n' + report.map(x => '- ' + x).join('\n') + '\n');
if (!ok && !none) process.exitCode = 1;
