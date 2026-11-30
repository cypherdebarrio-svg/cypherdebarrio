# Cypher de Barrio

Sitio estático (HTML, CSS y JS) con Supabase para envíos, panel e instrumentales.

## Puesta en marcha
1. En Supabase > SQL Editor pega `supabase/schema.sql`, cambia `__ADMIN_EMAIL__` por tu correo y pulsa Run.
2. En Supabase > Settings > API copia la Project URL y la anon key en `config.js`.
3. En Supabase > Authentication > URL Configuration pon la URL del sitio como Site URL y en Redirect URLs.
4. En Authentication > Email Templates > Magic Link agrega `{{ .Token }}` para que el correo traiga el código de 6 dígitos.
5. Publica la carpeta (GitHub Pages, Netlify, Cloudflare Pages…).

## Mantener
- Panel: `tusitio/#panel` (enlace "Equipo" en el pie). Entras con tu correo.
- Palabras del entrenador: `words.js`.
