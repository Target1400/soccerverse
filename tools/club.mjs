// Mercato · Club: una volta al giorno stima quanto rende un'influenza di ogni club nella prossima stagione (o in quella appena iniziata).
// Uso: node tools/club.mjs <cartella precedente> <cartella nuova>
// Il risultato è cifrato con la chiave pubblica qui sotto: lo legge solo il sito, che ha la chiave privata.
import {readFileSync, writeFileSync, appendFileSync, copyFileSync, existsSync, mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';
import {webcrypto as wc} from 'node:crypto';

const [, , PREV = 'prev', OUT = 'out'] = process.argv;
const SV = process.env.SV_BASE || 'https://play.soccerverse.com', PAR = +(process.env.PAR || 6);
const PUB = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEArqPByw4uO908PTA09IDBpzKT2UAth7cPf6AKKSqnMsmSp4I4hvucWuj2cLtRU4T7xhasVkzyuXM21eEi/5IYE5aPRZXFhFC9neeU/j/WFWSbSvVohqaqKkrl+u96bzMnSudH407gkYowbNzY9FXsgsbxw41LODlU4RFOVGAoIl3fyhTvOtIUfankm19Bap5gs0vMpgRYwGkhiM6sR0k0DCRuXn3W/5+ivlDQY2LdyIYPLCuRemt/LXYM8mTW2/l6q3y1EVRzqqpfj8WHcZ/M8VD6YVpy2Y3UxtJ+Tc+tRZdfuQJwjWqJIQCUIY11XRdZeGPpRKEM5/ldkXXYyR3GLwIDAQAB';
const UA = {'User-Agent': 'ITKVERSE/1.0 (+https://itkverse.github.io)'};
const today = Math.floor(Date.now() / 86400000), sleep = ms => new Promise(r => setTimeout(r, ms));
const say = t => { console.log(t); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, '- ' + t + '\n'); };
const json = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch (e) { return null; } };
mkdirSync(OUT, {recursive: true});
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, '\n### Mercato dei club\n');
const FILES = ['club.bin', 'club-base.json'];
const keep = why => { for (const f of FILES) if (existsSync(join(PREV, f))) copyFileSync(join(PREV, f), join(OUT, f)); say(why); process.exit(0); };
const old = json(join(PREV, 'club-base.json'));
if (old?.day === today && existsSync(join(PREV, 'club.bin')) && !process.env.FORCE) keep('Già calcolato oggi.');

async function get(p) {
  for (let k = 1; ; k++) {
    try {
      const r = await fetch(SV + p, {headers: UA, signal: AbortSignal.timeout(40000)});
      if (r.ok) return await r.json();
      if (r.status === 404) return null;
      throw new Error('HTTP ' + r.status);
    } catch (e) { if (k >= 5) throw e; await sleep(1500 * k * k); }
  }
}
async function all(p) { const o = []; for (let i = 1; ; i++) { const r = await get(p + '&page=' + i); o.push(...r.items); if (i >= r.total_pages) return o; } }

