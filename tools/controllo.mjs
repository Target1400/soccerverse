// Controllo settimanale di "Da tenere d'occhio": trasforma le scelte fatte dopo la verifica sul web in tools/controllo.json, che il sito legge.
// Uso: node tools/controllo.mjs scelte.json [cartella con watch.json e candidati.json del ramo data]
// scelte.json: {hide:[{id,why}], ok:{id:[prova]}, bets:[{id,proof:[prova],risk:[prova],report?:{from,brFrom,to,brTo}}]}
// prova: {it,en,fr,src,url}. Tutti i numeri arrivano dai dati, mai dalle scelte. Se qualcosa non torna, il file non viene scritto.
import {readFileSync, writeFileSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const [, , PICK, DIR = 'data'] = process.argv, OUT = join(dirname(fileURLToPath(import.meta.url)), 'controllo.json');
const json = f => JSON.parse(readFileSync(f, 'utf8')), die = t => { console.error('ERRORE: ' + t); process.exit(1); };
const p = json(PICK), W = json(join(DIR, 'watch.json')), C = json(join(DIR, 'candidati.json')), today = Math.floor(Date.now() / 86400000);
let old = null; try { old = json(OUT); } catch (e) {}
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
writeFileSync(OUT, JSON.stringify({v: 1, day: today, hide, ok, bets}, null, 1) + '\n');
console.log(`Scritto: ${bets.length} scommesse (${bets.map(x => x.pn).join(', ')}), ${hide.length} esclusi, ${Object.keys(ok).length} verificati`);
