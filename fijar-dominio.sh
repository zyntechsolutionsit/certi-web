#!/usr/bin/env bash
# =============================================================================
# Fija el dominio real del sitio en todos los ficheros que lo mencionan.
# =============================================================================
# Mientras no exista el sitio en Netlify no se puede saber su dirección, así que
# las páginas se escribieron con un marcador. Esas direcciones aparecen en las
# etiquetas `canonical`, en robots.txt y en sitemap.xml, que son lo que leen los
# buscadores: si quedan mal, Google indexa una dirección que no existe.
#
# Uso, una sola vez, después de crear el sitio en Netlify:
#
#     bash fijar-dominio.sh https://tu-sitio.netlify.app
#
# Es idempotente: ejecutarlo dos veces no rompe nada.
# =============================================================================

set -euo pipefail

MARCADOR="https://certi-reservas.netlify.app"
NUEVO="${1:-}"

if [ -z "$NUEVO" ]; then
    echo "Falta el dominio."
    echo "Uso: bash fijar-dominio.sh https://tu-sitio.netlify.app"
    exit 1
fi

# Sin barra al final: las plantillas ya la ponen donde hace falta.
NUEVO="${NUEVO%/}"

case "$NUEVO" in
    https://*) ;;
    *) echo "El dominio debe empezar por https://  (recibido: $NUEVO)"; exit 1 ;;
esac

echo "Reemplazando  $MARCADOR"
echo "        por   $NUEVO"
echo

CAMBIADOS=0
for f in *.html robots.txt sitemap.xml; do
    [ -e "$f" ] || continue
    if grep -q "$MARCADOR" "$f"; then
        # El separador es | porque la cadena lleva barras.
        sed -i "s|$MARCADOR|$NUEVO|g" "$f"
        echo "  actualizado  $f"
        CAMBIADOS=$((CAMBIADOS + 1))
    fi
done

echo
if [ "$CAMBIADOS" -eq 0 ]; then
    echo "No habia nada que cambiar (¿ya se ejecutó antes?)."
else
    echo "Listo: $CAMBIADOS ficheros."
fi

# ---------------------------------------------------------------------------
# Comprobacion: la CSP de netlify.toml lleva escrito el dominio de Supabase.
# Si no coincide con el de config.js, el navegador bloquea TODAS las consultas
# y la pagina se queda cargando para siempre, sin ningun error visible salvo en
# la consola. Es el fallo mas dificil de diagnosticar de todo el sitio.
# ---------------------------------------------------------------------------
SUP_CFG=$(grep -oE "https://[a-z0-9]+\.supabase\.co" config.js | head -1)
if [ -n "$SUP_CFG" ] && ! grep -q "$SUP_CFG" netlify.toml; then
    echo
    echo "AVISO: config.js apunta a  $SUP_CFG"
    echo "       pero ese dominio NO esta en la Content-Security-Policy de"
    echo "       netlify.toml. Con esto, el navegador bloqueara las consultas."
    echo "       Anadelo a connect-src (las dos formas: https:// y wss://)."
fi

echo
echo "QUEDAN TRES PASOS FUERA DE ESTA CARPETA"
echo
echo "1. Supabase -> Authentication -> URL Configuration -> Redirect URLs"
echo "   Anadir:  $NUEVO/**"
echo "   Sin esto, entrar con Google desde la web falla. La lista blanca es"
echo "   ademas lo que impide que alguien se lleve el token a otro dominio."
echo
echo "2. Supabase -> SQL Editor: ejecutar, si aun no se hizo,"
echo "      supabase/esquema/22_solicitudes_desde_web.sql   (alta desde la web)"
echo "      supabase/esquema/23_endurecimiento_seguridad.sql (search_path y topes)"
echo
echo "3. En el proyecto de la app, src/config/brand.ts:"
echo "      LEGAL.privacidad = '$NUEVO/privacidad'"
echo "      LEGAL.terminos   = '$NUEVO/condiciones'"
echo "   Hoy apuntan a dos paginas que no existen."
