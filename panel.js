/* =============================================================================
   CERTI — Panel de consulta
   =============================================================================
   Espejo de solo lectura de la pantalla de Turnos de la app, para quien se
   maneja mejor con una laptop.

   LA REGLA DE ESTE FICHERO, Y NO TIENE EXCEPCIONES:

       Aquí NO se escribe nada. Ni un insert, ni un update, ni un delete, ni
       una llamada a un RPC que modifique algo.

   La app está en producción y esta pantalla es un añadido secundario. Un
   añadido secundario no puede ser el motivo de que a alguien se le corrompa
   la agenda. Si mañana hace falta crear o cobrar desde aquí, eso es una
   decisión aparte que hay que tomar a propósito — no algo que se cuele en un
   retoque.

   La consulta de abajo es la misma que hace `TurnosScreen.tsx` en la app. Se
   copió a propósito: si las dos pantallas enseñan cosas distintas del mismo
   día, la culpa la acaba pagando quien está cobrando en el mostrador.

   Quien protege los datos no es este fichero, es la RLS: el administrador ve
   su negocio porque la base se lo permite, no porque aquí se filtre.
   ========================================================================== */

(function () {
    'use strict';

    var cfg = window.CERTI_CONFIG || {};
    var sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);

    var $ = function (id) { return document.getElementById(id); };

    var estado = {
        negocios: [],
        negocio: null,
        dia: new Date(),
        filtro: 'all',
        turnos: [],
    };

    var ESTADOS = [
        { valor: 'all',       etiqueta: 'Todos',      color: '#6B6250' },
        { valor: 'pending',   etiqueta: 'Pendiente',  color: '#C9A84C' },
        { valor: 'confirmed', etiqueta: 'Confirmado', color: '#27AE60' },
        { valor: 'completed', etiqueta: 'Atendido',   color: '#4A5568' },
        { valor: 'cancelled', etiqueta: 'Cancelado',  color: '#B4241F' },
    ];

    // ---- Utilidades ---------------------------------------------------------

    function escapar(t) {
        return String(t == null ? '' : t)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function dinero(centavos) {
        return '$' + ((centavos || 0) / 100).toFixed(2);
    }

    function hora12(iso) {
        var d = new Date(iso);
        if (isNaN(d.getTime())) return '--:--';
        return d.toLocaleTimeString('es-EC', { hour: 'numeric', minute: '2-digit' });
    }

    /**
     * Fecha en formato YYYY-MM-DD usando la hora LOCAL.
     *
     * `toISOString()` convierte a UTC antes de recortar, así que en Ecuador
     * (UTC-5) a partir de las 19:00 devolvía ya el día siguiente: el panel
     * saltaba de día a media tarde.
     */
    function fechaISO(d) {
        var mes = String(d.getMonth() + 1).padStart(2, '0');
        var dia = String(d.getDate()).padStart(2, '0');
        return d.getFullYear() + '-' + mes + '-' + dia;
    }

    function mismoDia(a, b) {
        return fechaISO(a) === fechaISO(b);
    }

    function textoDia(d) {
        var txt = d.toLocaleDateString('es-EC', {
            weekday: 'long', day: 'numeric', month: 'long',
        });
        return txt.charAt(0).toUpperCase() + txt.slice(1);
    }

    function avisoLogin(mensaje) {
        var a = $('login-aviso');
        a.textContent = mensaje;
        a.className = 'registro-aviso error';
        a.hidden = false;
    }

    // ---- Entrar -------------------------------------------------------------

    $('form-login').addEventListener('submit', function (e) {
        e.preventDefault();
        $('login-aviso').hidden = true;

        var correo = $('correo').value.trim().toLowerCase();
        var clave = $('clave').value;

        if (!correo || !clave) {
            return avisoLogin('Escribe tu correo y tu contraseña.');
        }

        var btn = $('btn-entrar');
        btn.disabled = true;
        btn.textContent = 'Entrando…';

        sb.auth.signInWithPassword({ email: correo, password: clave })
            .then(function (r) {
                if (r.error) throw r.error;
                return arrancarPanel();
            })
            .catch(function (err) {
                btn.disabled = false;
                btn.textContent = 'Entrar';

                // El mensaje crudo de Supabase viene en inglés y no ayuda.
                var m = (err && err.message) || '';
                if (/invalid login credentials/i.test(m)) {
                    avisoLogin('Correo o contraseña incorrectos.');
                } else if (/email not confirmed/i.test(m)) {
                    avisoLogin('Esa cuenta todavía no está confirmada.');
                } else {
                    avisoLogin('No se pudo entrar. Revisa tu conexión e inténtalo otra vez.');
                }
            });
    });

    $('btn-salir').addEventListener('click', function () {
        sb.auth.signOut().finally(function () { location.reload(); });
    });

    // ---- Arranque -----------------------------------------------------------

    /**
     * Busca de qué negocios es administrador quien entró.
     *
     * El filtro `in('role', ['admin','owner'])` es el MISMO que usa
     * `AuthContext.tsx` en la app. Si aquí se ampliara, esta pantalla
     * enseñaría negocios que la app no considera tuyos.
     */
    function arrancarPanel() {
        return sb.auth.getUser().then(function (r) {
            var usuario = r.data && r.data.user;
            if (!usuario) throw new Error('sin sesión');

            return sb.from('business_users')
                .select('role, business_id, businesses(id, name, timezone)')
                .eq('user_id', usuario.id)
                .in('role', ['admin', 'owner'])
                .then(function (res) {
                    if (res.error) throw res.error;

                    var filas = res.data || [];
                    estado.negocios = filas
                        .map(function (f) { return f.businesses; })
                        .filter(Boolean);

                    if (estado.negocios.length === 0) {
                        // Pasa con una cuenta de cliente. No es un fallo suyo:
                        // es que esta pantalla no es para ellos.
                        sb.auth.signOut();
                        throw { propio: 'Esa cuenta no administra ningún negocio. Este panel es para negocios.' };
                    }

                    estado.negocio = estado.negocios[0];
                    mostrarPanel(usuario);
                    cargarDia();
                });
        }).catch(function (err) {
            var btn = $('btn-entrar');
            btn.disabled = false;
            btn.textContent = 'Entrar';
            avisoLogin((err && err.propio) || 'No se pudo cargar el panel.');
        });
    }

    function mostrarPanel(usuario) {
        $('pantalla-login').hidden = true;
        $('pantalla-panel').hidden = false;
        $('quien').textContent = usuario.email || '';

        // El selector solo aparece si hay más de una sucursal. Con una sola es
        // un desplegable que nunca cambia de valor.
        if (estado.negocios.length > 1) {
            var sel = $('selector-negocio');
            sel.innerHTML = estado.negocios.map(function (n) {
                return '<option value="' + escapar(n.id) + '">' + escapar(n.name) + '</option>';
            }).join('');
            sel.hidden = false;
            sel.onchange = function () {
                estado.negocio = estado.negocios.find(function (n) { return n.id === sel.value; });
                cargarDia();
            };
        }

        pintarFiltros();
    }

    // ---- Día ----------------------------------------------------------------

    $('dia-antes').onclick = function () { moverDia(-1); };
    $('dia-despues').onclick = function () { moverDia(1); };
    $('dia-hoy').onclick = function () { estado.dia = new Date(); cargarDia(); };

    function moverDia(n) {
        var d = new Date(estado.dia);
        d.setDate(d.getDate() + n);
        estado.dia = d;
        cargarDia();
    }

    function pintarFiltros() {
        $('filtros').innerHTML = ESTADOS.map(function (e) {
            var activo = e.valor === estado.filtro ? ' activo' : '';
            return '<button class="filtro' + activo + '" data-estado="' + e.valor + '">' +
                escapar(e.etiqueta) + '</button>';
        }).join('');

        $('filtros').querySelectorAll('[data-estado]').forEach(function (b) {
            b.onclick = function () {
                estado.filtro = b.dataset.estado;
                pintarFiltros();
                pintarTurnos();
            };
        });
    }

    // ---- Carga --------------------------------------------------------------

    function cargarDia() {
        $('dia-texto').textContent = textoDia(estado.dia) +
            (mismoDia(estado.dia, new Date()) ? ' · hoy' : '');
        $('lista-turnos').innerHTML = '<div class="cargando-panel">Cargando…</div>';
        $('resumen').innerHTML = '';

        var dia = fechaISO(estado.dia);

        // Misma consulta que TurnosScreen.tsx. El rango se construye con el
        // desfase real del navegador para no cortar el día en el sitio
        // equivocado: a las 19:00 en Ecuador, un rango en UTC se habría comido
        // los turnos de la noche.
        var desde = new Date(estado.dia); desde.setHours(0, 0, 0, 0);
        var hasta = new Date(estado.dia); hasta.setHours(23, 59, 59, 999);

        sb.from('appointments')
            .select('id, start_at, end_at, status, price_cents, notes, ' +
                    'client_user_id, client_name, client_phone, origen, ' +
                    'services(id, name, duration_minutes), ' +
                    'staff(id, name, specialty)')
            .eq('business_id', estado.negocio.id)
            .gte('start_at', desde.toISOString())
            .lte('start_at', hasta.toISOString())
            .order('start_at', { ascending: true })
            .then(function (res) {
                if (res.error) throw res.error;
                estado.turnos = res.data || [];
                return nombresDeClientes(estado.turnos);
            })
            .then(function () {
                pintarResumen();
                pintarTurnos();
            })
            .catch(function (err) {
                console.error('[Panel]', err);
                $('lista-turnos').innerHTML =
                    '<div class="vacio-panel">No se pudieron cargar los turnos. ' +
                    'Revisa tu conexión y vuelve a intentarlo.</div>';
            });
    }

    /**
     * Rellena el nombre de los clientes que tienen cuenta.
     *
     * Va en una consulta aparte y no en el `select` de arriba porque
     * `appointments` no tiene clave foránea declarada hacia `users`: PostgREST
     * no sabe unirlas solo. Es lo mismo que hace la app.
     */
    function nombresDeClientes(turnos) {
        var ids = turnos.map(function (t) { return t.client_user_id; }).filter(Boolean);
        var unicos = ids.filter(function (v, i) { return ids.indexOf(v) === i; });
        if (unicos.length === 0) return Promise.resolve();

        return sb.from('users').select('id, full_name, email').in('id', unicos)
            .then(function (res) {
                if (res.error) return;   // sin nombres se sigue: no es crítico
                var mapa = {};
                (res.data || []).forEach(function (u) { mapa[u.id] = u; });
                turnos.forEach(function (t) {
                    t._cliente = mapa[t.client_user_id] || null;
                });
            });
    }

    // ---- Pintado ------------------------------------------------------------

    function visibles() {
        if (estado.filtro === 'all') return estado.turnos;
        return estado.turnos.filter(function (t) { return t.status === estado.filtro; });
    }

    function pintarResumen() {
        var t = estado.turnos;
        var vivos = t.filter(function (x) { return x.status !== 'cancelled'; });
        var suma = vivos.reduce(function (a, x) { return a + (x.price_cents || 0); }, 0);

        $('resumen').innerHTML =
            cifra('Turnos', t.length) +
            cifra('Activos', vivos.length) +
            cifra('Cancelados', t.length - vivos.length) +
            cifra('Suma', dinero(suma));
    }

    function cifra(etiqueta, valor) {
        return '<div class="cifra"><div class="cifra-valor">' + escapar(valor) +
            '</div><div class="cifra-etiqueta">' + escapar(etiqueta) + '</div></div>';
    }

    function pintarTurnos() {
        var lista = visibles();

        if (lista.length === 0) {
            $('lista-turnos').innerHTML = '<div class="vacio-panel">' +
                (estado.turnos.length === 0
                    ? 'No hay turnos este día.'
                    : 'Ningún turno con ese estado.') +
                '</div>';
            return;
        }

        $('lista-turnos').innerHTML = lista.map(tarjeta).join('');
    }

    function tarjeta(t) {
        var est = ESTADOS.find(function (e) { return e.valor === t.status; })
            || { etiqueta: t.status, color: '#6B6250' };

        // El cliente puede venir de tres sitios: su cuenta, el nombre que
        // apuntó el negocio para un cliente sin cita, o nada.
        var cliente = (t._cliente && (t._cliente.full_name || t._cliente.email))
            || t.client_name
            || 'Sin nombre';

        var servicio = (t.services && t.services.name) || 'Servicio';
        var quien = (t.staff && t.staff.name) || null;
        var duracion = (t.services && t.services.duration_minutes) || null;

        return '' +
        '<article class="turno' + (t.status === 'cancelled' ? ' turno-cancelado' : '') + '">' +
            '<div class="turno-hora">' +
                '<b>' + escapar(hora12(t.start_at)) + '</b>' +
                (duracion ? '<span>' + escapar(duracion) + ' min</span>' : '') +
            '</div>' +
            '<div class="turno-cuerpo">' +
                '<div class="turno-cliente">' + escapar(cliente) + '</div>' +
                '<div class="turno-servicio">' + escapar(servicio) +
                    (quien ? ' · con ' + escapar(quien) : '') +
                '</div>' +
                (t.client_phone
                    ? '<div class="turno-extra">Tel. ' + escapar(t.client_phone) + '</div>' : '') +
                (t.notes
                    ? '<div class="turno-extra">“' + escapar(t.notes) + '”</div>' : '') +
                (t.origen === 'manual'
                    ? '<div class="turno-extra turno-manual">Sin cita previa</div>' : '') +
            '</div>' +
            '<div class="turno-dcha">' +
                '<div class="turno-precio">' + escapar(dinero(t.price_cents)) + '</div>' +
                '<span class="turno-estado" style="background:' + est.color + '">' +
                    escapar(est.etiqueta) +
                '</span>' +
            '</div>' +
        '</article>';
    }

    // ---- Si ya había sesión, no se pide otra vez ---------------------------
    sb.auth.getSession().then(function (r) {
        if (r.data && r.data.session) arrancarPanel();
    });
})();
