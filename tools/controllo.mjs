// Controllo settimanale di "Da tenere d'occhio": trasforma le scelte fatte dopo la verifica sul web in tools/controllo.bin, cifrato, che il sito legge.
// Uso: 1) node tools/controllo.mjs leggi CHIAVE CARTELLA   decifra in CARTELLA (fuori dal repository) watch.json, candidati.json e controllo.json; in CARTELLA devono esserci watch.bin e candidati.bin del ramo data
//      2) node tools/controllo.mjs scelte.json CARTELLA   controlla le scelte e scrive tools/controllo.bin
// CHIAVE è un file che contiene la chiave privata (riga "const MCK = '…'" del sito, nel repository privato). Non copiarla mai qui.
// scelte.json: {hide:[{id,why}], ok:{id:[prova]}, bets:[{id,proof:[prova],risk:[prova],report?:{from,brFrom,to,brTo}}]}
// prova: {it,en,fr,src,url}. Tutti i numeri arrivano dai dati, mai dalle scelte. Se qualcosa non torna, il file non viene scritto.
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {cifra, decifra} from './cifra.mjs';
const [, , PICK, DIR = 'data'] = process.argv, OUT = join(dirname(fileURLToPath(import.meta.url)), 'controllo.bin');
if (PICK === 'leggi') {
  const T = process.argv[4], t = readFileSync(DIR, 'utf8'), k = /const MCK = '([A-Za-z0-9+/=]+)'/.exec(t)?.[1] || t.trim();
  for (const [f, o] of [[join(T, 'watch.bin'), 'watch.json'], [join(T, 'candidati.bin'), 'candidati.json'], [OUT, 'controllo.json']]) if (existsSync(f)) { writeFileSync(join(T, o), JSON.stringify(await decifra(readFileSync(f), k), null, 1)); console.log('Letto: ' + o); } else console.log('Manca: ' + f);
  process.exit(0);
}
const json = f => JSON.parse(readFileSync(f, 'utf8')), die = t => { console.error('ERRORE: ' + t); process.exit(1); };
const p = json(PICK), W = json(join(DIR, 'watch.json')), C = json(join(DIR, 'candidati.json')), today = Math.floor(Date.now() / 86400000);
let old = null; try { old = json(join(DIR, 'controllo.json')); } catch (e) {}
const proof = (a, who, link) => { if (!Array.isArray(a) || !a.length) die('manca la prova per ' + who); return a.map(x => {
  for (const l of ['it', 'en', 'fr']) if (typeof x[l] !== 'string' || !x[l].trim() || x[l].length > 220) die(`testo ${l} mancante o troppo lungo per ${who}`);
  if (link && !/^https:\/\//.test(x.url || '')) die('manca il link della fonte per ' + who);
  return {it: x.it, en: x.en, fr: x.fr, ...(x.url ? {src: String(x.src || new URL(x.url).hostname), url: x.url} : {})}; }); };
const all = new Map([...W.top, ...W.cheap, ...(W.topR || []), ...(W.cheapR || [])].map(x => [x.id, x]));
const hide = (p.hide || []).map(h => { if (!Number.isInteger(h.id) || !h.why) die('esclusione senza id o motivo'); return {id: h.id, why: String(h.why)}; });
const ok = {}; for (const [id, a] of Object.entries(p.ok || {})) { if (!all.has(+id)) die(id + ' non è nelle liste di questa settimana'); ok[id] = proof(a, id, true); }
const cand = new Map([...C.C, ...C.B, ...C.A].map(x => [x.id, x])), was = new Map((old?.bets || []).map(x => [x.id, x.since]));
if ((p.bets || []).length > 3) die('al massimo 3 scommesse');
const bets = (p.bets || []).map(b => {
  const x = cand.get(b.id) || die(b.id + ' non è tra i candidati di questa settimana'), r = b.report;
  if (all.has(b.id) && !hide.some(h => h.id === b.id)) die(b.id + ' è già in un’altra lista');
  if (r && !(r.from && r.to && r.brFrom >= 40 && r.brTo > r.brFrom && r.brTo <= 99)) die('club da segnalare incompleto, o senza vantaggio, per ' + b.id);
  return {id: x.id, bet: 1, pn: x.name, name: x.club, cc: x.cc, div: x.div, pos: x.pos, age: x.age, ovr: x.ovr, proj: x.proj, est: x.est, lo: Math.max(x.ovr, x.est - 2), hi: Math.min(99, x.est + 1), min: x.min, br: x.br, mates: x.mates, avg: x.avg, buy: x.buy, since: was.get(x.id) || today, sig: [], proof: proof(b.proof, x.name, true), risk: b.risk?.length ? proof(b.risk, x.name) : [], ...(r ? {report: {from: r.from, brFrom: r.brFrom, to: r.to, brTo: r.brTo}} : {})};
});
if (new Set(bets.map(x => x.id)).size !== bets.length) die('scommessa ripetuta');
// da quando ogni nome è in lista: si conserva quello della settimana prima
const since = {}, no = new Set(hide.map(h => h.id)), fatti = new Set();   // solo i nomi che il sito mostra davvero: esclusi fuori, riserve al loro posto
for (const [a, r, n] of [[W.top, W.topR, 5], [W.cheap, W.cheapR, 3]]) for (const x of [...a, ...(r || [])].filter(x => !no.has(x.id) && !fatti.has(x.id)).slice(0, n)) { fatti.add(x.id); since[x.id] = old?.since?.[x.id] || x.since || W.day; }
writeFileSync(OUT, await cifra({v: 1, day: today, hide, ok, bets, since}));
console.log(`Scritto: ${bets.length} scommesse (${bets.map(x => x.pn).join(', ')}), ${hide.length} esclusi, ${Object.keys(ok).length} verificati`);
