// Calciatori · Tutto il gioco: una volta al giorno prepara l'elenco di tutti i giocatori con quanto rende una loro influenza in una stagione
// (statistiche reali e medie del ruolo). Prezzi in vendita e proiezioni li aggiunge il sito al momento della lettura.
// Uso: node tools/players.mjs <cartella precedente> <cartella nuova>
// Il risultato è cifrato con la chiave pubblica qui sotto: lo legge solo il sito, che ha la chiave privata.
import {writeFileSync, appendFileSync, copyFileSync, existsSync, mkdirSync, statSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';
import {webcrypto as wc} from 'node:crypto';

const [, , PREV = 'prev', OUT = 'out'] = process.argv;
const SV = process.env.SV_BASE || 'https://play.soccerverse.com', PAR = +(process.env.PAR || 5);
const PUB = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEArqPByw4uO908PTA09IDBpzKT2UAth7cPf6AKKSqnMsmSp4I4hvucWuj2cLtRU4T7xhasVkzyuXM21eEi/5IYE5aPRZXFhFC9neeU/j/WFWSbSvVohqaqKkrl+u96bzMnSudH407gkYowbNzY9FXsgsbxw41LODlU4RFOVGAoIl3fyhTvOtIUfankm19Bap5gs0vMpgRYwGkhiM6sR0k0DCRuXn3W/5+ivlDQY2LdyIYPLCuRemt/LXYM8mTW2/l6q3y1EVRzqqpfj8WHcZ/M8VD6YVpy2Y3UxtJ+Tc+tRZdfuQJwjWqJIQCUIY11XRdZeGPpRKEM5/ldkXXYyR3GLwIDAQAB';
const UA = {'User-Agent': 'ITKVERSE/1.0 (+https://itkverse.github.io)'};
const today = Math.floor(Date.now() / 86400000), sleep = ms => new Promise(r => setTimeout(r, ms));
const say = t => { console.log(t); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, '- ' + t + '\n'); };
mkdirSync(OUT, {recursive: true});
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, '\n### Tutti i giocatori\n');
const FILES = ['players.bin', 'players-day.json'];
const keep = why => { for (const f of FILES) if (existsSync(join(PREV, f))) copyFileSync(join(PREV, f), join(OUT, f)); say(why); process.exit(0); };
try { if (JSON.parse(readFileSync(join(PREV, 'players-day.json'), 'utf8')).day === today && JSON.parse(readFileSync(join(PREV, 'players-day.json'), 'utf8')).f === 2 && existsSync(join(PREV, 'players.bin')) && !process.env.FORCE) keep('Già calcolato oggi.'); } catch (e) {}

async function call(path, body) {
  for (let k = 1; ; k++) {
    try {
      const r = await fetch(SV + path, {signal: AbortSignal.timeout(60000), headers: body ? {...UA, 'Content-Type': 'application/json'} : UA, ...(body ? {method: 'POST', body: JSON.stringify(body)} : {})});
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } catch (e) { if (k >= 5) throw e; await sleep(1500 * k * k); }
  }
}
async function run(list, n, fn) { let i = 0; await Promise.all(Array.from({length: n}, async () => { while (i < list.length) { const k = i++; await fn(list[k], k); } })); }
async function all(p) { const a = await call(p + '&page=1'), o = [a.items]; await run(Array.from({length: a.total_pages - 1}, (_, i) => i + 2), PAR, async g => { o[g - 1] = (await call(p + '&page=' + g)).items; }); return o.flat(); }

