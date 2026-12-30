// Nuovi giocatori annunciati da SoccerRatings e non ancora nel gioco, per le schede "in arrivo" degli Osservati.
// Uso: node tools/newplayers.mjs <cartella precedente> <cartella nuova>
// Al massimo una lettura al giorno (circa 26 pagine da 50). Se qualcosa non va resta il file di prima.
// Il file è cifrato: lo legge solo la versione completa del sito (abbonati e amici).
import {readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync} from 'node:fs';
import {join} from 'node:path';
import {cifra} from './cifra.mjs';
const [, , PREV = 'prev', OUT = 'out'] = process.argv, FILE = 'newplayers.bin', DAY = 'newplayers-day.json';
const SR = process.env.SR_BASE || 'https://soccerratings.org', PAUSE = +(process.env.PAUSE_MS || 1000), WAIT = +(process.env.WAIT_MS || 65000), MAXP = 60;
const UA = {'User-Agent': 'SoccerverseTacticalAssistant/1.0 (+https://target1400.github.io/soccerverse/)', 'Accept': 'application/json'};
mkdirSync(OUT, {recursive: true});
let last = 0; try { if (existsSync(join(PREV, FILE))) last = JSON.parse(readFileSync(join(PREV, DAY), 'utf8')).u || 0; } catch (e) {}
const keep = why => { for (const f of [FILE, DAY]) if (existsSync(join(PREV, f))) copyFileSync(join(PREV, f), join(OUT, f)); console.log(why); process.exit(0); };
if (Date.now() - last < 22 * 36e5) keep('Nuovi giocatori: letti da meno di un giorno.');
async function pagina(p) {
  for (let k = 1; ; k++) {
    const r = await fetch(`${SR}/api/new-players?page=${p}`, {headers: UA, signal: AbortSignal.timeout(20000)}).catch(e => ({ok: false, status: 0}));
    if (r.ok) return r.json();
    if (k >= 3 || (r.status && r.status < 500 && r.status !== 429)) throw new Error('HTTP ' + r.status);
    await new Promise(q => setTimeout(q, r.status === 429 ? WAIT : 2000 * k));
  }
}
try {
  const d = {}; let tot = 0;
  for (let p = 1, n = 1; p <= Math.min(n, MAXP); p++) {
    const j = await pagina(p); if (!Array.isArray(j.players)) throw new Error('risposta inattesa');
    n = j.total_pages || 1; tot = j.total || 0;
    for (const x of j.players) if (Number.isInteger(x.player_id) && x.rating > 0) d[x.player_id] = [String(x.name || '').normalize('NFC'), x.age, x.nat_short || '', [x.position, ...(x.multi_positions || []).filter(q => q !== x.position)].filter(Boolean), x.team_name || '', x.league_name || '', x.rating, x.minutes || 0, x.goals || 0, x.assists || 0, x.nodata ? 1 : 0];
    await new Promise(k => setTimeout(k, PAUSE));
  }
  const n = Object.keys(d).length;
  if (!n || n < tot * 0.9) throw new Error(`solo ${n} su ${tot}`);
  writeFileSync(join(OUT, FILE), await cifra({v: 1, u: Date.now(), d})); writeFileSync(join(OUT, DAY), JSON.stringify({u: Date.now()})); console.log('Nuovi giocatori: ' + n);
} catch (e) { keep('Nuovi giocatori non letti: ' + e.message); }
