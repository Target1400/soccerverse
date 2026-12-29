// Cifra e decifra le liste riservate (.bin), nello stesso formato di club.bin: chiave casuale chiusa con RSA (256 byte), IV (12 byte), testo compresso in AES-GCM.
// Qui c'è solo la chiave pubblica: basta per scrivere. Per leggere serve la chiave privata, che non sta in questo repository.
import {gzipSync, gunzipSync} from 'node:zlib';
import {webcrypto as wc} from 'node:crypto';
const PUB = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEArqPByw4uO908PTA09IDBpzKT2UAth7cPf6AKKSqnMsmSp4I4hvucWuj2cLtRU4T7xhasVkzyuXM21eEi/5IYE5aPRZXFhFC9neeU/j/WFWSbSvVohqaqKkrl+u96bzMnSudH407gkYowbNzY9FXsgsbxw41LODlU4RFOVGAoIl3fyhTvOtIUfankm19Bap5gs0vMpgRYwGkhiM6sR0k0DCRuXn3W/5+ivlDQY2LdyIYPLCuRemt/LXYM8mTW2/l6q3y1EVRzqqpfj8WHcZ/M8VD6YVpy2Y3UxtJ+Tc+tRZdfuQJwjWqJIQCUIY11XRdZeGPpRKEM5/ldkXXYyR3GLwIDAQAB', S = wc.subtle, RSA = {name: 'RSA-OAEP', hash: 'SHA-256'};
export async function cifra(o) {
  const pub = await S.importKey('spki', Buffer.from(PUB, 'base64'), RSA, false, ['encrypt']), k = wc.getRandomValues(new Uint8Array(32)), iv = wc.getRandomValues(new Uint8Array(12));
  const aes = await S.importKey('raw', k, 'AES-GCM', false, ['encrypt']);
  return Buffer.concat([await S.encrypt({name: 'RSA-OAEP'}, pub, k), iv, await S.encrypt({name: 'AES-GCM', iv}, aes, gzipSync(JSON.stringify(o), {level: 9}))].map(x => Buffer.from(x)));
}
export async function decifra(buf, chiave) {
  const b = new Uint8Array(buf), p = await S.importKey('pkcs8', Buffer.from(chiave, 'base64'), RSA, false, ['decrypt']);
  const k = await S.importKey('raw', await S.decrypt({name: 'RSA-OAEP'}, p, b.slice(0, 256)), 'AES-GCM', false, ['decrypt']);
  return JSON.parse(gunzipSync(Buffer.from(await S.decrypt({name: 'AES-GCM', iv: b.slice(256, 268)}, k, b.slice(268)))).toString());
}