// ---- stessa formula del sito (calcolatore di Soccerverse) ----
const POSBIT = {GK:1,LB:2,CB:4,RB:8,DML:16,DMC:32,DMR:64,LM:128,CM:256,RM:512,AML:1024,AM:2048,AMR:4096,FL:8192,FC:16384,FR:32768};
const EARN = {"E":{"GK":{"goals":0,"assists":0,"cs":14},"LB":{"goals":2,"assists":3,"cs":12},"CB":{"goals":2,"assists":1,"cs":12},"RB":{"goals":2,"assists":3,"cs":12},"DML":{"goals":3,"assists":4,"cs":6},"DMC":{"goals":3,"assists":3,"cs":6},"DMR":{"goals":3,"assists":4,"cs":6},"LM":{"goals":4,"assists":7,"cs":0},"CM":{"goals":5,"assists":6,"cs":0},"RM":{"goals":4,"assists":7,"cs":0},"AML":{"goals":7,"assists":8,"cs":0},"AM":{"goals":7,"assists":8,"cs":0},"AMR":{"goals":7,"assists":8,"cs":0},"FL":{"goals":9,"assists":5,"cs":0},"FC":{"goals":12,"assists":4,"cs":0},"FR":{"goals":9,"assists":5,"cs":0}},"g":{"AGO:0":1077,"ALB:0":1068,"ALB:1":1023,"ALB:2":1015,"ALB:3":1011,"AND:0":1102,"ARE:0":2049,"ARG:0":2952,"ARG:1":1718,"ARG:2":1231,"ARG:3":1096,"ARG:4":1065,"ARM:0":1133,"AUS:0":1220,"AUS:1":1079,"AUS:2":1065,"AUT:0":2738,"AUT:1":1128,"AUT:2":1082,"AZE:0":1207,"AZE:1":1050,"BDI:0":1090,"BEL:0":3043,"BEL:1":1322,"BEL:2":1087,"BEL:3":1065,"BEL:4":1058,"BEN:0":1055,"BEN:1":1049,"BFA:0":1060,"BGD:0":1043,"BGR:0":1565,"BGR:1":1128,"BGR:2":1086,"BHR:0":1121,"BIH:0":1118,"BIH:1":1046,"BLR:0":1106,"BLR:1":1060,"BOL:0":1289,"BOL:1":1082,"BRA:0":2323,"BRA:1":1525,"BRA:2":1189,"BRA:3":1085,"BRA:4":1056,"BRA:5":1049,"BRA:6":1041,"BRA:7":1034,"BRA:8":1027,"BRA:9":1019,"BTN:0":1032,"BWA:0":1049,"CAN:0":1160,"CHE:0":2298,"CHE:1":1113,"CHE:2":1095,"CHL:0":1907,"CHL:1":1153,"CHN:0":1900,"CHN:1":1175,"CIV:0":1074,"CMR:0":1076,"COD:0":1027,"COD:1":1023,"COG:0":1033,"COL:0":1873,"COL:1":1174,"CRI:0":1100,"CRI:1":1075,"CUB:0":1262,"CYP:0":1589,"CYP:1":1116,"CZE:0":1941,"CZE:1":1117,"CZE:2":1083,"DEU:0":9020,"DEU:1":2554,"DEU:2":1257,"DEU:3":1078,"DEU:4":1050,"DEU:5":1043,"DEU:6":1036,"DEU:7":1029,"DEU:8":1022,"DEU:9":1015,"DNK:0":2007,"DNK:1":1100,"DNK:2":1084,"DOM:0":1058,"DZA:0":1271,"DZA:1":1080,"ECU:0":1497,"ECU:1":1092,"EGY:0":1823,"EGY:1":1117,"ENG:0":10000.0,"ENG:1":3167,"ENG:2":1868,"ENG:3":1262,"ENG:4":1147,"ENG:5":1091,"ENG:6":1045,"ENG:7":1038,"ENG:8":1030,"ENG:9":1022,"ESP:0":8630,"ESP:1":2967,"ESP:2":1277,"ESP:3":1114,"ESP:4":1079,"ESP:5":1070,"ESP:6":1062,"ESP:7":1053,"ESP:8":1044,"ESP:9":1035,"EST:0":1063,"EST:1":1045,"ETH:0":1036,"FIN:0":1136,"FIN:1":1043,"FIN:2":1033,"FIN:3":1028,"FJI:0":1021,"FRA:0":8266,"FRA:1":2250,"FRA:2":1221,"FRA:3":1105,"FRA:4":1072,"FRA:5":1064,"FRA:6":1055,"FRA:7":1047,"FRA:8":1039,"FRA:9":1030,"FRO:0":1082,"GAB:0":1025,"GEO:0":1104,"GEO:1":1028,"GEO:2":1020,"GHA:0":1105,"GIB:0":1038,"GIN:0":1028,"GMB:0":1032,"GRC:0":2430,"GRC:1":1202,"GRC:2":1096,"GTM:0":1062,"GTM:1":1039,"HKG:0":1072,"HND:0":1061,"HRV:0":2281,"HRV:1":1122,"HRV:2":1081,"HRV:3":1054,"HTI:0":1238,"HUN:0":1707,"HUN:1":1104,"HUN:2":1088,"IDN:0":1131,"IDN:1":1068,"IND:0":1158,"IND:1":1031,"IRL:0":1166,"IRN:0":1190,"IRN:1":1056,"IRQ:0":1089,"ISL:0":1078,"ISL:1":1071,"ISR:0":1431,"ISR:1":1075,"ITA:0":9534,"ITA:1":2930,"ITA:2":1226,"ITA:3":1129,"ITA:4":1091,"JAM:0":1067,"JOR:0":1045,"JPN:0":1676,"JPN:1":1197,"JPN:2":1070,"JPN:3":1050,"KAZ:0":1234,"KEN:0":1096,"KGZ:0":1006,"KHM:0":1038,"KOR:0":1439,"KOR:1":1088,"KOS:0":1108,"KWT:0":1060,"LAO:0":1000.0,"LBN:0":1062,"LBR:0":1076,"LBY:0":1077,"LSO:0":1081,"LTU:0":1105,"LUX:0":1089,"LVA:0":1097,"MAR:0":1321,"MAR:1":1136,"MDA:0":1100,"MEX:0":3561,"MEX:1":1296,"MKD:0":1085,"MKD:1":1085,"MLI:0":1073,"MLT:0":1069,"MLT:1":1034,"MMR:0":1021,"MNE:0":1042,"MNE:1":1058,"MNG:0":1012,"MRT:0":1056,"MUS:0":1008,"MWI:0":1085,"MYS:0":1134,"NAM:0":1013,"NGA:0":1129,"NIC:0":1041,"NIR:0":1063,"NIR:1":1041,"NIR:2":1031,"NLD:0":3233,"NLD:1":1521,"NLD:2":1108,"NLD:3":1077,"NLD:4":1049,"NOR:0":1652,"NOR:1":1103,"NOR:2":1086,"NPL:0":1049,"NZL:0":1034,"NZL:1":1029,"OMN:0":1038,"PAN:0":1057,"PER:0":1493,"PER:1":1101,"PHL:0":1029,"POL:0":1930,"POL:1":1201,"POL:2":1080,"POL:3":1059,"PRT:0":3798,"PRT:1":1404,"PRT:2":1125,"PRT:3":1076,"PRT:4":1048,"PRY:0":1112,"PRY:1":1039,"QAT:0":1695,"ROU:0":1702,"ROU:1":1131,"ROU:2":1091,"RUS:0":3455,"RUS:1":1304,"RUS:2":1074,"RUS:3":1053,"RUS:4":1047,"RWA:0":1028,"SAU:0":2603,"SAU:1":1314,"SCO:0":2172,"SCO:1":1088,"SCO:2":1061,"SCO:3":1043,"SDN:0":1029,"SEN:0":1088,"SGP:0":1035,"SLV:0":1049,"SMR:0":1087,"SOM:0":1079,"SRB:0":2165,"SRB:1":1178,"SVK:0":1405,"SVK:1":1059,"SVK:2":1048,"SVK:3":1032,"SVN:0":1157,"SVN:1":1048,"SWE:0":1764,"SWE:1":1128,"SWE:2":1075,"SWZ:0":1046,"SYR:0":1027,"TGO:0":1055,"THA:0":1269,"THA:1":1076,"TJK:0":1026,"TKM:0":1005,"TTO:0":1019,"TUN:0":1217,"TUN:1":1071,"TUR:0":4333,"TUR:1":1881,"TUR:2":1239,"TUR:3":1155,"TUR:4":1145,"TZA:0":1079,"UGA:0":1055,"UKR:0":2709,"UKR:1":1363,"UKR:2":1112,"URY:0":1210,"URY:1":1086,"USA:0":2834,"USA:1":1567,"USA:2":1161,"USA:3":1079,"USA:4":1051,"UZB:0":1193,"UZB:1":1053,"VEN:0":1139,"VEN:1":1047,"VNM:0":1107,"VNM:1":1022,"WAL:0":1061,"WAL:1":1055,"WAL:2":1049,"YEM:0":1038,"ZAF:0":1520,"ZAF:1":1118,"ZMB:0":1055,"ZWE:0":1064}};
function leaguePrize(nt, pot, pos, prm) {
  const a = 100 / nt; let o = (nt - pos) * a, sx = 256 * o / 100 * (2 * a);
  if (sx === 0) { o = 100 - (nt - 1) * a; sx = 256 * o / 100 * (2 * a); }
  let u = sx / 100 * pot; u /= 256; u *= prm.clubPct / 1e4; u += pot / 2 / nt; return u;
}
function earnPerInf(p, club, lg, prm, st) {
  const w = p.wages || 1e4, rating = p.rating || 70, o = x => x / 1e4;
  let played = Math.min(38, Math.floor(rating / 2)), L = played;
  if (lg && lg.num_teams > 1 && lg.num_rounds > 0) L = lg.num_teams % 2 === 1 ? lg.num_rounds - lg.num_rounds / lg.num_teams : lg.num_rounds;
  const ratio = club ? (EARN.g[club.country_id + ':' + club.division] ?? 1e4) : 1e4;
  const pos = p.position_main || 'CM', e = EARN.E[pos] || {goals: 5, assists: 6, cs: 0}, csOk = !!(POSBIT[pos] & prm.csMask);
  let G = e.goals, A = e.assists, cs = csOk ? e.cs : 0, tp = 1;
  if (st) { const rp = Math.max(1, Math.min(L, st.rp || L)), k = L / rp; played = st.min / 90 * k; G = st.g * k; A = st.a * k; cs = csOk ? st.cs * k : 0; tp = Math.min(1, st.min / (rp * 90)); }
  const div = w * o(prm.div) * L, play = w * o(prm.play) * played, bon = w * o(ratio) * (o(prm.goal) * G + o(prm.ast) * A + o(prm.cs) * cs);
  const prize = lg && club ? leaguePrize(lg.num_teams, lg.prize_money_pot, club.league_position || 10, prm) * o(prm.lgPrize) * rating / 100 * tp : 0;
  return (div + play + bon + prize) / 1e6 / 1e4;
}
function stats(leagues, lg) {
  const ls = leagues || []; if (!ls.length || !lg) return null;
  const cur = Math.max(...ls.map(x => x.season_id || 0)), cs = ls.filter(x => x.season_id === cur), t = k => cs.reduce((s, x) => s + (x[k] || 0), 0);
  return {min: t('minutes_played'), g: t('goals'), a: t('assists'), cs: t('clean_sheets'), rp: Math.max(1, Math.min(lg.num_rounds || 99, (lg.round || lg.num_rounds || 1) - 1))};
}

