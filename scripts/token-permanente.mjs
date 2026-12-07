#!/usr/bin/env node
// Cambia el token corto de .env por un token de PÁGINA que no caduca.
//
//   1. En .env: META_TOKEN=<token corto>  y  META_APP_SECRET=<App Secret de la app>
//      (developers.facebook.com → tu app → Configuración → Básica → Clave secreta).
//   2. node scripts/token-permanente.mjs
//
// Resultado: META_TOKEN en .env pasa a ser el token de la página AloVida
// (sin vencimiento) y META_APP_SECRET se borra de .env. Nada se imprime en pantalla.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const rutaEnv = join(raiz, '.env');
const API = 'https://graph.facebook.com/v21.0';
const PAGINA_ID = process.env.PAGINA_ID || '1516801304839423';

const env = readFileSync(rutaEnv, 'utf8');
const leer = (k) => env.match(new RegExp(`^${k}=(.+)$`, 'm'))?.[1].trim();
const corto = leer('META_TOKEN');
const secreto = leer('META_APP_SECRET');
if (!corto || !secreto) throw new Error('Faltan META_TOKEN y/o META_APP_SECRET en .env');

async function get(ruta, params) {
  const url = new URL(`${API}/${ruta}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const j = await (await fetch(url)).json();
  if (j.error) throw new Error(`Meta respondió: ${j.error.message}`);
  return j;
}

// El app_id sale del propio token (no hace falta escribirlo).
const { data: info } = await get('debug_token', { input_token: corto, access_token: corto });
const appId = info.app_id;

// 1) Token corto → token de usuario largo (60 días).
const { access_token: largo } = await get('oauth/access_token', {
  grant_type: 'fb_exchange_token',
  client_id: appId,
  client_secret: secreto,
  fb_exchange_token: corto,
});

// 2) Con el token largo, el token de página NO caduca.
const { data: paginas } = await get('me/accounts', { fields: 'id,name,access_token', limit: '100', access_token: largo });
const pagina = paginas.find((p) => p.id === PAGINA_ID);
if (!pagina) throw new Error(`El token no ve la página ${PAGINA_ID}`);

const { data: chk } = await get('debug_token', { input_token: pagina.access_token, access_token: pagina.access_token });

const nuevo = env
  .replace(/^META_TOKEN=.*$/m, `META_TOKEN=${pagina.access_token}`)
  .replace(/^META_APP_SECRET=.*\n?/m, '');
writeFileSync(rutaEnv, nuevo, { mode: 0o600 });

const vence = chk.expires_at ? new Date(chk.expires_at * 1000).toLocaleString('es-BO') : 'nunca';
console.log(`✓ Token de página «${pagina.name}» guardado en .env · vence: ${vence}`);
console.log('  Siguiente: gh secret set META_TOKEN --repo alovida-salud/rrss_dashboards < <(grep ^META_TOKEN= .env | cut -d= -f2-)');
