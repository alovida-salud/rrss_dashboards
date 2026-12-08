#!/usr/bin/env node
// Lee TODO lo que Meta permite con el token disponible y regenera `datos.js`,
// que es lo único que lee index.html.
//
//   node scripts/actualizar.mjs
//
// Token: variable META_TOKEN, o línea META_TOKEN=... en .env (ignorado por git).
// El token NUNCA se escribe en datos.js ni en el HTML.
//
// Cada bloque es opcional: si el token no tiene el permiso, ese bloque queda en
// null y se anota en `bloqueado`, y la página muestra cómo desbloquearlo. Así el
// mismo script sirve hoy y el día que el token tenga más permisos.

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
const token = leerToken();

async function graph(ruta, params = {}) {
  const url = new URL(`${API}/${ruta}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set('access_token', token);
  const j = await (await fetch(url)).json();
  if (j.error) {
    const e = new Error(j.error.message);
    e.code = j.error.code;
    throw e;
  }
  return j;
}

const bloqueado = new Set();
/** Ejecuta `fn`; si Meta niega el permiso, anota `clave` y devuelve null. */
async function opcional(clave, fn) {
  try {
    return await fn();
  } catch (e) {
    bloqueado.add(clave);
    if (process.env.DEBUG) console.warn(`· ${clave}: ${e.message}`);
    return null;
  }
}

const ahora = new Date();
// Fecha del registro en hora de Bolivia (no UTC): a las 21:00 en Santa Cruz ya es «mañana» en UTC.
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz' }).format(ahora);
const hace = (dias) => Math.floor((Date.now() - dias * 864e5) / 1000);
const suma = (serie) => (serie ?? []).reduce((a, p) => a + (typeof p.value === 'number' ? p.value : 0), 0);

// ── Página de Facebook + Instagram vinculado ─────────────────────────────────
const pagina = await graph(PAGINA_ID, {
  fields:
    'id,name,about,category,fan_count,followers_count,talking_about_count,link,' +
    'instagram_business_account{id,username,name,biography,website,followers_count,follows_count,media_count,profile_picture_url}',
});
const igCuenta = pagina.instagram_business_account ?? null;
const IG = igCuenta?.id;

// ── Publicaciones de Instagram (permiso: instagram_basic) ────────────────────
const medios = IG
  ? (
      await graph(`${IG}/media`, {
        fields:
          'id,caption,media_type,media_product_type,timestamp,like_count,comments_count,' +
          'permalink,media_url,thumbnail_url,children{media_type}',
        limit: '100',
      })
    ).data
  : [];

// Insights por publicación (permiso: instagram_manage_insights). Se pide el
// conjunto común; las métricas exclusivas de reels se piden aparte.
async function insightsMedio(m) {
  const base = await graph(`${m.id}/insights`, { metric: 'reach,saved,shares,total_interactions' });
  const out = Object.fromEntries(base.data.map((d) => [d.name, d.values?.[0]?.value ?? d.total_value?.value ?? 0]));
  try {
    const v = await graph(`${m.id}/insights`, { metric: 'views' });
    out.views = v.data[0]?.values?.[0]?.value ?? null;
  } catch { /* métrica no disponible para este formato */ }
  return out;
}
let insightsOk = true;
const publicaciones = [];
for (const m of medios) {
  let ins = null;
  if (insightsOk) {
    ins = await opcional('ig_insights_publicacion', () => insightsMedio(m));
    if (!ins) insightsOk = false; // sin permiso: no insistir con cada publicación
  }
  const texto = m.caption ?? '';
  publicaciones.push({
    red: 'instagram',
    id: m.id,
    fecha: m.timestamp,
    formato: m.media_product_type === 'REELS' ? 'REEL' : m.media_type, // IMAGE | VIDEO | CAROUSEL_ALBUM | REEL
    laminas: m.children?.data?.length ?? 1,
    texto,
    hashtags: [...new Set((texto.match(/#[\p{L}\p{N}_]+/gu) ?? []).map((h) => h.toLowerCase()))],
    pregunta: /\?|coment|contanos|dejalo|decinos/i.test(texto),
    largo: texto.replace(/#[\p{L}\p{N}_]+/gu, '').trim().length,
    likes: m.like_count ?? 0,
    comentarios: m.comments_count ?? 0,
    imagen: m.media_type === 'VIDEO' ? m.thumbnail_url : m.media_url,
    enlace: m.permalink,
    insights: ins, // { reach, saved, shares, total_interactions, views } | null
  });
}

// ── Insights de la cuenta de Instagram (instagram_manage_insights) ───────────
const igInsights = IG
  ? await opcional('ig_insights_cuenta', async () => {
      const tot = await graph(`${IG}/insights`, {
        metric: 'reach,accounts_engaged,total_interactions,profile_views,website_clicks,likes,comments,saves,shares',
        period: 'day',
        metric_type: 'total_value',
        since: String(hace(28)),
        until: String(hace(0)),
      });
      const totales = Object.fromEntries(tot.data.map((d) => [d.name, d.total_value?.value ?? 0]));
      const alcanceDiario = await graph(`${IG}/insights`, {
        metric: 'reach', period: 'day', since: String(hace(28)), until: String(hace(0)),
      }).then((r) => r.data[0]?.values?.map((v) => ({ fecha: v.end_time.slice(0, 10), valor: v.value })) ?? []).catch(() => []);
      const nuevos = await graph(`${IG}/insights`, {
        metric: 'follower_count', period: 'day', since: String(hace(28)), until: String(hace(0)),
      }).then((r) => r.data[0]?.values?.map((v) => ({ fecha: v.end_time.slice(0, 10), valor: v.value })) ?? []).catch(() => []);
      return { periodoDias: 28, totales, alcanceDiario, nuevosSeguidores: nuevos };
    })
  : null;

// Audiencia (necesita ≥100 seguidores, que ya hay).
async function demografia(desglose) {
  const r = await graph(`${IG}/insights`, {
    metric: 'follower_demographics', period: 'lifetime', metric_type: 'total_value', breakdown: desglose,
  });
  const res = r.data[0]?.total_value?.breakdowns?.[0]?.results ?? [];
  return res.map((x) => ({ clave: x.dimension_values.join(' · '), valor: x.value })).sort((a, b) => b.valor - a.valor);
}
const audiencia = IG
  ? await opcional('ig_audiencia', async () => ({
      ciudades: (await demografia('city')).slice(0, 8),
      paises: (await demografia('country')).slice(0, 6),
      edadGenero: await demografia('age,gender'),
    }))
  : null;

// ── Publicaciones de Facebook (pages_read_user_content) ──────────────────────
const fbPublicaciones = await opcional('fb_publicaciones', async () => {
  const r = await graph(`${PAGINA_ID}/posts`, {
    fields: 'id,message,created_time,permalink_url,full_picture,shares,reactions.summary(total_count),comments.summary(total_count)',
    limit: '50',
  });
  return r.data.map((p) => ({
    red: 'facebook',
    id: p.id,
    fecha: p.created_time,
    texto: p.message ?? '',
    reacciones: p.reactions?.summary?.total_count ?? 0,
    comentarios: p.comments?.summary?.total_count ?? 0,
    compartidos: p.shares?.count ?? 0,
    imagen: p.full_picture ?? null,
    enlace: p.permalink_url,
  }));
});

// ── Insights de la página de Facebook (read_insights) ────────────────────────
const fbInsights = await opcional('fb_insights', async () => {
  const metricas = ['page_impressions_unique', 'page_post_engagements', 'page_views_total', 'page_daily_follows_unique', 'page_video_views'];
  const out = {};
  for (const m of metricas) {
    try {
      const r = await graph(`${PAGINA_ID}/insights`, { metric: m, period: 'day', since: String(hace(28)), until: String(hace(0)) });
      out[m] = suma(r.data[0]?.values);
    } catch { /* métrica retirada o sin permiso */ }
  }
  // Sin `read_insights`, Meta a veces responde con ceros en vez de con un error.
  // Todo en cero con una página activa no es un dato: se trata como bloqueado.
  if (!Object.values(out).some((v) => v > 0)) throw new Error('sin métricas o todas en cero');
  return { periodoDias: 28, totales: out };
});

// ── Historial: un punto por día (el último del día manda) ────────────────────
const rutaHist = join(raiz, 'historial.json');
const historial = existsSync(rutaHist) ? JSON.parse(readFileSync(rutaHist, 'utf8')) : [];
const punto = {
  fecha: hoy,
  facebook: pagina.followers_count ?? pagina.fan_count ?? 0,
  instagram: igCuenta?.followers_count ?? 0,
  hablando: pagina.talking_about_count ?? null,
  igPublicaciones: igCuenta?.media_count ?? null,
};
const i = historial.findIndex((p) => p.fecha === hoy);
if (i >= 0) historial[i] = punto; else historial.push(punto);
historial.sort((a, b) => a.fecha.localeCompare(b.fecha));
writeFileSync(rutaHist, JSON.stringify(historial, null, 2) + '\n');

const datos = {
  actualizado: ahora.toISOString(),
  facebook: {
    nombre: pagina.name,
    categoria: pagina.category ?? null,
    seguidores: punto.facebook,
    meGusta: pagina.fan_count ?? null,
    hablando: pagina.talking_about_count ?? null,
    enlace: `https://facebook.com/${pagina.id}`,
  },
  instagram: igCuenta && {
    usuario: igCuenta.username,
    nombre: igCuenta.name,
    bio: igCuenta.biography ?? '',
    sitio: igCuenta.website ?? null,
    foto: igCuenta.profile_picture_url ?? null,
    seguidores: igCuenta.followers_count,
    seguidos: igCuenta.follows_count,
    publicaciones: igCuenta.media_count,
    enlace: `https://instagram.com/${igCuenta.username}`,
  },
  publicaciones,
  fbPublicaciones,
  igInsights,
  audiencia,
  fbInsights,
  bloqueado: [...bloqueado],
  historial,
};

writeFileSync(
  join(raiz, 'datos.js'),
  `// Generado por scripts/actualizar.mjs — no editar a mano.\nwindow.ALOVIDA_RRSS = ${JSON.stringify(datos, null, 2)};\n`,
);
console.log(
  `✓ Facebook ${punto.facebook} · Instagram ${punto.instagram} · total ${punto.facebook + punto.instagram}` +
    ` · ${publicaciones.length} publicaciones IG` +
    (bloqueado.size ? ` · sin permiso: ${[...bloqueado].join(', ')}` : ' · todos los bloques disponibles'),
);
