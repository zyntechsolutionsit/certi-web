/* =============================================================================
   CERTI Web — reserva desde el navegador
   =============================================================================
   Sin servidor. El navegador habla directo con Supabase igual que lo hace la
   app móvil, usando las MISMAS funciones de Postgres ya probadas en producción:
   `get_available_slots` para los huecos y `book_appointment` para reservar.

   Eso importa más de lo que parece: no hay una segunda implementación de las
   reglas de negocio que pueda desincronizarse con la de la app. Si mañana
   cambia la antelación mínima, cambia para los dos a la vez porque es el mismo
   código, en la base.
   ========================================================================== */

(function () {
    'use strict';

    var CFG = window.CERTI_CONFIG;
    var sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });

    // ---- Estado -------------------------------------------------------------
    var estado = {
        negocio: null,
        servicios: [],
        servicio: null,
        fecha: null,
        slot: null,       // { start_at, staff_id, staff_name }
        sesion: null,
        paso: 1,
    };

    var $ = function (id) { return document.getElementById(id); };
    var vista = $('vista');

    // ---- Utilidades ---------------------------------------------------------

    /**
     * Fecha local en YYYY-MM-DD.
     *
     * NO se usa toISOString(): eso devuelve la fecha en UTC, y después de las
     * 19:00 en Ecuador ya es el día siguiente. Es el mismo error que se corrigió
     * en la app y que hacía que el calendario mostrara el día equivocado.
     */
    function fechaISO(d) {
        var m = String(d.getMonth() + 1).padStart(2, '0');
        var dia = String(d.getDate()).padStart(2, '0');
        return d.getFullYear() + '-' + m + '-' + dia;
    }

    function dinero(centavos) {
        return '$' + ((centavos || 0) / 100).toFixed(2);
    }

    function hora12(iso) {
        var d = new Date(iso);
        if (isNaN(d.getTime())) return '--:--';
        return d.toLocaleTimeString('es-EC', { hour: 'numeric', minute: '2-digit' });
    }

    function escapar(t) {
        return String(t == null ? '' : t)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    /**
     * De donde sale el negocio que se esta reservando.
     *
     * La pagina no tiene una version por negocio: lee el nombre de la URL. Se
     * admiten varias formas porque el enlace puede llegar de sitios distintos y
     * ninguno deberia romperse:
     *
     *   /r/mi-negocio        forma oficial, la que se comparte
     *   /certi/mi-negocio    montado como subcarpeta de otro sitio
     *   /?n=mi-negocio       respaldo, sirve en cualquier hospedaje sin reglas
     *
     * El parametro manda sobre la ruta: si alguien lo escribe, es porque quiere
     * ese negocio.
     */
    var PREFIJOS = ['r', 'certi'];

    function slugDeLaUrl() {
        var p = new URLSearchParams(location.search).get('n');
        if (p) return p.trim().toLowerCase();

        var partes = location.pathname.split('/').filter(Boolean);
        if (!partes.length) return null;

        for (var k = 0; k < PREFIJOS.length; k++) {
            var i = partes.indexOf(PREFIJOS[k]);
            if (i >= 0) {
                return partes[i + 1]
                    ? decodeURIComponent(partes[i + 1]).toLowerCase()
                    : null;
            }
        }

        // Sin prefijo reconocible: se toma el primer segmento, salvo que sea el
        // propio fichero que sirve el rewrite.
        var primero = decodeURIComponent(partes[0]).toLowerCase();
        if (primero === 'reservar.html' || primero === 'index.html') return null;
        return primero;
    }

    function pintar(html) { vista.innerHTML = html; }
    function cargando() { pintar('<div class="cargando"><div class="giro"></div></div>'); }

    function pasos(n) {
        var h = '<div class="pasos">';
        for (var i = 1; i <= 4; i++) {
            h += '<div class="paso-punto' + (i <= n ? ' activo' : '') + '"></div>';
        }
        return h + '</div>';
    }

    // ---- Carga inicial ------------------------------------------------------

    function arrancar() {
        cargando();
        sb.auth.getSession().then(function (r) {
            estado.sesion = r.data.session;

            var slug = slugDeLaUrl();
            if (!slug) return directorio();

            return sb.from('businesses')
                // `referencia` y la ciudad, que es a donde va el cliente.
                // Sin ellas, la pagina sabia como se llama el negocio pero
                // no como llegar, que es justo lo que el visitante viene a
                // averiguar.
                .select('id, name, slug, description, address, referencia, phone, whatsapp, timezone, active, rating_avg, rating_count, ciudades ( nombre, provincia )')
                .eq('slug', slug)
                .maybeSingle()
                .then(function (res) {
                    if (res.error || !res.data) return noEncontrado(slug);
                    if (!res.data.active) return inactivo(res.data);
                    estado.negocio = res.data;
                    portada();
                    return cargarServicios();
                });
        }).catch(function (e) {
            console.error(e);
            pintar('<div class="aviso aviso-error">No se pudo conectar. Revisa tu internet e inténtalo de nuevo.</div>');
        });
    }

    function portada() {
        var n = estado.negocio;
        var estrellas = '';
        if (n.rating_avg && n.rating_count > 0) {
            estrellas = '<div class="negocio-estrellas">★ ' + Number(n.rating_avg).toFixed(1) +
                ' <span style="opacity:.7;font-weight:400">(' + n.rating_count + ')</span></div>';
        }
        $('portada').innerHTML =
            '<div class="portada-marca"><img src="logo.png" alt=""><span>CERTI</span></div>' +
            '<div class="negocio-nombre">' + escapar(n.name) + '</div>' +
            (n.address ? '<div class="negocio-meta">' + escapar(n.address) +
                (n.ciudades && n.ciudades.nombre
                    ? ' · ' + escapar(n.ciudades.nombre) : '') + '</div>' : '') +
            // En Ecuador media ciudad se orienta por referencias, no por
            // numeracion. Para quien va por primera vez, esta linea vale
            // mas que la direccion formal.
            (n.referencia
                ? '<div class="negocio-meta negocio-referencia">' +
                  escapar(n.referencia) + '</div>'
                : '') +
            estrellas;
        document.title = n.name + ' · Reservar turno';
    }

    // ---- Paso 1: servicio ---------------------------------------------------

    function cargarServicios() {
        cargando();
        // SIN `description`: esa columna NO existe en `services`.
        //
        // Pedirla hacia que PostgREST devolviera 400 («column
        // services.description does not exist»), `r.data` quedaba en null y
        // la pagina mostraba «Este negocio todavia no publico sus
        // servicios» — en TODOS los negocios, tuvieran los que tuvieran.
        // Es decir: el enlace que el negocio le pasa a su cliente, que es
        // la pieza central del producto, no funcionaba para nadie.
        //
        // No se arregla creando la columna porque la app tampoco la
        // escribe: no hay ningun sitio donde el dueno pueda teclear una
        // descripcion. Crearla solo anadiria un campo vacio.
        //
        // Si algun dia la app deja describir servicios, hay que ANADIRLA
        // primero a la base y solo despues volver a pedirla aqui.
        return sb.from('services')
            .select('id, name, duration_minutes, price_cents')
            .eq('business_id', estado.negocio.id)
            .eq('active', true)
            .order('name')
            .then(function (r) {
                // Un error de consulta NO es lo mismo que un negocio sin
                // servicios, y confundirlos fue justo lo que escondio el
                // fallo de arriba durante semanas. Si falla, se dice.
                if (r.error) {
                    console.error('servicios:', r.error.message);
                    estado.servicios = null;
                    return pintar('<div class="aviso aviso-error">No pudimos cargar los servicios. ' +
                        'Vuelve a intentarlo en un momento.</div>' + botonWhatsApp());
                }
                estado.servicios = r.data || [];
                // Si el visitante viene de identificarse con Google, se le
                // devuelve directo a confirmar en lugar de hacerle repetir
                // los cuatro pasos que ya dio.
                if (estado.sesion && recuperarReserva()) return;
                pasoServicio();
            });
    }

    function pasoServicio() {
        estado.paso = 1;
        if (estado.servicios.length === 0) {
            return pintar('<div class="vacio">Este negocio todavía no publicó sus servicios.<br>Vuelve a intentarlo más tarde.</div>' + botonWhatsApp());
        }

        var h = pasos(1) + '<h1 class="titulo-paso">¿Qué necesitas?</h1>' +
            '<p class="sub-paso">Elige el servicio que quieres reservar.</p>';

        estado.servicios.forEach(function (s) {
            h += '<button class="opcion" data-servicio="' + s.id + '">' +
                '<div class="opcion-cuerpo">' +
                '<div class="opcion-titulo">' + escapar(s.name) + '</div>' +
                '<div class="opcion-nota">' + s.duration_minutes + ' min</div>' +
                '</div>' +
                '<div class="opcion-precio">' + dinero(s.price_cents) + '</div>' +
                '</button>';
        });

        pintar(h);
        vista.querySelectorAll('[data-servicio]').forEach(function (b) {
            b.onclick = function () {
                estado.servicio = estado.servicios.find(function (s) { return s.id === b.dataset.servicio; });
                pasoFecha();
            };
        });
    }

    // ---- Paso 2: día --------------------------------------------------------

    function pasoFecha() {
        estado.paso = 2;
        var hoy = new Date();
        var h = pasos(2) + '<h1 class="titulo-paso">¿Qué día?</h1>' +
            '<p class="sub-paso">' + escapar(estado.servicio.name) + ' · ' + dinero(estado.servicio.price_cents) + '</p>' +
            '<div class="dias">';

        // 21 días es el horizonte razonable: la mayoría de negocios no acepta
        // más antelación, y la propia RPC rechazará el que se pase.
        for (var i = 0; i < 21; i++) {
            var d = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + i);
            var iso = fechaISO(d);
            h += '<button class="dia' + (estado.fecha === iso ? ' elegida' : '') + '" data-fecha="' + iso + '">' +
                '<div class="dia-semana">' + d.toLocaleDateString('es-EC', { weekday: 'short' }).replace('.', '') + '</div>' +
                '<div class="dia-numero">' + d.getDate() + '</div>' +
                '<div class="dia-mes">' + d.toLocaleDateString('es-EC', { month: 'short' }).replace('.', '') + '</div>' +
                '</button>';
        }
        h += '</div><div id="huecos"></div>' +
            '<button class="boton-texto" id="atras">← Cambiar servicio</button>';

        pintar(h);
        $('atras').onclick = pasoServicio;
        vista.querySelectorAll('[data-fecha]').forEach(function (b) {
            b.onclick = function () {
                estado.fecha = b.dataset.fecha;
                vista.querySelectorAll('[data-fecha]').forEach(function (o) { o.classList.remove('elegida'); });
                b.classList.add('elegida');
                cargarHuecos();
            };
        });

        if (estado.fecha) cargarHuecos();
    }

    // ---- Paso 3: hora -------------------------------------------------------

    function cargarHuecos() {
        var caja = $('huecos');
        caja.innerHTML = '<div class="cargando"><div class="giro"></div></div>';

        // El orden y el nombre de los parámetros son los de la función en la
        // base; p_staff_id en null pide TODAS las personas, que es lo que se
        // quiere aquí porque el cliente elige viendo con quién va.
        sb.rpc('get_available_slots', {
            p_business_id: estado.negocio.id,
            p_date: estado.fecha,
            p_service_id: estado.servicio.id,
            p_staff_id: null,
        }).then(function (r) {
            if (r.error) throw r.error;

            // Se descartan las horas ya pasadas: la función devuelve el día
            // completo y a las 3 de la tarde no tiene sentido ofrecer las 11.
            var ahora = Date.now();
            var libres = (r.data || []).filter(function (s) {
                return new Date(s.slot_start).getTime() > ahora;
            });

            if (libres.length === 0) {
                caja.innerHTML = '<div class="vacio">No quedan horas libres ese día.<br>Prueba con otra fecha.</div>';
                return;
            }

            // Agrupadas por persona: así el cliente ve con quién va, que es lo
            // que de verdad le importa cuando hay varios atendiendo a la vez.
            var porStaff = {};
            libres.forEach(function (s) {
                var k = s.staff_id || 'sin';
                if (!porStaff[k]) porStaff[k] = { nombre: s.staff_name || 'Disponible', slots: [] };
                porStaff[k].slots.push(s);
            });

            var h = '';
            Object.keys(porStaff).forEach(function (k) {
                var g = porStaff[k];
                h += '<div class="staff-bloque"><div class="staff-nombre">● ' + escapar(g.nombre) + '</div><div class="horas">';
                g.slots.forEach(function (s) {
                    h += '<button class="hora" data-inicio="' + s.slot_start + '" data-staff="' + (s.staff_id || '') +
                        '" data-nombre="' + escapar(g.nombre) + '">' + hora12(s.slot_start) + '</button>';
                });
                h += '</div></div>';
            });
            caja.innerHTML = h;

            caja.querySelectorAll('[data-inicio]').forEach(function (b) {
                b.onclick = function () {
                    estado.slot = {
                        start_at: b.dataset.inicio,
                        staff_id: b.dataset.staff || null,
                        staff_name: b.dataset.nombre,
                    };
                    pasoConfirmar();
                };
            });
        }).catch(function (e) {
            console.error(e);
            caja.innerHTML = '<div class="aviso aviso-error">No se pudieron cargar los horarios. Inténtalo de nuevo.</div>';
        });
    }

    // ---- Paso 4: confirmar --------------------------------------------------

    function pasoConfirmar() {
        estado.paso = 4;
        var d = new Date(estado.slot.start_at);
        var cuando = d.toLocaleDateString('es-EC', { weekday: 'long', day: 'numeric', month: 'long' });

        var h = pasos(4) + '<h1 class="titulo-paso">Confirma tu turno</h1>' +
            '<p class="sub-paso">Revisa que todo esté bien antes de reservar.</p>' +
            '<div class="resumen">' +
            fila('Servicio', escapar(estado.servicio.name)) +
            fila('Cuándo', cuando + ', ' + hora12(estado.slot.start_at)) +
            fila('Te atiende', escapar(estado.slot.staff_name)) +
            fila('Duración', estado.servicio.duration_minutes + ' min') +
            '<div class="resumen-fila"><span class="resumen-clave">Total</span>' +
            '<span class="resumen-total">' + dinero(estado.servicio.price_cents) + '</span></div>' +
            '</div>';

        if (estado.sesion) {
            h += '<button class="boton boton-oro" id="reservar">Confirmar reserva</button>';
        } else {
            // Identificarse es obligatorio porque `book_appointment` deriva el
            // cliente de auth.uid(). No es un capricho de esta página: es lo que
            // impide que alguien reserve a nombre de otro.
            h += '<div class="aviso aviso-info">Necesitamos saber quién eres para guardar tu turno y poder avisarte si hay cambios.</div>' +
                '<button class="boton boton-google" id="entrar">' + iconoGoogle() + 'Continuar con Google</button>';
        }

        h += '<button class="boton-texto" id="atras">← Elegir otra hora</button>' +
            '<div id="error"></div>';

        pintar(h);
        $('atras').onclick = pasoFecha;
        if ($('reservar')) $('reservar').onclick = reservar;
        if ($('entrar')) $('entrar').onclick = entrarConGoogle;
    }

    function fila(clave, valor) {
        return '<div class="resumen-fila"><span class="resumen-clave">' + clave +
            '</span><span class="resumen-valor">' + valor + '</span></div>';
    }

    function entrarConGoogle() {
        // La selección se guarda antes de salir: el login se lleva al visitante
        // a Google y vuelve con la página recargada de cero. Sin esto, perdería
        // los cuatro pasos que acaba de dar y casi nadie los repite.
        try {
            sessionStorage.setItem('certi_reserva', JSON.stringify({
                slug: estado.negocio.slug,
                servicio: estado.servicio.id,
                fecha: estado.fecha,
                slot: estado.slot,
            }));
        } catch (e) { /* si no hay sessionStorage, se pierde y vuelve a elegir */ }

        sb.auth.signInWithOAuth({
            provider: 'google',
            options: { redirectTo: location.origin + location.pathname + location.search },
        });
    }

    function reservar() {
        var boton = $('reservar');
        boton.disabled = true;
        boton.textContent = 'Reservando…';
        $('error').innerHTML = '';

        sb.rpc('book_appointment', {
            p_business_id: estado.negocio.id,
            p_service_id: estado.servicio.id,
            p_staff_id: estado.slot.staff_id,
            p_start_at: estado.slot.start_at,
            p_notes: 'Reserva desde la web',
        }).then(function (r) {
            if (r.error) throw r.error;
            exito();
        }).catch(function (e) {
            console.error(e);
            var msg = e.message || 'No se pudo reservar.';

            // Si alguien se adelantó, el mensaje tiene que decir qué hacer, no
            // el error de Postgres. La hora ya no existe: hay que volver atrás.
            if (/exclusion|solap|ocupad|no_overlap/i.test(msg)) {
                msg = 'Alguien tomó esa hora hace un momento. Elige otra, por favor.';
            } else if (/no autenticado|no registrado/i.test(msg)) {
                msg = 'Tu sesión caducó. Vuelve a entrar con Google.';
            }

            $('error').innerHTML = '<div class="aviso aviso-error" style="margin-top:14px">' + escapar(msg) + '</div>';
            boton.disabled = false;
            boton.textContent = 'Confirmar reserva';
        });
    }

    function exito() {
        var d = new Date(estado.slot.start_at);
        var cuando = d.toLocaleDateString('es-EC', { weekday: 'long', day: 'numeric', month: 'long' });

        pintar('<div class="exito">' +
            '<div class="exito-marca">✓</div>' +
            '<h2>¡Turno reservado!</h2>' +
            '<p>' + escapar(estado.negocio.name) + '<br>' +
            cuando + ' a las ' + hora12(estado.slot.start_at) + '</p>' +
            '<a class="boton boton-noche" href="' + CFG.PLAY_STORE + '" target="_blank" rel="noopener" style="text-decoration:none">' +
            'Descarga CERTI y llévalo contigo</a>' +
            '<p style="margin-top:14px;font-size:13px">Desde la app ves tus turnos, recibes recordatorios y puedes cancelar si te surge algo.</p>' +
            '</div>');
    }

    // ---- Estados especiales -------------------------------------------------

    function noEncontrado(slug) {
        $('portada').innerHTML = '<div class="portada-marca"><img src="logo.png" alt=""><span>CERTI</span></div>' +
            '<div class="negocio-nombre">No encontramos ese negocio</div>';
        pintar('<div class="vacio">No hay ningún negocio con la dirección <b>' + escapar(slug) + '</b>.<br>' +
            'Puede que el enlace esté mal escrito.</div>' + botonDirectorio());
    }

    function inactivo(n) {
        $('portada').innerHTML = '<div class="portada-marca"><img src="logo.png" alt=""><span>CERTI</span></div>' +
            '<div class="negocio-nombre">' + escapar(n.name) + '</div>';
        pintar('<div class="vacio">Este negocio no está recibiendo reservas en este momento.</div>' + botonDirectorio());
    }

    function botonDirectorio() {
        return '<a class="boton boton-noche" href="./" style="text-decoration:none">Ver todos los negocios</a>';
    }

    function botonWhatsApp() {
        var n = estado.negocio;
        var tel = (n && (n.whatsapp || n.phone) || '').replace(/\D/g, '');
        if (!tel) return '';
        return '<a class="boton boton-whatsapp" style="text-decoration:none;margin-top:12px" target="_blank" rel="noopener" ' +
            'href="https://wa.me/' + tel + '">Escribir por WhatsApp</a>';
    }

    // ---- Directorio (cuando no hay slug en la URL) --------------------------

    function directorio() {
        $('portada').innerHTML =
            '<div class="portada-marca"><img src="logo.png" alt=""><span>CERTI</span></div>' +
            '<div class="negocio-nombre">Reserva tu turno</div>' +
            '<div class="negocio-meta">Busca el negocio y elige tu hora. Sin llamar, sin esperar.</div>';
        document.title = 'CERTI · Reserva tu turno';

        cargando();
        sb.from('businesses')
            .select('id, name, slug, address, referencia, rating_avg, rating_count, ciudades ( nombre )')
            .eq('active', true)
            .order('name')
            .limit(100)
            .then(function (r) {
                // Un error de consulta no es «no hay negocios». Confundirlos
                // es lo que mantuvo rota la pagina de reservas durante
                // semanas: pedia una columna inexistente, PostgREST devolvia
                // 400, y el visitante leia que el negocio no habia publicado
                // nada. El mismo error, el mismo disfraz, aqui tambien.
                if (r.error) {
                    console.error('directorio:', r.error.message);
                    return pintar('<div class="aviso aviso-error">No pudimos cargar la lista. ' +
                        'Vuelve a intentarlo en un momento.</div>');
                }
                var lista = r.data || [];
                if (lista.length === 0) {
                    return pintar('<div class="vacio">Todavía no hay negocios publicados.</div>');
                }

                pintar('<h1 class="titulo-paso">Negocios disponibles</h1>' +
                    '<p class="sub-paso">Elige dónde quieres reservar.</p>' +
                    '<input class="buscador" id="buscar" placeholder="Buscar por nombre, ciudad o zona…" autocomplete="off">' +
                    '<div id="lista"></div>');

                function render(filtro) {
                    var f = (filtro || '').toLowerCase().trim();
                    var vis = lista.filter(function (n) {
                        // Se busca tambien por ciudad y por referencia:
                        // quien escribe «Urdesa» o «Cuenca» espera que le
                        // salga algo, y no tiene por que saber que eso no
                        // es parte de la direccion.
                        return !f || n.name.toLowerCase().indexOf(f) >= 0 ||
                            (n.address || '').toLowerCase().indexOf(f) >= 0 ||
                            (n.referencia || '').toLowerCase().indexOf(f) >= 0 ||
                            ((n.ciudades && n.ciudades.nombre) || '').toLowerCase().indexOf(f) >= 0;
                    });
                    if (vis.length === 0) {
                        $('lista').innerHTML = '<div class="vacio">Ningún negocio coincide con esa búsqueda.</div>';
                        return;
                    }
                    $('lista').innerHTML = vis.map(function (n) {
                        var est = (n.rating_avg && n.rating_count > 0)
                            ? '★ ' + Number(n.rating_avg).toFixed(1) : '';
                        return '<a class="opcion" style="text-decoration:none" href="?n=' + encodeURIComponent(n.slug) + '">' +
                            '<div class="opcion-cuerpo">' +
                            '<div class="opcion-titulo">' + escapar(n.name) + '</div>' +
                            '<div class="opcion-nota">' +
                            escapar(n.address || 'Ecuador') +
                            (n.ciudades && n.ciudades.nombre
                                ? ' · ' + escapar(n.ciudades.nombre) : '') +
                            '</div>' +
                            '</div>' +
                            '<div class="opcion-precio" style="color:var(--dorado);font-size:13px">' + est + '</div>' +
                            '</a>';
                    }).join('');
                }

                render('');
                $('buscar').oninput = function () { render(this.value); };
            });
    }

    // ---- Vuelta del login de Google ----------------------------------------

    /**
     * Tras entrar con Google la página se recarga entera. Si había una reserva
     * a medias, se recupera y se lleva al visitante directo a confirmar en vez
     * de hacerle repetir los cuatro pasos.
     */
    function recuperarReserva() {
        var guardado;
        try { guardado = sessionStorage.getItem('certi_reserva'); } catch (e) { return false; }
        if (!guardado) return false;
        try { sessionStorage.removeItem('certi_reserva'); } catch (e) { }

        var r;
        try { r = JSON.parse(guardado); } catch (e) { return false; }
        if (!r || r.slug !== slugDeLaUrl()) return false;

        estado.fecha = r.fecha;
        estado.slot = r.slot;
        estado.servicio = estado.servicios.find(function (s) { return s.id === r.servicio; });
        if (!estado.servicio || !estado.slot) return false;

        pasoConfirmar();
        return true;
    }

    sb.auth.onAuthStateChange(function (evento, sesion) {
        estado.sesion = sesion;
    });

    arrancar();

    // ---- Iconos -------------------------------------------------------------

    function iconoGoogle() {
        return '<svg width="18" height="18" viewBox="0 0 48 48">' +
            '<path fill="#4285F4" d="M45.1 24.5c0-1.6-.1-2.8-.4-4H24v7.3h12.1c-.2 2-1.6 5-4.5 7l-.1.3 6.5 5 .4.1c4.1-3.8 6.7-9.4 6.7-15.7"/>' +
            '<path fill="#34A853" d="M24 46c5.9 0 10.9-2 14.5-5.3l-6.9-5.4c-1.9 1.3-4.4 2.2-7.6 2.2-5.8 0-10.7-3.8-12.5-9.1l-.3.1-6.7 5.2-.1.3C7.9 41 15.4 46 24 46"/>' +
            '<path fill="#FBBC05" d="M11.5 28.4c-.5-1.4-.8-2.9-.8-4.4s.3-3 .7-4.4v-.3l-6.8-5.3-.2.1C2.9 17 2 20.4 2 24s.9 7 2.4 10z"/>' +
            '<path fill="#EB4335" d="M24 10.5c4.1 0 6.9 1.8 8.5 3.3l6.2-6C34.9 4.3 29.9 2 24 2 15.4 2 7.9 7 4.4 14l7.1 5.6c1.8-5.3 6.7-9.1 12.5-9.1"/>' +
            '</svg>';
    }
})();
