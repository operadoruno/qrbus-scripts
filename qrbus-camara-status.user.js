// ==UserScript==
// @name         QRBUS CAMARA STATUS
// @namespace    qrbus-suite
// @version      2.6
// @updateURL    https://raw.githubusercontent.com/operadoruno/qrbus-scripts/main/qrbus-camara-status.user.js
// @downloadURL  https://raw.githubusercontent.com/operadoruno/qrbus-scripts/main/qrbus-camara-status.user.js
// @description  Estado de cámaras Michelin/Surfsight en QRBus + Dashboard mensual de eventos de riesgo cruzados con servicios
// @author       Nacho
// @match        https://*.qrbus.com.ar/*
// @match        https://www.smartcamera.michelin.com/*
// @match        https://app.surfsight.net/*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @connect      www.smartcamera.michelin.com
// @connect      api-prod.surfsight.net
// @run-at       document-start
// ==/UserScript==

(function () {
    "use strict";

    const ASSETS = {

        logos: {

            tiendaLeon:
            "https://raw.githubusercontent.com/irojasuade/qrbus-assets/main/logotiendaleon.svg",

            michelin:
            "https://raw.githubusercontent.com/irojasuade/qrbus-assets/main/LOGO_MCF_RGB_color_No%20Strapline_PNG.png",

            surfsight:
            "https://raw.githubusercontent.com/irojasuade/qrbus-assets/main/surfsight-logo.png",

            qrbus:
            "https://raw.githubusercontent.com/irojasuade/qrbus-assets/main/logo-qrbus.png",

        }

    };

    // ============================================================
    // CONFIGURACIÓN
    // ============================================================

    const CONFIG = {

        estadoEndpoint:
        "https://www.smartcamera.michelin.com/gateway/base-server-service/api/v2/vehicle/device/state/list",

        tenantId: "743",
        appId: "10001",
        lang: "es_ES",

        refreshMs: 30000,
        staleThresholdMs: 60000,
        debug: false,

        margenInternoServicioMs: 10 * 60 * 1000,
        qrbusConcurrencia: 5,
        surfsightConcurrencia: 10,
        pageSizeMichelin: 1000,
        michelinDiasPorTramo: 7,
        michelinPausaEntrePaginasMs: 300,
        michelinReintentoMs: 10000,
        michelinMaxIntentosPorDia: 3,
        surfsightMergeSeconds: 60,
        dashboardCacheMs: 10 * 60 * 1000,

        vehicleEndpoint:
        "https://www.smartcamera.michelin.com/gateway/base-server-service/api/v1/device/post/page",
        michelinAlarmEndpoint:
        "https://www.smartcamera.michelin.com/gateway/ftmanager/alarm/page",

        surfsightEndpoint:
        "https://api-prod.surfsight.net/v2/organizations",
        surfsightDeviceEventsEndpoint:
        (deviceId) => `https://api-prod.surfsight.net/v2/devices/${deviceId}/events`,

        qrbusServiciosEndpoint:
        "https://api.qrbus.com.ar/Web/asignacionRecorridos/viajesPorFecha",

    };

    const MICHELIN_RISK_EVENTS = {
        38: "Alarma",
        56002: "Uso del teléfono móvil",
        56005: "Salida de carril",
        56009: "Distancia insuficiente",
        56010: "Bostezo (fatiga)",
        56016: "Sin cinturón de seguridad"
    };

    const SURFSIGHT_RISK_EVENTS = {
        speedLimit: "Exceso de velocidad",
        distractedDriverBeep: "Distracción del conductor",
        distractedDriving: "Distracción del conductor",
        cellPhoneUse: "Uso del teléfono móvil",
        driverUnbelted: "Sin cinturón de seguridad",
        passengerUnbelted: "Pasajero sin cinturón",
        yawn: "Bostezo (fatiga)",
        possibleFatigue: "Bostezo (fatiga)",
    };

    const SURFSIGHT_MERGE_SECONDS = {

        "Distracción del conductor": 300,

        "Uso del teléfono móvil": 200,

        "Bostezo (fatiga)": 300,

        "Sin cinturón de seguridad": 600,

        "Pasajero sin cinturón": 600,

        "Exceso de velocidad": 180,

        "Sacudida / golpe brusco": 5
    };

    const MICHELIN_MERGE_SECONDS = {

        "Salida de carril": 40,

        "Colisión frontal": 20,

        "Distancia insuficiente": 60,

        "Uso del teléfono móvil": 180,

        "Bostezo (fatiga)": 300,

        "Sin cinturón de seguridad": 600

    };

    const CONFIG_EVENTOS = {

        // ===== Distracción =====

        "Uso del teléfono móvil": {
            severidad: 15,
            factorDeteccion: 1.00
        },

        "Distracción del conductor": {
            severidad: 10,
            factorDeteccion: 0.70
        },

        "Bostezo (fatiga)": {
            severidad: 7,
            factorDeteccion: 0.70
        },

        // ===== Cinturón =====

        "Sin cinturón de seguridad": {
            severidad: 12,
            factorDeteccion: 0.95
        },

        "Pasajero sin cinturón": {
            severidad: 7,
            factorDeteccion: 0.95
        },

        // ===== Riesgo de colisión =====

        "Colisión frontal": {
            severidad: 6,
            factorDeteccion: 0.95
        },

        "Distancia insuficiente": {
            severidad: 8,
            factorDeteccion: 0.60
        },

        "Salida de carril": {
            severidad: 8,
            factorDeteccion: 0.60
        },

        // ===== Maniobras =====

        "Aceleración": {
            severidad: 4,
            factorDeteccion: 1.00
        },

        "Desaceleración": {
            severidad: 4,
            factorDeteccion: 1.00
        },

        "Giro violento a la izquierda": {
            severidad: 3,
            factorDeteccion: 1.00
        },

        "Giro violento a la derecha": {
            severidad: 3,
            factorDeteccion: 1.00
        },

        // ===== Velocidad =====

        "Exceso de velocidad": {
            severidad: 12,
            factorDeteccion: 0.90
        },

        // ===== Impactos =====

        "Sacudida / golpe brusco": {
            severidad: 5,
            factorDeteccion: 0.90
        },

        "GSensor Regular": {
            severidad: 4,
            factorDeteccion: 0.90
        },

        "GSensor High": {
            severidad: 8,
            factorDeteccion: 0.95
        },

        // ===== Otros =====

        "Smoking": {
            severidad: 15,
            factorDeteccion: 1.00
        },

        "Alimentos y bebidas": {
            severidad: 2,
            factorDeteccion: 0.80
        }

    };

    const FACTOR_SCORE = {
        CLIENTE: 6,
        VEHICULO: 2
    };

    // ============================================================
    // PRESTADORES POR UNIDAD
    // ============================================================

    // Los nombres de prestadores y clientes no van en el código, para poder
    // compartirlo. Se cargan una vez desde el menú de Tampermonkey en QRBus.
    const DATOS_EMPRESA = GM_getValue("datosEmpresa", null) || {};
    const PRESTADORES_POR_UNIDAD = DATOS_EMPRESA.prestadoresPorUnidad || {};
    const CLIENTES_POR_BASE = DATOS_EMPRESA.clientesPorBase || {};

    function leerDatosEmpresa(texto) {

        const datos = JSON.parse(texto);

        for (const clave of ["prestadoresPorUnidad", "clientesPorBase"]) {

            const mapa = datos?.[clave];

            if (!mapa || typeof mapa !== "object" || Array.isArray(mapa) ||
                Object.values(mapa).some(v => typeof v !== "string")) {
                throw new Error(`falta "${clave}" o tiene un formato incorrecto`);
            }
        }

        return {
            prestadoresPorUnidad: datos.prestadoresPorUnidad,
            clientesPorBase: datos.clientesPorBase
        };
    }

    function abrirDatosEmpresa() {

        document.getElementById("qrbus-datos-empresa")?.remove();

        const dialogo = document.createElement("dialog");
        dialogo.id = "qrbus-datos-empresa";
        dialogo.style.cssText =
            "width:420px;padding:20px;border:0;border-radius:8px;" +
            "font:14px/1.5 Roboto,Arial,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.4)";
        dialogo.innerHTML = `
            <strong style="font-size:16px">Datos de la empresa</strong>
            <p data-estado role="status" style="margin:8px 0 14px"></p>
            <input type="file" accept=".json,application/json" aria-label="Archivo de datos de la empresa">
            <div style="margin-top:18px;text-align:right"><button type="button">Cerrar</button></div>`;

        const estado = dialogo.querySelector("[data-estado]");
        const cantidad = Object.keys(PRESTADORES_POR_UNIDAD).length;

        estado.textContent = cantidad
            ? `Hay ${cantidad} unidades cargadas. Elegí un archivo para reemplazarlas.`
            : "Elegí el archivo datos-empresa.json. Queda guardado solo en esta computadora.";

        dialogo.querySelector("button").onclick = () => dialogo.close();
        dialogo.addEventListener("close", () => dialogo.remove());

        dialogo.querySelector("input").onchange = async e => {
            try {
                const datos = leerDatosEmpresa(await e.target.files[0].text());
                await GM_setValue("datosEmpresa", datos);
                estado.textContent =
                    `Listo: ${Object.keys(datos.prestadoresPorUnidad).length} unidades cargadas. ` +
                    "Recargá QRBus con F5.";
            } catch (error) {
                estado.textContent = "No se pudo cargar el archivo: " + error.message + ".";
            }
        };

        document.body.append(dialogo);
        dialogo.showModal();
    }

    if (location.hostname.endsWith("qrbus.com.ar") && window.top === window) {
        GM_registerMenuCommand("Cargar datos de la empresa", abrirDatosEmpresa);
    }

    function calcularPuntosEventos(eventos) {

        const detalle = {};
        const contador = {};

        let puntos = 0;

        for (const evento of eventos) {

            contador[evento.tipo] = (contador[evento.tipo] || 0) + 1;

            const ocurrencia = contador[evento.tipo];

            const config = CONFIG_EVENTOS[evento.tipo] ?? {
                severidad: 3,
                factorDeteccion: 1
            };

            const peso =
                  config.severidad *
                  config.factorDeteccion;

            let multiplicador = 1;

            switch (ocurrencia) {

                case 1:
                    multiplicador = 1;
                    break;

                case 2:
                    multiplicador = 0.7;
                    break;

                case 3:
                    multiplicador = 0.5;
                    break;

                case 4:
                    multiplicador = 0.35;
                    break;

                default:
                    multiplicador = 0.2;
                    break;
            }

            const aporte = peso * multiplicador;

            puntos += aporte;

            detalle[evento.tipo] = (detalle[evento.tipo] || 0) + aporte;
        }

        return {
            puntos,
            detalle
        };
    }
    function calcularSafetyScore(
    eventos,
     cantidadServicios,
     factor = 2
    ) {

        const resultado = calcularPuntosEventos(eventos);

        const puntos = resultado.puntos;

        const servicios = Math.max(cantidadServicios, 1);

        const indice = puntos / servicios;

        let score = 100 - (indice * factor);

        score = Math.max(0, Math.min(100, score));

        log(
            `Safety Score -> Puntos: ${puntos.toFixed(2)} | Servicios: ${servicios} | Índice: ${indice.toFixed(2)} | Score: ${score.toFixed(0)}`
        );

        console.table(resultado.detalle);

        return {
            score: Math.round(score),
            indice,
            puntos
        };

    }

    function calcularSafetyScoreVehiculos(matcheados, servicios) {

        const vehiculos = {};

        // ============================================================
        // 1. CONTAR TODOS LOS SERVICIOS POR UNIDAD
        // ============================================================

        for (const servicio of servicios) {

            if (!servicio.unidad) continue;

            const unidad = servicio.unidad;

            if (!vehiculos[unidad]) {

                vehiculos[unidad] = {
                    eventos: [],
                    servicios: new Set(),
                    tipos: {}
                };

            }

            vehiculos[unidad].servicios.add(
                `${servicio.fecha}_${servicio.codigo}`
            );
        }


        // ============================================================
        // 2. ASOCIAR LOS EVENTOS A CADA UNIDAD
        // ============================================================

        for (const evento of matcheados) {

            if (!evento.servicio) continue;

            const unidad = evento.servicio.unidad;

            if (!vehiculos[unidad]) {

                vehiculos[unidad] = {
                    eventos: [],
                    servicios: new Set(),
                    tipos: {}
                };

            }

            vehiculos[unidad].eventos.push(evento);

            vehiculos[unidad].tipos[evento.tipo] =
                (vehiculos[unidad].tipos[evento.tipo] || 0) + 1;
        }

        console.log(
            "[DEBUG PRESTADORES] Servicios totales con cámara:",
            servicios.length
        );

        const serviciosConPrestador = servicios.filter(s => {
            const unidad = String(s.unidad || "");
            return Boolean(PRESTADORES_POR_UNIDAD[unidad]);
        });

        console.log(
            "[DEBUG PRESTADORES] Servicios con prestador:",
            serviciosConPrestador.length
        );

        console.log(
            "[DEBUG PRESTADORES] Servicios sin prestador:",
            servicios.length - serviciosConPrestador.length
        );

        console.table(
            servicios
            .filter(s => !PRESTADORES_POR_UNIDAD[String(s.unidad || "")])
            .reduce((acc, s) => {

                const unidad = String(s.unidad || "");

                const existente = acc.find(x => x.unidad === unidad);

                if (existente) {
                    existente.servicios++;
                } else {
                    acc.push({
                        unidad,
                        servicios: 1
                    });
                }

                return acc;

            }, [])
        );


        // ============================================================
        // 3. CALCULAR RANKING
        //    SOLO UNIDADES CON MÁS DE 20 SERVICIOS
        // ============================================================

        const ranking = [];

        for (const [unidad, datos] of Object.entries(vehiculos)) {

            const cantidadServicios = datos.servicios.size;

            // IMPORTANTE:
            // Solo entran unidades con MÁS de 15 servicios
            if (cantidadServicios <= 15) {
                continue;
            }


            // ========================================================
            // SAFETY SCORE
            // Se divide por TODOS los servicios realizados
            // ========================================================

            const scoring = calcularSafetyScore(
                datos.eventos,
                cantidadServicios,
                FACTOR_SCORE.VEHICULO
            );


            // ========================================================
            // EVENTO PRINCIPAL
            // ========================================================

            const eventoPrincipal =
                  Object.entries(datos.tipos)
            .sort((a, b) => b[1] - a[1])[0]?.[0] || "-";


            ranking.push({

                unidad,

                score: scoring.score,

                indice: scoring.indice,

                puntos: scoring.puntos,

                eventos: datos.eventos.length,

                servicios: cantidadServicios,

                eventoPrincipal

            });
        }


        // ============================================================
        // 4. ORDENAR DE MAYOR A MENOR SAFETY SCORE
        // ============================================================

        ranking.sort((a, b) => {

            if (b.score !== a.score) {
                return b.score - a.score;
            }

            // Desempate: más servicios primero
            return b.servicios - a.servicios;

        });


        console.log(
            "[QRBus Suite] Ranking vehículos:",
            ranking.length,
            "unidades con más de 10 servicios"
        );

        console.table(ranking);

        return ranking;
    }

    function calcularSafetyScoreVehiculosPorCliente(
    datosCliente,
     cameraStatus
    ) {

        const MIN_SERVICIOS_RANKING = 5;

        const vehiculos = {};

        // ============================================================
        // 1. UNIDADES QUE REALMENTE TIENEN CÁMARA
        //    (Michelin o Surfsight)
        // ============================================================

        const unidadesConCamara = new Set();

        const mapaMichelin =
              cameraStatus?.michelin?.mapa || {};

        const mapaSurfsight =
              cameraStatus?.surfsight?.mapa || {};

        Object.keys(mapaMichelin).forEach(unidad => {
            unidadesConCamara.add(String(unidad));
        });

        Object.keys(mapaSurfsight).forEach(unidad => {
            unidadesConCamara.add(String(unidad));
        });


        console.log(
            "[QRBus Suite] Unidades con cámara:",
            unidadesConCamara.size
        );


        // ============================================================
        // 2. SERVICIOS DEL CLIENTE POR UNIDAD
        // ============================================================

        for (const servicioKey of datosCliente.servicios) {

            const partes = String(servicioKey).split("|");

            if (partes.length < 3) continue;

            const unidad = String(partes[2]);

            if (!unidad) continue;

            // Solo unidades con cámara
            if (!unidadesConCamara.has(unidad)) {
                continue;
            }

            if (!vehiculos[unidad]) {

                vehiculos[unidad] = {
                    servicios: new Set(),
                    eventos: [],
                    tipos: {}
                };

            }

            vehiculos[unidad].servicios.add(servicioKey);
        }


        // ============================================================
        // 3. EVENTOS DEL CLIENTE POR UNIDAD
        // ============================================================

        for (const evento of datosCliente.eventos) {

            if (!evento.servicio) continue;

            const unidad = String(evento.servicio.unidad);

            if (!unidad) continue;

            // Solo unidades con cámara
            if (!unidadesConCamara.has(unidad)) {
                continue;
            }

            if (!vehiculos[unidad]) {

                vehiculos[unidad] = {
                    servicios: new Set(),
                    eventos: [],
                    tipos: {}
                };

            }

            vehiculos[unidad].eventos.push(evento);

            vehiculos[unidad].tipos[evento.tipo] =
                (vehiculos[unidad].tipos[evento.tipo] || 0) + 1;
        }


        // ============================================================
        // 4. GENERAR RANKING
        // ============================================================

        const ranking = [];

        for (const [unidad, datosUnidad] of Object.entries(vehiculos)) {

            const cantidadServicios =
                  datosUnidad.servicios.size;

            // Solo más de 15 servicios para ESTE cliente
            if (cantidadServicios <= MIN_SERVICIOS_RANKING) {
                continue;
            }

            const scoring = calcularSafetyScore(
                datosUnidad.eventos,
                cantidadServicios,
                FACTOR_SCORE.VEHICULO
            );

            const eventoPrincipal =
                  Object.entries(datosUnidad.tipos)
            .sort((a, b) => b[1] - a[1])[0]?.[0] || "-";

            ranking.push({

                unidad,

                score: scoring.score,

                indice: scoring.indice,

                puntos: scoring.puntos,

                eventos: datosUnidad.eventos.length,

                servicios: cantidadServicios,

                eventoPrincipal

            });
        }


        // ============================================================
        // 5. ORDENAR
        // ============================================================

        ranking.sort((a, b) => {

            if (b.score !== a.score) {
                return b.score - a.score;
            }

            return b.servicios - a.servicios;

        });

        console.log(
            "[QRBus Suite] Ranking por cliente:",
            ranking
        );

        return ranking;
    }
    // ============================================================
    // SAFETY SCORE POR PRESTADOR
    // ============================================================

    function calcularSafetyScorePrestadores(
    matcheados,
     servicios,
     cameraStatus
    ) {

        const MIN_SERVICIOS_PRESTADOR = 15;

        const prestadores = {};

        // ============================================================
        // 1. UNIDADES CON CÁMARA
        // ============================================================

        const unidadesConCamara = new Set();

        const mapaMichelin =
              cameraStatus?.michelin?.mapa || {};

        const mapaSurfsight =
              cameraStatus?.surfsight?.mapa || {};

        Object.keys(mapaMichelin).forEach(unidad => {
            unidadesConCamara.add(String(unidad));
        });

        Object.keys(mapaSurfsight).forEach(unidad => {
            unidadesConCamara.add(String(unidad));
        });


        // ============================================================
        // 2. CONTAR SERVICIOS CON CÁMARA POR PRESTADOR
        // ============================================================

        for (const servicio of servicios) {

            const unidad = String(servicio.unidad || "");

            if (!unidad) continue;

            // La unidad tiene que tener cámara
            if (!unidadesConCamara.has(unidad)) {
                continue;
            }

            const prestador =
                  PRESTADORES_POR_UNIDAD[unidad];

            // Si no tenemos asignado el prestador,
            // no podemos incluir la unidad.
            if (!prestador) {
                continue;
            }

            if (!prestadores[prestador]) {

                prestadores[prestador] = {
                    unidades: new Set(),
                    servicios: new Set(),
                    eventos: [],
                    tipos: {}
                };

            }

            prestadores[prestador].unidades.add(unidad);

            prestadores[prestador].servicios.add(
                `${servicio.fecha}_${servicio.codigo}_${unidad}`
            );
        }


        // ============================================================
        // 3. ASOCIAR EVENTOS AL PRESTADOR
        // ============================================================

        for (const evento of matcheados) {

            if (!evento.servicio) continue;

            const unidad =
                  String(evento.servicio.unidad || "");

            if (!unidad) continue;

            // Solo unidades con cámara
            if (!unidadesConCamara.has(unidad)) {
                continue;
            }

            const prestador =
                  PRESTADORES_POR_UNIDAD[unidad];

            if (!prestador) {
                continue;
            }

            if (!prestadores[prestador]) {

                prestadores[prestador] = {
                    unidades: new Set(),
                    servicios: new Set(),
                    eventos: [],
                    tipos: {}
                };

            }

            prestadores[prestador].unidades.add(unidad);

            prestadores[prestador].eventos.push(evento);

            prestadores[prestador].tipos[evento.tipo] =
                (prestadores[prestador].tipos[evento.tipo] || 0) + 1;
        }


        // ============================================================
        // 4. CALCULAR SAFETY SCORE
        // ============================================================

        const ranking = [];

        for (const [prestador, datos] of Object.entries(prestadores)) {

            const cantidadServicios =
                  datos.servicios.size;

            // Solo prestadores con más de 15 servicios
            if (cantidadServicios <= MIN_SERVICIOS_PRESTADOR) {
                continue;
            }

            const scoring = calcularSafetyScore(
                datos.eventos,
                cantidadServicios,
                FACTOR_SCORE.CLIENTE
            );

            const eventoPrincipal =
                  Object.entries(datos.tipos)
            .sort((a, b) => b[1] - a[1])[0]?.[0] || "-";

            ranking.push({

                prestador,

                unidades: datos.unidades.size,

                servicios: cantidadServicios,

                eventos: datos.eventos.length,

                score: scoring.score,

                indice: scoring.indice,

                puntos: scoring.puntos,

                eventoPrincipal

            });
        }


        // ============================================================
        // 5. ORDENAR POR SAFETY SCORE
        // ============================================================

        ranking.sort((a, b) => {

            if (b.score !== a.score) {
                return b.score - a.score;
            }

            return b.servicios - a.servicios;

        });


        console.log(
            "[QRBus Suite] Ranking Safety Score por prestador:",
            ranking
        );

        console.table(ranking);

        return ranking;
    }

    // Posibles nombres del campo id en los dispositivos Surfsight. Como
    // no tenemos confirmado cuál usa la API real, probamos varios en
    // orden; si ninguno aparece, se loguea el objeto crudo para poder
    // identificar el campo correcto a simple vista.
    const SURFSIGHT_ID_FIELDS = ["imei", "id", "deviceId", "device_id", "uuid", "assetId"];

    // ============================================================
    // GUARD ANTI DOBLE-EJECUCIÓN
    // ============================================================

    if (window.__qrbusSuiteRunning) {
        console.warn("[QRBus Suite] Ya hay una instancia corriendo, se aborta esta.");
        return;
    }
    window.__qrbusSuiteRunning = true;

    function log(...a) { console.log("[QRBus Suite]", ...a); }
    function debugLog(...a) { if (CONFIG.debug) console.log("[QRBus Suite][debug]", ...a); }
    function warn(...a) { console.warn("[QRBus Suite]", ...a); }
    function error(...a) { console.error("[QRBus Suite]", ...a); }

    function instalarCapturaTokenSurfsight() {

        if (!location.hostname.includes("app.surfsight.net")) return;

        window.addEventListener("message", evento => {

            if (evento.source !== window ||
                evento.origin !== location.origin ||
                evento.data?.tipo !== "QRBUS_SURFSIGHT_AUTH") {
                return;
            }

            const token = String(evento.data.token || "")
            .trim()
            .replace(/^Bearer\s+/i, "");

            if (token.length < 20 || tokenSurfsightVencido(token)) {
                return;
            }

            Promise.resolve(
                GM_setValue("surfsightTokenCapturado", token)
            ).catch(e => {
                warn(
                    "No se pudo guardar el token capturado de Surfsight:",
                    e.message
                );
            });

        });

        const codigoPagina = function() {

            if (window.__qrbusCapturaAuthInstalada) return;
            window.__qrbusCapturaAuthInstalada = true;

            const publicar = (url, authorization) => {

                if (!String(url || "").includes("api-prod.surfsight.net") ||
                    typeof authorization !== "string") {
                    return;
                }

                window.postMessage({
                    tipo: "QRBUS_SURFSIGHT_AUTH",
                    token: authorization
                }, location.origin);
            };

            const fetchOriginal = window.fetch;

            if (typeof fetchOriginal === "function") {

                window.fetch = function(input, init) {

                    try {
                        const url = typeof input === "string"
                        ? input
                        : input?.url;

                        const headers = new Headers(
                            init?.headers ?? input?.headers ?? {}
                        );

                        publicar(url, headers.get("Authorization"));
                    } catch (e) {}

                    return fetchOriginal.apply(window, arguments);
                };
            }

            const xhrProto = window.XMLHttpRequest?.prototype;

            if (xhrProto) {

                const openOriginal = xhrProto.open;
                const setHeaderOriginal = xhrProto.setRequestHeader;
                const sendOriginal = xhrProto.send;

                xhrProto.open = function(method, url) {
                    this.__qrbusUrl = url;
                    return openOriginal.apply(this, arguments);
                };

                xhrProto.setRequestHeader = function(nombre, valor) {
                    if (String(nombre).toLowerCase() === "authorization") {
                        this.__qrbusAuthorization = valor;
                    }
                    return setHeaderOriginal.apply(this, arguments);
                };

                xhrProto.send = function() {
                    publicar(
                        this.__qrbusUrl,
                        this.__qrbusAuthorization
                    );
                    return sendOriginal.apply(this, arguments);
                };
            }
        };

        try {
            const script = document.createElement("script");
            script.textContent = `;(${codigoPagina.toString()})();`;
            (document.documentElement || document.head).appendChild(script);
            script.remove();
        } catch (e) {
            warn(
                "No se pudo instalar la captura de autenticación de Surfsight:",
                e.message
            );
        }
    }

    instalarCapturaTokenSurfsight();

    // ============================================================
    // FUNCIONES AUXILIARES DE SESIÓN
    // ============================================================

    function obtenerTokenMichelin() {
        const token = localStorage.getItem("AUTH_TOKEN");
        if (!token) throw new Error("No se encontró AUTH_TOKEN.");
        return token;
    }

    function obtenerHeadersMichelin() {
        return {
            "Content-Type": "application/json",
            "_appid": CONFIG.appId,
            "_langtype": CONFIG.lang,
            "_tenantid": CONFIG.tenantId,
            "_token": obtenerTokenMichelin()
        };
    }

    function tokenSurfsightVencido(token) {

        const partes = token.split(".");
        if (partes.length !== 3) return false;

        try {
            let base64 = partes[1]
            .replace(/-/g, "+")
            .replace(/_/g, "/");

            base64 += "=".repeat((4 - base64.length % 4) % 4);

            const payload = JSON.parse(
                decodeURIComponent(
                    atob(base64)
                    .split("")
                    .map(c =>
                         "%" + c.charCodeAt(0)
                         .toString(16)
                         .padStart(2, "0")
                        )
                    .join("")
                )
            );

            return Boolean(
                payload?.exp && Date.now() >= payload.exp * 1000
            );

        } catch (e) {
            return false;
        }
    }

    function extraerTokensSurfsight(valor, encontrados) {

        if (typeof valor === "string") {

            const token = valor.trim().replace(/^Bearer\s+/i, "");

            if (token.length >= 20 && !tokenSurfsightVencido(token)) {
                encontrados.add(token);
            }

            return;
        }

        if (!valor || typeof valor !== "object") return;

        for (const [clave, contenido] of Object.entries(valor)) {
            if (/^(token|access_?token|jwt|authorization)$/i.test(clave)) {
                extraerTokensSurfsight(contenido, encontrados);
            }
        }
    }

    async function obtenerSurfsightTokens() {

        const encontrados = new Set();
        const tokensDeVideo = new Set();
        const almacenes = [localStorage, sessionStorage];
        const leer = (almacen, clave) => {
            try {
                const crudo = almacen.getItem(clave);
                if (!crudo) return null;
                try { return JSON.parse(crudo); } catch (_) { return crudo; }
            } catch (_) {
                return null;
            }
        };

        // La sesión actual usa auth_user.token. La clave antigua puede conservar
        // un token diferente, aunque la página haya iniciado sesión correctamente.
        for (const almacen of almacenes) {
            const sesion = leer(almacen, "auth_user");
            extraerTokensSurfsight(sesion?.token, encontrados);
            extraerTokensSurfsight(sesion?.userMediaAccessToken, tokensDeVideo);
            extraerTokensSurfsight(
                leer(almacen, "apiprodsurfsightnet-userMediaAccessToken"),
                tokensDeVideo
            );
        }

        for (const almacen of almacenes) {
            extraerTokensSurfsight(
                leer(almacen, "apiprodsurfsightnet-userToken"),
                encontrados
            );
        }

        // El capturado es un respaldo: puede provenir de una petición rechazada
        // o de la API de video, y no debe desplazar la sesión actual.
        extraerTokensSurfsight(
            await GM_getValue("surfsightTokenCapturado", null),
            encontrados
        );
        for (const token of tokensDeVideo) encontrados.delete(token);

        if (encontrados.size === 0) {
            throw new Error(
                "No se encontró el token de acceso de Surfsight. Iniciá sesión en app.surfsight.net."
            );
        }

        return [...encontrados];
    }

    function obtenerSurfsightOrganization() {

        const clave = "apiprodsurfsightnet-userOrganization";
        const crudo =
              sessionStorage.getItem(clave) ??
              localStorage.getItem(clave);

        const org = crudo ? JSON.parse(crudo) : null;
        if (!org?.id) throw new Error("No se encontró la organización de Surfsight.");
        return org;
    }

    function extraerCodigoVehiculo(vehicleNumber) {
        if (!vehicleNumber) return { codigo: null, motivo: "sin nombre/identificador" };
        const match = vehicleNumber.match(/^\d+/);
        if (!match) return { codigo: null, motivo: `formato inesperado: "${vehicleNumber}"` };
        return { codigo: match[0], motivo: null };
    }

    function obtenerIdDispositivoSurfsight(device) {
        for (const campo of SURFSIGHT_ID_FIELDS) {
            if (device[campo] != null) return device[campo];
        }
        return null;
    }

    // ============================================================
    // STORAGE (compartido de verdad: un solo script, un solo namespace)
    // ============================================================

    class Storage {

        static async obtenerTodo() {
            return await GM_getValue("cameraStatus", {});
        }

        static async guardar(proveedor, mapa) {
            const datos = await this.obtenerTodo();
            datos[proveedor] = { fecha: Date.now(), mapa };
            await GM_setValue("cameraStatus", datos);
            log(`${proveedor}: mapa guardado.`);
        }

        static async obtener(proveedor) {
            const datos = await this.obtenerTodo();
            return datos[proveedor] ?? null;
        }

        static esDesactualizado(registro) {
            if (!registro?.fecha) return true;
            return (Date.now() - registro.fecha) > CONFIG.staleThresholdMs;
        }

        static async guardarError(proveedor, mensaje) {
            const datos = await GM_getValue("cameraErrors", {});
            datos[proveedor] = { fecha: Date.now(), mensaje };
            await GM_setValue("cameraErrors", datos);
        }

        static async limpiarError(proveedor) {
            const datos = await GM_getValue("cameraErrors", {});
            if (datos[proveedor]) {
                delete datos[proveedor];
                await GM_setValue("cameraErrors", datos);
            }
        }

        static async obtenerError(proveedor) {
            const datos = await GM_getValue("cameraErrors", {});
            return datos[proveedor] ?? null;
        }

        static async guardarTokens(proveedor, datos) {

            const todos = await GM_getValue(
                "cameraTokens",
                {}
            );

            todos[proveedor] = {
                fecha: Date.now(),
                ...datos
            };

            await GM_setValue(
                "cameraTokens",
                todos
            );
        }

    }

    // ============================================================
    // MICHELIN — estado de cámaras (para los leds en QRBus)
    // ============================================================

    class MichelinAPI {

        constructor() {
            this.vehiculos = [];
            this.estados = [];
            this.mapa = {};
        }

        async init() {

            try {
                await Storage.guardarTokens("michelin", {
                    token: obtenerTokenMichelin(),
                    tenantId: CONFIG.tenantId,
                    appId: CONFIG.appId,
                    lang: CONFIG.lang
                });
            } catch (e) {
                warn("No se pudo guardar el token de Michelin:", e.message);
            }

            await this.obtenerVehiculos();
            await this.obtenerEstados();
            await this.crearMapa();
            await Storage.limpiarError("michelin");

        }

        async obtenerVehiculos() {

            const respuesta = await fetch(CONFIG.vehicleEndpoint, {
                method: "POST",
                headers: obtenerHeadersMichelin(),
                body: JSON.stringify({
                    fields: "deviceLabel", page: 1, pageSize: 100000000,
                    queryBindingTime: 0, queryDeviceStatus: 0
                })
            });

            if (!respuesta.ok) {
                if (respuesta.status === 401 || respuesta.status === 403) {
                    throw new Error("Token de Michelin vencido o inválido.");
                }
                throw new Error(`No fue posible obtener los vehículos (status ${respuesta.status}).`);
            }

            const json = await respuesta.json();
            this.vehiculos = json.data?.list ?? [];

        }

        async obtenerEstados() {

            const respuesta = await fetch(CONFIG.estadoEndpoint, {
                method: "POST",
                headers: obtenerHeadersMichelin(),
                body: "{}"
            });

            if (!respuesta.ok) {
                throw new Error(
                    `No fue posible obtener el estado de las cámaras (${respuesta.status})`
                );
            }

            const json = await respuesta.json();

            this.estados = json.data ?? {};

        }

        async crearMapa() {

            const mapaEstados = {};

            for (const devices of Object.values(this.estados)) {

                for (const [deviceId, estados] of Object.entries(devices)) {

                    mapaEstados[deviceId] = estados.split(",");

                }

            }

            this.mapa = {};

            for (const vehiculo of this.vehiculos) {

                const { codigo, motivo } = extraerCodigoVehiculo(vehiculo.vehicleNumber);
                if (!codigo) {
                    warn(`Vehículo Michelin sin código matcheable (${motivo}). vehicleId=${vehiculo.vehicleId}`);
                    continue;
                }

                if (this.mapa[codigo]) {
                    warn(`Código de vehículo Michelin duplicado: "${codigo}". Se pisa "${this.mapa[codigo].nombre}" con "${vehiculo.vehicleNumber}" (vehicleId=${vehiculo.vehicleId}). Revisar carga de datos en Michelin.`);
                }

                const estados = mapaEstados[vehiculo.deviceId] || [];

                this.mapa[codigo] = {

                    codigo,

                    nombre: vehiculo.vehicleNumber,

                    online: estados.includes("1001")

                };

            }

            await Storage.guardar("michelin", this.mapa);

        }

    }

    // ============================================================
    // SURFSIGHT — estado de cámaras + lista de dispositivos con id
    // ============================================================

    class SurfsightAPI {

        constructor() {
            this.mapa = {};
        }

        async init() {

            const org = obtenerSurfsightOrganization();
            const tokens = await obtenerSurfsightTokens();
            const url = `${CONFIG.surfsightEndpoint}/${org.id}/devices?name=`;

            let token = null;
            let respuesta = null;

            for (const candidato of tokens) {

                const intento = await fetch(url, {
                    headers: {
                        Authorization: "Bearer " + candidato
                    }
                });

                if (intento.status !== 401 && intento.status !== 403) {
                    token = candidato;
                    respuesta = intento;
                    break;
                }
            }

            if (!respuesta) {
                throw new Error(
                    "Surfsight rechazó todos los tokens disponibles (401/403)."
                );
            }

            if (!respuesta.ok) {
                throw new Error(`No fue posible obtener los dispositivos (status ${respuesta.status}).`);
            }

            try {
                await Storage.guardarTokens("surfsight", {
                    token,
                    orgId: org.id
                });
            } catch (e) {
                warn("No se pudo guardar el token de Surfsight:", e.message);
            }

            const json = await respuesta.json();

            this.mapa = {};
            const dispositivos = [];
            let avisadoSinId = false;
            let avisadoAmbiguo = false;

            for (const device of json.data) {

                const { codigo, motivo } = extraerCodigoVehiculo(device.name);

                if (!codigo) {
                    debugLog(`Dispositivo Surfsight sin código matcheable (${motivo}). device=${device.name}`);
                    continue;
                }

                this.mapa[codigo] = {
                    codigo, nombre: device.name, status: device.status,
                    online: device.status !== "offline"
                };

                // Si el device trae más de un campo candidato poblado, no sabemos con
                // certeza cuál es el id real que espera el endpoint de eventos. Se avisa
                // una sola vez para no inundar la consola, pero es señal de que conviene
                // confirmar el campo correcto en devtools y hardcodearlo en
                // SURFSIGHT_ID_FIELDS en vez de confiar en el orden de la lista.
                const candidatosPresentes = SURFSIGHT_ID_FIELDS.filter(campo => device[campo] != null);

                if (candidatosPresentes.length > 1 && !avisadoAmbiguo) {
                    warn(
                        `Dispositivo Surfsight con más de un campo id posible (${candidatosPresentes.join(", ")}). ` +
                        `Se está usando "${candidatosPresentes[0]}", pero no hay certeza de que sea el correcto. ` +
                        "Confirmar en devtools cuál usa realmente el endpoint de eventos. Objeto crudo:",
                        device
                    );
                    avisadoAmbiguo = true;
                }

                const id = obtenerIdDispositivoSurfsight(device);

                if (id != null) {

                    dispositivos.push({ id, codigo, nombre: device.name });

                } else if (!avisadoSinId) {

                    // Solo logueamos el objeto completo una vez, para no
                    // inundar la consola con 200 devices repetidos.
                    warn(
                        "Ningún campo conocido (" + SURFSIGHT_ID_FIELDS.join(", ") + ") tiene id en los " +
                        "dispositivos Surfsight. Objeto crudo del primer dispositivo, para identificar " +
                        "el campo correcto:",
                        device
                    );
                    avisadoSinId = true;

                }

            }

            await Storage.guardar("surfsight", this.mapa);
            await GM_setValue("surfsightDevices", { fecha: Date.now(), dispositivos });
            await Storage.limpiarError("surfsight");

            log(`Mapa Surfsight actualizado (${dispositivos.length} dispositivos con id, de ${json.data.length} totales).`);

        }

    }

    // ============================================================
    // QRBUS UI — leds de estado de cámara en la tabla
    // ============================================================

    class QRBusUI {

        static observer = null;

        static async init() {

            agregarEstilosLeds();

            const michelin = await Storage.obtener("michelin");
            const surfsight = await Storage.obtener("surfsight");
            const errorMichelin = await Storage.obtenerError("michelin");
            const errorSurfsight = await Storage.obtenerError("surfsight");

            try {
                localStorage.setItem("qrbusCameraStatus", JSON.stringify({ michelin, surfsight }));
            } catch (e) {
                warn("No se pudo espejar cameraStatus en localStorage:", e);
            }

            if (!michelin && !surfsight) return;

            const michelinDesactualizado = Storage.esDesactualizado(michelin);
            const surfsightDesactualizado = Storage.esDesactualizado(surfsight);

            const celdas = document.querySelectorAll("td.mat-column-identificador");

            QRBusUI.observer?.disconnect();

            try {

                for (const celda of celdas) {

                    const codigo = celda.textContent.trim();

                    let estado = null, proveedor = null, desactualizado = false, errorProveedor = null;

                    if (michelin?.mapa?.[codigo]) {
                        estado = michelin.mapa[codigo]; proveedor = "Michelin";
                        desactualizado = michelinDesactualizado; errorProveedor = errorMichelin;
                    } else if (surfsight?.mapa?.[codigo]) {
                        estado = surfsight.mapa[codigo]; proveedor = "Surfsight";
                        desactualizado = surfsightDesactualizado; errorProveedor = errorSurfsight;
                    }

                    let titulo = "Sin cámara";
                    let claseEstado = "qrbus-camera-none";

                    if (estado) {

                        titulo = proveedor === "Michelin"
                            ? (estado.online ? `Michelin: online (señal ${estado.signalStrength})` : "Michelin: offline")
                        : `${proveedor}: ${estado.status}`;

                        if (errorProveedor) {
                            claseEstado = "qrbus-camera-error";
                            titulo += ` — ${proveedor} sin actualizar: ${errorProveedor.mensaje}`;
                        } else if (desactualizado) {
                            claseEstado = "qrbus-camera-stale";
                            titulo += " — dato desactualizado, verificar";
                        } else if (estado.online) {
                            claseEstado = "qrbus-camera-online";
                        } else {
                            claseEstado = "qrbus-camera-offline";
                        }

                    }

                    // Si el led ya existe se actualiza, para que siga el estado de la
                    // cámara aunque QRBus no vuelva a dibujar la fila.
                    const led = celda.querySelector(".qrbus-camera-led") ||
                          document.createElement("span");
                    const clase = `qrbus-camera-led ${claseEstado}`;

                    if (led.className !== clase) led.className = clase;
                    if (led.title !== titulo) led.title = titulo;

                    const destino = QRBusUI.obtenerRecuadro(celda, codigo);
                    if (led.parentElement !== destino) destino.prepend(led);

                }

            } finally {
                QRBusUI.reconectarObserver();
            }

        }

        // El recuadro cambia de clase según el estado del servicio (confirmado,
        // asignado, finalizado...). Se usa el elemento que contiene el interno.
        static obtenerRecuadro(celda, codigo) {

            const confirmado = celda.querySelector(".confirmado");
            if (confirmado) return confirmado;

            const textos = document.createTreeWalker(celda, NodeFilter.SHOW_TEXT);

            while (codigo && textos.nextNode()) {
                if (textos.currentNode.data.trim() === codigo) {
                    return textos.currentNode.parentElement;
                }
            }

            return celda;
        }

        static reconectarObserver() {
            if (!QRBusUI.observer) return;
            QRBusUI.observer.observe(QRBusUI.obtenerContenedor(), { childList: true, subtree: true });
        }

        static obtenerContenedor() {
            const tabla = document.querySelector("table");
            if (tabla?.closest("mat-card, .mat-card, main, [role='main']")) {
                return tabla.closest("mat-card, .mat-card, main, [role='main']");
            }
            return document.body;
        }

        static observarTabla() {

            let timeout = null;
            const contenedor = QRBusUI.obtenerContenedor();

            QRBusUI.observer = new MutationObserver((mutaciones) => {

                const relevante = mutaciones.some(m => m.addedNodes.length > 0 || m.removedNodes.length > 0);
                if (!relevante) return;

                clearTimeout(timeout);
                timeout = setTimeout(async () => {
                    try {
                        QRBusUI.observer.disconnect();
                        await QRBusUI.init();
                    } catch (e) {
                        error("Error al refrescar la UI de QRBus:", e);
                        QRBusUI.reconectarObserver();
                    }
                }, 300);

            });

            QRBusUI.observer.observe(contenedor, { childList: true, subtree: true });

        }

    }


    function agregarEstilosLeds() {

        if (document.getElementById("qrbus-camera-style")) return;

        const style = document.createElement("style");
        style.id = "qrbus-camera-style";
        style.textContent = `
.qrbus-camera-led{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:8px;vertical-align:middle;box-shadow:0 0 3px rgba(0,0,0,.35);flex-shrink:0;}
.qrbus-camera-online{background:#2e7d32;}
.qrbus-camera-offline{background:#757575;}
.qrbus-camera-none{background:#d32f2f;}
.qrbus-camera-stale{background:#f9a825;}
.qrbus-camera-error{background:#6a1b9a;box-shadow:0 0 4px rgba(106,27,154,.7);}
`;
        document.head.appendChild(style);

    }

    // ============================================================
    // DASHBOARD — GM_xmlhttpRequest + tokens guardados
    // ============================================================

    function gmRequest(detalles) {
        return new Promise((resolve, reject) => {
            debugLog("Usando GM_xmlhttpRequest:", typeof GM_xmlhttpRequest);

            GM_xmlhttpRequest({
                ...detalles,

                anonymous: false,
                timeout: 120000,

                onload: (r) => resolve(r),

                onerror: (err) => {
                    warn("GM ERROR:", err);
                    reject(new Error(`Error de red: ${JSON.stringify(err)}`));
                },

                ontimeout: () => {
                    warn("GM TIMEOUT");
                    reject(new Error("Timeout"));
                }
            });
        });
    }

    async function pool(items, concurrencia, worker) {

        const resultados = new Array(items.length);
        let indice = 0;

        async function tomarSiguiente() {
            while (indice < items.length) {
                const miIndice = indice++;
                try {
                    resultados[miIndice] = await worker(items[miIndice], miIndice);
                } catch (e) {
                    resultados[miIndice] = { error: e };
                }
            }
        }

        await Promise.all(
            Array.from({ length: Math.min(concurrencia, items.length) }).map(tomarSiguiente)
        );

        return resultados;

    }

    // Rango del mes en curso, usando siempre componentes de fecha LOCALES para
    // construir, iterar y formatear. Antes se mezclaba new Date(local) para
    // construir con setUTCDate()/toISOString() para iterar y leer, lo cual es
    // frágil ante cambios de huso horario. Ahora todo es local de punta a punta.
    let rangoDashboard = null;

    function obtenerRangoDelMes() {

        if (rangoDashboard) {
            return rangoDashboard;
        }

        const ahora = new Date();
        const inicio = new Date(ahora.getFullYear(), ahora.getMonth(), 1, 0, 0, 0, 0);

        return {
            inicio,
            fin: ahora
        };

    }

    function formatearFechaISO(date) {
        const pad = (n) => String(n).padStart(2, "0");
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    }

    async function obtenerServiciosDelMes(onProgreso) {

        let datosUsuario = null;
        try {
            datosUsuario = JSON.parse(localStorage.getItem("QrBusWebey2g6dsks"));
        } catch (e) {}

        if (!datosUsuario?.token) {
            throw new Error("No se encontró la sesión de QRBus. Recargá la página e iniciá sesión.");
        }

        const { inicio, fin } = rangoDashboard || obtenerRangoDelMes();
        const dias = [];
        const fechaActual = new Date(inicio);

        while (fechaActual <= fin) {
            dias.push({
                fecha: new Date(fechaActual),
                fechaISO: formatearFechaISO(fechaActual)
            });
            fechaActual.setDate(fechaActual.getDate() + 1);
        }

        let completados = 0;

        const resultados = await pool(
            dias,
            CONFIG.qrbusConcurrencia,
            async ({ fecha, fechaISO }) => {

                try {

                    const respuesta = await fetch(CONFIG.qrbusServiciosEndpoint, {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json",
                            "Authorization": datosUsuario.token
                        },
                        body: JSON.stringify({ fecha: fecha.toISOString() })
                    });

                    if (!respuesta.ok) {
                        warn(`QRBus: día ${fechaISO} devolvió status ${respuesta.status}, se omite.`);
                        return [];
                    }

                    const datos = await respuesta.json();

                    return Array.isArray(datos)
                        ? datos.map(asig => ({ ...asig, FECHA_SERVICIO: fechaISO }))
                    : [];

                } catch (e) {
                    warn(`QRBus: error en el día ${fechaISO}:`, e.message);
                    return [];

                } finally {
                    completados++;
                    onProgreso?.(`Servicios QRBus: ${completados} de ${dias.length} días...`);
                }

            }
        );

        return resultados.flatMap(resultado => Array.isArray(resultado) ? resultado : []);

    }

    function combinarFechaHora(fechaYMD, horario) {

        if (!fechaYMD || !horario) return null;

        if (typeof horario === "string" && (horario.includes("T") || horario.includes(" "))) {
            const d = new Date(horario);
            if (!isNaN(d)) return d;
        }

        const match = String(horario).match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);

        if (match) {
            const [, hh, mm, ss] = match;
            const [y, m, d] = fechaYMD.split("-").map(Number);
            return new Date(y, m - 1, d, Number(hh), Number(mm), Number(ss || 0));
        }

        return null;

    }

    function obtenerCliente(asig) {

        const cliente = asig.CLIENTE_NOMBRE || "(sin cliente)";
        const base = (asig.BASE_DESTINO_NOMBRE || "").trim().toUpperCase();

        // Algunas bases de destino se muestran como un cliente aparte.
        if (Object.hasOwn(CLIENTES_POR_BASE, base)) {
            return CLIENTES_POR_BASE[base];
        }

        return cliente;
    }


    function normalizarServicio(asig) {

        const unidad = asig.IDENTIFICADOR != null ? String(asig.IDENTIFICADOR) : null;
        if (!unidad) return null;

        const horaInicio = combinarFechaHora(asig.FECHA_SERVICIO, asig.PARADA_INICIAL_HORARIO);
        let horaFin = combinarFechaHora(asig.FECHA_SERVICIO, asig.PARADA_FINAL_HORARIO);

        if (!horaInicio || !horaFin) return null;

        if (horaFin < horaInicio) {
            horaFin = new Date(horaFin.getTime() + 24 * 60 * 60 * 1000);
        }

        return {
            unidad,
            cliente: obtenerCliente(asig),
            nombre: asig.NOMBRE || "",
            codigo: asig.CODIGO || "",
            chofer: asig.CHOFER || "(Sin chofer)",
            fecha: asig.FECHA_SERVICIO,
            horaInicio,
            horaFin
        };

    }

    function crearTramosMichelin(inicio, fin) {

        const tramos = [];
        const cursor = new Date(inicio);

        cursor.setHours(0, 0, 0, 0);

        while (cursor <= fin) {

            const finTramo = new Date(cursor);
            finTramo.setDate(finTramo.getDate() + CONFIG.michelinDiasPorTramo - 1);
            finTramo.setHours(23, 59, 59, 999);

            tramos.push({
                inicio: new Date(cursor),
                fin: finTramo > fin ? new Date(fin) : finTramo
            });

            cursor.setDate(cursor.getDate() + CONFIG.michelinDiasPorTramo);

        }

        return tramos;

    }

    function dividirTramoMichelin(tramo) {

        const inicio = new Date(tramo.inicio);
        inicio.setHours(0, 0, 0, 0);

        const fin = new Date(tramo.fin);
        fin.setHours(23, 59, 59, 999);

        const totalDias = Math.floor((fin - inicio) / 86400000) + 1;

        if (totalDias <= 1) {
            return null;
        }

        const finPrimerTramo = new Date(inicio);
        finPrimerTramo.setDate(finPrimerTramo.getDate() + Math.floor(totalDias / 2) - 1);
        finPrimerTramo.setHours(23, 59, 59, 999);

        const inicioSegundoTramo = new Date(finPrimerTramo);
        inicioSegundoTramo.setDate(inicioSegundoTramo.getDate() + 1);
        inicioSegundoTramo.setHours(0, 0, 0, 0);

        return [
            { inicio, fin: finPrimerTramo },
            { inicio: inicioSegundoTramo, fin }
        ];

    }

    async function obtenerEventosMichelinTramo(tramo, onProgreso, etiqueta) {

        try {
            return await obtenerEventosMichelinPaginado(onProgreso, tramo);

        } catch (errorMichelin) {

            const tramosDivididos =
                  errorMichelin.code === "MICHELIN_RPC_11006"
            ? dividirTramoMichelin(tramo)
            : null;

            if (!tramosDivididos) {
                throw errorMichelin;
            }

            warn(`Michelin sigue rechazando el tramo ${etiqueta}. Se divide en dos rangos más cortos.`);
            onProgreso?.(`Michelin: ajustando el tramo ${etiqueta}...`);

            const primerResultado = await obtenerEventosMichelinTramo(
                tramosDivididos[0],
                onProgreso,
                `${etiqueta}.1`
            );
            const segundoResultado = await obtenerEventosMichelinTramo(
                tramosDivididos[1],
                onProgreso,
                `${etiqueta}.2`
            );

            if (primerResultado.sinToken || segundoResultado.sinToken) {
                return { eventos: [], sinToken: true };
            }

            return {
                eventos: [
                    ...primerResultado.eventos,
                    ...segundoResultado.eventos
                ],
                sinToken: false
            };

        }

    }

    async function obtenerEventosMichelin(onProgreso) {

        const { inicio, fin } = rangoDashboard || obtenerRangoDelMes();
        const tramos = crearTramosMichelin(inicio, fin);
        const eventos = [];

        for (const [indice, tramo] of tramos.entries()) {

            onProgreso?.(
                `Michelin: tramo ${indice + 1} de ${tramos.length} ` +
                `(${formatearFechaISO(tramo.inicio)} a ${formatearFechaISO(tramo.fin)})...`
            );

            const resultado = await obtenerEventosMichelinTramo(
                tramo,
                onProgreso,
                `${indice + 1}/${tramos.length}`
            );

            if (resultado.sinToken) {
                return resultado;
            }

            eventos.push(...resultado.eventos);

        }

        return {
            eventos: consolidarEventosMichelin(eventos),
            sinToken: false
        };

    }

    async function obtenerEventosMichelinPaginado(onProgreso, rango = null) {

        debugLog("Entró a obtenerEventosMichelin");

        const tokens = await GM_getValue("cameraTokens", {});
        const tokenInfo = tokens.michelin;

        if (!tokenInfo?.token) {
            warn("No hay token de Michelin guardado.");
            return { eventos: [], sinToken: true };
        }

        const { inicio, fin } = rango || rangoDashboard || obtenerRangoDelMes();
        const startTime = Math.floor(inicio.getTime() / 1000);
        const endTime = Math.floor(fin.getTime() / 1000);

        const eventos = [];
        let page = 1, hasNextPage = true;
        let totalPaginas = null;

        while (hasNextPage) {

            debugLog("Página", page);

            onProgreso?.(
                totalPaginas
                ? `Eventos Michelin: página ${page} de ${totalPaginas}...`
                : `Eventos Michelin: página ${page}...`
            );

            let respuesta;
            let intento = 1;
            const MAX_INTENTOS = CONFIG.michelinMaxIntentosPorDia;
            let agotadoPorReintentos = false;

            while (true) {

                if (intento > MAX_INTENTOS) {
                    warn(`No se pudo descargar la página ${page} después de ${MAX_INTENTOS} intentos.`);
                    agotadoPorReintentos = true;
                    break;
                }

                respuesta = await gmRequest({
                    method: "POST",
                    url: CONFIG.michelinAlarmEndpoint,
                    headers: {
                        "Content-Type": "application/json",
                        "_appid": tokenInfo.appId || CONFIG.appId,
                        "_langtype": tokenInfo.lang || CONFIG.lang,
                        "_tenantid": tokenInfo.tenantId || CONFIG.tenantId,
                        "_token": tokenInfo.token
                    },
                    data: JSON.stringify({
                        page: String(page),
                        pageSize: CONFIG.pageSizeMichelin,
                        labelIds: "",
                        fields: "vehicle",
                        includeSubFleet: "1",
                        alarmTypes: "56000,56001,56002,56003,56004,56005,56006,56009,56010,56016",
                        handleStatus: null,
                        startTime: String(startTime),
                        endTime: String(endTime),
                        mosaicFlag: 0
                    })
                });

                let prueba;

                try {
                    prueba = JSON.parse(respuesta.responseText);
                } catch {
                    break;
                }

                // Si respondió correctamente, seguimos
                if (respuesta.status === 200 && prueba.code === 200) {
                    break;
                }

                // Si NO es el 11006, dejamos que el código de abajo lo procese
                if (prueba.code !== 11006) {
                    break;
                }

                if (intento >= MAX_INTENTOS) {
                    agotadoPorReintentos = true;
                    break;
                }

                warn(`Michelin devolvió RPC 11006 en página ${page}. Reintento ${intento} en ${CONFIG.michelinReintentoMs / 1000} segundos...`);

                onProgreso?.(`Michelin: reintentando página ${page} (intento ${intento})...`);

                intento++;

                await new Promise(r => setTimeout(r, CONFIG.michelinReintentoMs));
            }

            if (agotadoPorReintentos) {
                const errorMichelin = new Error(
                    `Michelin no pudo descargar la página ${page} después de ${MAX_INTENTOS} intentos.`
                );
                errorMichelin.code = "MICHELIN_RPC_11006";
                throw errorMichelin;
            }

            let json;
            try {
                json = JSON.parse(respuesta.responseText);
                debugLog(
                    "Página", page,
                    "Eventos:", json?.data?.list?.length,
                    "hasNextPage:", json?.data?.hasNextPage,
                    "code:", json?.code,
                    "message:", json?.message
                );
                debugLog("Respuesta Michelin:", json);

            } catch (e) {
                debugLog("Respuesta cruda:", respuesta.responseText);
                warn("Respuesta de Michelin no es JSON válido.");
                break;
            }

            if (page === 1) {

                const total = json?.data?.total;
                totalPaginas = typeof total === "number"
                    ? Math.max(1, Math.ceil(total / CONFIG.pageSizeMichelin))
                : null;
                log(`Michelin alarm/page: total reportado por el server = ${total ?? "(no informado)"}. ` +
                    `Rango pedido: ${new Date(startTime * 1000).toLocaleString("es-AR")} → ${new Date(endTime * 1000).toLocaleString("es-AR")}.`);
                if (totalPaginas) {
                    onProgreso?.(`Eventos Michelin: página 1 de ${totalPaginas}...`);
                }

                if (typeof total === "number" && total > 20000) {
                    warn("El total es muy alto para un solo mes de una flota: es probable que el filtro " +
                         "de fecha (startTime/endTime) no se esté aplicando y se esté trayendo el historial " +
                         "completo. Habría que confirmar en devtools el 'Request Payload' real de alarm/page.");
                }

            }

            const lista = json?.data?.list ?? [];

            debugLog("Página:", page, "Cantidad de registros:", lista.length, "hasNextPage:", json?.data?.hasNextPage);

            for (const item of lista) {

                const nombreRiesgo = MICHELIN_RISK_EVENTS[item.alarmType];
                if (!nombreRiesgo) continue;

                const numeroVehiculo =
                      item.vehicleInfo?.vehicleNumber ??
                      item.vehicleNo ??
                      item.vehicleNumber ??
                      item.vehicleCode ??
                      item.vehicleName ??
                      item.plateNo ??
                      "";

                const unidad = extraerCodigoVehiculo(numeroVehiculo).codigo;
                if (!unidad) continue;

                const timestamp = Number(item.startTime || item.createTime);
                if (!timestamp) continue;

                eventos.push({ unidad, proveedor: "Michelin", tipo: nombreRiesgo, tiempo: new Date(timestamp * 1000) });

                debugLog("Evento Michelin agregado:", unidad, nombreRiesgo);

            }

            hasNextPage = Boolean(json?.data?.hasNextPage) && lista.length > 0;

            // Espera 300 ms antes de pedir la siguiente página
            if (hasNextPage) {
                await new Promise(r => setTimeout(r, CONFIG.michelinPausaEntrePaginasMs));
            }

            page++;

            if (page > 500) {
                warn("Se cortó la paginación de Michelin (posible loop).");
                break;
            }

        }

        const eventosOriginales = eventos.length;

        const eventosConsolidados =
              consolidarEventosMichelin(eventos);

        const estadisticas = {};

        for (const e of eventos) {

            estadisticas[e.tipo] ??= {
                original: 0,
                final: 0
            };

            estadisticas[e.tipo].original++;

        }

        for (const e of eventosConsolidados) {

            estadisticas[e.tipo].final++;

        }

        console.group("Consolidación Michelin");

        for (const [tipo, s] of Object.entries(estadisticas)) {

            log(`${tipo}: ${s.original} → ${s.final}`);

        }

        console.groupEnd();

        log(
            `Michelin: ${eventosOriginales} → ${eventosConsolidados.length} eventos luego de consolidar`
        );

        return {

            eventos: eventosConsolidados,

            sinToken: false

        };
    }

    function aISOConOffset(date) {

        const pad = (n) => String(n).padStart(2, "0");
        const offsetMin = -date.getTimezoneOffset();
        const signo = offsetMin >= 0 ? "+" : "-";
        const offsetH = pad(Math.floor(Math.abs(offsetMin) / 60));
        const offsetM = pad(Math.abs(offsetMin) % 60);

        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
            `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${signo}${offsetH}:${offsetM}`;

    }

    async function consultarSurfsightDesdeQRBus(url, orgId) {
        const leerActual = async () => {
            const info = (await GM_getValue("cameraTokens", {})).surfsight;
            if (!info?.token || tokenSurfsightVencido(info.token) ||
                (orgId != null && String(info.orgId) !== String(orgId))) {
                return null;
            }
            return info;
        };
        const info = await leerActual();
        if (!info) {
            const fallo = new Error("No hay un token de Surfsight disponible para esta organización.");
            fallo.surfsightAuth = true;
            throw fallo;
        }

        const pedir = token => gmRequest({
            method: "GET", url,
            headers: { Authorization: "Bearer " + token }
        });
        let respuesta = await pedir(info.token);
        if (respuesta.status === 401 || respuesta.status === 403) {
            const nuevo = await leerActual();
            if (nuevo && nuevo.token !== info.token) {
                respuesta = await pedir(nuevo.token);
            }
        }
        return respuesta;
    }

    async function obtenerEventosSurfsight(onProgreso, unidadesConServicio = null) {

        const tokens = await GM_getValue("cameraTokens", {});
        const tokenInfo = tokens.surfsight;

        if (!tokenInfo?.token || tokenSurfsightVencido(tokenInfo.token)) {
            warn("No hay token de Surfsight guardado.");
            return { eventos: [], sinToken: true };
        }

        const dispositivosGuardados = await GM_getValue("surfsightDevices", null);
        const dispositivosDisponibles = dispositivosGuardados?.dispositivos ?? [];
        const unidades = unidadesConServicio
        ? new Set([...unidadesConServicio].map(String))
        : null;
        const dispositivos = unidades
        ? dispositivosDisponibles.filter(dispositivo => unidades.has(String(dispositivo.codigo)))
        : dispositivosDisponibles;

        if (dispositivos.length === 0) {
            const mensaje = unidades
            ? "No hay dispositivos Surfsight asociados a unidades con servicio en el período seleccionado."
            : "No hay dispositivos Surfsight con id guardados. Revisar el warning de campo id en consola.";
            warn(mensaje);
            return { eventos: [], sinToken: false };
        }

        if (unidades) {
            log(`Surfsight: consultando ${dispositivos.length} de ${dispositivosDisponibles.length} dispositivos con servicios en el período.`);
        }

        const { inicio, fin } = rangoDashboard || obtenerRangoDelMes();
        const startISO = aISOConOffset(inicio);
        const endISO = aISOConOffset(fin);

        let completados = 0;
        let sinToken = false;
        let incompleto = false;
        const eventos = [];

        await pool(dispositivos, CONFIG.surfsightConcurrencia, async (dispositivo) => {

            const url = `${CONFIG.surfsightDeviceEventsEndpoint(dispositivo.id)}` +
                  `?start=${encodeURIComponent(startISO)}&end=${encodeURIComponent(endISO)}`;

            try {

                const respuesta = await consultarSurfsightDesdeQRBus(url, tokenInfo.orgId);

                if (respuesta.status === 401 || respuesta.status === 403) {
                    sinToken = true;
                    incompleto = true;
                    warn(`Surfsight rechazó la consulta (HTTP ${respuesta.status}). Actualizá la sesión en app.surfsight.net y volvé a generar el informe.`);
                    return;
                }
                if (respuesta.status !== 200) {
                    incompleto = true;
                    warn(`Surfsight: dispositivo ${dispositivo.codigo} status ${respuesta.status}.`);
                    return;
                }

                const json = JSON.parse(respuesta.responseText);
                if (!Array.isArray(json?.data)) throw new Error("Surfsight devolvió un formato de eventos inesperado.");
                const lista = json.data;

                for (const item of lista) {

                    const nombreRiesgo = SURFSIGHT_RISK_EVENTS[item.eventType];
                    if (!nombreRiesgo) continue;

                    const tiempo = new Date(item.time);
                    if (isNaN(tiempo)) continue;

                    eventos.push({ unidad: dispositivo.codigo, proveedor: "Surfsight", tipo: nombreRiesgo, tiempo });

                }

            } catch (e) {
                incompleto = true;
                if (e.surfsightAuth) sinToken = true;
                warn(`Surfsight: error en dispositivo ${dispositivo.codigo}:`, e.message);
            } finally {
                completados++;
                onProgreso?.(`Eventos Surfsight: ${completados}/${dispositivos.length} dispositivos...`);
            }

        });

        function consolidarEventosSurfsight(eventos) {

            eventos.sort((a, b) => a.tiempo - b.tiempo);

            const ultimoEvento = new Map();

            const resultado = [];

            for (const evento of eventos) {

                const clave = `${evento.unidad}|${evento.tipo}`;

                const anterior = ultimoEvento.get(clave);

                const mergeSeconds =
                      SURFSIGHT_MERGE_SECONDS[evento.tipo] ??
                      CONFIG.surfsightMergeSeconds;

                if (anterior) {

                    const diferencia =
                          (evento.tiempo - anterior.tiempo) / 1000;

                    if (diferencia <= mergeSeconds) {

                        continue;

                    }

                }

                ultimoEvento.set(clave, evento);

                resultado.push(evento);

            }

            return resultado;

        }

        const eventosOriginales = eventos.length;
        const eventosConsolidados = consolidarEventosSurfsight(eventos);

        const estadisticas = {};

        for (const e of eventos) {
            estadisticas[e.tipo] ??= { original: 0, final: 0 };
            estadisticas[e.tipo].original++;
        }

        for (const e of eventosConsolidados) {
            estadisticas[e.tipo].final++;
        }

        console.group("Consolidación Surfsight");

        for (const [tipo, s] of Object.entries(estadisticas)) {

            log(
                `${tipo}: ${s.original} → ${s.final}`
            );

        }

        console.groupEnd();

        return {
            eventos: eventosConsolidados,
            sinToken,
            incompleto
        };

    }

    function consolidarEventosMichelin(eventos) {

        eventos.sort((a, b) => a.tiempo - b.tiempo);

        const ultimo = new Map();
        const resultado = [];

        for (const evento of eventos) {

            const clave = `${evento.unidad}|${evento.tipo}`;

            const merge =
                  MICHELIN_MERGE_SECONDS[evento.tipo] ?? 20;

            const anterior = ultimo.get(clave);

            if (anterior) {

                const segundos =
                      (evento.tiempo - anterior.tiempo) / 1000;

                if (segundos <= merge) {
                    continue;
                }

            }

            ultimo.set(clave, evento);

            resultado.push(evento);

        }

        return resultado;

    }

    function armarIndiceServicios(servicios) {
        const indice = {};
        for (const s of servicios) {
            if (!indice[s.unidad]) indice[s.unidad] = [];
            indice[s.unidad].push(s);
        }
        return indice;
    }

    // Para cada evento, busca entre los servicios candidatos de esa unidad.
    // La ventana válida comienza 10 minutos después del inicio y termina
    // 10 minutos antes del fin. Si coincide con más de un servicio, elige
    // el que tenga el punto medio más cercano al evento.
    function matchearEventos(eventos, indiceServicios) {

        const resultado = { matcheados: [], sinServicio: [] };

        for (const ev of eventos) {

            const candidatos = (indiceServicios[ev.unidad] || []).filter(s => {

                const inicioValido =
                      s.horaInicio.getTime() + CONFIG.margenInternoServicioMs;

                const finValido =
                      s.horaFin.getTime() - CONFIG.margenInternoServicioMs;

                return inicioValido <= finValido &&
                    ev.tiempo.getTime() >= inicioValido &&
                    ev.tiempo.getTime() <= finValido;

            });

            if (candidatos.length === 0) {
                resultado.sinServicio.push(ev);
                continue;
            }

            let mejor = candidatos[0];
            let mejorDistancia = Infinity;

            for (const candidato of candidatos) {
                const puntoMedio = (candidato.horaInicio.getTime() + candidato.horaFin.getTime()) / 2;
                const distancia = Math.abs(ev.tiempo.getTime() - puntoMedio);
                if (distancia < mejorDistancia) {
                    mejorDistancia = distancia;
                    mejor = candidato;
                }
            }

            resultado.matcheados.push({ ...ev, servicio: mejor });

        }

        return resultado;

    }

    // ============================================================
    // DASHBOARD
    // ============================================================

    // ============================================================
    // DASHBOARD HOME
    // ============================================================
    function insertarTarjetaDashboardHome() {

        console.log("ENTRÉ A insertarTarjetaDashboardHome");
        const contenedor = buscarContenedorHome();

        if (!contenedor) return;

        if (document.getElementById("qrbus-dashboard-card")) return;

        const card = document.createElement("div");

        card.id = "qrbus-dashboard-card";

        card.className = "mat-ripple card mat-elevation-z1";

        card.style.cursor = "pointer";

        card.innerHTML = `
<div class="header">

    <div class="title">
        Dashboard
    </div>

    <mat-icon
        class="mat-icon notranslate titleIcon mat-primary material-icons"
        aria-hidden="true">
        analytics
    </mat-icon>

</div>

<div class="summary">
    Visualiza indicadores y eventos de seguridad vial.
</div>
`;

        card.onclick = () => abrirDashboard();

        console.log(card.innerHTML);

        contenedor.appendChild(card);

    }

    function buscarContenedorHome() {

        const tarjetas = document.querySelectorAll(".card");

        if (!tarjetas.length) return null;

        return tarjetas[0].parentElement;

    }


    let vistaActual = "home";

    let homeView = null;

    let dashboardPage = null;

    // Caché en memoria por período seleccionado. Evita repetir las consultas
    // mientras los datos sigan vigentes durante esta sesión del navegador.
    let dashboardCache = null; // caché activa: { datos, fecha, rango }
    const dashboardsCacheados = new Map();
    let dashboardPromise = null; // promesa de la generación en curso (o null)

    function obtenerClaveRangoDashboard(rango) {

        return `${formatearFechaISO(rango.inicio)}_${formatearFechaISO(rango.fin)}`;

    }

    function obtenerDashboardCacheVigente(rango) {

        const ahora = Date.now();

        for (const [clave, cache] of dashboardsCacheados) {
            if (ahora - cache.fecha > CONFIG.dashboardCacheMs) {
                dashboardsCacheados.delete(clave);
            }
        }

        return dashboardsCacheados.get(obtenerClaveRangoDashboard(rango)) || null;

    }


    const ESTILOS_DASHBOARD = `
    .qrbus-score-badge{
    color:white;
    font-weight:700;
    border:1px solid rgba(0,0,0,.15);
}

.qrbus-dash-kpi{
    display:flex;
    align-items:center;
    gap:18px;
    text-align:left;
    padding:22px 24px;
    background:#ffffff;
    border:1px solid #E2E8F0;
    border-radius:16px;
    box-shadow:0 3px 14px rgba(0,0,0,.08);
    transition:.2s;
}
.qrbus-dash-kpi:hover{
    transform:translateY(-2px);
    box-shadow:0 8px 20px rgba(0,0,0,.12);
}

.qrbus-kpi-icon{
    font-size:34px;
    margin-bottom:12px;
}
.qrbus-kpi-circle{
    width:58px;
    height:58px;
    border-radius:50%;
    display:flex;
    justify-content:center;
    align-items:center;
    color:white;
    font-size:28px;
    flex-shrink:0;
}
.qrbus-kpi-circle.green{ background:#0F9D8A; }
.qrbus-kpi-circle.blue{ background:#3B82F6; }
.qrbus-kpi-circle.orange{ background:#F59E0B; }
.qrbus-kpi-circle.purple{ background:#A855F7; }

.qrbus-dash-kpi .valor{
    font-size:36px;
    font-weight:700;
    color:#1E293B;
    line-height:1.1;
}
.qrbus-dash-kpi .label{
    margin-top:8px;
    color:#64748B;
    font-size:14px;
}

.qrbus-grid-tablas{
    display:grid;
    grid-template-columns:repeat(3,1fr);
    gap:24px;
    margin-top:30px;
    align-items:start;
}

.qrbus-dash-header{
    background:#ffffff;
    border-radius:16px;
    padding:24px 28px;
    margin-bottom:24px;
    display:flex;
    justify-content:space-between;
    align-items:center;
    box-shadow:0 4px 18px rgba(0,0,0,.08);
}
.qrbus-dash-title{
    font-size:28px;
    font-weight:700;
    color:#1E293B;
}
.qrbus-dash-subtitle{
    margin-top:6px;
    color:#64748B;
    font-size:15px;
}
.qrbus-dash-update{
    margin-top:8px;
    color:#94A3B8;
    font-size:13px;
}
.qrbus-dash-close{
    background:#F1F5F9;
    border:none;
    color:#334155;
    width:40px;
    height:40px;
    border-radius:10px;
    cursor:pointer;
    font-size:18px;
}
.qrbus-dash-close:hover{
    background:#E2E8F0;
}
.qrbus-dash-body{
    background:#F8FAFC;
    padding:24px;
}

.qrbus-dash-kpis{
    display:grid;
    grid-template-columns:repeat(4,1fr);
    gap:20px;
    margin-bottom:30px;
}
@media (max-width:1200px){
    .qrbus-dash-kpis{
        grid-template-columns:repeat(2,1fr);
    }
}
@media (max-width:700px){
    .qrbus-dash-kpis{
        grid-template-columns:1fr;
    }
}

.qrbus-dash-aviso{
    background:#FFF3E0;
    color:#B26A00;
    padding:10px 14px;
    border-radius:8px;
    margin-bottom:10px;
    font-size:13px;
}

table.qrbus-dash-tabla{
    width:100%;
    border-collapse:collapse;
    margin-bottom:20px;
}
table.qrbus-dash-tabla th{
    text-align:left;
    background:#EEEEEE;
    padding:10px;
    font-size:13px;
}
table.qrbus-dash-tabla td{
    padding:10px;
    border-bottom:1px solid #EEEEEE;
    font-size:13px;
}
table.qrbus-dash-tabla tr.qrbus-dash-cliente-row{
    cursor:pointer;
}
table.qrbus-dash-tabla tr.qrbus-dash-cliente-row:hover{
    background:#FAFAFA;
}
.qrbus-dash-detalle{
    display:none;
}
.qrbus-dash-detalle.abierto{
    display:table-row;
}
.qrbus-dash-section-title{
    font-size:16px;
    font-weight:bold;
    margin:24px 0 12px 0;
}
.qrbus-dash-badge{
    display:inline-block;
    padding:2px 8px;
    border-radius:10px;
    font-size:11px;
    font-weight:bold;
}
.qrbus-dash-badge-michelin{ background:#E3F2FD; color:#1565C0; }
.qrbus-dash-badge-surfsight{ background:#F3E5F5; color:#6A1B9A; }

#qrbus-dash-csv{
    background:#00695C;
    color:#fff;
    border:none;
    border-radius:6px;
    padding:8px 14px;
    cursor:pointer;
    font-size:13px;
}

.qrbus-dash-refresh{
    background:#0F766E;
    color:#fff;
    border:none;
    border-radius:10px;
    padding:10px 18px;
    cursor:pointer;
    font-size:14px;
    font-weight:600;
}
.qrbus-dash-refresh:hover{
    background:#115E59;
}

.qrbus-dash-header-right{
    display:flex;
    align-items:center;
}

.qrbus-dash-card{
    background:#fff;
    border-radius:16px;
    padding:22px;
    margin-bottom:24px;
    box-shadow:0 4px 18px rgba(0,0,0,.08);
}

.qrbus-dash-filtros{
    display:flex;
    gap:20px;
    align-items:flex-end;
    flex-wrap:wrap;
}
.qrbus-dash-filtros label{
    display:block;
    margin-bottom:6px;
    color:#475569;
    font-size:13px;
    font-weight:600;
}
.qrbus-dash-filtros input{
    padding:10px 12px;
    border:1px solid #CBD5E1;
    border-radius:8px;
    font-size:14px;
}

.qrbus-btn-primary{
    background:#0B6D61;
    color:white;
    border:none;
    border-radius:10px;
    padding:11px 18px;
    cursor:pointer;
    font-weight:600;
}
.qrbus-btn-primary:hover{
    background:#09564d;
}

.qrbus-dashboard-main{
    display:grid;
    grid-template-columns:70% 30%;
    gap:24px;
    align-items:start;
}
.qrbus-dashboard-left,
.qrbus-dashboard-right{
    display:flex;
    flex-direction:column;
    gap:20px;
    background:#fff;
    border-radius:16px;
    padding:24px;
    box-shadow:0 4px 18px rgba(0,0,0,.08);
}

.qrbus-chart-card{
    width:100%;
}
.qrbus-chart-container{
    position:relative;
    width:100%;
    display:grid;
    grid-template-columns:420px 1fr;
    gap:30px;
    align-items:center;
}
.qrbus-chart-canvas{
    width:100% !important;
    height:100% !important;
}
.qrbus-chart-canvas canvas{
    width:100% !important;
    height:100% !important;
}
.qrbus-chart-legend{
    width:100%;
}
.qrbus-chart-legend table{
    margin:0;
}

.qrbus-cliente-graficos{
    display:grid;
    grid-template-columns:1fr 1fr;
    gap:24px;
    margin:30px 0;
}

.qrbus-card{
    background:#fff;
    border-radius:16px;
    padding:24px;
    box-shadow:0 4px 16px rgba(0,0,0,.08);
    margin-bottom: 10px;
}
.qrbus-card h3{
    margin:0 0 20px;
    font-size:18px;
    color:#1e293b;
}
.qrbus-card canvas{
    height:220px !important;
}

.qrbus-ranking{
    display:flex;
    flex-direction:column;
    gap:16px;
}
.qrbus-ranking-item{
    display:flex;
    flex-direction:column;
    gap:6px;
}
.qrbus-ranking-top{
    display:flex;
    justify-content:space-between;
    align-items:center;
    font-size:14px;
}
.qrbus-ranking-top span{ color:#334155; }
.qrbus-ranking-top strong{ color:#0F172A; }
.qrbus-ranking-bar{
    height:8px;
    background:#E2E8F0;
    border-radius:999px;
    overflow:hidden;
}
.qrbus-ranking-fill{
    height:100%;
    border-radius:999px;
    background:#0F9D8A;
}

.qrbus-card-grafico{
    padding:22px;
}
.qrbus-card-grafico h3{
    margin-bottom:18px;
}
.qrbus-tabla-ranking{

    width:100%;

    border-collapse:collapse;

    margin-top:18px;

    font-size:14px;

}

.qrbus-tabla-ranking th{

    text-align:left;

    padding:12px;

    background:#F8FAFC;

    color:#475569;

    font-weight:600;

    border-bottom:2px solid #E2E8F0;

}

.qrbus-tabla-ranking td{

    padding:12px;

    border-bottom:1px solid #E2E8F0;

}

.qrbus-tabla-ranking tbody tr:hover{

    background:#F8FAFC;

}

.qrbus-score-badge{

    display:inline-block;

    min-width:48px;

    text-align:center;

    padding:5px 10px;

    border-radius:999px;

    background:#0F9D8A;

    color:white;

    font-weight:700;

    font-size:13px;

}
`;

    function insertarEstilosDashboard() {

        if (document.getElementById("qrbus-dashboard-style")) return;

        const style = document.createElement("style");
        style.id = "qrbus-dashboard-style";
        style.textContent = ESTILOS_DASHBOARD;

        document.head.appendChild(style);
    }
    // ============================================================
    // DASHBOARD VIEW
    // ============================================================

    function cambiarVista(vista) {

        if (!homeView) {
            homeView = document.querySelector("router-outlet")?.nextElementSibling;
        }

        if (!homeView) {
            console.error("No se encontró app-home.");
            return;
        }

        if (!dashboardPage) {

            dashboardPage = document.createElement("div");
            dashboardPage.id = "qrbus-dashboard-page";

            dashboardPage.style.cssText = `
    width:100%;
    min-height:100vh;
    background:#f5f6fa;
    padding:24px;
    box-sizing:border-box;
    display:none;
    font-family:Arial,sans-serif;
    `;

            homeView.parentNode.insertBefore(
                dashboardPage,
                homeView.nextSibling
            );
        }

        if (vista === "dashboard") {

            homeView.style.display = "none";
            dashboardPage.style.display = "block";
            vistaActual = "dashboard";

        } else {

            dashboardPage.style.display = "none";
            homeView.style.display = "";
            vistaActual = "home";

        }

    }

    function crearPaginaDashboard() {

        insertarEstilosDashboard();

        dashboardPage.innerHTML = "";

        const body = document.createElement("div");

        body.style.padding = "30px";

        body.innerHTML = `
        <div class="qrbus-dash-header">

            <div>

            <div class="qrbus-dash-title">
                📊 Dashboard de Seguridad Vial
                    </div>

    <div id="dashboard-ultima-actualizacion"
    class="qrbus-dash-update">
        Aún no generado.
            </div>

    </div>

    <div class="qrbus-dash-header-right">

        <button
    id="dashboard-actualizar"
    class="qrbus-dash-refresh">
        🔄 Actualizar
            </button>

    <button
    id="volver-home"
    class="qrbus-dash-refresh">
        ← Inicio
            </button>

    </div>

    </div>

    <div class="qrbus-dash-card">

        <div class="qrbus-dash-filtros">

            <div>
            <label>Desde</label><br>
    <input
    id="dashboard-fecha-desde"
    type="date">
        </div>

    <div>
        <label>Hasta</label><br>
    <input
    id="dashboard-fecha-hasta"
    type="date">
        </div>

    <button
    id="dashboard-generar"
    class="qrbus-btn-primary">
        📊 Generar dashboard
            </button>

    </div>

    </div>

    <div id="dashboard-contenido"></div>
    `;

        dashboardPage.appendChild(body);

        body.querySelector("#dashboard-generar").onclick = generarDashboard;

        const hoy = new Date();

        const primerDia = new Date(
            hoy.getFullYear(),
            hoy.getMonth(),
            1
        );

        body.querySelector("#dashboard-fecha-desde").value =
            primerDia.toISOString().substring(0,10);

        body.querySelector("#dashboard-fecha-hasta").value =
            hoy.toISOString().substring(0,10);

        body.querySelector("#volver-home").onclick = () => {
            cambiarVista("home");
        };

        return body.querySelector("#dashboard-contenido");

    }

    function renderCargando(body) {
        body.innerHTML = `
        <div style="padding:40px;text-align:center;color:#555;">
            <div style="font-size:18px;font-weight:bold;margin-bottom:10px;">📊 Armando el dashboard del mes...</div>
    <div id="qrbus-dashboard-progreso" style="font-size:14px;color:#888;">Iniciando...</div>
    </div>`;
    }

    function actualizarProgreso(texto) {
        const el = document.getElementById("qrbus-dashboard-progreso");
        if (el) el.textContent = texto;
    }

    // ============================================================
    // DASHBOARD DATA
    // ============================================================
    function generarDatosDashboard(forzarActualizacion = false) {

        if (dashboardPromise) return dashboardPromise;

        const rango = rangoDashboard || obtenerRangoDelMes();
        const cacheVigente = obtenerDashboardCacheVigente(rango);

        if (!forzarActualizacion && cacheVigente) {
            dashboardCache = cacheVigente;
            actualizarProgreso("Usando los datos ya generados para este período...");
            return Promise.resolve(cacheVigente.datos);
        }

        dashboardPromise = (async () => {

            try {

                const serviciosPromise = obtenerServiciosDelMes(actualizarProgreso);
                const michelinPromise = obtenerEventosMichelin(actualizarProgreso);

                const serviciosRaw = await serviciosPromise;
                const servicios = serviciosRaw.map(normalizarServicio).filter(Boolean);
                const unidadesConServicio = new Set(
                    servicios.map(servicio => String(servicio.unidad)).filter(Boolean)
                );

                actualizarProgreso("Eventos Surfsight: filtrando unidades con servicio...");
                const surfsightPromise = obtenerEventosSurfsight(
                    actualizarProgreso,
                    unidadesConServicio
                );
                const [michelinResult, surfsightResult] = await Promise.all([
                    michelinPromise,
                    surfsightPromise
                ]);

                const cameraStatus = await GM_getValue("cameraStatus", {});

                actualizarProgreso("Cruzando eventos con servicios...");

                const indiceServicios = armarIndiceServicios(servicios);
                const todosLosEventos = [...michelinResult.eventos, ...surfsightResult.eventos];

                debugLog("Michelin:", michelinResult.eventos.length);
                debugLog("Surfsight:", surfsightResult.eventos.length);
                debugLog("Total:", todosLosEventos.length);

                const { matcheados } = matchearEventos(todosLosEventos, indiceServicios);

                const rankingPrestadores =
                      calcularSafetyScorePrestadores(
                          matcheados,
                          servicios,
                          cameraStatus
                      );

                const rankingVehiculos = calcularSafetyScoreVehiculos(
                    matcheados,
                    servicios
                );

                const unidadesConCamara = new Set([
                    ...Object.keys(cameraStatus?.michelin?.mapa || {}),
                    ...Object.keys(cameraStatus?.surfsight?.mapa || {})
                ].map(String));

                const serviciosConCamara = servicios.filter(
                    servicio => unidadesConCamara.has(String(servicio.unidad))
                );

                console.log(
                    "[QRBus Suite] Servicios totales:",
                    servicios.length
                );

                console.log(
                    "[QRBus Suite] Servicios con cámara:",
                    serviciosConCamara.length
                );


                const datos = {

                    matcheados,

                    servicios,

                    rankingVehiculos,

                    rankingPrestadores,

                    totalServicios: serviciosConCamara.length,

                    avisos: {
                        michelinSinToken: michelinResult.sinToken,
                        surfsightSinToken: surfsightResult.sinToken,
                        surfsightIncompleto: Boolean(surfsightResult.incompleto)
                    }

                };

                dashboardCache = {
                    datos,
                    fecha: Date.now(),
                    rango: {
                        inicio: rango.inicio,
                        fin: rango.fin
                    }
                };
                const claveCache = obtenerClaveRangoDashboard(rango);
                if (datos.avisos.michelinSinToken || datos.avisos.surfsightSinToken ||
                    datos.avisos.surfsightIncompleto) {
                    dashboardsCacheados.delete(claveCache);
                } else {
                    dashboardsCacheados.set(claveCache, dashboardCache);
                }

                console.table(rankingVehiculos);

                return datos;

            } finally {
                dashboardPromise = null;
            }

        })();

        return dashboardPromise;

    }


    async function abrirDashboard() {

        cambiarVista("dashboard");

        const body = crearPaginaDashboard();

        body.innerHTML = `
        <div style="
            padding:70px;
            text-align:center;
            color:#666;
            font-size:18px;
        ">
            Seleccione un rango de fechas y presione
            <b>Generar Dashboard</b>.
        </div>
    `;

    }

    async function generarDashboard(forzarActualizacion = false) {

        const desde = document.querySelector("#dashboard-fecha-desde").value;
        const hasta = document.querySelector("#dashboard-fecha-hasta").value;

        if (!desde || !hasta) {
            alert("Seleccione ambas fechas.");
            return;
        }

        rangoDashboard = {
            inicio: new Date(`${desde}T00:00:00`),
            fin: new Date(`${hasta}T23:59:59.999`)
        };

        const body = document.querySelector("#dashboard-contenido");

        renderCargando(body);

        try {

            const datos = await generarDatosDashboard(forzarActualizacion);

            renderDashboard(body, datos, dashboardCache.fecha);

        } catch (e) {

            error(e);

            body.innerHTML = `
            <div style="padding:40px;text-align:center;color:#B00020;">
                <h3>Error generando dashboard</h3>
                <div>${e.message}</div>
            </div>
        `;

        }

    }

    // ============================================================
    // DASHBOARD CHARTS
    // ============================================================

    function cargarChartJs() {

        return new Promise(resolve => {

            if (window.Chart) {
                resolve();
                return;
            }

            const script = document.createElement("script");
            script.src = "https://cdn.jsdelivr.net/npm/chart.js";

            script.onload = resolve;

            document.head.appendChild(script);

        });

    }


    // ============================================================
    // DASHBOARD RENDERER
    // ============================================================
    function renderKPIs(matcheados, totalServicios, porCliente) {

        return `
    <div class="qrbus-dash-kpis">

        <div class="qrbus-dash-kpi">
            <div class="qrbus-kpi-icon">🚨</div>
            <div class="valor">${matcheados.length}</div>
            <div class="label">Eventos</div>
        </div>

        <div class="qrbus-dash-kpi">
            <div class="qrbus-kpi-icon">🚌</div>
            <div class="valor">${totalServicios}</div>
            <div class="label">Servicios</div>
        </div>

        <div class="qrbus-dash-kpi">
            <div class="qrbus-kpi-icon">🏢</div>
            <div class="valor">${Object.keys(porCliente).length}</div>
            <div class="label">Clientes</div>
        </div>

        <div class="qrbus-dash-kpi">
            <div class="qrbus-kpi-icon">📈</div>
            <div class="valor">
                ${
        totalServicios
            ? (matcheados.length / totalServicios)
            .toFixed(1)
            .replace(".", ",")
        : "0,0"
    }
            </div>
            <div class="label">Eventos / Servicio</div>
        </div>

    </div>
    `;

    }



    function renderDashboardMain(clientesOrdenados, porCliente) {

        return `
        <div class="qrbus-dashboard-main">

            <div class="qrbus-dashboard-left">

                ${renderGraficoEventos()}

            </div>

            <div class="qrbus-dashboard-right">

                ${renderTablaClientes(
            clientesOrdenados,
            porCliente
        )}

            </div>

        </div>
    `;

    }

    function renderGraficosCliente(mostrarScore = true) {

        return `

<div class="qrbus-cliente-graficos">

    ${
        mostrarScore
            ? `
    <div class="qrbus-card">
        <div id="qrbus-score-cliente"></div>
    </div>
    `
        : ""
    }

    <div class="qrbus-card qrbus-card-grafico">

        <h3>📅 Eventos por día</h3>

        <div class="qrbus-chart-container">
            <canvas id="qrbus-chart-dia-cliente"></canvas>
        </div>

    </div>

</div>

`;

    }
    function renderSafetyScore(scoring){

        let color = "#16A34A"; // Verde intenso
        let texto = "Excelente";

        if(scoring.score < 95){
            color = "#4CAF50"; // Verde medio
            texto = "Muy bueno";
        }

        if(scoring.score < 90){
            color = "#84CC16"; // Verde lima
            texto = "Bueno";
        }

        if(scoring.score < 80){
            color = "#FACC15"; // Amarillo
            texto = "Regular";
        }

        if(scoring.score < 70){
            color = "#F97316"; // Naranja
            texto = "Crítico";
        }
        return `
        <div style="
            display:flex;
            flex-direction:column;
            justify-content:center;
            align-items:center;
            height:320px;
        ">

            <div style="
                font-size:18px;
                color:#64748B;
                margin-bottom:20px;
            ">
                🛡 Safety Score
            </div>

            <div style="
                font-size:96px;
                font-weight:700;
                color:${color};
                line-height:1;
            ">
                ${scoring.score}
            </div>

            <div style="
                margin-top:18px;
                font-size:22px;
                font-weight:600;
                color:${color};
            ">
                ${texto}
            </div>

        </div>
    `;

    }
    function renderRanking(titulo, icono, items) {

        const maximo = items.length
        ? Math.max(...items.map(i => i[1]))
        : 1;

        return `

<div class="qrbus-card">

    <h3>${icono} ${titulo}</h3>

    <div class="qrbus-ranking">

        ${items.map(item => {

            const porcentaje = item[1] / maximo * 100;

            return `

            <div class="qrbus-ranking-item">

                <div class="qrbus-ranking-top">

                    <span>${item[0]}</span>

                    <strong>${item[1]}</strong>

                </div>

                <div class="qrbus-ranking-bar">

                    <div
                        class="qrbus-ranking-fill"
                        style="width:${porcentaje}%">
                    </div>

                </div>

            </div>

            `;

        }).join("")}

    </div>

</div>

`;
    }
    function renderRankingSafetyVehiculos(rankingVehiculos) {

        // Este cuadro sólo muestra unidades que tengan al menos un evento.
        // Se filtra antes de recortar el ranking para que el primer puesto
        // sea la unidad con mejor score que sí tenga un evento principal.
        const top15 = rankingVehiculos
        .filter(v =>
                v.eventoPrincipal &&
                v.eventoPrincipal !== "-" &&
                v.eventos > 0
               )
        .slice(0, 15);

        return `

<div class="qrbus-card">

    <h3>🏆 Safety Score por Unidad</h3>

    <table class="qrbus-tabla-ranking">

        <thead>

            <tr>
    <th>#</th>
    <th>Unidad</th>
    <th>Safety Score</th>
    <th>Evento principal</th>
</tr>

        </thead>

        <tbody>

            ${top15.map((v, i) => `

                <tr>

    <td>${
                        i === 0 ? "🥇" :
                        i === 1 ? "🥈" :
                        i === 2 ? "🥉" :
                        i + 1
                        }</td>

    <td>${v.unidad}</td>

    <td>
        <span
    class="qrbus-score-badge"
    style="background:${obtenerColorSafetyScore(v.score)};"
>
    ${v.score}
</span>
    </td>

    <td>${v.eventoPrincipal}</td>

</tr>

            `).join("")}

        </tbody>

    </table>

</div>

`;

    }

    // ============================================================
    // RANKING DE PRESTADORES
    // ============================================================

    function renderRankingPrestadores(rankingPrestadores) {

        if (!rankingPrestadores || !rankingPrestadores.length) {

            return `
        <div class="qrbus-card">
            <h3>🏢 Safety Score por Prestador</h3>

            <div style="
                padding:25px;
                text-align:center;
                color:#64748B;
            ">
                ${Object.keys(PRESTADORES_POR_UNIDAD).length
                    ? "No hay prestadores con más de 15 servicios con cámara en el período seleccionado."
                    : "Faltan los datos de la empresa. Cargalos desde el menú de Tampermonkey, en QRBus."}
            </div>
        </div>
        `;
        }

        return `
    <div class="qrbus-card">

        <h3>🏢 Safety Score por Prestador</h3>

        <div style="
            overflow-x:auto;
        ">

            <table style="
                width:100%;
                border-collapse:collapse;
                font-size:14px;
            ">

                <thead>

                    <tr style="
                        background:#F8FAFC;
                        color:#475569;
                        text-align:left;
                    ">

                        <th style="padding:12px;">
                            #
                        </th>

                        <th style="padding:12px;">
                            Prestador
                        </th>

                        <th style="
                            padding:12px;
                            text-align:center;
                        ">
                            Unidades
                        </th>

                        <th style="
                            padding:12px;
                            text-align:center;
                        ">
                            Servicios
                        </th>

                        <th style="
                            padding:12px;
                            text-align:center;
                        ">
                            Eventos
                        </th>

                        <th style="
                            padding:12px;
                            text-align:center;
                        ">
                            Eventos / Servicio
                        </th>

                        <th style="
                            padding:12px;
                            text-align:center;
                        ">
                            Safety Score
                        </th>

                    </tr>

                </thead>

                <tbody>

                    ${rankingPrestadores.map((p, index) => {

            const eventosPorServicio =
                  p.servicios
            ? (p.eventos / p.servicios)
            .toFixed(2)
            .replace(".", ",")
            : "0,00";

            let scoreClass = "";

            if (p.score >= 90) {
                scoreClass = "background:#DCFCE7;color:#166534;";
            } else if (p.score >= 80) {
                scoreClass = "background:#FEF9C3;color:#854D0E;";
            } else if (p.score >= 70) {
                scoreClass = "background:#FFEDD5;color:#9A3412;";
            } else {
                scoreClass = "background:#FEE2E2;color:#991B1B;";
            }

            return `

                        <tr style="
                            border-top:1px solid #E2E8F0;
                        ">

                            <td style="
                                padding:12px;
                                font-weight:600;
                            ">
                                ${index + 1}
                            </td>

                            <td style="
                                padding:12px;
                                font-weight:600;
                                color:#1E293B;
                            ">
                                ${p.prestador}
                            </td>

                            <td style="
                                padding:12px;
                                text-align:center;
                            ">
                                ${p.unidades}
                            </td>

                            <td style="
                                padding:12px;
                                text-align:center;
                            ">
                                ${p.servicios}
                            </td>

                            <td style="
                                padding:12px;
                                text-align:center;
                            ">
                                ${p.eventos}
                            </td>

                            <td style="
                                padding:12px;
                                text-align:center;
                            ">
                                ${eventosPorServicio}
                            </td>

                            <td style="
                                padding:8px;
                                text-align:center;
                            ">

                                <span style="
                                    display:inline-block;
                                    min-width:55px;
                                    padding:6px 10px;
                                    border-radius:8px;
                                    font-weight:700;
                                    ${scoreClass}
                                ">
                                    ${p.score}
                                </span>

                            </td>

                        </tr>

                        `;

        }).join("")}

                </tbody>

            </table>

        </div>

    </div>
    `;
    }



    function renderGraficoEventos() {

        return `
        <div class="qrbus-chart-card">

            <div class="qrbus-chart-container">

                <div class="qrbus-chart-canvas">
                    <canvas id="qrbus-chart-tipos"></canvas>
                </div>

                <div class="qrbus-chart-legend">

                    <table
                        id="qrbus-chart-leyenda"
                        class="qrbus-dash-tabla">

                        <thead>
                            <tr>
                                <th>Evento</th>
                                <th>Cant.</th>
                                <th>%</th>
                            </tr>
                        </thead>

                        <tbody></tbody>

                    </table>

                </div>

            </div>

        </div>
    `;

    }

    function renderTablaClientes(clientesOrdenados, porCliente) {

        return `
<div style="
    display:flex;
    justify-content:space-between;
    align-items:center;
    margin-top:30px;
    margin-bottom:10px;
">

    <div class="qrbus-dash-section-title" style="margin:40px;">
        Eventos por cliente
    </div>

    <button id="qrbus-dash-csv" title="Descarga el detalle de los eventos consolidados para abrirlo en Excel">
        ⬇ Exportar detalle CSV
    </button>

</div>

<table class="qrbus-dash-tabla">
    <thead>
        <tr>
            <th>Cliente</th>
            <th>Eventos</th>
        </tr>
    </thead>

    <tbody>

        ${clientesOrdenados.map((cliente, i) => `
            <tr class="qrbus-dash-cliente-row" data-cliente-index="${i}">
                <td>▸ ${cliente}</td>
                <td>${porCliente[cliente].total}</td>
            </tr>

            <tr class="qrbus-dash-detalle" id="qrbus-dash-detalle-${i}">
                <td colspan="2">

                    <table class="qrbus-dash-tabla">

                        <thead>
                            <tr>
                                <th>Unidad</th>
                                <th>Fecha/Hora</th>
                                <th>Tipo</th>
                                <th>Proveedor</th>
                            </tr>
                        </thead>

                        <tbody>

                            ${
                                Object.values(porCliente[cliente].recorridos)
                                .sort((a, b) => b.total - a.total)
                                .map(recorrido => `
                                        ${
                                     recorrido.eventos
                                     .sort((a, b) => b.tiempo - a.tiempo)
                                     .map(ev => `
                                                    <tr>
                                                        <td>${ev.unidad}</td>
                                                        <td>${ev.tiempo.toLocaleString("es-AR")}</td>
                                                        <td>${ev.tipo}</td>
                                                        <td>
                                                            <span class="qrbus-dash-badge qrbus-dash-badge-${ev.proveedor.toLowerCase()}">
                                                                ${ev.proveedor}
                                                            </span>
                                                        </td>
                                                    </tr>
                                                `).join("")
                                     }
                                    `).join("")
                                }

                        </tbody>

                    </table>

                </td>
            </tr>

        `).join("")}

    </tbody>

</table>
`;

    }

    function dibujarGraficoEventos(body, matcheados) {

        const tiposEventos = {};

        for (const evento of matcheados) {
            tiposEventos[evento.tipo] =
                (tiposEventos[evento.tipo] || 0) + 1;
        }

        const chartTipos = new Chart(
            body.querySelector("#qrbus-chart-tipos"),
            {
                type: "doughnut",

                data: {
                    labels: Object.keys(tiposEventos),
                    datasets: [{
                        data: Object.values(tiposEventos),

                        backgroundColor: [
                            "#42A5F5",
                            "#EF5350",
                            "#FFA726",
                            "#66BB6A",
                            "#AB47BC",
                            "#26A69A",
                            "#BDBDBD",
                            "#EC407A",
                            "#7E57C2",
                            "#8D6E63",
                            "#26C6DA",
                            "#FFCA28"
                        ],

                        borderColor: "#fff",
                        borderWidth: 2
                    }]
                },

                options: {
                    responsive: true,
                    maintainAspectRatio: false,

                    plugins: {
                        legend: {
                            display: false
                        },
                        title: {
                            display: true,
                            text: "Distribución de eventos"
                        }
                    }
                }
            }
        );

        const total = chartTipos.data.datasets[0].data.reduce((a, b) => a + b, 0);

        const leyenda = body.querySelector("#qrbus-chart-leyenda tbody");

        chartTipos.data.labels.forEach((nombre, i) => {

            const cantidad = chartTipos.data.datasets[0].data[i];
            const porcentaje = (cantidad / total * 100).toFixed(1);
            const color = chartTipos.data.datasets[0].backgroundColor[i];

            const fila = document.createElement("tr");

            fila.innerHTML = `
            <td>
                <span style="
                    display:inline-block;
                    width:12px;
                    height:12px;
                    background:${color};
                    border-radius:2px;
                    margin-right:8px;
                "></span>

                ${nombre}
            </td>

            <td style="text-align:right;">
                ${cantidad}
            </td>

            <td style="text-align:right;">
                ${porcentaje}%
            </td>
        `;

            leyenda.appendChild(fila);

        });

    }

    function dibujarGraficosCliente(body, tipos, eventosPorDia) {

        // ---------- Gráfico por tipo ----------

        const canvasTipos = body.querySelector("#qrbus-chart-tipos-cliente");

        if (canvasTipos) {

            new Chart(canvasTipos, {
                type: "bar",

                data: {
                    labels: tipos.map(t => t[0]),
                    datasets: [{
                        label: "Eventos",
                        data: tipos.map(t => t[1]),
                        backgroundColor: "#0F766E"
                    }]
                },

                options: {
                    responsive: true,
                    plugins: {
                        legend: {
                            display: false
                        }
                    },
                    scales: {
                        y: {
                            beginAtZero: true
                        }
                    }
                }
            });

        }

        // ---------- Gráfico por día ----------

        const canvasDia = body.querySelector("#qrbus-chart-dia-cliente");

        if (!canvasDia) return;

        const dias = Object.keys(eventosPorDia).sort();

        new Chart(canvasDia, {
            type: "line",

            data: {
                labels: dias,
                datasets: [{
                    label: "Eventos",
                    data: dias.map(d => eventosPorDia[d]),
                    fill: true,
                    backgroundColor: "rgba(16,185,129,.18)",
                    borderColor: "#10B981",
                    borderWidth: 3,
                    pointRadius: 4,
                    pointHoverRadius: 6,
                    pointBackgroundColor: "#10B981",
                    pointBorderColor: "#fff",
                    pointBorderWidth: 2,
                    tension: .4
                }]
            },

            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        display: false
                    }
                },
                scales: {
                    x: {
                        grid: {
                            display: false
                        }
                    },
                    y: {
                        beginAtZero: true,
                        grid: {
                            color:"#EEF2F7"
                        }
                    }
                }
            }
        });

    }

    function inicializarEventosDashboard(
    body,
     clientesOrdenados,
     porCliente,
     matcheados,
     datos,
     inicio,
     fin,
     fechaGeneracion
    ) {

        body.querySelector("#qrbus-dash-close-btn").onclick = () => {
            cambiarVista("home");
        };

        body.querySelector("#qrbus-dash-refresh-btn").onclick =
            () => generarDashboard(true);

        body.querySelectorAll(".qrbus-dash-cliente-row").forEach(row => {

            row.style.cursor = "pointer";

            row.addEventListener("click", () => {

                const cliente =
                      clientesOrdenados[Number(row.dataset.clienteIndex)];

                abrirDashboardCliente(
                    body,
                    cliente,
                    porCliente[cliente],
                    datos,
                    inicio,
                    fin
                );

            });

        });

        body.querySelector("#qrbus-dash-csv").onclick =
            () => exportarDetalleEventosCSV(matcheados);

        const lbl = document.querySelector("#dashboard-ultima-actualizacion");

        if (lbl && fechaGeneracion) {

            lbl.textContent =
                "Última actualización: " +
                new Date(fechaGeneracion).toLocaleString("es-AR");

        }

    }

    // ============================================================
    // DASHBOARD UTILS
    // ============================================================
    function agruparEventosPorCliente(matcheados, servicios) {

        const porCliente = {};

        // Primero registrar TODOS los servicios

        for (const s of servicios) {

            const cliente = s.cliente;
            const recorrido = s.nombre || "(Sin recorrido)";

            if (!porCliente[cliente]) {

                porCliente[cliente] = {
                    eventos: [],
                    recorridos: {},
                    tipos: {},
                    unidades: {},
                    choferes: {},
                    servicios: new Set(),
                    total: 0
                };

            }

            porCliente[cliente].servicios.add(
                `${s.fecha}|${s.codigo}|${s.unidad}`
            );

        }

        for (const m of matcheados) {

            const cliente = m.servicio.cliente;
            const recorrido = m.servicio.nombre || "(Sin recorrido)";

            if (!porCliente[cliente]) {

                porCliente[cliente] = {
                    eventos: [],
                    recorridos: {},
                    tipos: {},
                    unidades: {},
                    choferes: {},
                    servicios: new Set(),
                    total: 0
                };

            }

            porCliente[cliente].eventos.push(m);
            porCliente[cliente].total++;

            porCliente[cliente].tipos[m.tipo] =
                (porCliente[cliente].tipos[m.tipo] || 0) + 1;

            const unidad = m.unidad;
            const chofer = m.servicio.chofer || "(Sin chofer)";

            porCliente[cliente].unidades[unidad] =
                (porCliente[cliente].unidades[unidad] || 0) + 1;

            porCliente[cliente].choferes[chofer] =
                (porCliente[cliente].choferes[chofer] || 0) + 1;

            if (!porCliente[cliente].recorridos[recorrido]) {

                porCliente[cliente].recorridos[recorrido] = {
                    nombre: recorrido,
                    eventos: [],
                    total: 0
                };

            }

            porCliente[cliente].recorridos[recorrido].eventos.push(m);
            porCliente[cliente].recorridos[recorrido].total++;

        }
        return porCliente;

    }

    async function renderDashboard(body, datos, fechaGeneracion) {

        const { matcheados, totalServicios, avisos } = datos;

        await cargarChartJs();

        const porCliente = agruparEventosPorCliente(
            matcheados,
            datos.servicios
        );

        const clientesOrdenados = Object.keys(porCliente)
        .sort((a, b) => porCliente[b].total - porCliente[a].total);
        const { inicio, fin } = dashboardCache?.rango || rangoDashboard || obtenerRangoDelMes();

        const avisosHtml = [];
        if (avisos.michelinSinToken) avisosHtml.push(`<div class="qrbus-dash-aviso">⚠ Sin token de Michelin: visitá smartcamera.michelin.com y volvé a abrir el dashboard.</div>`);
        if (avisos.surfsightSinToken) avisosHtml.push(`<div class="qrbus-dash-aviso">⚠ Informe incompleto: no se pudo autorizar la consulta de Surfsight. Abrí app.surfsight.net con tu sesión iniciada, esperá que actualice y volvé a generar el informe.</div>`);
        else if (avisos.surfsightIncompleto) avisosHtml.push(`<div class="qrbus-dash-aviso">⚠ Informe incompleto: algunas cámaras de Surfsight no pudieron consultarse. Volvé a generar el informe cuando se restablezca la conexión.</div>`);

        body.innerHTML = `
<div class="qrbus-dash-header">

    <div>

        <div class="qrbus-dash-title">
            📊 Dashboard de Seguridad Vial
        </div>

        <div class="qrbus-dash-subtitle">
            ${formatearFechaISO(inicio)} → ${formatearFechaISO(fin)}
        </div>

        ${
        fechaGeneracion
            ? `<div class="qrbus-dash-update">
                    Última actualización: ${new Date(fechaGeneracion).toLocaleString("es-AR")}
                  </div>`
        : ""
    }

    </div>

    <div class="qrbus-dash-header-right">

        <button
            class="qrbus-dash-refresh"
            id="qrbus-dash-refresh-btn">
            🔄 Actualizar
        </button>

        <button
            class="qrbus-dash-close"
            id="qrbus-dash-close-btn">
            ✕
        </button>

    </div>

</div>

<div class="qrbus-dash-body">

    ${avisosHtml.join("")}

    ${renderKPIs(matcheados, totalServicios, porCliente)}

${renderRankingPrestadores(
            datos.rankingPrestadores
        )}

${renderDashboardMain(
            clientesOrdenados,
            porCliente
        )}
</div>
`;

        dibujarGraficoEventos(body, matcheados);

        inicializarEventosDashboard(
            body,
            clientesOrdenados,
            porCliente,
            matcheados,
            datos,
            inicio,
            fin,
            fechaGeneracion
        );

    }

    function renderKPIsCliente(
    datosCliente,
     riesgoPrincipal,
     unidadMasRiesgosa,
     scoring
    ) {

        const eventosPorServicio =
              datosCliente.servicios.size
        ? (datosCliente.total / datosCliente.servicios.size)
        .toFixed(1)
        .replace(".", ",")
        : "0,0";

        return `

<div class="qrbus-dash-kpis">

    <div class="qrbus-dash-kpi">

        <div class="qrbus-kpi-circle green">
            🚩
        </div>

        <div>

            <div class="valor">
                ${datosCliente.total}
            </div>

            <div class="label">
                Eventos
            </div>

        </div>

    </div>

    <div class="qrbus-dash-kpi">

        <div class="qrbus-kpi-circle blue">
            📈
        </div>

        <div>

            <div class="valor">
                ${eventosPorServicio}
            </div>

            <div class="label">
                Eventos por servicio
            </div>

        </div>

    </div>

    <div class="qrbus-dash-kpi">

        <div class="qrbus-kpi-circle orange">
            ⚠️
        </div>

        <div>

            <div class="valor">
                ${riesgoPrincipal ? riesgoPrincipal[0] : "-"}
            </div>

            <div class="label">
                Evento principal
            </div>

        </div>

    </div>

    <div class="qrbus-dash-kpi">

        <div class="qrbus-kpi-circle purple">
            🚌
        </div>

        <div>

            <div class="valor">
                ${unidadMasRiesgosa ? unidadMasRiesgosa[0] : "-"}
            </div>

            <div class="label">
                Unidad con más eventos
            </div>

        </div>

    </div>

</div>

`;

    }

    function inicializarEventosDashboardCliente(
    body,
     datos,tipos,eventosPorDia
    ) {
        body.querySelector("#qrbus-volver").onclick = () => {
            renderDashboard(
                body,
                datos,
                dashboardCache?.fecha
            );
        };

    }

    async function abrirDashboardCliente(
    body,
     cliente,
     datosCliente,
     datos,
     inicio,
     fin,
    ) {

        const scoring = calcularSafetyScore(
            datosCliente.eventos,
            datosCliente.servicios.size,
            FACTOR_SCORE.CLIENTE
        );

        const topUnidades = Object.entries(datosCliente.unidades)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10);

        const cameraStatus = await GM_getValue("cameraStatus", {});

        const rankingSafetyVehiculos =
              calcularSafetyScoreVehiculosPorCliente(
                  datosCliente,
                  cameraStatus
              ).slice(0, 15);

        const topChoferes = Object.entries(datosCliente.choferes)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10);

        const tipos = Object.entries(datosCliente.tipos)
        .sort((a, b) => b[1] - a[1]);

        const riesgoPrincipal = tipos[0];

        const unidadMasRiesgosa = topUnidades[0];

        const eventosPorDia = {};
        for (const evento of datosCliente.eventos) {

            const fecha = evento.tiempo.toISOString().substring(0, 10);
            eventosPorDia[fecha] = (eventosPorDia[fecha] || 0) + 1;

        }

        body.innerHTML = `
        <div class="qrbus-dash-header">
            <div>
                <h2>📊 ${cliente}</h2>
                <small>Resumen del cliente</small>
            </div>

            <button id="qrbus-volver">⬅ Volver</button>
        </div>
        <button id="qrbus-exportar-pdf">
    📄 Exportar PDF
</button>

        <div class="qrbus-dash-body">

    ${renderKPIsCliente(
            datosCliente,
            riesgoPrincipal,
            unidadMasRiesgosa,
            scoring
        )}

    ${renderGraficosCliente()}

    <div class="qrbus-grid-tablas">

    ${renderRanking(
            "Unidades con mas eventos",
            "🚚",
            topUnidades
        )}

    ${renderRanking(
            "Choferes con mas eventos",
            "👤",
            topChoferes
        )}

    ${renderRanking(
            "Tipos de eventos",
            "📊",
            tipos
        )}
        </div>

<div style="margin-top:25px;">

    ${renderRankingSafetyVehiculos(
            rankingSafetyVehiculos
        )}

</div>

</div>


</div>
    `;

        inicializarEventosDashboardCliente(
            body,
            datos,
            tipos,
            eventosPorDia
        )

        body.querySelector("#qrbus-exportar-pdf").onclick = () => {

            exportarInformeCliente(
                cliente,
                datosCliente,
                scoring,
                topUnidades,
                topChoferes,
                rankingSafetyVehiculos,
                tipos,
                eventosPorDia,
                inicio,
                fin
            );
        };

        body.querySelector("#qrbus-score-cliente").innerHTML =
            renderSafetyScore(scoring);

        dibujarGraficosCliente(
            body,
            tipos,
            eventosPorDia
        );
    }

    function escaparValorCSV(valor) {

        return `"${String(valor ?? "").replace(/"/g, '""')}"`;

    }

    function formatearFechaHoraParaCSV(fecha) {

        if (!(fecha instanceof Date) || Number.isNaN(fecha.getTime())) {
            return { fecha: "", hora: "" };
        }

        return {
            fecha: fecha.toLocaleDateString("es-AR"),
            hora: fecha.toLocaleTimeString("es-AR", { hour12: false })
        };

    }

    function exportarDetalleEventosCSV(eventosConServicio) {

        const encabezados = [
            "Fecha del evento",
            "Hora del evento",
            "Tipo de evento",
            "Proveedor",
            "Unidad",
            "Cliente",
            "Servicio / recorrido",
            "Código de servicio",
            "Chofer",
            "Fecha de servicio",
            "Inicio del servicio",
            "Fin del servicio"
        ];

        const filas = [...eventosConServicio]
        .sort((a, b) => a.tiempo - b.tiempo)
        .map(evento => {

            const servicio = evento.servicio || {};
            const eventoFechaHora = formatearFechaHoraParaCSV(evento.tiempo);
            const inicioServicio = formatearFechaHoraParaCSV(servicio.horaInicio);
            const finServicio = formatearFechaHoraParaCSV(servicio.horaFin);

            return [
                eventoFechaHora.fecha,
                eventoFechaHora.hora,
                evento.tipo,
                evento.proveedor,
                evento.unidad,
                servicio.cliente,
                servicio.nombre,
                servicio.codigo,
                servicio.chofer,
                servicio.fecha,
                `${inicioServicio.fecha} ${inicioServicio.hora}`.trim(),
                `${finServicio.fecha} ${finServicio.hora}`.trim()
            ].map(escaparValorCSV).join(";");

        });

        const { inicio, fin } = dashboardCache?.rango || rangoDashboard || obtenerRangoDelMes();
        const contenido = [
            "sep=;",
            encabezados.map(escaparValorCSV).join(";"),
            ...filas
        ].join("\r\n");
        const blob = new Blob(
            [String.fromCharCode(0xFEFF) + contenido],
            { type: "text/csv;charset=utf-8;" }
        );
        const url = URL.createObjectURL(blob);

        const link = document.createElement("a");
        link.href = url;
        link.download = `dashboard_detalle_eventos_${formatearFechaISO(inicio)}_${formatearFechaISO(fin)}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);

    }

    // ============================================================
    // MAIN
    // ============================================================

    function observarHome() {

        let agregado = false;

        setInterval(() => {

            if (location.pathname !== "/home") {
                agregado = false;
                return;
            }

            if (agregado) return;

            insertarTarjetaDashboardHome();

            agregado = true;

        }, 1000);

    }

    function obtenerCategoriaSafetyScore(score) {

        if (score >= 90) return "Excelente";

        if (score >= 80) return "Bueno";

        if (score >= 70) return "Regular";

        if (score >= 60) return "Deficiente";

        return "Crítico";

    }

    function obtenerColorSafetyScore(score){

        if(score >= 95) return "#16A34A"; // Excelente

        if(score >= 90) return "#4CAF50"; // Muy bueno

        if(score >= 80) return "#84CC16"; // Bueno

        if(score >= 70) return "#FACC15"; // Regular

        return "#F97316"; // Crítico

    }

    function crearPortadaHTML(
    cliente,
     scoring,
     inicio,
     fin
    ) {

        return `

<section class="pagina portada">

    <img
        src="${ASSETS.logos.tiendaLeon}"
        class="logo-principal"
    >

    <h1 class="portada-titulo">
        INFORME DE SEGURIDAD VIAL
    </h1>

    <div class="cliente">

        ${cliente}

    </div>

    <div class="periodo">

        ${formatearFechaISO(inicio)}
        -
        ${formatearFechaISO(fin)}

    </div>

    <div class="score-container">

        <div class="score-label">

            SAFETY SCORE

        </div>

        <div
            class="score-valor"
            style="color:${obtenerColorSafetyScore(scoring.score)}">

            ${scoring.score}

        </div>

        <div
            class="score-categoria"
            style="color:${obtenerColorSafetyScore(scoring.score)}">

            ${obtenerCategoriaSafetyScore(scoring.score)}

        </div>

    </div>

    <hr class="linea">

    <div class="fuentes">

        Datos obtenidos mediante

    </div>

    <div class="logos">

        <img
            src="${ASSETS.logos.michelin}"
            class="logo-michelin"
        >

        <img
            src="${ASSETS.logos.surfsight}"
            class="logo-surfsight"
        >

        <img
            src="${ASSETS.logos.qrbus}"
            class="logo-qrbus"
        >

    </div>

    <div class="footer-portada">

        <strong>Departamento de Seguridad Vial</strong><br>

        Tienda León

    </div>

</section>

`;

    }
    function crearMetodologiaHTML() {

        return `

<section class="pagina">

    <h1 class="titulo">
        Metodología de cálculo del Safety Score
    </h1>

    <p class="texto">

        El <strong>Safety Score</strong> es un índice compuesto diseñado para evaluar el desempeño en seguridad vial de una flota durante un período determinado.

        Su objetivo es reflejar de forma representativa el nivel de exposición al riesgo operacional, considerando tanto la frecuencia como la criticidad de los comportamientos detectados por los sistemas de videotelemática.

    </p>

    <div class="metodologia">

        <div class="paso">

            <div class="numero">1</div>

            <div class="contenido">

                <h3>Captura y normalización de eventos</h3>

                <p>

                    Se recopilan los eventos detectados por los sistemas
                    <strong>Michelin SmartCamera</strong> y
                    <strong>Surfsight</strong>.

                </p>

                <p>

                    Posteriormente, las alertas consecutivas correspondientes a un mismo incidente son normalizadas para evitar que múltiples notificaciones incrementen artificialmente el índice de riesgo.

                </p>

            </div>

        </div>

        <div class="paso">

            <div class="numero">2</div>

            <div class="contenido">

                <h3>Evaluación de la criticidad</h3>

                <p>

                    Cada tipo de evento posee un nivel de severidad definido según su impacto potencial sobre la seguridad vial.

                </p>

                <p>

                    Los eventos de mayor riesgo, como el uso del teléfono móvil, una advertencia de colisión frontal o la conducción sin cinturón de seguridad, tienen una mayor influencia sobre el índice.

                </p>

            </div>

        </div>

        <div class="paso">

            <div class="numero">3</div>

            <div class="contenido">

                <h3>Ajuste mediante Factor de Detección</h3>

                <p>

                    Cada evento incorpora un <strong>Factor de Detección</strong> que ajusta su impacto según el comportamiento observado del algoritmo que lo identifica.

                </p>

                <p>

                    Esto permite obtener una evaluación más representativa del riesgo real de la operación.

                </p>

            </div>

        </div>

        <div class="paso">

            <div class="numero">4</div>

            <div class="contenido">

                <h3>Construcción del Índice de Riesgo</h3>

                <p>

                    Cada evento aporta al índice de acuerdo con su nivel de severidad y su factor de detección.

                </p>

                <p>

                    Además, el algoritmo aplica una ponderación decreciente sobre eventos repetitivos y normaliza el resultado considerando la cantidad de servicios realizados.

                </p>

            </div>

        </div>

        <div class="paso">

            <div class="numero">5</div>

            <div class="contenido">

                <h3>Obtención del Safety Score</h3>

                <p>

                    El Índice de Riesgo se transforma en una escala entre <strong>0 y 100</strong>, donde un valor más alto representa un mejor desempeño en seguridad vial.

                </p>

                <p>

                    La metodología prioriza la identificación de patrones de conducción, por lo que la repetición de conductas riesgosas impacta significativamente en la calificación final.

                </p>

            </div>

        </div>

    </div>

</section>

`;

    }

    function crearDashboardHTML(
    datosCliente,
     scoring,
     topUnidades,
     topChoferes,
     rankingSafetyVehiculos,
     tipos,
     eventosPorDia
    ) {

        return `

<!-- ===========================
     PÁGINA 3
=========================== -->

<section class="pagina">

    <h1 class="titulo">
        Resumen Operativo
    </h1>

    <div>

    ${renderRankingSafetyVehiculos(
            rankingSafetyVehiculos
        )}

</div>

    ${renderGraficosCliente(false)}

</section>

<!-- ===========================
     PÁGINA 4
=========================== -->

<section class="pagina">

    <h1 class="titulo">
        Análisis de Eventos
    </h1>

    <div class="qrbus-grid-tablas">

        ${renderRanking(
            "Unidades con más eventos",
            "🚚",
            topUnidades
        )}

        ${renderRanking(
            "Choferes con más eventos",
            "👤",
            topChoferes
        )}

    </div>

    <div style="margin-top:24px;">

        ${renderRanking(
            "Tipos de eventos",
            "📊",
            tipos
        )}

    </div>

</section>
`;

    }
    function generarInformeHTML(
    cliente,
     datosCliente,
     scoring,
     topUnidades,
     topChoferes,
     rankingSafetyVehiculos,
     tipos,
     eventosPorDia,
     inicio,
     fin
    ){

        return `
        <!DOCTYPE html>

        <html>

        <head>

            <meta charset="UTF-8">

            <title>
                Informe ${cliente}
            </title>

            <style>
           .portada{

    display:flex;

    flex-direction:column;

    align-items:center;

    justify-content:flex-start;

    text-align:center;

}

.logo-principal{

    width:340px;

    height:auto;

    margin-top:20px;

}

.portada-titulo{

    margin-top:55px;

    margin-bottom:45px;

    font-size:34px;

    font-weight:700;

    color:#071E42;

}

.cliente{

    font-size:24px;

    font-weight:bold;

    margin-bottom:8px;

}

.periodo{

    color:#666;

    font-size:15px;

}

.score-container{

    margin-top:90px;

}

.score-label{

    font-size:18px;

    color:#666;

    letter-spacing:2px;

    margin-bottom:20px;

}

.score-valor{

    font-size:90px;

    font-weight:700;

    line-height:1;

}

.score-categoria{

    margin-top:10px;

    font-size:28px;

    font-weight:600;

}

.linea{

    width:100%;

    margin-top:90px;

    margin-bottom:35px;

    border:none;

    border-top:1px solid #DDD;

}

.fuentes{

    color:#777;

    font-size:14px;

    margin-bottom:25px;

}

.logos{

    display:flex;

    justify-content:center;

    align-items:center;

    gap:45px;

}

.logo-michelin{

    width:180px;

}

.logo-surfsight{

    width:150px;

}

.logo-qrbus{

    width:90px;

}

.footer-portada{

    margin-top:90px;

    color:#666;

    font-size:13px;

    line-height:1.6;

}
/* ===========================
   ESTILOS GENERALES
=========================== */

*{
    box-sizing:border-box;
}

body{

    margin:0;

    background:#ECEFF3;

    font-family:"Segoe UI",Arial,sans-serif;

    color:#1E293B;

}

.pagina{

    width:210mm;

    min-height:297mm;

    margin:20px auto;

    padding:18mm;

    background:white;

    box-shadow:0 3px 10px rgba(0,0,0,.08);

    page-break-after:always;

}

.pagina:last-child{

    page-break-after:auto;

}

@page{

    size:A4;

    margin:0;

}

/* ===========================
   TÍTULOS
=========================== */

.titulo{

    font-size:34px;

    font-weight:700;

    color:#0F172A;

    margin-bottom:25px;

}

.subtitulo{

    font-size:22px;

    font-weight:600;

    color:#0F9D8A;

    margin-top:35px;

    margin-bottom:15px;

}

.texto{

    font-size:15px;

    color:#475569;

    line-height:1.75;

    text-align:justify;

}

/* ===========================
   CARDS
=========================== */

.card{

    position:relative;

    background:#fff;

    border:1px solid #E5E7EB;

    border-radius:12px;

    padding:20px 15px;

    text-align:center;

    overflow:hidden;

    box-shadow:0 1px 3px rgba(0,0,0,.05);

}

.card::before{

    content:"";

    position:absolute;

    top:0;

    left:0;

    width:100%;

    height:5px;

    background:#0F9D8A;

}

.card-numero{

    font-size:34px;

    font-weight:700;

    color:#111827;

    line-height:1;

    margin:10px 0 12px;

}

.card-texto{

    font-size:12px;

    letter-spacing:1px;

    text-transform:uppercase;

    color:#64748B;

    font-weight:600;

}

/* ===========================
   METODOLOGÍA
=========================== */

.metodologia{

    margin-top:20px;

}

.paso{

    display:flex;

    gap:10px;

    margin-bottom:18px;

    align-items:flex-start;

}

.numero{

    width:38px;

    height:38px;

    font-size:18px;

}

.contenido{

    flex:1;

}

.contenido h3{

    margin:0 0 6px;

    color:#0F9D8A;

    font-size:18px;

}

.contenido p{

    margin:0 0 8px;

    line-height:1.45;

    color:#475569;

    text-align:justify;

    font-size:14px;

}
/* ===========================
   DASHBOARD INFORME
=========================== */

/* ===========================
   KPIs DASHBOARD
=========================== */

.qrbus-dash-kpis{

    display:grid;

    grid-template-columns:repeat(4,minmax(0,1fr));

    gap:12px;

    margin:25px 0 30px;

}

.qrbus-dash-kpi{

    display:flex;

    align-items:center;

    gap:12px;

    min-width:0;

    width:100%;

    background:#FFFFFF;

    border:1px solid #E2E8F0;

    border-radius:16px;

    box-shadow:0 3px 14px rgba(0,0,0,.08);

}

.qrbus-kpi-circle{

    width:42px;

    height:42px;

    border-radius:50%;

    display:flex;

    justify-content:center;

    align-items:center;

    color:#fff;

    font-size:18px;

    flex-shrink:0;

}

.qrbus-kpi-circle.green{
    background:#0F9D8A;
}

.qrbus-kpi-circle.blue{
    background:#3B82F6;
}

.qrbus-kpi-circle.orange{
    background:#F59E0B;
}

.qrbus-kpi-circle.purple{
    background:#A855F7;
}

.qrbus-dash-kpi .valor{

    font-size:26px;

    font-weight:700;

    overflow-wrap:anywhere;

}


.qrbus-dash-kpi .label{

    font-size:12px;

    line-height:1.3;

}

.cards{

    display:grid;

    grid-template-columns:repeat(4,1fr);

    gap:18px;

    margin:25px 0;

}

.qrbus-cliente-graficos{

    margin:30px 0;

}

.qrbus-card{

    background:#fff;

    border:1px solid #E5E7EB;

    border-radius:12px;

    padding:20px;

    box-shadow:0 1px 4px rgba(0,0,0,.06);

    page-break-inside: avoid;

    break-inside: avoid;

}

.qrbus-card h3{

    margin:0 0 15px;

    font-size:18px;

    color:#0F172A;

}

/* ===========================
   RANKING SAFETY POR UNIDAD
=========================== */

.qrbus-tabla-ranking{

    width:100%;
    border-collapse:collapse;
    margin-top:15px;
    table-layout:fixed;
    font-size:13px;

}

.qrbus-tabla-ranking th{

    padding:9px 10px;
    text-align:left;
    background:#F1F5F9;
    color:#475569;
    font-weight:700;
    border-bottom:2px solid #CBD5E1;

}

.qrbus-tabla-ranking td{

    padding:8px 10px;
    color:#1E293B;
    border-bottom:1px solid #E2E8F0;
    vertical-align:middle;

}

.qrbus-tabla-ranking tbody tr:nth-child(even){
    background:#F8FAFC;
}

.qrbus-tabla-ranking th:nth-child(1),
.qrbus-tabla-ranking td:nth-child(1){
    width:9%;
    text-align:center;
}

.qrbus-tabla-ranking th:nth-child(2),
.qrbus-tabla-ranking td:nth-child(2){
    width:21%;
}

.qrbus-tabla-ranking th:nth-child(3),
.qrbus-tabla-ranking td:nth-child(3){
    width:24%;
    text-align:center;
}

.qrbus-tabla-ranking th:nth-child(4),
.qrbus-tabla-ranking td:nth-child(4){
    width:46%;
}

.qrbus-score-badge{

    display:inline-block;
    min-width:42px;
    padding:4px 9px;
    border-radius:999px;
    color:#FFFFFF;
    font-weight:700;
    text-align:center;
    border:1px solid rgba(0,0,0,.12);

}

.qrbus-chart-container{

    position:relative;

    height:280px;

}

.qrbus-grid-tablas{

    display:grid;

    grid-template-columns:1fr 1fr;

    gap:18px;

    align-items:start;

    margin-top:20px;

}

.qrbus-ranking-item{

    margin-bottom:12px;

}

.qrbus-ranking-top{

    display:flex;

    justify-content:space-between;

    font-size:14px;

    margin-bottom:5px;

}

.qrbus-ranking-bar{

    height:6px;

    background:#E5E7EB;

    border-radius:999px;

    overflow:hidden;

}

.qrbus-ranking-bar div{

    height:100%;

    background:#0F9D8A;

}

/* ===========================
   IMPRESIÓN
=========================== */

@media print{

    body{

        background:white;

    }

    .pagina{

        margin:0;

        box-shadow:none;

    }

}
      </style>

</head>

        <body>

    ${crearPortadaHTML(
            cliente,
            scoring,
            inicio,
            fin
        )}

    ${crearMetodologiaHTML()}

    ${crearDashboardHTML(
            datosCliente,
            scoring,
            topUnidades,
            topChoferes,
            rankingSafetyVehiculos,
            tipos,
            eventosPorDia
        )}

</body>
        </html>
    `;
    }

    async function exportarInformeCliente(
    cliente,
     datosCliente,
     scoring,
     topUnidades,
     topChoferes,
     rankingSafetyVehiculos,
     tipos,
     eventosPorDia,
     inicio,
     fin
    ) {

        const html = generarInformeHTML(
            cliente,
            datosCliente,
            scoring,
            topUnidades,
            topChoferes,
            rankingSafetyVehiculos,
            tipos,
            eventosPorDia,
            inicio,
            fin
        );
        const ventana = window.open("", "_blank");

        ventana.document.open();
        ventana.document.write(html);
        ventana.document.close();

        const script = ventana.document.createElement("script");

        script.src = "https://cdn.jsdelivr.net/npm/chart.js";

        script.onload = () => {

            const scoreContainer =
                  ventana.document.querySelector("#qrbus-score-cliente");

            if (scoreContainer) {

                scoreContainer.innerHTML =
                    renderSafetyScore(scoring);

            }

            console.log(
                ventana.document.querySelector("#qrbus-chart-dia-cliente")
            );

            console.log(
                ventana.document.querySelector(".qrbus-chart-container")
            );

            dibujarGraficosCliente(
                ventana.document,
                tipos,
                eventosPorDia
            );

        };

        ventana.document.head.appendChild(script);

    }


    function esperarBody(callback) {
        if (document.body) callback();
        else requestAnimationFrame(() => esperarBody(callback));
    }

    async function main() {

        try {

            log("Iniciando QRBus Suite...");
            if (location.hostname.includes("smartcamera.michelin.com")) {

                const michelin = new MichelinAPI();

                const ejecutar = async () => {
                    try {
                        await michelin.init();
                    } catch (e) {
                        error("Error al actualizar Michelin:", e);
                        await Storage.guardarError("michelin", e.message);
                    }
                };

                await ejecutar();
                window.michelin = michelin;
                setInterval(ejecutar, CONFIG.refreshMs);
                return;

            }

            if (location.hostname.includes("app.surfsight.net")) {

                const surfsight = new SurfsightAPI();

                const ejecutar = async () => {
                    try {
                        await surfsight.init();
                    } catch (e) {
                        error("Error al actualizar Surfsight:", e);
                        await Storage.guardarError("surfsight", e.message);
                    }
                };

                await ejecutar();
                window.surfsight = surfsight;
                setInterval(ejecutar, CONFIG.refreshMs);
                return;

            }

            if (location.hostname.includes("qrbus.com.ar")) {

                esperarBody(observarHome);


                const esperarTabla = setInterval(async () => {

                    const cantidad = document.querySelectorAll("td.mat-column-identificador").length;
                    if (cantidad === 0) return;

                    clearInterval(esperarTabla);

                    await QRBusUI.init();
                    QRBusUI.observarTabla();

                    setInterval(async () => {

                        try {

                            await QRBusUI.init();

                        } catch (e) {

                            error(
                                "Error al actualizar QRBus:",
                                e
                            );

                        }

                    }, CONFIG.refreshMs);

                }, 500);

            }

        } catch (e) {
            error(e);
        }


    }

    main();

})();
