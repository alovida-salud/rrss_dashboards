#!/usr/bin/env node
// Lee los seguidores de AloVida en Facebook e Instagram (Meta Graph API) y
// regenera `datos.js`, que es lo único que lee index.html.
//
// Uso:  node scripts/actualizar.mjs
// Token: variable META_TOKEN, o una línea META_TOKEN=... en .env (ignorado por git).
// El token NUNCA se escribe en datos.js ni en el HTML.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://graph.facebook.com/v21.0';
const PAGINA_ID = process.env.PAGINA_ID || '1516801304839423'; // página «AloVida»

function leerToken() {
  if (process.env.META_TOKEN) return process.env.META_TOKEN.trim();
  const env = join(raiz, '.env');
  if (existsSync(env)) {
    const m = readFileSync(env, 'utf8').match(/^META_TOKEN=(.+)$/m);
    if (m) return m[1].trim();
  }
  throw new Error('Falta META_TOKEN (variable de entorno o línea en .env).');
}

async function graph(ruta, params, token) {
  const url = new URL(`${API}/${ruta}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set('access_token', token);
  const r = await fetch(url);
  const j = await r.json();
  if (j.error) throw new Error(`Meta respondió: ${j.error.message}`);
  return j;
}

const token = leerToken();
const campos =
  'id,name,fan_count,followers_count,link,' +
  'instagram_business_account{id,username,name,followers_count,follows_count,media_count}';

// Sirve tanto con token de usuario (busca la página en /me/accounts) como con
// token de página (lee la página directamente).
let pagina;
try {
  pagina = await graph(PAGINA_ID, { fields: campos }, token);
} catch {
  const { data } = await graph('me/accounts', { fields: campos, limit: '100' }, token);
  pagina = data.find((p) => p.id === PAGINA_ID);
}
if (!pagina) throw new Error(`El token no ve la página ${PAGINA_ID}.`);

const ig = pagina.instagram_business_account ?? null;
const ahora = new Date();
const hoy = ahora.toISOString().slice(0, 10);

// Historial: un punto por día (el último del día manda).
const rutaHist = join(raiz, 'historial.json');
const historial = existsSync(rutaHist) ? JSON.parse(readFileSync(rutaHist, 'utf8')) : [];
const punto = { fecha: hoy, facebook: pagina.followers_count ?? pagina.fan_count ?? 0, instagram: ig?.followers_count ?? 0 };
const i = historial.findIndex((p) => p.fecha === hoy);
if (i >= 0) historial[i] = punto; else historial.push(punto);
historial.sort((a, b) => a.fecha.localeCompare(b.fecha));
writeFileSync(rutaHist, JSON.stringify(historial, null, 2) + '\n');

const datos = {
  actualizado: ahora.toISOString(),
  facebook: {
    nombre: pagina.name,
    seguidores: punto.facebook,
    meGusta: pagina.fan_count ?? null,
    enlace: `https://facebook.com/${pagina.id}`,
  },
  instagram: ig && {
    usuario: ig.username,
    nombre: ig.name,
    seguidores: ig.followers_count,
    seguidos: ig.follows_count,
    publicaciones: ig.media_count,
    enlace: `https://instagram.com/${ig.username}`,
  },
  historial,
};

writeFileSync(
  join(raiz, 'datos.js'),
  `// Generado por scripts/actualizar.mjs — no editar a mano.\nwindow.ALOVIDA_RRSS = ${JSON.stringify(datos, null, 2)};\n`,
);
console.log(`✓ Facebook ${punto.facebook} · Instagram ${punto.instagram} · total ${punto.facebook + punto.instagram}`);
