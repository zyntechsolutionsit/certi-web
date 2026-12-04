/* =============================================================================
   CERTI — alta de negocio desde la web
   =============================================================================
   Escribe en `subscription_requests`, la MISMA tabla que usa la pantalla de
   suscripción de la app. No es un buzón de contacto aparte: la solicitud
   enviada desde aquí aparece en el panel del superadministrador junto a las que
   llegan del móvil, y se aprueba igual.

   Por eso las validaciones de abajo son un espejo exacto de las del móvil
   (`src/admin/screens/auth/SuscripcionScreen.tsx`). Si allí cambian, aquí
   también: dos formularios que alimentan la misma tabla con reglas distintas
   acaban produciendo filas que un lado acepta y el otro no.

   Las comprobaciones de verdad, las que no se pueden esquivar, están en la base
   de datos (`supabase/esquema/22_solicitudes_desde_web.sql`). Esto de aquí solo
   sirve para avisar al usuario antes de enviar.
   ========================================================================== */

(function () {
    'use strict';

    var cfg = window.CERTI_CONFIG || {};
    var sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);

    // Las ciudades vienen de la base, no escritas a mano aqui: si se listan en
    // dos sitios, el dia que se añada una, uno de los dos se queda viejo.
    // Llegan ya ordenadas de mayor a menor por el campo `orden`.
    (function cargarCiudades() {
        var sel = document.getElementById('ciudad');
        if (!sel) return;
        sb.from('ciudades').select('id, nombre, provincia')
          .eq('activa', true).order('orden', { ascending: true })
          .then(function (r) {
              if (r.error || !r.data || !r.data.length) {
                  sel.innerHTML = '<option value="">No se pudieron cargar</option>';
                  return;
              }
              sel.innerHTML = '<option value="">Elige tu ciudad</option>' +
                  r.data.map(function (c) {
                      var v = escapar(c.nombre + ', ' + c.provincia);
                      return '<option value="' + v + '">' + escapar(c.nombre) +
                             ' - ' + escapar(c.provincia) + '</option>';
                  }).join('');
          });
    })();

    // Espejo del catálogo `business_categories`. Va escrito a mano a propósito:
    // este formulario es previo a tener cuenta y no puede leer una tabla
    // protegida por RLS. Mismo orden y mismos textos que la app, porque el valor
    // se guarda tal cual en `company_type`.
    var TIPOS = [
        'Barbería',
        'Salón de belleza',
        'Uñas',
        'Centro de estética',
        'Spa y masajes',
        'Clínica / Consultorio',
        'Odontología',
        'Veterinaria',
        'Entrenamiento y fitness',
        'Taller mecánico',
        'Reparación tecnológica',
        'Servicios para el hogar',
        'Estudio de tatuajes',
        'Clases y tutorías',
        'Fotografía',
        'Otro'
    ];

    var VOLUMENES = [
        'Menos de 50',
        'Entre 50 y 200',
        'Entre 200 y 500',
        'Más de 500'
    ];

    // Ecuador. La app usa este mismo prefijo fijo.
    var PREFIJO_PAIS = '593';

    var form = document.getElementById('form-registro');
    if (!form) return;

    // ---- Rellenar los desplegables ------------------------------------------
    // Se generan desde las listas de arriba y no a mano en el HTML: así no puede
    // ocurrir que la web ofrezca un rubro que la app no conoce.
    function llenar(id, opciones) {
        var sel = document.getElementById(id);
        if (!sel) return;
        opciones.forEach(function (o) {
            var op = document.createElement('option');
            op.value = o;
            op.textContent = o;
            sel.appendChild(op);
        });
    }
    llenar('tipo', TIPOS);
    llenar('volumen', VOLUMENES);

    // ---- Utilidades ---------------------------------------------------------

    /**
     * Deja solo los dígitos del número local.
     *
     * Quita el cero inicial porque no se marca desde fuera del país: si alguien
     * pega «0991234567» se guarda «991234567», y con el prefijo delante queda
     * «+593991234567», que es lo que WhatsApp espera.
     */
    function soloDigitosLocales(texto) {
        return String(texto || '').replace(/\D/g, '').replace(/^0+/, '');
    }

    var aviso = document.getElementById('registro-aviso');

    function mostrar(mensaje, tipo) {
        if (!aviso) return;
        aviso.textContent = mensaje;
        aviso.className = 'registro-aviso ' + (tipo || 'error');
        aviso.hidden = false;
        aviso.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    function limpiarAviso() {
        if (aviso) aviso.hidden = true;
    }

    function fallar(campo, mensaje) {
        mostrar(mensaje, 'error');
        var el = document.getElementById(campo);
        if (el) {
            el.focus({ preventScroll: true });
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        return false;
    }

    function v(id) {
        var el = document.getElementById(id);
        return el ? el.value.trim() : '';
    }

    // ---- Validación: espejo del móvil ---------------------------------------
    function valido(d) {
        if (d.adminName.length < 3) {
            return fallar('nombre', 'Escribe tu nombre completo.');
        }
        if (!/^[^@\s]+@[^@\s]+\.[a-zA-Z]{2,}$/.test(d.adminEmail)) {
            return fallar('correo', 'Ese correo no parece válido.');
        }
        if (d.adminPhone.length < 8 || d.adminPhone.length > 10) {
            return fallar('telefono', 'Tu teléfono debe tener entre 8 y 10 dígitos, sin el 0.');
        }
        if (d.companyName.length < 2) {
            return fallar('negocio', 'Falta el nombre del negocio.');
        }
        if (d.companyAddress.length < 5) {
            return fallar('direccion', 'Falta la dirección del negocio.');
        }
        if (!d.ciudad) {
            return fallar('ciudad', 'Elige la ciudad de tu negocio.');
        }
        if (d.companyPhone.length < 8 || d.companyPhone.length > 10) {
            return fallar('telefono-negocio', 'El teléfono del negocio debe tener entre 8 y 10 dígitos, sin el 0.');
        }
        if (d.companyDesc.length < 20) {
            return fallar('descripcion',
                'La descripción necesita al menos 20 caracteres (llevas ' + d.companyDesc.length + ').');
        }
        if (!d.companyType) {
            return fallar('tipo', 'Elige a qué se dedica tu negocio.');
        }
        if (!d.monthly) {
            return fallar('volumen', 'Indica cuántos turnos manejas al mes.');
        }
        if (!document.getElementById('acepto').checked) {
            return fallar('acepto', 'Tienes que aceptar los términos y la política de privacidad.');
        }
        return true;
    }

    // ---- Contador de la descripción -----------------------------------------
    // El mínimo de 20 caracteres sorprende si se descubre al pulsar Enviar.
    var desc = document.getElementById('descripcion');
    var cuenta = document.getElementById('cuenta-desc');
    if (desc && cuenta) {
        var actualizar = function () {
            var n = desc.value.trim().length;
            cuenta.textContent = n < 20
                ? 'Faltan ' + (20 - n) + ' caracteres'
                : n + ' caracteres';
            cuenta.style.color = n < 20 ? '#B4241F' : '#27AE60';
        };
        desc.addEventListener('input', actualizar);
        actualizar();
    }

    // ---- Envío ---------------------------------------------------------------
    var boton = document.getElementById('btn-registro');

    form.addEventListener('submit', function (e) {
        e.preventDefault();
        limpiarAviso();

        // Trampa antirrobots: un humano no ve este campo, un script lo rellena.
        var trampa = document.getElementById('empresa-web');
        if (trampa && trampa.value) return;

        var d = {
            adminName:      v('nombre'),
            adminEmail:     v('correo').toLowerCase(),
            adminPhone:     soloDigitosLocales(v('telefono')),
            ciudad:         v('ciudad'),
            referencia:     v('referencia'),
            companyName:    v('negocio'),
            companyAddress: v('direccion'),
            companyPhone:   soloDigitosLocales(v('telefono-negocio')),
            companyDesc:    v('descripcion'),
            companyType:    v('tipo'),
            monthly:        v('volumen')
        };

        if (!valido(d)) return;

        boton.disabled = true;
        boton.textContent = 'Enviando…';

        // Aquí había un SELECT previo para avisar de los duplicados antes de
        // insertar. Se quitó porque nunca leyó nada: sin sesión, `anon` solo
        // tiene permiso de INSERT sobre esta tabla, así que la consulta
        // devolvía cero filas siempre y sus dos avisos no se mostraron jamás.
        //
        // Quien decide es la base, y ahí no hay forma de colarse:
        //   · el índice único del script 22 → una sola solicitud viva
        //   · el disparador del script 26   → un correo, una empresa
        Promise.resolve()
            .then(function () {
                return sb.from('subscription_requests').insert({
                    admin_full_name:  d.adminName,
                    admin_email:      d.adminEmail,
                    // Formato internacional, para que quien lo lea después no
                    // tenga que adivinar de qué país es.
                    admin_phone:      '+' + PREFIJO_PAIS + d.adminPhone,
                    company_name:     d.companyName,
                    company_address:  d.companyAddress,
                    ciudad:           d.ciudad || null,
                    referencia:       d.referencia || null,
                    company_phone:    '+' + PREFIJO_PAIS + d.companyPhone,
                    company_description: d.companyDesc,
                    company_type:     d.companyType,
                    estimated_monthly_appointments: d.monthly,
                    status: 'pending'
                });
            })
            .then(function (res) {
                if (res && res.error) throw res.error;
                exito(d);
            })
            .catch(function (err) {
                boton.disabled = false;
                boton.textContent = 'Crear mi cuenta gratis';

                if (err && err.propio) {
                    mostrar(err.propio, 'aviso');
                    return;
                }
                // 23505 = clave duplicada. Lo lanza el índice único del script 22
                // cuando ese correo ya tiene una solicitud en marcha, sea que la
                // mandó desde aquí o desde la app.
                if (err && err.code === '23505') {
                    mostrar(
                        'Ya hay una solicitud en marcha con este correo. ' +
                        'Te escribimos por WhatsApp en cuanto la revisemos.',
                        'aviso'
                    );
                    return;
                }
                // P0101 y P0102 los lanza el disparador del script 26: ese correo
                // ya administra un negocio. El mensaje llega desde la base con el
                // nombre del negocio dentro, así que se muestra tal cual.
                if (err && (err.code === 'P0101' || err.code === 'P0102')) {
                    mostrar(err.message, 'aviso');
                    return;
                }
                console.error('[Registro]', err);
                mostrar(
                    'No se pudo enviar. Revisa tu conexión e inténtalo otra vez, ' +
                    'o escríbenos por WhatsApp y lo hacemos nosotros.',
                    'error'
                );
            });
    });

    function exito(d) {
        var caja = document.getElementById('registro-caja');
        if (!caja) return;

        var wsp = '';
        if (cfg.WHATSAPP) {
            var texto = encodeURIComponent(
                'Hola, acabo de registrar "' + d.companyName + '" en CERTI.'
            );
            wsp = '<a class="boton boton-oro" style="margin-top:18px" target="_blank" ' +
                  'rel="noopener" href="https://wa.me/' + cfg.WHATSAPP + '?text=' + texto + '">' +
                  'Avisar por WhatsApp</a>';
        }

        caja.innerHTML =
            '<div style="text-align:center;padding:16px 0">' +
                '<div style="font-size:48px;margin-bottom:14px">✓</div>' +
                '<h3 style="font-size:1.45rem;font-weight:800;margin-bottom:12px">' +
                    'Solicitud enviada' +
                '</h3>' +
                '<p style="color:var(--gris);margin-bottom:8px">' +
                    'Recibimos el alta de <b>' + escapar(d.companyName) + '</b>. ' +
                    'Te escribimos <b>por WhatsApp</b> al <b>+' + PREFIJO_PAIS +
                    ' ' + escapar(d.adminPhone) + '</b> con tu contraseña para entrar.' +
                '</p>' +
                '<p style="color:var(--gris);margin-bottom:8px;font-size:.92rem">' +
                    'Revisa WhatsApp, no el correo: no enviamos correos. ' +
                    'Tu correo es tu usuario, nada más.' +
                '</p>' +
                '<p style="color:var(--gris);font-size:.9rem">' +
                    'Tus 21 días gratis empiezan cuando activemos la cuenta, no ahora. ' +
                    'No pierdes días esperando.' +
                '</p>' +
                wsp +
            '</div>';
        caja.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    function escapar(t) {
        return String(t == null ? '' : t)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
})();
