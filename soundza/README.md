# Conexión de Tower’s Music Studio PRO con Soundza

El Worker `towers-music-api` recibe descripciones, inicia una generación
instrumental con Soundza y consulta el estado hasta que haya un WAV.
`GET /health` confirma que ambas credenciales están configuradas. La
prueba de generación confirma que Soundza acepta la llave.

Se requieren dos secretos de producción en Cloudflare.

- `SOUNDZA_API_KEY` contiene la llave de Soundza.
- `STUDIO_ACCESS_TOKEN` contiene un código de acceso privado para el Studio.

El frontend conserva el código únicamente en la sesión de la página y lo
envía solo al Worker. Cloudflare conserva la llave de Soundza. El código
protege tanto el inicio de una pista como la consulta de resultados.

Publica esta carpeta en el Worker existente con `wrangler deploy`, desde
una sesión autorizada de Cloudflare. Comprueba `/health` y genera una
pista corta desde la pestaña Soundza antes de habilitar el cambio en la app
pública.

[Documentación de Soundza](https://soundza.com/developers)
