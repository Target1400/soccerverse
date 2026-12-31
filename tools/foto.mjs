// Legge una volta al giorno il datapack scelto e scrive foto.json: solo gli indirizzi delle cartelle delle immagini (giocatori e club). Le immagini restano sul server del datapack.
// Uso: node tools/foto.mjs CARTELLA_PRECEDENTE CARTELLA_NUOVA [indirizzo del datapack]
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
const [prev, out, u = 'https://pack.elrincondeldt.com/sv/rincon_s4.json'] = process.argv.slice(2);
let old = null; try { old = JSON.parse(readFileSync(prev + '/foto.json', 'utf8')); } catch (e) {}
const scrivi = o => { mkdirSync(out, {recursive: true}); writeFileSync(out + '/foto.json', JSON.stringify(o)); };
if (old?.v === 1 && old.u === u && Date.now() - old.t < 22 * 36e5) { scrivi(old); console.log('foto: già lette oggi'); process.exit(0); }
try {
  const r = await fetch(u, {signal: AbortSignal.timeout(60000)}); if (!r.ok) throw new Error('HTTP ' + r.status);
  const d = (await r.json()).PackData, P = d.PlayerData, C = d.ClubData;
  const base = b => { try { const x = new URL(b, u); return x.protocol === 'https:' && b !== '#' ? x.href : null; } catch (e) { return null; } };   // solo https
  const est = b => b && (/webp/i.test(b) ? '.webp' : '.png');   // stessa regola del gioco
  const p = base(P?.baseImageUrl), c = base(C?.baseImageUrl); if (!p) throw new Error('nel datapack manca la cartella delle foto');
  const con = (P.P || []).filter(x => x.i).length;
  scrivi({v: 1, t: Date.now(), u, p, pe: est(p), c, ce: est(c)}); console.log('foto:', p, est(p), '| club:', c, '| giocatori', P.P?.length, 'con foto segnata', con);
} catch (e) { console.log('foto non lette:', e.message); if (old) scrivi(old); else process.exitCode = 1; }
