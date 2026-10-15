# CERTI — sitio web

Sitio público de CERTI: presenta el producto, capta demos y aloja las páginas
legales que exige Google Play. Incluye además el **bookeador**, la página donde
los clientes de cada negocio reservan su turno sin descargar nada.

Es un sitio estático. Sin build, sin npm, sin servidor. Se abre `index.html` en
el navegador y funciona.

## Por qué está aparte del sitio corporativo

Antes vivía dentro de `zyntech-website/certi/`. Se sacó porque el sitio de la
empresa y el producto no tienen por qué publicarse juntos: tocar una reserva
obligaba a republicar la web corporativa, y al revés. Ahora son dos sitios de
Netlify independientes, en la misma cuenta y dentro del plan gratuito.

## Las páginas

| Dirección | Fichero | Para qué |
|---|---|---|
| `/` | `index.html` | Portada: qué es CERTI y **alta de negocio** |
| `/privacidad` | `privacidad.html` | **Obligatoria para Google Play** |
| `/condiciones` | `condiciones.html` | Términos de uso |
| `/eliminar-cuenta` | `eliminar-cuenta.html` | **Obligatoria para Google Play** |
| `/soporte` | `soporte.html` | Ayuda y recuperación de contraseña |
| `/gracias` | `gracias.html` | Adonde caen los formularios |
| `/r/mi-negocio` | `reservar.html` | El bookeador |
| — | `404.html` | Netlify la usa sola |

`sitio.css` viste las páginas del sitio; `styles.css` y `app.js` son solo del
bookeador. Están separados a propósito: retocar la portada no puede romper una
reserva en curso.

## El enlace que reparte cada negocio

La página de reservas no tiene una versión por negocio: lee el nombre de la URL.

```
https://<dominio>/r/mi-negocio      ← lo que se comparte
https://<dominio>/?n=mi-negocio     ← respaldo, funciona sin reglas de rutas
https://<dominio>/certi/mi-negocio  ← forma antigua, se mantiene por compatibilidad
```

`/r/` a secas muestra el listado de negocios. Sirve como demostración.

Quien ordena todo esto es `_redirects`, **y el orden de sus líneas importa**:
Netlify aplica la primera regla que encaja.

---

## Publicar en Netlify

**No hace falta otra cuenta.** El plan gratuito no limita el número de sitios;
lo que se comparte entre todos son el tráfico y los minutos de compilación
mensuales. Este sitio no compila nada, así que gasta **cero minutos**.

1. Netlify → **Add new site** → *Deploy manually*.
2. Arrastra esta carpeta entera.
3. Anota la dirección que te asigna (`algo-aleatorio.netlify.app`). Puedes
   cambiarla en *Site settings → Change site name*.

Para actualizar, vuelves a arrastrar. Con Git es igual: subes esta carpeta a su
propio repositorio y lo conectas — `netlify.toml` ya dice que no hay nada que
compilar.

### Justo después del primer despliegue

Las páginas se escribieron con un dominio de marcador, porque hasta crear el
sitio no se sabe cuál es. Aparece en las etiquetas `canonical`, en `robots.txt`
y en `sitemap.xml` — lo que leen los buscadores. Corrígelo de una pasada:

```bash
bash fijar-dominio.sh https://tu-sitio-real.netlify.app
```

## Lista para Google Play

- [ ] Desplegar el sitio y ejecutar `fijar-dominio.sh`.
- [ ] En Play Console → *Política de privacidad*, poner `https://<dominio>/privacidad`.
- [ ] En Play Console → *Eliminación de cuenta*, poner `https://<dominio>/eliminar-cuenta`.
- [ ] En la app, `src/config/brand.ts`: apuntar `LEGAL.privacidad` y
      `LEGAL.terminos` al dominio nuevo. **Hoy apuntan a páginas que no
      existen** (`/privacidad_turno` y `/condiciones_turno`).
- [ ] Rellenar el formulario de *Seguridad de los datos* usando la tabla del
      punto 2 de `/privacidad`, que está sacada de las tablas reales.
- [ ] Ejecutar `supabase/esquema/22_solicitudes_desde_web.sql` en Supabase, o el
      alta desde la web no podrá guardar nada.
- [ ] Activar el aviso por correo de Netlify Forms (solo afecta al borrado de cuenta).

## Los dos formularios no son iguales

### Alta de negocio (portada) — va a Supabase

**No es un buzón de contacto.** `registro.js` escribe en `subscription_requests`,
la misma tabla que la pantalla de suscripción de la app. La solicitud enviada
desde la web aparece en el panel del superadministrador junto a las del móvil, y
se aprueba igual. Es el mismo servicio, así que es el mismo trámite.

De ahí se siguen dos cosas:

- **No gasta cupo de Netlify Forms.** No hay tope práctico de altas.
- **Las validaciones son un espejo exacto** de las de
  `src/admin/screens/auth/SuscripcionScreen.tsx`, incluidas las listas de rubros
  y de volumen. Si allí cambian, aquí también: dos formularios que alimentan la
  misma tabla con reglas distintas producen filas que un lado acepta y el otro no.

Requiere haber ejecutado **`supabase/esquema/22_solicitudes_desde_web.sql`**, que
deja constancia de la política de INSERT, impide correos duplicados y añade las
comprobaciones que no se pueden esquivar desde fuera del formulario.

### Solicitud de borrado de cuenta — va a Netlify Forms

Esta sí usa **Netlify Forms** (`data-netlify="true"`), porque no debe tocar la
base de datos: es una petición que se atiende a mano. Los envíos aparecen en
Netlify → *Forms*, y el plan gratuito trae un cupo mensual holgado para esto.

**Activa el aviso por correo** en *Site settings → Forms → Form notifications*.
Sin eso los envíos se guardan pero nadie se entera, y una solicitud de borrado
tiene un plazo legal que cumplir.

Los dos formularios llevan trampa antirrobots.

## Qué hay que tocar para cambiar algo

- **WhatsApp o ficha de Play:** `config.js`, y solo ahí.
- **Textos de la portada:** `index.html`.
- **Rutas:** `_redirects`, respetando el orden.
- **Claves de Supabase:** `config.js`.

Las claves de `config.js` **no son secretas**: la `anon key` ya viaja dentro del
APK publicado. Lo que protege los datos son las políticas RLS y las funciones
`SECURITY DEFINER` de Postgres. La `service_role` no está aquí ni debe estarlo.

## Prueba en local

```bash
python -m http.server 8080
```

Ojo: `python -m http.server` **no aplica `_redirects`**, que es cosa de Netlify.
En local las páginas se abren con su `.html` (`/privacidad.html`) y el bookeador
con `/reservar.html?n=mi-negocio`. Las direcciones limpias solo funcionan una
vez desplegado.
