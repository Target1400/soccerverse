// Voci di mercato: assistiti di chi ha un codice (scheda «i») e giocatori della settimana di Da tenere d'occhio (per tutti gli abbonati e amici). Il file tools/voci.bin è cifrato e lo legge solo il sito.
// Uso: 1) node tools/voci.mjs agenti prev out                 (GitHub Actions) copia dal sito l'elenco, già cifrato, degli account da seguire
//      2) node tools/voci.mjs lista CHIAVE CARTELLA           scrive CARTELLA/lista.json: chi va controllato adesso (al massimo MAX nomi). In CARTELLA servono agenti.bin, watch.bin, pool.gz e details/ del ramo data
//      3) node tools/voci.mjs scrivi CHIAVE CARTELLA scelte.json   controlla le scelte e scrive tools/voci.bin
// CHIAVE è un file che contiene la chiave privata (riga "const MCK = '…'" del sito, nel repository privato). Non copiarla mai qui. CARTELLA sta fuori dal repository.
// scelte.json: {visti:{id:[voce,…]}, togli:[{id,url}]}   [] = cercato, nessuna voce. voce: {k,it,en,fr,src,url,day}; k = o offerta, i interesse, r rinnovo, p prestito, t trattativa
import {readFileSync, writeFileSync, existsSync, copyFileSync, mkdirSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {cifra, decifra} from './cifra.mjs';
const [, , CMD, A, B, C] = process.argv, OUT = join(dirname(fileURLToPath(import.meta.url)), 'voci.bin'), MAX = +process.env.MAX || 85;
const SITO = 'https://itkverse.ichithekiller.workers.dev/api/agenti', API = 'https://play.soccerverse.com/v1/gsp', PACK = 'https://downloads.soccerverse.com/svpack/packv2/default.json';
const die = t => { console.error('ERRORE: ' + t); process.exit(1); }, json = f => JSON.parse(readFileSync(f, 'utf8'));
const oggi = new Date().toISOString().slice(0, 10), gg = d => Math.round((Date.parse(oggi) - Date.parse(d)) / 864e5), VIVA = 90;

if (CMD === 'agenti') {
  mkdirSync(B, {recursive: true}); const old = join(A, 'agenti.bin'), f = join(B, 'agenti.bin');
  try {
    const r = await fetch(SITO, {signal: AbortSignal.timeout(20000)}), b = Buffer.from(await r.arrayBuffer());
    if (!r.ok || b.length < 284 || b.length > 1e5 || !/octet-stream/.test(r.headers.get('content-type') || '')) throw new Error('risposta ' + r.status);
    writeFileSync(f, b); console.log('Elenco degli account aggiornato');
  } catch (e) { console.log('Elenco non letto (' + e.message + '): resta il precedente'); if (existsSync(old)) copyFileSync(old, f); }
  process.exit(0);
}
if (!['lista', 'scrivi'].includes(CMD) || !A || !B) die('comando non valido, leggi le istruzioni in cima al file');
const t0 = readFileSync(A, 'utf8'), KEY = /const MCK = '([A-Za-z0-9+/=]+)'/.exec(t0)?.[1] || t0.trim();
const V = existsSync(OUT) ? await decifra(readFileSync(OUT), KEY) : {v: 1, t: {}, d: {}};

if (CMD === 'lista') {
  const ag = (await decifra(readFileSync(join(B, 'agenti.bin')), KEY)).a || [];
  // Da tenere d'occhio: gli stessi nomi che mostra il sito (via gli esclusi dal controllo del martedì, dentro le riserve)
  const OW = new Map(), fw = join(B, 'watch.bin'), fc = join(dirname(OUT), 'controllo.bin');
  if (existsSync(fw)) {
    const W = await decifra(readFileSync(fw), KEY), c = existsSync(fc) ? await decifra(readFileSync(fc), KEY) : {}, no = new Set((c.hide || []).map(h => h.id));
    for (const [a, r, n] of [[W.top, W.topR, 5], [W.cheap, W.cheapR, 3], [c.bets, [], 3]]) for (const x of [...(a || []), ...(r || [])].filter(x => !no.has(x.id) && !OW.has(x.id)).slice(0, n)) OW.set(x.id, x);
  }
  if (!ag.length && !OW.size) { writeFileSync(join(B, 'lista.json'), JSON.stringify({agenti: 0, tutti: [], ora: []})); console.log('Nessun account da seguire: compila "Nome agente" in Gestione accessi.'); process.exit(0); }
  const rpc = async c => { const r = await fetch(API, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(c.map(([method, params], id) => ({jsonrpc: '2.0', id, method, params})))}); if (!r.ok) die('gioco non raggiungibile: ' + r.status); return (await r.json()).sort((a, b) => a.id - b.id).map(x => x.error ? die('il gioco ha risposto con un errore') : x.result?.data || []); };
  const P = new Map(); (ag.length ? await rpc(ag.map(a => ['get_agents_players', {agent_name: a}])) : []).forEach((l, i) => { if (!l.length) console.log(`Attenzione: l'account numero ${i + 1} non ha assistiti`); for (const p of l) P.set(p.player_id, p); });
  if (ag.length && !P.size) die('nessun assistito trovato');
  const nA = P.size; for (const x of OW.values()) if (!P.has(x.id)) P.set(x.id, {player_id: x.id, rating: x.ovr, age: x.age});
  const D = {}, det = id => { const k = String(id % 100).padStart(2, '0'); D[k] ??= existsSync(join(B, 'details', k + '.json')) ? json(join(B, 'details', k + '.json')) : {}; return D[k][id]; };
  const names = new Map(((await (await fetch(PACK)).json()).PackData?.PlayerData?.P || []).map(p => [+p.id, [p.f, p.s].filter(Boolean).join(' ')]));
  const [m, d] = [+oggi.slice(5, 7), +oggi.slice(8)], aperto = m === 1 || m === 2 && d < 5 || m === 6 && d > 14 || m === 7 || m === 8 || m === 9 && d < 4;
  const viva = id => (V.d[id] || []).some(x => gg(x.day) <= VIVA), ogni = id => OW.has(id) ? 6 : viva(id) ? (aperto ? 6 : 13) : 28;
  const ora = [...P.values()].map(p => ({p, id: p.player_id, visto: V.t[p.player_id], viva: viva(p.player_id)})).filter(x => !x.visto || gg(x.visto) >= ogni(x.id))
    .sort((a, b) => OW.has(b.id) - OW.has(a.id) || b.viva - a.viva || !!a.visto - !!b.visto || (a.visto || '').localeCompare(b.visto || '') || (b.p.rating || 0) - (a.p.rating || 0));
  // club reale: il nome si ricava dalle schede già lette di chi ha giocato in un solo club (il nome più frequente per ogni club)
  const righe = existsSync(join(B, 'pool.gz')) ? gunzipSync(readFileSync(join(B, 'pool.gz'))).toString().split('\n').map(r => r.split(',', 7)) : [], voti = new Map(), club = new Map();
  for (const a of righe) { const c = det(+a[0])?.[5]; if (c?.length === 1 && c[0][0]) { const v = voti.get(a[3]) || voti.set(a[3], new Map()).get(a[3]); v.set(c[0][0], (v.get(c[0][0]) || 0) + 1); } }
  const fq = join(dirname(A), 'tools', 'squadre.json'), Q = existsSync(fq) ? json(fq) : {};   // elenco dei club nel repository privato
  const nomeClub = k => Q[k] || [...(voti.get(k) || [])].sort((x, y) => y[1] - x[1])[0]?.[0] || '';
  for (const a of righe) if (P.has(+a[0])) club.set(+a[0], {club: nomeClub(a[3]), ruolo: a[6]});
  const riga = x => ({id: x.id, nome: names.get(x.id) || OW.get(x.id)?.pn || '', daTenereDocchio: OW.has(x.id) || undefined, eta: x.p.age, nato: x.p.dob ? new Date(x.p.dob * 1000).toISOString().slice(0, 10) : undefined, naz: x.p.country || x.p.country_id, overall: x.p.rating, ...club.get(x.id), squadre: (det(x.id)?.[5] || []).map(c => `${c[0]} (${c[1]}), ${c[2]} minuti`), visto: x.visto || null, vociAttuali: V.d[x.id] || []});
  writeFileSync(join(B, 'lista.json'), JSON.stringify({agenti: ag.length, tutti: [...P.keys()], occhio: [...OW.keys()], restano: Math.max(0, ora.length - MAX), ora: ora.slice(0, MAX).map(riga)}, null, 1));
  console.log(`Account ${ag.length}, assistiti ${nA}, da tenere d'occhio ${OW.size}, da controllare adesso ${Math.min(ora.length, MAX)}, rimandati ${Math.max(0, ora.length - MAX)}, mercato ${aperto ? 'aperto' : 'chiuso'}`);
  process.exit(0);
}
const L = json(join(B, 'lista.json')), S = json(C), ok = new Set(L.ora.map(x => x.id)), tutti = new Set(L.tutti);
for (const [id, a] of Object.entries(S.visti || {})) {
  if (!ok.has(+id)) die(id + ' non è nella lista di oggi'); if (!Array.isArray(a)) die('voci non valide per ' + id);
  for (const x of a) {
    if (!'oirpt'.includes(x.k) || x.k?.length !== 1) die('tipo di voce non valido per ' + id);
    for (const l of ['it', 'en', 'fr']) if (typeof x[l] !== 'string' || !x[l].trim() || x[l].length > 160) die(`testo ${l} mancante o troppo lungo per ${id}`);
    if (!/^https:\/\/[^\s"'<>]+$/.test(x.url || '') || !x.src) die('fonte mancante per ' + id);
    if (!/^\d{4}-\d\d-\d\d$/.test(x.day || '') || !(gg(x.day) >= 0 && gg(x.day) <= VIVA)) die('data mancante o fuori dai 90 giorni per ' + id);
  }
  const nuove = a.map(x => ({k: x.k, it: x.it.trim(), en: x.en.trim(), fr: x.fr.trim(), src: String(x.src).slice(0, 40), url: x.url, day: x.day})), u = new Set(nuove.map(x => x.url));
  V.d[id] = [...nuove, ...(V.d[id] || []).filter(x => !u.has(x.url))]; V.t[id] = oggi;
}
for (const x of S.togli || []) if (V.d[x.id]) V.d[x.id] = V.d[x.id].filter(y => y.url !== x.url);
for (const id of Object.keys(V.d)) { V.d[id] = V.d[id].filter(x => gg(x.day) <= VIVA).sort((a, b) => b.day.localeCompare(a.day)).slice(0, 3); if (!V.d[id].length || !tutti.has(+id)) delete V.d[id]; }
for (const id of Object.keys(V.t)) if (!tutti.has(+id)) delete V.t[id];
V.v = 1; V.o = L.occhio || []; V.u = Date.now(); writeFileSync(OUT, await cifra(V));
console.log(`Scritto voci.bin: controllati ${Object.keys(S.visti || {}).length} adesso, ${Object.keys(V.t).length} in tutto, con voci ${Object.keys(V.d).length}`);
