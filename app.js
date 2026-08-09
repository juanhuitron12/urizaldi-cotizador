/* =========================================================================
   URIZALDI — Generador de Cotizaciones
   Lógica de la aplicación (vanilla JS, sin dependencias de backend)
   ========================================================================= */

(function () {
  "use strict";

  /* -----------------------------------------------------------------------
     1. CATÁLOGO DE SERVICIOS
     Textos sugeridos (editables) para la descripción de cada servicio.
     Se usan como punto de partida, nunca se imponen.
  --------------------------------------------------------------------------*/
  const SERVICIOS = {
    consulta: {
      nombre: "Consulta Jurídica",
      descripcion:
        "Sesión profesional para analizar la situación planteada por el cliente, ordenar los hechos relevantes y explicar de manera comprensible las alternativas jurídicas disponibles."
    },
    revision: {
      nombre: "Revisión de Contrato",
      descripcion:
        "Revisión jurídica del contrato proporcionado por el cliente, incluyendo identificación de obligaciones, derechos, riesgos contractuales, inconsistencias y observaciones generales antes de su firma."
    },
    elaboracion: {
      nombre: "Elaboración de Contrato",
      descripcion:
        "Preparación de un contrato adaptado al acuerdo particular entre las partes, evitando el uso de formatos genéricos y considerando las condiciones específicas informadas por el cliente."
    },
    asesoria: {
      nombre: "Asesoría Contractual para Negocios",
      descripcion:
        "Acompañamiento jurídico preventivo dirigido a profesionistas independientes y pequeños negocios que requieren documentar correctamente sus relaciones comerciales."
    },
    otro: {
      nombre: "Servicio personalizado",
      descripcion: ""
    }
  };

  const DEFAULT_CONDICIONES =
    "Para iniciar el servicio se requiere la aceptación de la presente cotización y el pago acordado. Los trabajos adicionales o modificaciones fuera del alcance señalado podrán cotizarse por separado.";

  const DEFAULT_NOTA =
    "La presente propuesta tiene carácter informativo y comercial respecto de los servicios profesionales descritos. El alcance definitivo del servicio quedará determinado por la información y documentación proporcionada por el cliente y, cuando corresponda, por la aceptación de las condiciones de prestación del servicio.";

  const STORAGE_CONFIG = "urizaldi_config_v1";
  const IVA_RATE = 0.16;

  /* -----------------------------------------------------------------------
     2. CONFIGURACIÓN PERSISTENTE (no sensible)
     Folio consecutivo + datos de contacto + textos por defecto.
     Nunca se guarda documentación ni información jurídica del cliente.
  --------------------------------------------------------------------------*/
  function loadConfig() {
    const fallback = {
      year: new Date().getFullYear(),
      nextSeq: 1,
      contacto: { telefono: "", correo: "", redes: "" }
    };
    try {
      const raw = localStorage.getItem(STORAGE_CONFIG);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return Object.assign(fallback, parsed);
    } catch (e) {
      return fallback;
    }
  }

  function saveConfig(config) {
    try {
      localStorage.setItem(STORAGE_CONFIG, JSON.stringify(config));
    } catch (e) {
      /* localStorage no disponible: la app sigue funcionando en memoria */
    }
  }

  let config = loadConfig();

  function ensureYearFresh() {
    const year = new Date().getFullYear();
    if (config.year !== year) {
      config.year = year;
      config.nextSeq = 1;
      saveConfig(config);
    }
  }

  function formatFolio(seq) {
    return "URZ-" + config.year + "-" + String(seq).padStart(3, "0");
  }

  /* Muestra cuál sería el próximo folio, sin consumirlo todavía. Se usa al
     abrir la app o al iniciar una cotización nueva, para no "quemar"
     números de folio con solo abrir o recargar la página. */
  function peekFolio() {
    ensureYearFresh();
    return formatFolio(config.nextSeq);
  }

  /* Reserva definitivamente el próximo folio (avanza y persiste el
     consecutivo). Se llama únicamente al generar la cotización, es decir,
     cada vez que realmente se produce una cotización nueva. */
  function commitFolio() {
    ensureYearFresh();
    const seq = config.nextSeq;
    config.nextSeq += 1;
    saveConfig(config);
    return formatFolio(seq);
  }

  /* -----------------------------------------------------------------------
     3. ESTADO DE LA COTIZACIÓN EN CURSO
  --------------------------------------------------------------------------*/
  let conceptoUid = 0;
  function newConcepto(descripcion, monto) {
    conceptoUid += 1;
    return { id: "c" + conceptoUid, descripcion: descripcion || "", monto: monto || "" };
  }

  let state = {
    folio: "",
    fecha: "",
    vigencia: 10,
    cliente: { nombre: "", empresa: "", telefono: "", correo: "" },
    servicioTipo: "consulta",
    servicioPersonalizado: "",
    descripcion: "",
    conceptos: [newConcepto("Honorarios profesionales", "")],
    aplicaIVA: false,
    condicionesPago: DEFAULT_CONDICIONES,
    notaJuridica: DEFAULT_NOTA
  };

  /* -----------------------------------------------------------------------
     4. UTILIDADES
  --------------------------------------------------------------------------*/
  const $ = (id) => document.getElementById(id);

  const currency = new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: 2
  });

  function formatCurrency(n) {
    return currency.format(isFinite(n) ? n : 0) + " MXN";
  }

  function formatFechaLarga(isoDate) {
    if (!isoDate) return "";
    const [y, m, d] = isoDate.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" });
  }

  function todayISO() {
    const d = new Date();
    const tz = d.getTimezoneOffset() * 60000;
    return new Date(d - tz).toISOString().slice(0, 10);
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("is-visible"), 2400);
  }

  /* -----------------------------------------------------------------------
     5. CÁLCULOS
  --------------------------------------------------------------------------*/
  function computeTotals() {
    const subtotal = state.conceptos.reduce((sum, c) => {
      const v = parseFloat(c.monto);
      return sum + (isFinite(v) ? v : 0);
    }, 0);
    const iva = state.aplicaIVA ? subtotal * IVA_RATE : 0;
    const total = subtotal + iva;
    return { subtotal, iva, total };
  }

  /* -----------------------------------------------------------------------
     6. RENDER — PANEL DE CAPTURA (elementos dinámicos)
  --------------------------------------------------------------------------*/
  function renderConceptoRows() {
    const list = $("conceptosList");
    list.innerHTML = "";
    state.conceptos.forEach((c) => {
      const row = document.createElement("div");
      row.className = "concepto-row";
      row.dataset.id = c.id;
      row.innerHTML =
        '<input type="text" placeholder="Descripción del concepto" class="concepto-desc" value="' +
        escapeAttr(c.descripcion) +
        '">' +
        '<input type="number" placeholder="0.00" step="0.01" min="0" class="concepto-monto" value="' +
        escapeAttr(c.monto) +
        '">' +
        '<button type="button" class="concepto-remove" aria-label="Eliminar concepto" ' +
        (state.conceptos.length <= 1 ? "disabled" : "") +
        ">&times;</button>";
      list.appendChild(row);
    });
  }

  function renderTotalsMini() {
    const { subtotal, iva, total } = computeTotals();
    const el = $("totalsMini");
    let html = "";
    if (state.aplicaIVA) {
      html +=
        '<div class="row muted"><span>Subtotal</span><span>' + formatCurrency(subtotal) + "</span></div>";
      html += '<div class="row muted"><span>IVA (16%)</span><span>' + formatCurrency(iva) + "</span></div>";
    }
    html += '<div class="row total"><span>Total</span><span>' + formatCurrency(total) + "</span></div>";
    el.innerHTML = html;
  }

  function escapeAttr(str) {
    return String(str == null ? "" : str).replace(/"/g, "&quot;");
  }
  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str == null ? "" : str;
    return div.innerHTML;
  }

  /* -----------------------------------------------------------------------
     7. RENDER — DOCUMENTO / VISTA PREVIA
  --------------------------------------------------------------------------*/
  function renderDocument() {
    const servicio = SERVICIOS[state.servicioTipo] || SERVICIOS.otro;
    const nombreServicio =
      state.servicioTipo === "otro" && state.servicioPersonalizado.trim()
        ? state.servicioPersonalizado.trim()
        : servicio.nombre;

    $("docFolio").textContent = state.folio || "—";
    $("docFecha").textContent = state.fecha ? formatFechaLarga(state.fecha) : "—";
    $("docVigencia").textContent =
      "Vigencia de la propuesta: " + (state.vigencia || "—") + " días naturales";

    $("docServicioNombre").textContent = nombreServicio;

    $("docClienteNombre").textContent = state.cliente.nombre.trim() || "Cliente por definir";
    $("docClienteEmpresa").textContent = state.cliente.empresa.trim();
    $("docClienteEmpresa").style.display = state.cliente.empresa.trim() ? "block" : "none";

    const contactoParts = [];
    if (state.cliente.telefono.trim()) contactoParts.push(state.cliente.telefono.trim());
    if (state.cliente.correo.trim()) contactoParts.push(state.cliente.correo.trim());
    $("docClienteContacto").textContent = contactoParts.join("  ·  ");

    $("docDescripcion").textContent = state.descripcion.trim() || servicio.descripcion || "—";

    // Tabla de conceptos
    const tbody = $("docConceptos");
    tbody.innerHTML = "";
    state.conceptos.forEach((c) => {
      const monto = parseFloat(c.monto);
      const tr = document.createElement("tr");
      tr.innerHTML =
        "<td>" +
        escapeHtml(c.descripcion.trim() || "Concepto") +
        '</td><td class="num">' +
        formatCurrency(isFinite(monto) ? monto : 0) +
        "</td>";
      tbody.appendChild(tr);
    });

    // Totales
    const { subtotal, iva, total } = computeTotals();
    let totalsHtml = "";
    if (state.aplicaIVA) {
      totalsHtml += '<div class="row"><span>Subtotal</span><span>' + formatCurrency(subtotal) + "</span></div>";
      totalsHtml += '<div class="row"><span>IVA (16%)</span><span>' + formatCurrency(iva) + "</span></div>";
    }
    totalsHtml += '<div class="row total"><span>Total</span><span>' + formatCurrency(total) + "</span></div>";
    $("docTotals").innerHTML = totalsHtml;

    $("docCondiciones").textContent = state.condicionesPago.trim() || DEFAULT_CONDICIONES;
    $("docNota").textContent = state.notaJuridica.trim() || DEFAULT_NOTA;

    const contactoLines = [];
    if (state.contacto && state.contacto.telefono) contactoLines.push(state.contacto.telefono);
    if (state.contacto && state.contacto.correo) contactoLines.push(state.contacto.correo);
    if (state.contacto && state.contacto.redes) contactoLines.push(state.contacto.redes);
    $("docContacto").innerHTML = contactoLines.map(escapeHtml).join("<br>");
  }

  /* -----------------------------------------------------------------------
     8. SINCRONIZACIÓN FORM -> STATE -> RENDER
  --------------------------------------------------------------------------*/
  function readFormIntoState() {
    state.folio = $("folio").value.trim();
    state.fecha = $("fecha").value;
    state.vigencia = parseInt($("vigencia").value, 10) || 0;

    state.cliente.nombre = $("clienteNombre").value;
    state.cliente.empresa = $("clienteEmpresa").value;
    state.cliente.telefono = $("clienteTelefono").value;
    state.cliente.correo = $("clienteCorreo").value;

    state.servicioTipo = $("servicioTipo").value;
    state.servicioPersonalizado = $("servicioPersonalizado").value;
    state.descripcion = $("descripcion").value;

    document.querySelectorAll(".concepto-row").forEach((row) => {
      const id = row.dataset.id;
      const c = state.conceptos.find((x) => x.id === id);
      if (!c) return;
      c.descripcion = row.querySelector(".concepto-desc").value;
      c.monto = row.querySelector(".concepto-monto").value;
    });

    state.aplicaIVA = $("aplicaIVA").checked;
    state.condicionesPago = $("condicionesPago").value;
    state.notaJuridica = $("notaJuridica").value;

    state.contacto = {
      telefono: $("contactoTelefono").value,
      correo: $("contactoCorreo").value,
      redes: $("contactoRedes").value
    };
  }

  function refresh() {
    readFormIntoState();
    renderTotalsMini();
    renderDocument();
  }

  /* -----------------------------------------------------------------------
     9. INICIALIZAR FORMULARIO CON EL ESTADO ACTUAL
  --------------------------------------------------------------------------*/
  function paintFormFromState() {
    $("folio").value = state.folio;
    $("fecha").value = state.fecha;
    $("vigencia").value = state.vigencia;

    $("clienteNombre").value = state.cliente.nombre;
    $("clienteEmpresa").value = state.cliente.empresa;
    $("clienteTelefono").value = state.cliente.telefono;
    $("clienteCorreo").value = state.cliente.correo;

    $("servicioTipo").value = state.servicioTipo;
    $("servicioPersonalizado").value = state.servicioPersonalizado;
    toggleServicioPersonalizado();
    $("descripcion").value = state.descripcion;

    renderConceptoRows();

    $("aplicaIVA").checked = state.aplicaIVA;
    $("condicionesPago").value = state.condicionesPago;
    $("notaJuridica").value = state.notaJuridica;

    $("contactoTelefono").value = (state.contacto && state.contacto.telefono) || config.contacto.telefono;
    $("contactoCorreo").value = (state.contacto && state.contacto.correo) || config.contacto.correo;
    $("contactoRedes").value = (state.contacto && state.contacto.redes) || config.contacto.redes;

    refresh();
  }

  function toggleServicioPersonalizado() {
    const isOtro = $("servicioTipo").value === "otro";
    $("servicioPersonalizadoWrap").style.display = isOtro ? "block" : "none";
  }

  /* -----------------------------------------------------------------------
     10. NUEVA COTIZACIÓN
  --------------------------------------------------------------------------*/
  function iniciarNuevaCotizacion() {
    state = {
      folio: peekFolio(),
      folioConfirmado: false,
      fecha: todayISO(),
      vigencia: 10,
      cliente: { nombre: "", empresa: "", telefono: "", correo: "" },
      servicioTipo: "consulta",
      servicioPersonalizado: "",
      descripcion: "",
      conceptos: [newConcepto("Honorarios profesionales", "")],
      aplicaIVA: false,
      condicionesPago: DEFAULT_CONDICIONES,
      notaJuridica: DEFAULT_NOTA,
      contacto: {
        telefono: config.contacto.telefono,
        correo: config.contacto.correo,
        redes: config.contacto.redes
      }
    };
    paintFormFromState();
    $("clienteNombre").focus();
  }

  /* Confirma (reserva) el folio la primera vez que esta cotización se
     genera, imprime o exporta — así el consecutivo solo avanza cuando la
     cotización realmente se produce, nunca solo por abrir la aplicación. */
  function confirmFolioIfNeeded() {
    if (state.folioConfirmado) return;
    commitFolio();
    state.folioConfirmado = true;
  }

  /* -----------------------------------------------------------------------
     11. EVENTOS — FORMULARIO
  --------------------------------------------------------------------------*/
  function bindFormEvents() {
    const form = $("quoteForm");
    form.addEventListener("input", refresh);
    form.addEventListener("change", refresh);

    $("servicioTipo").addEventListener("change", () => {
      toggleServicioPersonalizado();
      const servicio = SERVICIOS[$("servicioTipo").value] || SERVICIOS.otro;
      if (!$("descripcion").value.trim()) $("descripcion").value = servicio.descripcion;
      refresh();
    });

    document.querySelectorAll(".field-suggest").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.getAttribute("data-suggest");
        const servicio = SERVICIOS[$("servicioTipo").value] || SERVICIOS.otro;
        $(target).value = servicio[target] || "";
        refresh();
      });
    });

    $("btnAddConcepto").addEventListener("click", () => {
      readFormIntoState();
      state.conceptos.push(newConcepto("", ""));
      renderConceptoRows();
      refresh();
      const rows = document.querySelectorAll(".concepto-row .concepto-desc");
      if (rows.length) rows[rows.length - 1].focus();
    });

    $("conceptosList").addEventListener("click", (e) => {
      const btn = e.target.closest(".concepto-remove");
      if (!btn) return;
      readFormIntoState();
      const row = btn.closest(".concepto-row");
      const id = row.dataset.id;
      if (state.conceptos.length <= 1) return;
      state.conceptos = state.conceptos.filter((c) => c.id !== id);
      renderConceptoRows();
      refresh();
    });

    $("btnNueva").addEventListener("click", () => {
      if (confirm("¿Iniciar una nueva cotización? Se conservará el folio consecutivo y los datos de contacto.")) {
        iniciarNuevaCotizacion();
        showToast("Nueva cotización iniciada");
      }
    });

    $("btnGenerar").addEventListener("click", () => {
      refresh();
      confirmFolioIfNeeded();
      showToast("Cotización generada · Folio " + state.folio);
      setActiveTab("preview");
    });

    $("btnImprimir").addEventListener("click", () => {
      refresh();
      confirmFolioIfNeeded();
      window.print();
    });

    $("btnImagen").addEventListener("click", () => {
      confirmFolioIfNeeded();
      downloadAsImage();
    });
  }

  /* -----------------------------------------------------------------------
     12. DESCARGAR COMO IMAGEN (html2canvas)
  --------------------------------------------------------------------------*/
  function downloadAsImage() {
    const btn = $("btnImagen");
    const label = btn.querySelector(".doc-action-btn__label");
    const original = label.textContent;

    if (typeof html2canvas === "undefined") {
      showToast("No se pudo cargar el generador de imágenes. Revisa tu conexión.");
      return;
    }

    label.textContent = "Generando…";
    btn.disabled = true;

    html2canvas($("document"), {
      backgroundColor: "#FBF9F5",
      scale: Math.min(2, window.devicePixelRatio || 1.5)
    })
      .then((canvas) => {
        const link = document.createElement("a");
        link.download = (state.folio || "cotizacion-urizaldi") + ".png";
        link.href = canvas.toDataURL("image/png");
        link.click();
        showToast("Imagen descargada");
      })
      .catch(() => {
        showToast("No se pudo generar la imagen");
      })
      .finally(() => {
        label.textContent = original;
        btn.disabled = false;
      });
  }

  /* -----------------------------------------------------------------------
     13. TABS MÓVILES
  --------------------------------------------------------------------------*/
  function setActiveTab(tab) {
    document.body.classList.toggle("tab-preview", tab === "preview");
    document.querySelectorAll(".mobile-tabs button").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.tab === tab);
    });
  }

  function bindTabEvents() {
    document.querySelectorAll(".mobile-tabs button").forEach((b) => {
      b.addEventListener("click", () => setActiveTab(b.dataset.tab));
    });
  }

  /* -----------------------------------------------------------------------
     14. GUARDAR CONTACTO EN CONFIGURACIÓN GENERAL
  --------------------------------------------------------------------------*/
  function bindConfigPersistence() {
    ["contactoTelefono", "contactoCorreo", "contactoRedes"].forEach((id) => {
      $(id).addEventListener("change", () => {
        config.contacto = {
          telefono: $("contactoTelefono").value,
          correo: $("contactoCorreo").value,
          redes: $("contactoRedes").value
        };
        saveConfig(config);
      });
    });
  }

  /* -----------------------------------------------------------------------
     15. INICIALIZACIÓN
  --------------------------------------------------------------------------*/
  function init() {
    bindFormEvents();
    bindTabEvents();
    bindConfigPersistence();
    iniciarNuevaCotizacion();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
