# AloVida · Comunidad en redes

Dashboard minimalista con los seguidores de AloVida en Facebook e Instagram, con la estética del sistema de diseño ALOVIDA v1.1 (petróleo y aguamarina, Poppins y Nunito Sans autoalojadas, línea de pulso).

| Vista | URL |
|---|---|
| Dashboard | `index.html` |
| Pantalla / TV (se recarga cada 10 min, tecla `f` = pantalla completa) | `index.html?tv` |
| Vista de ejemplo con historial simulado | `index.html?demo` |

## Qué muestra

- **Comunidad:** total, reparto Facebook / Instagram, meta automática y evolución diaria.
- **Contenido:** tasa de interacción, me gusta y comentarios promedio, ritmo de publicación.
- **Publicaciones:** cada publicación de Instagram con miniatura, formato, interacción; orden por recientes o mejores.
- **Qué funciona:** comparación por formato, día y franja horaria (hora de Bolivia) y hashtags.
- **Lecturas:** conclusiones automáticas a partir de los datos.
- **Alcance y audiencia:** alcance, visitas al perfil, clics, guardados, compartidos, ciudades, edad y género. Se llena sola cuando el token tiene los permisos `instagram_manage_insights`, `read_insights` y `pages_read_user_content`; mientras tanto la página explica cómo desbloquearlo.

## Cómo se actualiza

`scripts/actualizar.mjs` lee la Meta Graph API y regenera `datos.js` (lo único que lee la página) y `historial.json` (un punto por día, con el que se dibuja la evolución). El token **nunca** se escribe en esos archivos.

- **Automático:** la Action `Actualizar seguidores` corre todos los días a las 08:00 (hora de Bolivia) con el secreto `META_TOKEN` del repo y commitea los datos nuevos. También se puede lanzar a mano desde *Actions → Run workflow*.
- **A mano:** `node scripts/actualizar.mjs` (lee `META_TOKEN` de `.env`, que está ignorado por git).

## Token permanente

1. En `.env`: `META_TOKEN=<token de usuario>` y `META_APP_SECRET=<App Secret de la app de Meta>`.
2. `node scripts/token-permanente.mjs` → cambia `META_TOKEN` por un token de página que no vence y borra el secreto de `.env`.
3. `gh secret set META_TOKEN --repo alovida-salud/rrss_dashboards < <(grep ^META_TOKEN= .env | cut -d= -f2-)`

Sólo deja de funcionar si alguien cambia la contraseña de la cuenta de Facebook, le quita el rol en la página o revoca la app.

## Meta

El anillo muestra la próxima cifra redonda (500, 1.000, 2.500, 5.000…) y se ajusta solo.