try {
  const [leagues, clubs, tabs, prm] = await Promise.all([all('/datacentre/leagues?per_page=100'), all('/datacentre/clubs/detailed?per_page=1000'), get('/datacentre/dumps/league_tables'),
    fetch(SV + '/v1/gsp', {method: 'POST', headers: {...UA, 'Content-Type': 'application/json'}, body: '{"jsonrpc":"2.0","method":"get_params","params":{"name":""},"id":1}'}).then(r => r.json()).then(r => r.result?.data || {})]);
  const DIV = (prm['payout-club-influence-dividend-bp'] ?? 200) / 1e4, PRZ = (prm['economy-club-shareholders-prizepot-amount-bp'] ?? 2000) / 1e4;
  const season = tabs.meta.season_id, L = new Map(), key = (c, d) => c + ':' + d;
  for (const l of leagues) if (l.comp_type === 0) L.set(key(l.country_id, l.division), l);
  const F = tabs.meta.fields, iC = F.indexOf('club_id'), iP = F.indexOf('played'), iN = F.indexOf('new_position'), T = new Map();
  for (const t of Object.values(tabs.data)) for (const r of t) T.set(r[iC], {n: r[iP], pos: r[iN]});
  let pl = 0, tot = 0; for (const c of clubs) { const l = L.get(key(c.country_id, c.division)); if (l) { pl += T.get(c.club_id)?.n || 0; tot += l.num_rounds; } }
  const prog = pl / tot, next = prog >= .5, tgt = next ? season + 1 : season;   // dalla metà in poi si guarda alla stagione dopo
  const by = new Map(), add = (m, k, v) => m.has(k) ? m.get(k).push(v) : m.set(k, [v]);
  for (const c of clubs) add(by, key(c.country_id, c.division), c);
  // Salgono e scendono 3 squadre per campionato, 2 sotto le 16 (controllato sul passaggio dalla stagione 3 alla 4: nessuna eccezione)
  const drops = (c, d) => L.has(key(c, d + 1)) && L.has(key(c, d)) ? (L.get(key(c, d)).num_teams >= 16 ? 3 : 2) : 0;
  const nd = new Map(), pos = c => T.get(c.club_id)?.pos || c.league_position || by.get(key(c.country_id, c.division)).length;
  for (const c of clubs) { const n = by.get(key(c.country_id, c.division)).length, d = c.division, p = pos(c); nd.set(c.club_id, !next ? d : d > 0 && p <= drops(c.country_id, d - 1) ? d - 1 : p > n - drops(c.country_id, d) ? d + 1 : d); }
  const by2 = new Map(); for (const c of clubs) add(by2, key(c.country_id, nd.get(c.club_id)), c);
  const fans = new Map(), rank = new Map();
  for (const [k, v] of by2) { fans.set(k, v.reduce((s, c) => s + c.fans_current, 0) / v.length); [...v].sort((a, b) => (b.avg_player_rating_top21 || 0) - (a.avg_player_rating_top21 || 0)).forEach((c, i) => rank.set(c.club_id, i + 1)); }
  const prize = (l, p) => { const n = l.num_teams, pot = l.prize_money_pot / 1e4; return .5 * pot / n + pot * (p < n ? n - p : .5) / (n * n); };

  const todo = clubs.filter(c => c.manager_name && c.balance >= 0 && L.has(key(c.country_id, c.division)));
  const base = {v: 1, day: today, season, a: {}}, rows = []; let i = 0, bad = 0;
  if (!next && old?.a && old.season < season) Object.assign(base, {season: old.season, a: old.a}); else if (!next && old?.a) base.a = old.a, base.season = old.season;
  await Promise.all(Array.from({length: PAR}, async () => {
    while (i < todo.length) {
      const c = todo[i++], id = c.club_id, o = L.get(key(c.country_id, c.division)), n = L.get(key(c.country_id, nd.get(id))), up = nd.get(id) < c.division, dn = nd.get(id) > c.division;
      try {
        let gate, e4 = null, maint = 0;       // gate = incassi legati al pubblico in una stagione intera
        const f0 = Math.max(1, c.fans_current), avg = fans.get(key(n.country_id, n.division)); let fr = 1;
        if (next) {
          const w = await get('/datacentre/club_balance_sheet/weeks?club_id=' + id + '&season_id=' + season); if (!w?.length) { bad++; continue; }
          const s = k => w.reduce((t, x) => t + (x[k] || 0), 0) / 1e4, full = o.num_rounds / Math.max(1, T.get(id)?.n || o.num_rounds);
          const pub = (s('gate_receipts') + s('merchandise') + s('sponsor')) * full;
          maint = s('ground_maintenance') * full;
          e4 = (DIV * (pub + s('tv_revenue') * full) + PRZ * (s('prize_money') || prize(o, pos(c)))) / 1e6;
          base.a[id] = [Math.round(pub / (o.ticket_cost / 1e4) / o.num_rounds), f0, Math.round(maint / Math.max(1, pub) * 1000) / 1000];
          if (up || dn) {                     // chi cambia divisione: il pubblico si avvicina per metà al nuovo obiettivo
            let t = (c.fans_start + avg) / 2; if (up) t = Math.max(t, c.fans_start);
            const f1 = f0 + .5 * (t - f0), cap = Math.max(c.stadium_size_current, Math.min(f1, avg) * 1.3);
            fr = Math.min(2, Math.max(.6, Math.min(f1, cap) / Math.min(f0, Math.max(1, c.stadium_size_current))));
          }
          gate = pub * fr * n.ticket_cost / o.ticket_cost * n.num_rounds / o.num_rounds;
        } else {
          const b = base.a[id]; if (!b) { bad++; continue; }
          fr = Math.min(2, Math.max(.6, Math.min(f0, c.stadium_size_current || f0) / b[1])); gate = b[0] * fr * n.ticket_cost / 1e4 * n.num_rounds; maint = gate * b[2];
        }
        const inc = gate + n.tv_money / 1e4 * n.num_rounds, w = next ? 1 : Math.min(1, 2 * prog), n5 = n.num_teams;
        const p5 = Math.min(n5, Math.max(1, up || dn ? rank.get(id) : Math.round(w * pos(c) + (1 - w) * rank.get(id)))), pr = prize(n, p5), prL = prize(n, n5);
        const wages = c.total_wages / 1e4 * n.num_rounds, left = next ? 1 : 1 - prog;
        const end = c.balance / 1e4 + (inc - maint - wages) * left + pr;
        rows.push([id, c.country_id, c.division, nd.get(id), pos(c), p5, n5, Math.round(inc), Math.round(pr), Math.round(prL), e4 == null ? null : +e4.toFixed(5), Math.round(c.balance / 1e4), Math.round(end), c.manager_last_active_unix || 0, c.manager_name]);
      } catch (e) { bad++; }
    }
  }));
  if (rows.length < todo.length * .8) keep('Troppi club senza risposta (' + bad + ' su ' + todo.length + '): resta il file di prima.');
  rows.sort((a, b) => a[0] - b[0]);
  // cifratura: chiave AES nuova ogni giorno, chiusa con la chiave pubblica
  const S = wc.subtle, raw = gzipSync(JSON.stringify({v: 1, u: Date.now(), season, tgt, prog: +prog.toFixed(3), div: DIV, prz: PRZ, rows}));
  const pub = await S.importKey('spki', Buffer.from(PUB, 'base64'), {name: 'RSA-OAEP', hash: 'SHA-256'}, false, ['encrypt']);
  const k = wc.getRandomValues(new Uint8Array(32)), iv = wc.getRandomValues(new Uint8Array(12)), aes = await S.importKey('raw', k, 'AES-GCM', false, ['encrypt']);
  writeFileSync(join(OUT, 'club.bin'), Buffer.concat([await S.encrypt({name: 'RSA-OAEP'}, pub, k), iv, await S.encrypt({name: 'AES-GCM', iv}, aes, raw)].map(x => Buffer.from(x))));
  writeFileSync(join(OUT, 'club-base.json'), JSON.stringify(base));
  say(rows.length + ' club calcolati per la stagione ' + tgt + ' (senza dati: ' + bad + ').');
} catch (e) { keep('Non riuscito (' + e.message + '): resta il file di prima.'); }