try {
  const [pl, clubs, leagues, par] = await Promise.all([all('/datacentre/players/detailed?per_page=1000&sort_by=player_id&sort_order=asc'), all('/datacentre/clubs/detailed?per_page=1000'), all('/datacentre/leagues?per_page=100'),
    call('/v1/gsp', [{jsonrpc: '2.0', method: 'get_params', params: {name: ''}, id: 0}])]);
  const pr = par[0]?.result?.data || {}, prm = {div: pr['payout-player-influence-dividend-bp'] ?? 20, play: pr['payout-player-playing-bonus-bp'] ?? 25, goal: pr['payout-player-score-bonus-bp'] ?? 300,
    ast: pr['payout-player-assist-bonus-bp'] ?? 300, cs: pr['payout-player-clean-sheet-bonus-bp'] ?? 300, lgPrize: pr['economy-player-shareholders-prizepot-league-amount-bp'] ?? 25,
    clubPct: pr['economy-club-prizemoney-percentage-bp'] ?? 5000, csMask: pr['player-positions-for-cleansheet-bonus'] ?? 15};
  const C = new Map(clubs.map(c => [c.club_id, c])), LG = new Map(leagues.map(l => [l.league_id, l]));
  const seen = new Set(), P = pl.filter(p => p && !p.retired && p.rating > 0 && !seen.has(p.player_id) && seen.add(p.player_id)).sort((a, b) => a.player_id - b.player_id);
  if (P.length < 150000) keep('Elenco incompleto (' + P.length + ' giocatori): resta il file di prima.');
  // statistiche della stagione, 100 giocatori per richiesta; gli svincolati non ne hanno bisogno
  const ST = new Map(), todo = P.filter(p => p.club_id), bl = []; let bad = 0;
  for (let i = 0; i < todo.length; i += 100) bl.push(todo.slice(i, i + 100));
  await run(bl, PAR, async b => {
    try { for (const r of await call('/v1/gsp', b.map(p => ({jsonrpc: '2.0', method: 'get_comp_player_data', params: {player_id: p.player_id}, id: p.player_id})))) if (r.result) ST.set(r.id, r.result.data?.leagues); else bad++; } catch (e) { bad += b.length; }
  });
  if (bad > todo.length * .03) keep('Troppe statistiche senza risposta (' + bad + '): resta il file di prima.');
  // colonne: differenza di id, overall, ruoli, club, nascita (giorni), contratto, stipendio, valore, ultimo prezzo, agente, rendimento reale e medio (SVC per influenza), ruolo principale (indice)
  const F = ['d', 'r', 'm', 'c', 'b', 'k', 'w', 'v', 'l', 'a', 'e', 'x', 'p'], c = Object.fromEntries(F.map(f => [f, []])), n4 = x => +x.toPrecision(4), ag = new Map([['', 0]]); let prev = 0;
  for (const p of P) {
    const cl = C.get(p.club_id), lg = cl ? LG.get(cl.league_id) : null, st = stats(ST.get(p.player_id), lg), an = p.agent_name || '';
    if (!ag.has(an)) ag.set(an, ag.size);
    c.d.push(p.player_id - prev); prev = p.player_id; c.r.push(p.rating); c.m.push((p.position || 0) | (p.multi_position || 0)); c.c.push(p.club_id || 0); c.b.push(Math.round(p.dob / 86400)); c.k.push(p.contract || 0);
    c.p.push(p.position ? 31 - Math.clz32(p.position & -p.position) : -1);
    c.w.push(Math.round((p.wages || 0) / 1e4)); c.v.push(n4((p.value || 0) / 1e4)); c.l.push(p.last_price || 0); c.a.push(ag.get(an));
    c.x.push(n4(earnPerInf(p, cl, lg, prm) * 1e6)); c.e.push(st ? n4(earnPerInf(p, cl, lg, prm, st) * 1e6) : -1);
  }
  const S = wc.subtle, raw = gzipSync(JSON.stringify({v: 1, u: Date.now(), n: P.length, ag: [...ag.keys()], ...c}), {level: 9});
  const pub = await S.importKey('spki', Buffer.from(PUB, 'base64'), {name: 'RSA-OAEP', hash: 'SHA-256'}, false, ['encrypt']);
  const k = wc.getRandomValues(new Uint8Array(32)), iv = wc.getRandomValues(new Uint8Array(12)), aes = await S.importKey('raw', k, 'AES-GCM', false, ['encrypt']);
  writeFileSync(join(OUT, 'players.bin'), Buffer.concat([await S.encrypt({name: 'RSA-OAEP'}, pub, k), iv, await S.encrypt({name: 'AES-GCM', iv}, aes, raw)].map(x => Buffer.from(x))));
  writeFileSync(join(OUT, 'players-day.json'), JSON.stringify({day: today, f: 2}));
  say(P.length + ' giocatori, ' + ST.size + ' con statistiche lette (senza risposta: ' + bad + '), file di ' + Math.round(statSync(join(OUT, 'players.bin')).size / 1024) + ' KB.');
} catch (e) { keep('Non riuscito (' + e.message + '): resta il file di prima.'); }
