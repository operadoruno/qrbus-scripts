// ==UserScript==
// @name         QRBus · Cámaras en vivo
// @namespace    qrbus-camaras-en-vivo
// @version      0.9.4
// @updateURL    https://raw.githubusercontent.com/operadoruno/qrbus-scripts/main/qrbus-camaras-en-vivo.user.js
// @downloadURL  https://raw.githubusercontent.com/operadoruno/qrbus-scripts/main/qrbus-camaras-en-vivo.user.js
// @description  Botón de cámara en cada servicio de QRBus para ver el vídeo en vivo de la unidad sin salir de la pantalla.
// @match        https://*.qrbus.com.ar/*
// @match        https://www.smartcamera.michelin.com/*
// @match        https://app.surfsight.net/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_addValueChangeListener
// @grant        unsafeWindow
// @run-at       document-start
// ==/UserScript==

(function () {
    'use strict';

    const MICHELIN = 'https://www.smartcamera.michelin.com';
    const SURFSIGHT = 'https://app.surfsight.net';
    const ORIGEN_QRBUS = /^https:\/\/(?:[a-z0-9-]+\.)*qrbus\.com\.ar$/;

    const RUTA_MONITOREO = '/ftv/ft/realtime-monitoring';
    const VERSION = '0.9.4';

    // Dato que comparten las pestañas a través del gestor de userscripts.
    const K_SESION = 'michelinSesion';       // { fecha, token, idioma }

    const K_SURFSIGHT = 'surfsightSesion';   // { fecha, token, org }

    // Reproductor que Surfsight publica para usar en otros sitios, y la API que consulta:
    // https://developer.surfsight.net/developer-portal/components/component-live-video/
    const REPRODUCTOR_SURFSIGHT = 'https://ui-components.surfsight.net/0.0.210/build/cloud-ui-components.esm.js';
    const API_SURFSIGHT = 'https://api-prod.surfsight.net/v2';

    const enIframe = window.top !== window;
    const numeroInterno = texto => String(texto ?? '').trim().match(/^\d{3,10}(?!\d)/)?.[0] ?? null;

    if (location.origin === MICHELIN) iniciarMichelin();
    else if (location.origin === SURFSIGHT) { if (!enIframe) iniciarSurfsight(); }
    else if (ORIGEN_QRBUS.test(location.origin) && !enIframe) alTenerBody(iniciarQRBus);

    function alTenerBody(fn) {
        if (document.body) fn();
        else document.addEventListener('DOMContentLoaded', fn, { once: true });
    }

    function agregarEstiloAislado() {
        if (document.getElementById('qcv-aislado')) return;
        const estilo = document.createElement('style');
        estilo.id = 'qcv-aislado';
        estilo.textContent = `
            html:has([data-qcv-video]), html:has([data-qcv-video]) body { overflow: hidden !important; }
            [data-qcv-oculto], [data-qcv-oculto] * { visibility: hidden !important; }
            [data-qcv-contiene] {
                transform: none !important; filter: none !important; perspective: none !important;
                contain: none !important; will-change: auto !important;
            }
            [data-qcv-video] {
                position: fixed !important; inset: 0 !important; z-index: 500 !important;
                width: 100vw !important; height: 100vh !important; max-width: none !important; max-height: none !important;
                margin: 0 !important; border: 0 !important; transform: none !important; visibility: visible !important;
                background: #000;
            }`;
        document.head.append(estilo);
    }

    // Deja a la vista solo ese elemento y los mensajes. Se repite porque las páginas siguen agregando elementos.
    function aislar(el, esMensaje) {
        agregarEstiloAislado();
        if (!el) {
            for (const marca of ['qcv-oculto', 'qcv-contiene', 'qcv-video']) {
                document.querySelectorAll(`[data-${marca}]`).forEach(x => x.removeAttribute('data-' + marca));
            }
            return;
        }
        el.setAttribute('data-qcv-video', '');
        for (let actual = el; actual !== document.body; actual = actual.parentElement) {
            const padreDom = actual.parentElement;
            if (padreDom !== document.body) padreDom.setAttribute('data-qcv-contiene', '');
            for (const otro of padreDom.children) {
                if (otro === actual) otro.removeAttribute('data-qcv-oculto');
                else if (padreDom !== document.body || !esMensaje(otro)) otro.setAttribute('data-qcv-oculto', '');
            }
        }
    }

    // ============================================================
    // MICHELIN
    // ============================================================

    function iniciarMichelin() {
        // Chrome separa el almacenamiento de un iframe del de la pestaña normal, así
        // que el panel no ve la sesión abierta en Michelin. Se la pasamos nosotros,
        // solo cuando el panel está dentro de QRBus.
        if (!enIframe) {
            compartirSesion();
            setInterval(compartirSesion, 3000);
            return;
        }
        const padre = location.ancestorOrigins?.[0];
        // El reproductor es otro iframe de Michelin adentro del panel.
        if (padre === MICHELIN) return iniciarReproductorMichelin();
        if (!padre || !ORIGEN_QRBUS.test(padre) || window.parent !== window.top) return;
        usarSesionCompartida();
        const mapa = seguirMapa();
        alTenerBody(() => abrirVideoEnMonitoreo(padre, mapa));
    }

    // Chrome admite 16 dibujos WebGL entre todos los paneles; al pasarse, borra los más
    // viejos y ese panel queda en blanco. Cada vídeo usa varios y el mapa de Monitoreo
    // también, aunque quede tapado. Se anotan los del mapa para soltarlos mientras se ve
    // solo el vídeo. De los del reproductor se ocupa iniciarReproductorMichelin.
    function seguirMapa() {
        const contextos = new Set(), soltados = new Map();
        const prototipo = unsafeWindow.HTMLCanvasElement.prototype, original = prototipo.getContext;
        prototipo.getContext = function (tipo, ...resto) {
            const contexto = original.call(this, tipo, ...resto);
            if (contexto && /webgl/i.test(tipo)) contextos.add(contexto);
            return contexto;
        };
        return {
            soltar(excepto) {
                for (const contexto of contextos) {
                    if (contexto.isContextLost() || excepto?.contains(contexto.canvas)) continue;
                    const extension = contexto.getExtension('WEBGL_lose_context');
                    if (!extension) continue;
                    soltados.set(contexto, extension);
                    extension.loseContext();
                }
            },
            recuperar() {
                for (const [contexto, extension] of soltados) if (contexto.isContextLost()) extension.restoreContext();
                soltados.clear();
            }
        };
    }

    // El reproductor corre en su propio iframe de Michelin. Acá solo se mira si Chrome le
    // apagó una cámara, para avisarlo. No se suelta ningún cuadro: uno que parece vacío
    // puede ser una cámara que todavía está conectando.
    function iniciarReproductorMichelin() {
        const origenes = location.ancestorOrigins;
        if (origenes?.[0] !== MICHELIN || !ORIGEN_QRBUS.test(origenes[1] ?? '')) return;
        const cuadros = new Set(), conImagen = new WeakSet();

        const lienzo = unsafeWindow.HTMLCanvasElement.prototype, original = lienzo.getContext;
        lienzo.getContext = function (tipo, ...resto) {
            const contexto = original.call(this, tipo, ...resto);
            if (contexto && /webgl/i.test(tipo)) cuadros.add(contexto);
            return contexto;
        };
        const esImagen = x => !!x && typeof x === 'object' &&
              (x.byteLength ?? (x.videoWidth || x.displayWidth || x.width || 0) * 64) > 4096;
        for (const clase of ['WebGLRenderingContext', 'WebGL2RenderingContext']) {
            const prototipo = unsafeWindow[clase]?.prototype;
            for (const metodo of prototipo ? ['texImage2D', 'texSubImage2D'] : []) {
                const cargar = prototipo[metodo];
                prototipo[metodo] = function (...datos) {
                    if (!conImagen.has(this) && datos.some(esImagen)) conImagen.add(this);
                    return cargar.apply(this, datos);
                };
            }
        }

        let anterior = '';
        setInterval(() => {
            let activos = 0, perdidos = 0;
            for (const contexto of cuadros) {
                if (!contexto.isContextLost()) activos++;
                else if (contexto.canvas.isConnected && conImagen.has(contexto)) perdidos++;
                else cuadros.delete(contexto);
            }
            const clave = activos + '|' + perdidos;
            if (clave === anterior) return;
            anterior = clave;
            window.parent.postMessage({ tipo: 'qrbus-camaras-cuadros', activos, perdidos }, MICHELIN);
        }, 500);
    }

    function compartirSesion() {
        const token = localStorage.getItem('AUTH_TOKEN');
        const guardada = GM_getValue(K_SESION, null);
        if (!token) {
            if (guardada) GM_deleteValue(K_SESION);
            return;
        }
        const idioma = localStorage.getItem('LANG');
        if (guardada?.token !== token) {
            GM_setValue(K_SESION, { fecha: Date.now(), token, idioma });
        } else if (guardada.idioma !== idioma) {
            GM_setValue(K_SESION, { ...guardada, idioma });
        }
    }

    function usarSesionCompartida() {
        const sesion = GM_getValue(K_SESION, null);
        if (!sesion?.token) return;
        // Sin esto, el panel aparece en inglés aunque la pestaña esté en español.
        if (sesion.idioma) localStorage.setItem('LANG', sesion.idioma);
        // Cada sesión se copia una sola vez. Así no pisa un ingreso hecho después
        // dentro del panel ni insiste con un token que Michelin ya rechazó.
        const CLAVE = 'qrbusCamaras.sesionCopiada';
        if (localStorage.getItem(CLAVE) === String(sesion.fecha)) return;
        localStorage.setItem(CLAVE, String(sesion.fecha));
        localStorage.setItem('AUTH_TOKEN', sesion.token);
    }

    // Hace el mismo recorrido que una persona en Monitoreo: buscar la unidad, abrir
    // el menú de los tres puntos y elegir "Vídeo en tiempo real". Conserva los
    // permisos y las validaciones de Michelin.
    function abrirVideoEnMonitoreo(padre, mapa) {
        const FILAS = '[role="tree"] [role="treeitem"], [id$="Vehicle"] .ant-tree-treenode';
        const NOMBRE_FT = '.ft-vehicle-tree-number-with-signal-vehicle';
        const ACCIONES = '.normal-vehicle-operate-comp, .poppy-tree-sticky-right, ' +
              '.material-async-starry-tree-node-default-content > .right';
        const BOTON = 'a, button, [role="button"], [aria-haspopup], [aria-describedby], [aria-controls]';
        const VENTANA_VIDEO = '.draggable-container-parent, .modal-container-parent';


        let interno = null, paso = 'pagina', desde = Date.now(), buscado = 0, icono = null, huboVideo = false;
        let anterior = '';

        function informar(estado, detalle = '', perdidos = 0) {
            const clave = estado + '|' + detalle + '|' + perdidos;
            if (clave === anterior) return;
            anterior = clave;
            window.parent.postMessage({ tipo: 'qrbus-camaras', estado, detalle, perdidos }, padre);
        }
        function pasar(nuevo) { paso = nuevo; desde = Date.now(); }
        const demora = () => Date.now() - desde;

        const cuadros = new WeakMap();   // iframe del reproductor -> uso de WebGL
        window.addEventListener('message', e => {
            if (e.data?.tipo !== 'qrbus-camaras-cuadros' || !e.source || e.source === window.parent) return;
            cuadros.set(e.source, { activos: Number(e.data.activos), perdidos: Number(e.data.perdidos) });
        });

        window.addEventListener('message', e => {
            if (e.source !== window.parent || e.origin !== padre || e.data?.tipo !== 'qrbus-camaras-ver') return;
            if (!interno && (interno = numeroInterno(e.data.interno))) {
                desde = Date.now(); // La página pudo estar preparada desde antes.
                clearTimeout(reloj);
                revisar();
            }
            soloVideo = e.data.soloVideo !== false;
        });

        function visible(el) {
            return !!el?.getClientRects().length && getComputedStyle(el).visibility === 'visible';
        }

        // Michelin dibuja el reproductor en un iframe suelto del body y lo ubica encima
        // de su ventana de vídeo. El id evita confundirlo con otros iframes superpuestos,
        // como el invisible que agrega el mapa de fondo.
        let reproductor = null, soloVideo = true;
        function buscarReproductor() {
            const caja = [...document.querySelectorAll(VENTANA_VIDEO)].find(el => el.getClientRects().length);
            if (!caja) return null;
            if (reproductor?.isConnected && reproductor.getClientRects().length) return reproductor;
            const c = caja.getBoundingClientRect();
            const encima = [...document.querySelectorAll('body > iframe[id^="iframe-render-container_"]')].find(el => {
                if (!visible(el)) return false;
                const r = el.getBoundingClientRect();
                const ancho = Math.min(r.right, c.right) - Math.max(r.left, c.left);
                const alto = Math.min(r.bottom, c.bottom) - Math.max(r.top, c.top);
                return ancho > c.width / 2 && alto > c.height / 2;
            });
            // Otra variante de Michelin lo dibuja directamente adentro de la ventana.
            return encima || (caja.querySelector('#starry-player, video, canvas') ? caja : null);
        }


        // Los mensajes y confirmaciones de Michelin tienen que seguir viéndose.
        function esMensaje(el) {
            const clases = '[class*="poppy-message"], [class*="poppy-notification"], [class*="poppy-modal"]';
            return (el.matches(clases) || !!el.querySelector(clases)) && !el.querySelector(FILAS);
        }

        function buscarFila() {
            return [...document.querySelectorAll(FILAS)].find(fila => {
                if (!visible(fila) || fila.querySelector('[role="group"]')) return false;
                const nombre = fila.querySelector(NOMBRE_FT) || fila.querySelector('.vehicle-tree-number') ||
                      fila.querySelector('.vehicle-node-wrapper') || fila.querySelector('.poppy-tree-title, .ant-tree-title') || fila;
                return numeroInterno(nombre.textContent.trim().replace(/^4G\s*/i, '')) === interno;
            });
        }

        function escribir(campo, texto) {
            campo.focus();
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(campo, texto);
            campo.dispatchEvent(new Event('input', { bubbles: true }));
        }

        function pasarMouse(elemento, entrar) {
            const tipo = entrar ? 'over' : 'out', r = elemento.getBoundingClientRect();
            const opciones = { bubbles: true, cancelable: true, composed: true, relatedTarget: null,
                              clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
            elemento.dispatchEvent(new PointerEvent('pointer' + tipo, { ...opciones, pointerType: 'mouse' }));
            elemento.dispatchEvent(new MouseEvent('mouse' + tipo, opciones));
            elemento.dispatchEvent(new MouseEvent(entrar ? 'mouseenter' : 'mouseleave', { ...opciones, bubbles: false }));
        }

        function botonDeMenu(fila) {
            const puntosFT = fila.querySelector('a[data-v-f03876fb]');
            if (puntosFT) return puntosFT;
            const zona = fila.querySelector('.normal-vehicle-operate-comp') || fila.querySelector(ACCIONES) || fila;
            const encontrado = zona.querySelector('a[data-v-4ba04f6a], svg.icon_more_svg__icon, ' +
                                                  'svg path[d^="M512 938.624c-53.184"], [data-icon="more"], [aria-haspopup="menu"], a > span[style*="contents"]');
            if (encontrado) return encontrado.closest(BOTON) || encontrado.closest('svg') || encontrado;
            // El tercer control, después de Favoritos y Detalles, abre el menú. Solo recibe hover.
            const controles = [...zona.querySelectorAll(BOTON)].filter(el => !el.parentElement.closest(BOTON));
            if (controles.length === 3) return controles[2];
            const iconos = [...zona.querySelectorAll('svg, img')].filter(el => !el.closest('.vehicle-node-wrapper, .children'));
            return iconos.length === 3 ? iconos[2].closest(BOTON) || iconos[2] : null;
        }

        function menuAbierto(...origenes) {
            for (const origen of origenes) for (const atributo of ['aria-describedby', 'aria-controls']) {
                for (const id of (origen.getAttribute(atributo) || '').split(/\s+/)) {
                    const destino = id && document.getElementById(id);
                    const caja = destino && (destino.closest('.operation-popover') || destino.closest('[role="tooltip"], [role="menu"]'));
                    if (!caja || caja.matches('.poppy-popover-hidden, [aria-hidden="true"]') || !visible(caja)) continue;
                    return caja.querySelector('.vehicle-operation-group') || caja;
                }
            }
            return null;
        }

        function opcionDeVideo(grupo) {
            const acciones = grupo.querySelectorAll('.operation-item, [role="menuitem"]');
            return [...(acciones.length ? acciones : grupo.querySelectorAll('div, span, a, li, button'))].find(el =>
                                                                                                               /^(?:v[ií]deo en tiempo real|real-?\s?time video)$/i.test(el.textContent.trim().replace(/\s+/g, ' ')) &&
                                                                                                               !el.closest('[aria-disabled="true"], [disabled], .disabled, [hidden]') && visible(el));
        }

        function fallar(motivo) {
            if (icono?.isConnected) pasarMouse(icono, false);
            pasar('fin');
            mapa.recuperar();
            informar('fallo', motivo);
        }

        const PASOS = {
            pagina() {
                if (document.querySelector(FILAS)) return pasar('buscar');
                if (demora() > 45000) fallar('no cargó la lista de unidades');
            },
            buscar() {
                if (buscarFila()) return pasar('menu');
                const campo = [...document.querySelectorAll('.multi-search input')].find(visible);
                if (!campo) {
                    if (demora() > 10000) fallar('no apareció el buscador');
                    return;
                }
                buscado++;
                escribir(campo, interno);
                pasar('resultado');
            },
            resultado() {
                const item = [...document.querySelectorAll('.multi-search-dropdown .module-list-item')]
                .find(el => visible(el) && numeroInterno(el.textContent) === interno);
                if (item) {
                    // Michelin elige el resultado al presionar, no al soltar.
                    item.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
                    return pasar('fila');
                }
                if (demora() > 7000) buscado < 2 ? pasar('buscar') : fallar('la búsqueda no encontró el interno');
            },
            fila() {
                if (buscarFila()) return pasar('menu');
                if (demora() > 12000) fallar('la unidad no apareció en la lista');
            },
            menu() {
                const fila = buscarFila();
                if (!fila) {
                    if (demora() > 5000) fallar('la unidad dejó de verse en la lista');
                    return;
                }
                const nodo = fila.querySelector('[data-treekey], .material-async-starry-tree-node') || fila;
                const boton = botonDeMenu(fila);
                if (!boton) {
                    pasarMouse(fila, true);
                    nodo.dispatchEvent(new MouseEvent('mouseenter'));
                    if (demora() > 6000) fallar('no aparecieron los tres puntos');
                    return;
                }
                const nuevo = boton.querySelector('svg') || boton;
                if (icono !== nuevo) {
                    icono = nuevo;
                    pasarMouse(icono, true);
                    return;
                }
                const grupo = menuAbierto(boton, icono);
                if (!grupo?.textContent.trim() || grupo.querySelector('[aria-busy="true"], .poppy-spin-spinning')) {
                    if (demora() > 8000) fallar('no se abrió el menú de la unidad');
                    return;
                }
                const video = opcionDeVideo(grupo);
                if (!video) {
                    if (demora() > 8000) fallar('Michelin no ofrece vídeo en vivo para esta unidad ahora');
                    return;
                }
                if (video.querySelector('.operation-item-other-info, .arrow-right-icon')) {
                    pasarMouse(video, true);
                    pasar('fin');
                    return informar('elegir');
                }
                video.click();
                pasarMouse(icono, false);
                if (soloVideo) mapa.soltar(); // Antes de que arranquen los vídeos.
                pasar('reproductor');
            },
            reproductor() {
                if (demora() > 20000) fallar('se pidió el vídeo pero no se abrió el reproductor');
            },
            fin() {}
        };

        // Mientras abre el vídeo revisa seguido, para no sumar esperas entre pasos.
        let reloj = 0;
        function revisar() {
            reloj = setTimeout(revisar, interno && paso !== 'fin' ? 60 : 250);
            const video = buscarReproductor();
            if (video && soloVideo) {
                aislar(reproductor = video, esMensaje);
                mapa.soltar(video);
            } else if (reproductor) {
                aislar(reproductor = null);
                mapa.recuperar();
            }
            if (video) {
                huboVideo = true;
                paso = 'fin';
                const uso = cuadros.get(video.contentWindow);
                return informar('video', uso
                                ? `cuadros activos ${uso.activos}, perdidos ${uso.perdidos}`
                                : video.id || video.className, uso?.perdidos);
            }
            if (huboVideo) return informar('cerrado');
            if (location.pathname.startsWith('/login')) return informar('login');
            if (paso !== 'fin') informar('cargando');
            if (interno) PASOS[paso]();
        }
        revisar();
    }

    // ============================================================
    // SURFSIGHT: la página comparte la sesión y, si se la abre con ↗, muestra la unidad
    // ============================================================

    function iniciarSurfsight() {
        const PEDIDO = 'qrbusCamaras.pedido';
        const VENTANA = 'qrbusCamaras.ventana';   // Marca la ventana abierta desde QRBus.

        function tomarPedido() {
            const interno = location.hash.match(/^#qrbus-interno=(\d{3,10})(?:&|$)/)?.[1];
            if (!interno) return false;
            sessionStorage.setItem(VENTANA, interno);
            sessionStorage.setItem(PEDIDO, JSON.stringify({ interno, fecha: Date.now() }));
            history.replaceState(history.state, '', location.pathname + location.search);
            return true;
        }

        function compartirSesion() {
            let usuario = null;
            try { usuario = JSON.parse(localStorage.getItem('auth_user')); } catch { /* Sin sesión. */ }
            const token = usuario?.token, org = Number(usuario?.userDetails?.organizationId);
            const guardada = GM_getValue(K_SURFSIGHT, null);
            if (!token || !org) {
                if (guardada) GM_deleteValue(K_SURFSIGHT);
            } else if (guardada?.token !== token || guardada.org !== org) {
                GM_setValue(K_SURFSIGHT, { fecha: Date.now(), token, org });
            }
        }
        compartirSesion();
        setInterval(compartirSesion, 3000);

        tomarPedido();
        // Otra unidad en la misma ventana: recargar cierra los vídeos anteriores.
        window.addEventListener('hashchange', () => { if (tomarPedido()) location.reload(); });
        if (sessionStorage.getItem(VENTANA)) alTenerBody(() => mostrarSoloCamaras(sessionStorage.getItem(VENTANA)));

        let desplegados = false, buscado = false, abierto = false;
        const reloj = setInterval(() => {
            let pedido = null;
            try { pedido = JSON.parse(sessionStorage.getItem(PEDIDO)); } catch { /* Pedido ilegible. */ }
            // Cinco minutos alcanzan para iniciar sesión si hace falta.
            if (!pedido || Date.now() - pedido.fecha > 300000) {
                sessionStorage.removeItem(PEDIDO);
                clearInterval(reloj);
                return;
            }

            const buscador = document.querySelector('input.search-input');
            if (!buscador) return;
            if (!buscado) {
                buscado = true;
                buscador.value = pedido.interno;
                buscador.dispatchEvent(new Event('input', { bubbles: true }));
                return;
            }

            const unidad = [...document.querySelectorAll('.device-item')].find(el =>
                                                                               numeroInterno(el.querySelector('.device-name')?.textContent) === pedido.interno);
            if (!unidad) {
                if (!desplegados && document.querySelector('.group-container')) {
                    desplegados = true;
                    for (const grupo of document.querySelectorAll('.group-container')) {
                        if (!grupo.querySelector('.devices-list')) grupo.querySelector('[aria-label="Toggle group"]')?.click();
                    }
                }
                return;
            }
            if (!abierto) {
                abierto = true;
                if (!unidad.classList.contains('device-selected')) unidad.click();
                return;
            }
            const canales = [...document.querySelectorAll('.camera-channel-item')];
            if (!canales.length) return;
            sessionStorage.removeItem(PEDIDO);
            clearInterval(reloj);
            canales.forEach((canal, i) => setTimeout(() => {
                if (canal.isConnected && !canal.classList.contains('camera-channel-selected')) canal.click();
            }, i * 300));
        }, 700);
    }

    // Solo en la ventana abierta desde QRBus: las cámaras ocupan toda la ventana.
    function mostrarSoloCamaras(interno) {
        const BARRA = 34, ESPACIO = 4, ESPERA_MAXIMA = 25000;

        const estilo = document.createElement('style');
        estilo.textContent = `
            .streams-grid[data-qcv-video] {
                top: ${BARRA}px !important; height: calc(100vh - ${BARRA}px) !important; box-sizing: border-box !important;
                display: grid !important; gap: ${ESPACIO}px !important; padding: 0 !important; overflow: hidden !important;
                grid-template-columns: repeat(var(--qcv-columnas), var(--qcv-ancho)) !important;
                align-content: center !important; justify-content: center !important;
            }
            .streams-grid[data-qcv-video] > .stream-tile {
                width: var(--qcv-ancho) !important; max-width: none !important; aspect-ratio: 16 / 9 !important;
            }
            .qcv-s { font: 13px/1.4 Roboto, Arial, sans-serif; color: #fff; box-sizing: border-box; }
            .qcv-s[hidden] { display: none !important; }
            .qcv-s-espera {
                position: fixed; inset: 0; z-index: 900; background: #18212f; font-size: 15px;
                display: flex; align-items: center; justify-content: center;
            }
            .qcv-s-barra {
                position: fixed; z-index: 901; display: flex; align-items: center; gap: 12px; background: #3f51b5;
            }
            .qcv-s-barra.qcv-s-arriba { top: 0; left: 0; right: 0; height: ${BARRA}px; padding: 0 10px; justify-content: space-between; }
            .qcv-s-barra:not(.qcv-s-arriba) { left: 12px; bottom: 12px; padding: 6px 10px; border-radius: 6px; max-width: 420px; }
            .qcv-s-barra button {
                font: inherit; color: #fff; background: rgba(255,255,255,.16); border: 0; border-radius: 4px;
                padding: 3px 10px; cursor: pointer; white-space: nowrap;
            }
            .qcv-s-barra button:hover, .qcv-s-barra button:focus-visible { background: rgba(255,255,255,.32); }`;
        document.head.append(estilo);

        const crear = (etiqueta, clase, texto = '') => {
            const el = document.createElement(etiqueta);
            el.className = clase;
            el.textContent = texto;
            return el;
        };
        const espera = crear('div', 'qcv-s qcv-s-espera', 'Abriendo las cámaras del interno ' + interno + '…');
        const barra = crear('div', 'qcv-s qcv-s-barra');
        const texto = crear('span', '');
        const boton = crear('button', '');
        boton.type = 'button';
        barra.append(texto, boton);
        barra.title = 'Cámaras en vivo ' + VERSION;
        espera.hidden = barra.hidden = true;
        document.body.append(espera, barra);

        let solo = true, desde = 0, huboVideo = false, avisoCerrado = false, aislada = null;
        boton.addEventListener('click', () => {
            if (aislada || document.querySelector('.streams-grid')) solo = !solo;
            else avisoCerrado = true;
            actualizar();
        });

        // Menús y mensajes de Surfsight, por ejemplo cuando la cámara está en espera.
        const esMensaje = el => el === espera || el === barra || el.matches('.cdk-overlay-container');

        // Prueba cada cantidad de columnas y deja la que muestra las cámaras más grandes.
        function acomodar(grilla) {
            const total = grilla.querySelectorAll('.stream-tile').length;
            let mejor = { ancho: 0, columnas: 1 };
            for (let columnas = 1; columnas <= total; columnas++) {
                const filas = Math.ceil(total / columnas);
                const ancho = Math.floor(Math.min(
                    (innerWidth - ESPACIO * (columnas - 1)) / columnas,
                    (innerHeight - BARRA - ESPACIO * (filas - 1)) / filas * 16 / 9));
                if (ancho > mejor.ancho) mejor = { ancho, columnas };
            }
            grilla.style.setProperty('--qcv-columnas', mejor.columnas);
            grilla.style.setProperty('--qcv-ancho', mejor.ancho + 'px');
        }

        function actualizar() {
            const grilla = [...document.querySelectorAll('.streams-grid')].find(el => el.querySelector('.stream-tile'));
            if (grilla) huboVideo = true;
            // Hasta que haya sesión iniciada no se tapa nada.
            if (!desde && document.querySelector('input.search-input')) desde = Date.now();

            if (grilla && solo) {
                if (aislada && aislada !== grilla) aislar(null);
                aislar(aislada = grilla, esMensaje);
                acomodar(grilla);
            } else if (aislada) {
                aislar(aislada = null);
            }

            const cargando = !!desde && !huboVideo && Date.now() - desde < ESPERA_MAXIMA &&
                  !document.querySelector('.cdk-overlay-container mat-dialog-container');
            espera.hidden = !cargando;
            const fallo = !!desde && !huboVideo && !cargando && !avisoCerrado;
            barra.hidden = !grilla && !fallo;
            barra.classList.toggle('qcv-s-arriba', !!aislada);
            const mensaje = grilla ? (solo ? 'Cámaras en vivo · Surfsight' : '')
            : 'No se abrieron las cámaras del interno ' + interno + '. Podés buscarlo acá mismo.';
            const accion = grilla ? (solo ? '◱ Ver Surfsight completo' : '◱ Ver solo las cámaras') : 'Cerrar aviso';
            if (texto.textContent !== mensaje) texto.textContent = mensaje;
            if (boton.textContent !== accion) boton.textContent = accion;
        }

        window.addEventListener('resize', actualizar);
        setInterval(actualizar, 300);
        actualizar();
    }

    // Corre dentro de un iframe del panel, para no mezclarse con el código ni los estilos
    // de QRBus. No usa nada de afuera de la función.
    function paginaSurfsight() {
        const informar = (estado, detalle = '') => parent.postMessage({ tipo: 'qrbus-surfsight', estado, detalle }, '*');
        let iniciado = false;

        addEventListener('message', e => {
            if (iniciado || e.source !== parent || e.data?.tipo !== 'qrbus-surfsight-ver') return;
            iniciado = true;
            abrir(e.data).catch(error => informar('fallo', error?.message || 'error desconocido'));
        });

        async function abrir({ interno, token, org, api, reproductor }) {
            async function consultar(ruta) {
                let respuesta;
                try {
                    respuesta = await fetch(api + ruta, { headers: { Authorization: 'Bearer ' + token } });
                } catch {
                    throw new Error('no hubo respuesta de Surfsight');
                }
                if (respuesta.status === 401) { informar('sesion'); return null; }
                if (!respuesta.ok) throw new Error('Surfsight respondió con el error ' + respuesta.status);
                return (await respuesta.json()).data ?? [];
            }

            // Se descarga mientras se busca la unidad. Si falla, se avisa al llegar a usarlo.
            const cargado = new Promise((listo, error) => {
                const s = document.createElement('script');
                s.type = 'module';
                s.src = reproductor;
                s.onload = listo;
                s.onerror = () => error(new Error('no se pudo cargar el reproductor de Surfsight'));
                document.head.append(s);
            });
            cargado.catch(() => {});

            const equipos = await consultar(`/organizations/${org}/devices?name=${encodeURIComponent(interno)}`);
            if (!equipos) return;
            const propios = equipos.filter(d => d.imei && String(d.name ?? '').trim().match(/^\d+/)?.[0] === interno);
            const equipo = propios.find(d => d.status === 'online') ?? propios[0];
            if (!equipo) throw new Error('Surfsight no encontró esta unidad');
            if (equipo.status === 'offline') throw new Error('la cámara está desconectada');
            if (equipo.status === 'standby') throw new Error('la cámara está en espera');

            const camaras = await consultar(`/devices/${encodeURIComponent(equipo.imei)}/cameras`);
            if (!camaras) return;
            const ids = [...new Set(camaras.map(c => Number(c.cameraId)).filter(Boolean))].sort((a, b) => a - b);
            if (!ids.length) throw new Error('la unidad no tiene cámaras transmitiendo');

            await cargado;
            for (const id of ids) {
                const video = document.createElement('lytx-live-video');
                const datos = {
                    'auth-token': token, 'organization-id': org, imei: equipo.imei, 'camera-id': id,
                    'device-name': 'false', 'close-player': 'false'
                };
                // WebRTC solo arranca en una página http(s). Si no lo es, queda HLS.
                if (!location.protocol.startsWith('http')) datos['protocol-settings'] = 'hls';
                for (const clave in datos) video.setAttribute(clave, datos[clave]);
                document.body.append(video);
            }
            acomodar();
            addEventListener('resize', acomodar);
            informar('video', ids.length + (ids.length === 1 ? ' cámara' : ' cámaras'));
        }

        // Las pone una al lado de la otra, salvo que apiladas se vean bastante más grandes.
        function acomodar() {
            const total = document.querySelectorAll('lytx-live-video').length, espacio = 2;
            let ancho = 0;
            for (let columnas = total; columnas >= 1; columnas--) {
                const filas = Math.ceil(total / columnas);
                const posible = Math.floor(Math.min(
                    (innerWidth - espacio * (columnas - 1)) / columnas,
                    (innerHeight - espacio * (filas - 1)) / filas * 16 / 9));
                if (posible > ancho * 1.1) ancho = posible;
            }
            document.body.style.setProperty('--ancho', ancho + 'px');
        }

        informar('listo');
    }

    const HTML_SURFSIGHT = `<!doctype html><html lang="es"><meta charset="utf-8"><style>
        html, body { margin: 0; height: 100%; overflow: hidden; background: #000; }
        body { display: flex; flex-wrap: wrap; gap: 2px; align-content: center; justify-content: center; }
        lytx-live-video { display: block; width: var(--ancho); aspect-ratio: 16 / 9; overflow: hidden; }
        </style><body></body><script>(${paginaSurfsight})()<\/script></html>`;

    // ============================================================
    // QRBUS
    // ============================================================

    function iniciarQRBus() {
        const CELDA = 'td.mat-column-identificador, .mat-cell.mat-column-identificador';
        const BOTON = 'qcv-boton';
        const K_POSICION = 'qrbusCamaras.panel';
        const MAXIMO = 4;            // Unidades abiertas a la vez.
        const MAXIMO_MICHELIN = 3;   // Con cuatro, Chrome apaga cámaras por su límite de WebGL.
        const lugarMichelin = () => paneles.length < MAXIMO &&
              paneles.filter(p => p.proveedor === 'Michelin').length < MAXIMO_MICHELIN;
        const paneles = [];          // El último es el que está adelante.
        const barraPaneles = crearBarraPaneles();

        agregarEstilos();

        // QRBUS CAMARA STATUS deja aquí las unidades con cámara de los dos proveedores.
        let unidades = { michelin: {}, surfsight: {} };
        function leerUnidades() {
            let estado = null;
            try { estado = JSON.parse(localStorage.getItem('qrbusCameraStatus')); } catch { /* Sin datos todavía. */ }
            unidades = {
                michelin: estado?.michelin?.mapa ?? {},
                surfsight: estado?.surfsight?.mapa ?? {}
            };
        }

        const proveedorDe = interno => !interno ? null :
        unidades.michelin[interno] ? 'Michelin' : unidades.surfsight[interno] ? 'Surfsight' : null;

        function pintar() {
            dejarEspacio(); // QRBus puede haber creado la tabla de nuevo.
            for (const celda of document.querySelectorAll(CELDA)) {
                const interno = numeroInterno(celda.textContent);
                const proveedor = proveedorDe(interno);
                let boton = celda.querySelector('.' + BOTON);
                if (!proveedor) {
                    boton?.remove();
                    continue;
                }
                if (!boton) {
                    // Sin texto: el otro script lee el interno del texto de la celda.
                    boton = document.createElement('button');
                    boton.type = 'button';
                    boton.className = BOTON;
                    boton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.500l4 4v-11l-4 4z"/></svg>';
                    celda.append(boton);
                }
                boton.classList.toggle('qcv-abierto', paneles.some(p => p.interno === interno));
                ubicar(boton, celda);
                const titulo = 'Ver cámaras del interno ' + interno + ' (' + proveedor + ')';
                if (boton.title !== titulo) {
                    boton.title = titulo;
                    boton.setAttribute('aria-label', titulo);
                }
            }
        }

        // Va a la derecha del interno, fuera del flujo, para no cambiar el alto de la fila.
        function ubicar(boton, celda) {
            if (getComputedStyle(celda).position === 'static') celda.style.position = 'relative';
            const recuadro = celda.querySelector('.confirmado') ??
                  [...celda.children].find(el => el !== boton && numeroInterno(el.textContent));
            const c = celda.getBoundingClientRect();
            const fin = recuadro ? recuadro.getBoundingClientRect().right - c.left : c.width - 20;
            const izquierda = Math.round(fin) + 'px';
            if (boton.style.left !== izquierda) boton.style.left = izquierda;
        }

        // Se escucha en window para que el clic no seleccione ni edite el servicio.
        for (const tipo of ['pointerdown', 'mousedown', 'dblclick', 'click']) {
            window.addEventListener(tipo, evento => {
                const boton = evento.target.closest?.('.' + BOTON);
                if (!boton) return;
                evento.stopPropagation();
                if (tipo !== 'click') return;
                evento.preventDefault();
                const celda = boton.closest(CELDA);
                const interno = numeroInterno(celda?.textContent);
                if (interno) abrir(interno, datosDelServicio(celda));
            }, true);
        }

        function datosDelServicio(celda) {
            const fila = celda.closest('tr, .mat-row');
            const tabla = fila?.closest('table, .mat-table');
            if (!tabla) return '';
            const titulos = [...tabla.querySelectorAll('th, .mat-header-cell')]
            .map(t => t.textContent.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase());
            const celdas = [...fila.querySelectorAll('td, .mat-cell')];
            const valor = nombre => {
                const i = titulos.findIndex(t => t.startsWith(nombre));
                return i < 0 ? '' : (celdas[i]?.textContent ?? '').trim().replace(/\s+/g, ' ');
            };
            return [valor('codigo'), valor('salida'), valor('recorrido')].filter(Boolean).join(' · ');
        }

        function abrir(interno, servicio) {
            leerUnidades();
            abrirPanel(interno, servicio, proveedorDe(interno));
        }

        function ventana(url, nombre) {
            const ancho = Math.min(1100, screen.availWidth), alto = Math.min(720, screen.availHeight);
            const izquierda = (screen.availLeft || 0) + screen.availWidth - ancho;
            const v = window.open(url, nombre, `popup,width=${ancho},height=${alto},left=${izquierda},top=${screen.availTop || 0}`);
            v?.focus();
            return v;
        }

        function abrirSurfsight(interno) {
            const v = ventana(`${SURFSIGHT}/home/cameras/list#qrbus-interno=${interno}&t=${Date.now()}`, 'qrbusSurfsight');
            if (!v) alert('El navegador bloqueó la ventana de Surfsight. Permití las ventanas emergentes para QRBus.');
        }

        function crearPanel(panel) {
            const el = document.createElement('section');
            el.className = 'qcv-panel';
            el.setAttribute('aria-label', 'Cámaras en vivo');
            panel.el = el;
            el.innerHTML = `
                <header>
                    <div class="qcv-titulo" title="Cámaras en vivo ${VERSION}"><strong></strong><span></span></div>
                    <button type="button" data-accion="recargar" title="Recargar">↻</button>
                    <button type="button" data-accion="vista" title="Ver solo el vídeo o Michelin completo">◱</button>
                    <button type="button" data-accion="ampliar" title="Ampliar o reducir">⛶</button>
                    <button type="button" data-accion="ventana" title="Abrir en una ventana aparte">↗</button>
                    <button type="button" data-accion="cerrar" title="Cerrar">✕</button>
                </header>
                <p class="qcv-aviso" role="status" hidden></p>
                <div class="qcv-video"></div>`;
            document.body.append(el);

            el.querySelector('header').addEventListener('click', e => {
                const accion = e.target.closest('button')?.dataset.accion;
                if (accion === 'cerrar') cerrar(panel);
                else if (accion === 'recargar') cargar(panel);
                else if (accion === 'vista') { panel.soloVideo = !panel.soloVideo; pedirVideo(panel); }
                else if (accion === 'ampliar') {
                    el.classList.toggle('qcv-ampliado');
                    actualizarBarra();
                }
                else if (accion === 'ventana') {
                    if (panel.proveedor === 'Surfsight') abrirSurfsight(panel.interno);
                    else ventana(MICHELIN + RUTA_MONITOREO, 'qrbusMichelin');
                }
            });
            el.addEventListener('pointerdown', e => {
                alFrente(panel);
                // La esquina para cambiar el tamaño es lo único que toca el panel mismo.
                if (e.target === el) panel.fijo = true;
            });
            permitirArrastre(panel);
            new ResizeObserver(() => { ajustar(panel); dejarEspacio(); }).observe(el.querySelector('.qcv-video'));
        }

        function alFrente(panel) {
            const i = paneles.indexOf(panel);
            if (i < 0) return;
            paneles.push(...paneles.splice(i, 1));
            // Solo cambia el z-index: mover el panel en la página cortaría el vídeo.
            paneles.forEach((p, orden) => { p.el.style.zIndex = 900 + orden; });
        }

        // Una unidad sola va donde la dejaste la última vez. Con varias, van de a dos por
        // fila, lo más grandes que entren a la izquierda de la columna del vehículo, para
        // poder seguir abriendo otras. Las que moviste o agrandaste no se tocan.
        function acomodarPaneles() {
            const libres = paneles.filter(p => !p.fijo).sort((a, b) => a.numero - b.numero);
            if (paneles.length === 1) {
                if (libres.length) ubicarSolo(libres[0]);
                return;
            }
            const margen = 12, espacio = 8, minimo = 340, barra = 44;
            const columna = document.querySelector(CELDA)?.getBoundingClientRect().left ?? innerWidth;
            // Si a la izquierda de la columna no entran dos, se usa todo el ancho.
            const limite = columna >= 2 * (minimo + margen) ? Math.min(columna, innerWidth) : innerWidth;
            const disponible = limite - 2 * margen;
            const columnas = disponible >= 2 * minimo + espacio ? 2 : 1;
            const filas = Math.ceil(libres.length / columnas);
            // 52 px son el encabezado y el borde de abajo; el resto es vídeo en 16:9.
            const altoMaximo = Math.max(240, (innerHeight - 2 * margen - barra - espacio * (filas - 1)) / filas);
            const ancho = Math.floor(Math.max(minimo, Math.min(
                (disponible - espacio * (columnas - 1)) / columnas, (altoMaximo - 52) * 16 / 9)));
            const alto = Math.max(240, Math.floor(ancho * 9 / 16 + 52));
            libres.forEach((panel, i) => {
                const fila = Math.floor(i / columnas);
                panel.enFila = true;
                panel.el.style.width = ancho + 'px';
                panel.el.style.height = alto + 'px';
                mover(panel.el, margen + (i % columnas) * (ancho + espacio),
                      innerHeight - margen - (filas - fila) * alto - (filas - fila - 1) * espacio);
            });
        }

        // Agrega lugar debajo de la lista, para poder subir las últimas filas
        // por encima de los paneles que están apoyados abajo.
        function dejarEspacio() {
            const tabla = document.querySelector(CELDA)?.closest('table, .mat-table');
            if (!tabla) return;
            let alto = 0;
            for (const { el } of ocultos ? [] : paneles) {
                if (el.classList.contains('qcv-ampliado')) continue;
                const r = el.getBoundingClientRect();
                if (innerHeight - r.bottom < 150) alto = Math.max(alto, innerHeight - r.top);
            }
            const margen = alto ? Math.round(Math.min(alto, innerHeight * .75)) + 16 + 'px' : '';
            if (tabla.style.marginBottom !== margen) tabla.style.marginBottom = margen;
        }

        // Ocultos siguen transmitiendo: así vuelven a verse al instante.
        let ocultos = false;
        function ocultarPaneles(valor) {
            ocultos = valor;
            document.body.classList.toggle('qcv-ocultos', valor);
            barraPaneles.querySelector('[data-ocultar]').textContent = valor ? 'Mostrar' : 'Ocultar';
            dejarEspacio();
        }

        function ubicarSolo(panel) {
            panel.enFila = false;
            for (const lado of ['width', 'height', 'left', 'top', 'right', 'bottom']) panel.el.style[lado] = '';
            try {
                const p = JSON.parse(localStorage.getItem(K_POSICION));
                if (p) {
                    panel.el.style.width = Math.min(p.ancho, innerWidth) + 'px';
                    panel.el.style.height = Math.min(p.alto, innerHeight) + 'px';
                    mover(panel.el, p.x, p.y);
                }
            } catch { /* Posición inicial. */ }
        }

        function crearBarraPaneles() {
            const el = document.createElement('div');
            el.className = 'qcv-barra';
            el.hidden = true;
            el.innerHTML = '<span role="status"></span><button type="button" data-ocultar>Ocultar</button>' +
                '<button type="button" data-cerrar>Cerrar todas</button>';
            el.querySelector('[data-ocultar]').addEventListener('click', () => ocultarPaneles(!ocultos));
            el.querySelector('[data-cerrar]').addEventListener('click', () => {
                for (const panel of [...paneles]) cerrar(panel);
            });
            document.body.append(el);
            return el;
        }

        let avisoBarra = 0;
        function actualizarBarra(aviso) {
            clearTimeout(avisoBarra);
            if (aviso) avisoBarra = setTimeout(actualizarBarra, 5000);
            barraPaneles.hidden = paneles.length < 2 || (!aviso && paneles.some(p => p.el.classList.contains('qcv-ampliado')));
            barraPaneles.classList.toggle('qcv-barra-aviso', !!aviso);
            barraPaneles.querySelector('span').textContent = aviso || paneles.length + ' unidades abiertas';
        }

        function mover(el, x, y) {
            // El encabezado siempre queda a mano, aunque cambie el tamaño de la pantalla.
            el.style.left = Math.max(0, Math.min(x, innerWidth - 160)) + 'px';
            el.style.top = Math.max(0, Math.min(y, innerHeight - 48)) + 'px';
            el.style.right = el.style.bottom = 'auto';
        }

        function permitirArrastre(panel) {
            const el = panel.el;
            const barra = el.querySelector('header');
            barra.addEventListener('pointerdown', e => {
                if (e.button !== 0 || e.target.closest('button') || el.classList.contains('qcv-ampliado')) return;
                const r = el.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
                barra.setPointerCapture(e.pointerId);
                document.body.classList.add('qcv-moviendo'); // Los iframes no deben quedarse con el puntero.
                const alMover = ev => {
                    panel.fijo = true;
                    mover(el, ev.clientX - dx, ev.clientY - dy);
                };
                const alSoltar = () => {
                    barra.removeEventListener('pointermove', alMover);
                    document.body.classList.remove('qcv-moviendo');
                    dejarEspacio();
                };
                barra.addEventListener('pointermove', alMover);
                barra.addEventListener('lostpointercapture', alSoltar, { once: true });
            });
        }

        // Lo más lento de Michelin es cargar su página. Se prepara una, sin vídeo y sin
        // mostrarla, cuando es probable que se use: al acercar el mouse a una unidad y
        // después de abrir otra. Si no se usa en un minuto se descarta, para no dejar
        // a Michelin abierto de fondo.
        const VIDA_RESERVA = 60000;
        let reserva = null;

        function prepararReserva() {
            if (reserva || !lugarMichelin() || !GM_getValue(K_SESION, null)?.token) return;
            reserva = { proveedor: 'Michelin', soloVideo: true };
            crearPanel(reserva);
            reserva.el.classList.add('qcv-reserva');
            reserva.el.inert = true;
            cargar(reserva);
            reserva.vida = setTimeout(descartarReserva, VIDA_RESERVA);
        }

        function tomarReserva() {
            const lista = reserva;
            if (!lista) return null;
            reserva = null;
            clearTimeout(lista.vida);
            lista.el.classList.remove('qcv-reserva');
            lista.el.inert = false;
            return lista;
        }

        function descartarReserva() {
            tomarReserva()?.el.remove();
        }

        let acercamiento = 0;
        document.addEventListener('pointerover', e => {
            clearTimeout(acercamiento);
            const interno = numeroInterno(e.target.closest?.(CELDA)?.textContent);
            if (proveedorDe(interno) !== 'Michelin' || paneles.some(p => p.interno === interno)) return;
            // Pasar de largo por la lista no alcanza.
            acercamiento = setTimeout(prepararReserva, 150);
        });

        let contador = 0;
        function abrirPanel(interno, servicio, proveedor) {
            const abierto = paneles.find(p => p.interno === interno);
            if (abierto) {
                ocultarPaneles(false);
                alFrente(abierto);
                abierto.el.animate([{ outline: '4px solid #ffb300' }, { outline: '4px solid transparent' }], 900);
                return;
            }
            if (paneles.length >= MAXIMO) {
                actualizarBarra('Ya hay ' + MAXIMO + ' unidades abiertas. Cerrá una para ver el ' + interno + '.');
                return;
            }
            if (proveedor === 'Michelin' && !lugarMichelin()) {
                actualizarBarra('Ya hay ' + MAXIMO_MICHELIN + ' unidades Michelin abiertas, el máximo. Cerrá una para ver el ' + interno + '.');
                return;
            }
            const panel = (proveedor === 'Michelin' && tomarReserva()) || {};
            Object.assign(panel, { interno, proveedor, numero: ++contador });
            if (!panel.el) crearPanel(panel);
            paneles.push(panel);
            alFrente(panel);
            acomodarPaneles();
            ocultarPaneles(false);
            actualizarBarra();
            panel.el.querySelector('[data-accion="vista"]').hidden = proveedor === 'Surfsight';
            panel.soloVideo = true;
            panel.el.querySelector('.qcv-titulo strong').textContent = 'Interno ' + interno;
            panel.el.querySelector('.qcv-titulo span').textContent = servicio;
            if (panel.iframe) {
                panel.iframe.title = 'Vídeo en vivo del interno ' + interno;
                pedirVideo(panel);
            } else cargar(panel);
            pintar();
        }

        // Michelin necesita una pantalla ancha para mostrar la lista de unidades.
        // Se dibuja a 1280 px y se reduce hasta entrar en el panel.
        function ajustar(panel) {
            if (!panel.iframe) return;
            const caja = panel.el.querySelector('.qcv-video');
            const escala = panel.estado === 'login' || panel.proveedor === 'Surfsight' ? 1 : Math.min(1, caja.clientWidth / 1280);
            panel.iframe.style.width = caja.clientWidth / escala + 'px';
            panel.iframe.style.height = caja.clientHeight / escala + 'px';
            panel.iframe.style.transform = `scale(${escala})`;
        }

        function cargar(panel) {
            const iframe = document.createElement('iframe');
            iframe.allow = 'autoplay; fullscreen';
            iframe.title = 'Vídeo en vivo' + (panel.interno ? ' del interno ' + panel.interno : '');
            if (panel.proveedor === 'Surfsight') {
                // Se escribe más abajo, cuando ya está en la página.
            } else {
                iframe.src = MICHELIN + RUTA_MONITOREO;
            }
            panel.iframe = iframe;
            clearTimeout(panel.limite);
            // Tapa la pantalla de Michelin hasta que esté el vídeo.
            const espera = document.createElement('div');
            espera.className = 'qcv-espera';
            espera.setAttribute('role', 'status');
            espera.textContent = 'Abriendo las cámaras…';
            panel.el.querySelector('.qcv-video').replaceChildren(iframe, espera);
            mostrarEstado(panel, 'cargando');
            if (panel.proveedor !== 'Surfsight') return;
            if (!sesionSurfsight()) {
                mostrarEstado(panel, 'sesion');
                return;
            }
            panel.limite = setTimeout(() => {
                if (panel.iframe === iframe && panel.estado === 'cargando') mostrarEstado(panel, 'fallo', 'Surfsight tardó demasiado');
            }, 30000);
            // Con open() el iframe toma la dirección de QRBus. Con srcdoc sería "about:srcdoc"
            // y el reproductor de Surfsight se niega a arrancar el vídeo.
            const doc = iframe.contentDocument;
            doc.open();
            doc.write(HTML_SURFSIGHT);
            doc.close();
        }

        function sesionSurfsight() {
            const sesion = GM_getValue(K_SURFSIGHT, null);
            if (!sesion?.token) return null;
            try {
                const datos = JSON.parse(atob(sesion.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
                if (datos.exp && datos.exp * 1000 <= Date.now()) return null;
            } catch { /* Si no se puede leer el vencimiento, decide Surfsight. */ }
            return sesion;
        }

        function pedirVideo(panel) {
            const { interno, soloVideo } = panel;
            if (!interno) return; // Todavía está en reserva.
            panel.iframe.contentWindow.postMessage({ tipo: 'qrbus-camaras-ver', interno, soloVideo }, MICHELIN);
        }

        function mostrarEstado(panel, estado, detalle, perdidos = 0) {
            panel.estado = estado;
            panel.el.querySelector('.qcv-titulo').title = 'Cámaras en vivo ' + VERSION +
                (estado === 'video' ? ' · ' + detalle : '');
            const p = panel.el.querySelector('.qcv-aviso');
            panel.el.querySelector('.qcv-espera').hidden = estado !== 'cargando';
            const surfsight = panel.proveedor === 'Surfsight';
            p.textContent = {
                video: perdidos ? 'Chrome apagó una cámara de esta unidad por falta de lugar. Cerrá otra unidad y tocá ↻.' : '',
                sesion: 'Falta la sesión de Surfsight. Recargá su pestaña con la sesión iniciada, o tocá ↗ para abrirla. El vídeo se abre solo.',
                login: 'Iniciá sesión en Michelin en este panel. Después se abre el vídeo.',
                elegir: 'La unidad tiene varios equipos. Elegí cuál ver en el menú.',
                cerrado: 'El vídeo se cerró. Tocá ↻ para volver a abrirlo.',
                fallo: 'No se pudo abrir el vídeo: ' + detalle + (surfsight
                                                                  ? '. Reintentá con ↻ o abrilo en Surfsight con ↗.'
                                                                  : '. Podés buscar la unidad acá mismo o reintentar con ↻.')
            }[estado] ?? '';
            p.hidden = !p.textContent;
            ajustar(panel);
        }

        function cerrar(panel) {
            const i = paneles.indexOf(panel);
            if (i < 0) return;
            // Se recuerda el lugar de una unidad sola, no el de la fila.
            if (paneles.length === 1 && !panel.enFila && !panel.el.classList.contains('qcv-ampliado')) {
                const r = panel.el.getBoundingClientRect();
                localStorage.setItem(K_POSICION, JSON.stringify({ x: r.left, y: r.top, ancho: r.width, alto: r.height }));
            }
            clearTimeout(panel.limite);
            panel.el.remove(); // Al quitar el iframe se corta la transmisión.
            paneles.splice(i, 1);
            if (!paneles.length) descartarReserva();
            acomodarPaneles();
            // Con una sola unidad no está la barra para volver a mostrarla.
            ocultarPaneles(ocultos && paneles.length > 1);
            actualizarBarra();
            pintar();
        }

        window.addEventListener('resize', () => { acomodarPaneles(); dejarEspacio(); });

        // De qué panel viene un mensaje.
        const panelDe = (e, proveedor) => [...paneles, ...(reserva ? [reserva] : [])].find(p =>
                                                                                           p.proveedor === proveedor && p.iframe && p.iframe.contentWindow === e.source);

        window.addEventListener('message', e => {
            if (e.origin !== MICHELIN || e.data?.tipo !== 'qrbus-camaras') return;
            const panel = panelDe(e, 'Michelin');
            if (!panel) return;
            mostrarEstado(panel, String(e.data.estado), String(e.data.detalle ?? ''), Number(e.data.perdidos) || 0);
            pedirVideo(panel);
            if (e.data.estado === 'video' && !panel.visto) {
                panel.visto = true;
                prepararReserva(); // Por si se abre otra unidad.
            }
        });

        window.addEventListener('message', e => {
            if (e.data?.tipo !== 'qrbus-surfsight') return;
            const panel = panelDe(e, 'Surfsight');
            if (!panel) return;
            if (e.data.estado !== 'listo') {
                mostrarEstado(panel, String(e.data.estado), String(e.data.detalle ?? ''));
                return;
            }
            const sesion = sesionSurfsight();
            if (sesion) panel.iframe.contentWindow.postMessage({
                tipo: 'qrbus-surfsight-ver', interno: panel.interno, token: sesion.token, org: sesion.org,
                api: API_SURFSIGHT, reproductor: REPRODUCTOR_SURFSIGHT
            }, location.origin);
        });

        GM_addValueChangeListener(K_SURFSIGHT, (_clave, _antes, ahora) => {
            if (ahora) paneles.filter(p => p.estado === 'sesion').forEach(cargar);
        });

        GM_addValueChangeListener(K_SESION, (_clave, _antes, ahora) => {
            descartarReserva(); // Se había preparado con la sesión anterior.
            if (ahora) paneles.filter(p => p.estado === 'login').forEach(cargar);
        });

        let pendiente = false;
        function programar() {
            if (pendiente) return;
            pendiente = true;
            setTimeout(() => { pendiente = false; pintar(); }, 200);
        }
        new MutationObserver(programar)
            .observe(document.body, { childList: true, characterData: true, subtree: true });
        setInterval(() => { leerUnidades(); programar(); }, 10000);
        leerUnidades();
        pintar();
    }

    function agregarEstilos() {
        const estilo = document.createElement('style');
        estilo.textContent = `
            .qcv-boton {
                position: absolute; top: 50%; transform: translateY(-50%); z-index: 1;
                display: flex; align-items: center; justify-content: center;
                box-sizing: border-box; width: 18px; height: 22px; margin: 0; padding: 0;
                border: 0; border-radius: 4px; background: #e8eaf6; color: #3f51b5; cursor: pointer;
            }
            .qcv-boton.qcv-abierto { background: #c5cae9; box-shadow: 0 0 0 1px #3f51b5; }
            .qcv-boton:hover, .qcv-boton:focus-visible { background: #3f51b5; color: #fff; }
            .qcv-boton svg { width: 16px; height: 16px; fill: currentColor; pointer-events: none; }
            .qcv-panel {
                position: fixed; right: 16px; bottom: 16px; z-index: 900;
                display: flex; flex-direction: column; box-sizing: border-box;
                width: min(760px, 100vw); height: min(500px, 100vh); min-width: 340px; min-height: 240px;
                resize: both; overflow: hidden; background: #fff; border-radius: 8px;
                box-shadow: 0 8px 32px rgba(0,0,0,.35); font: 14px/20px Roboto, "Segoe UI", sans-serif;
            }
            .qcv-panel.qcv-ampliado {
                inset: 0 !important; width: 100vw !important; height: 100vh !important; border-radius: 0; resize: none;
            }
            .qcv-panel header {
                display: flex; align-items: center; gap: 4px; padding: 6px 8px 6px 14px;
                background: #3f51b5; color: #fff; cursor: move; user-select: none; touch-action: none;
            }
            .qcv-titulo { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
            .qcv-titulo span { margin-left: 10px; opacity: .85; font-size: 12px; }
            .qcv-panel header button {
                flex: none; width: 30px; height: 30px; border: 0; border-radius: 4px;
                background: transparent; color: inherit; font-size: 16px; cursor: pointer;
            }
            .qcv-panel header button[hidden] { display: none; }
            .qcv-panel header button:hover { background: rgba(255,255,255,.2); }
            .qcv-aviso { margin: 0; padding: 8px 14px; background: #fff8e1; color: #5f4300; }
            .qcv-video { flex: 1; min-height: 0; margin-bottom: 10px; overflow: hidden; position: relative; }
            .qcv-espera {
                position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
                background: #17202e; color: #fff; font-size: 15px;
            }
            .qcv-espera[hidden] { display: none; }
            .qcv-video iframe { display: block; border: 0; transform-origin: 0 0; }
            .qcv-barra {
                position: fixed; top: 8px; left: 50%; transform: translateX(-50%); z-index: 950;
                display: flex; align-items: center; gap: 10px; padding: 5px 6px 5px 14px;
                background: #17202e; color: #fff; border-radius: 6px; box-shadow: 0 2px 10px rgba(0,0,0,.35);
                font: 13px/20px Roboto, "Segoe UI", sans-serif; white-space: nowrap;
            }
            .qcv-barra[hidden] { display: none; }
            .qcv-barra.qcv-barra-aviso { background: #b71c1c; }
            .qcv-barra button {
                font: inherit; padding: 3px 10px; border: 0; border-radius: 4px;
                background: rgba(255,255,255,.18); color: inherit; cursor: pointer;
            }
            .qcv-barra button:hover, .qcv-barra button:focus-visible { background: rgba(255,255,255,.32); }
            .qcv-panel.qcv-reserva, .qcv-ocultos .qcv-panel { opacity: 0; pointer-events: none; }
            .qcv-moviendo .qcv-panel iframe { pointer-events: none; }
        `;
        document.head.append(estilo);
    }
})();
