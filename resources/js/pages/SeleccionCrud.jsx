import React, { useState, useEffect, useMemo } from 'react';
import { useAcciones } from "../hooks/useAcciones";
import { useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../api/axios';
import { SearchableSelect, FilterDropdown } from '../components/SearchableSelect';
import { IconEye, IconEdit, IconClose } from '../components/Icons';
import BotonExportar from '../components/BotonExportar';

/* ── Helpers ────────────────────────────────────────────────────────── */
const today = () => new Date().toISOString().slice(0, 10);

const fmtDate = d =>
  d ? new Date(d + 'T00:00:00').toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' }) : '-';

const OPT = {
  procesos:    ['Administrativo', 'Operativo', 'Comercial'],
  tipos:       ['RP: Reemplazo', 'CN: Cargo Nuevo'],
  paises:      ['Colombia', 'Perú', 'Ecuador', 'México'],
  estados:     ['Abierta', 'En proceso', 'Completada', 'Cancelada'],
  sino:        ['Sí', 'No'],
  tipos_doc:   ['Cédula de Ciudadanía', 'Cédula de Extranjería', 'Pasaporte', 'Tarjeta de Identidad'],
  fuentes:     ['Fase Inicial', 'Vinculacion temporal', 'Vinculacion directa'],
  fuentes_esp: ['Pendiente de Aval', 'Contratar por S&M'],
};


function pages(p, t) {
  if (t <= 7) return Array.from({ length: t }, (_, i) => i + 1);
  const [l, r] = [p - 2, p + 2], out = [1];
  if (l > 2) out.push('...');
  for (let i = Math.max(2, l); i <= Math.min(t - 1, r); i++) out.push(i);
  if (r < t - 1) out.push('...');
  out.push(t); return out;
}

const estadoColor = (e = '') => {
  const v = e.toLowerCase();
  if (v === 'abierta' || v === 'activa') return ['#dbeafe', '#1e40af'];
  if (v === 'completada') return ['#d1fae5', '#065f46'];
  if (v === 'cancelada') return ['#fee2e2', '#991b1b'];
  if (v === 'en proceso') return ['#fef3c7', '#92400e'];
  return ['var(--bg)', 'var(--text-muted)'];
};

/* ── Style tokens ───────────────────────────────────────────────────── */
const NUN = 'Nunito,sans-serif';
const POP = "'Poppins',sans-serif";
const BD = '1.5px solid var(--border)';
const RSM = 'var(--radius-sm)';
const _btn = { height: 40, borderRadius: RSM, fontSize: '0.88rem', fontWeight: 700, cursor: 'pointer', fontFamily: NUN, whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 };
const _inp = { width: '100%', boxSizing: 'border-box', padding: '8px 10px', border: BD, borderRadius: RSM, fontSize: '0.87rem', fontFamily: NUN, outline: 'none' };
const _pgb = { minWidth: 32, height: 32, padding: '0 8px', border: BD, borderRadius: 6, fontSize: '0.87rem', fontWeight: 700, fontFamily: NUN, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' };

/* ── Component ──────────────────────────────────────────────────────── */
export default function SeleccionCrud() {
    // Acciones que la matriz de Permisos le deja hacer a este rol aquí (el servidor las vuelve a validar).
    const puede = useAcciones();
  const qc = useQueryClient();
  const [data, setData] = useState([]);
  const [catalogs, setCatalogs] = useState({ cargos: [], proyectos: [], responsables: [], ciudades: [], empleadores: [] });
  const [empresas, setEmpresas] = useState([]);
  // loadingData derived from React Query
  const [saving, setSaving] = useState(false);

  const [estadoF, setEstadoF] = useState('Todas');
  // Más filtros de la lista (sobre las requisiciones ya cargadas): texto, cargo, proyecto,
  // tipo, ciudad y rango de fecha de solicitud.
  const [buscarReq, setBuscarReq] = useState('');
  const [cargoF, setCargoF] = useState('Todos');
  const [proyectoF, setProyectoF] = useState('Todos');
  const [tipoF, setTipoF] = useState('Todos');
  const [ciudadF, setCiudadF] = useState('Todas');
  const [fechaDesdeF, setFechaDesdeF] = useState('');
  const [fechaHastaF, setFechaHastaF] = useState('');
  const [modal, setModal] = useState(false);
  const [mode, setMode] = useState('create');
  const [form, setForm] = useState({});
  const [errors, setErrors] = useState({});
  const [page, setPage] = useState(1);
  const [copiedId, setCopiedId] = useState(null);

  const PER = 10;

  /* ── Load initial data via React Query (cached) ────────────────── */
  const { data: _qReqs,    isLoading: _l1 } = useQuery({ queryKey: ['requisiciones'],       queryFn: () => api.get('/requisiciones').then(r => r.data) });
  const { data: _qCats,    isLoading: _l2 } = useQuery({ queryKey: ['seleccion-catalogos'], queryFn: () => api.get('/seleccion/catalogos').then(r => r.data) });
  const { data: _qEmpresas,isLoading: _l3 } = useQuery({ queryKey: ['empresas'],            queryFn: () => api.get('/empresas').then(r => r.data) });
  const loadingData = _l1 || _l2 || _l3;

  useEffect(() => { if (_qReqs)     setData(_qReqs); },     [_qReqs]);
  useEffect(() => { if (_qCats)     setCatalogs(_qCats); }, [_qCats]);
  useEffect(() => { if (_qEmpresas) setEmpresas(_qEmpresas); }, [_qEmpresas]);

  useEffect(() => {
    const open = modal;
    document.documentElement.style.overflowY = open ? 'hidden' : '';
    document.body.style.overflowY = open ? 'hidden' : '';
    return () => { document.documentElement.style.overflowY = ''; document.body.style.overflowY = ''; };
  }, [modal]);

  useEffect(() => { setPage(1); }, [estadoF, buscarReq, cargoF, proyectoF, tipoF, ciudadF, fechaDesdeF, fechaHastaF]);

  const ch    = k => e => setForm(p => ({ ...p, [k]: e.target.value }));
  const chVal = k => val => {
    setForm(p => {
      const next = { ...p, [k]: val };
      // Al cambiar de ciudad se descarta la sede si no pertenece a la nueva ciudad.
      if (k === 'ciudad_id' && p.sede_id) {
        const sede = (catalogs.sedes || []).find(s => String(s.id) === String(p.sede_id));
        if (sede && String(sede.id_ciudad) !== String(val)) next.sede_id = '';
      }
      // La sede trae su regional (si la tiene registrada en Parámetros > Sedes).
      if (k === 'sede_id') {
        const sede = (catalogs.sedes || []).find(s => String(s.id) === String(val));
        if (sede?.regional_id) next.regional_id = String(sede.regional_id);
      }
      return next;
    });
    if (k === 'sede_id' || k === 'regional_id') {
      setErrors(prev => ({ ...prev, [k]: undefined, ...(k === 'sede_id' ? { regional_id: undefined } : {}) }));
    }
    // Cambiar proyecto o empresa puede resolver el choque de EmpresaProyectoRules: limpiar ese error.
    // (El empleador ya no va en la requisición: se elige al dar el aval en Candidatos.)
    if (k === 'proyecto_id' || k === 'empresa_id') {
      setErrors(prev => {
        if (!prev.proyecto_id && !prev.empresa_id && !prev._general) return prev;
        const { proyecto_id, empresa_id, _general, ...rest } = prev;
        return rest;
      });
    }
  };

  const reload = () => {
    api.get('/requisiciones').then(r => setData(r.data)).catch(console.error);
  };

  /* ── Derived data ──────────────────────────────────────────────── */
  const ciudadesOpts     = (catalogs.ciudades || []).map(c => ({ value: String(c.id), label: c.nombre }));
  const proyectosOpts    = (catalogs.proyectos || []).map(p => ({ value: String(p.value), label: p.label }));
  const responsablesOpts = (catalogs.responsables || []).map(u => ({ value: u.name, label: u.name }));
  const empresasOpts     = (empresas || []).map(e => ({ value: String(e.id), label: e.nombre }));
  // Cargos del catálogo (Parámetros > Cargos): el requerido se guarda por id.
  const cargosOpts       = (catalogs.cargos || []).map(c => ({ value: String(c.id), label: c.nombre }));
  // El del solicitante se guarda como texto (viene del empleado elegido): si ese texto no
  // está en el catálogo, se conserva como opción para no perderlo.
  const cargosSolicitanteOpts = (() => {
    const nombres = (catalogs.cargos || []).map(c => c.nombre);
    const actual = (form?.cargo_solicitante || '').trim();
    const lista = actual && !nombres.includes(actual) ? [actual, ...nombres] : nombres;
    return lista.map(n => ({ value: n, label: n }));
  })();
  // Sedes de la ciudad de operación; si la ciudad no tiene sedes registradas, se muestran todas.
  const sedesCiudad      = (catalogs.sedes || []).filter(s => form.ciudad_id && String(s.id_ciudad) === String(form.ciudad_id));
  const sedesOpts        = (sedesCiudad.length ? sedesCiudad : (catalogs.sedes || []))
                             .map(s => ({ value: String(s.id), label: s.nombre }));
  const regionalesOpts   = (catalogs.regionales || []).map(r => ({ value: String(r.id), label: r.nombre }));

  const handleSolicitanteChange = (name) => {
    const user = (catalogs.responsables || []).find(u => u.name === name);
    // Su cargo con el nombre exacto del catálogo (el del empleado puede venir en otra forma).
    const cargoUser = user?.cargo
      ? ((catalogs.cargos || []).find(c => c.nombre.trim().toUpperCase() === user.cargo.trim().toUpperCase())?.nombre ?? user.cargo)
      : null;
    setForm(p => ({
      ...p,
      nombre_responsable:    name,
      numero_identificacion: user?.cedula ?? p.numero_identificacion ?? '',
      cargo_solicitante:     cargoUser    ?? p.cargo_solicitante ?? '',
    }));
  };

  /* ── Modal requisicion ─────────────────────────────────────────── */
  const openModal = (m, row = null) => {
    setMode(m);
    setErrors({});
    if (m === 'create') {
      setForm({ fecha_solicitud: today(), estado: 'Abierta', solicitud_confidencial: 'No', pais: 'Colombia', requeridas: '' });
    } else if (row) {
      setForm({
        id:                          row.id,
        nombre_responsable:          row.responsable || '',
        numero_identificacion:       row.nro_identificacion || '',
        cargo_solicitante:           row.cargo_solicitante || '',
        fecha_solicitud:             row.fecha_solicitud || today(),
        proceso:                     row.proceso || '',
        numero_identificacion_proceso: row.nro_identificacion_proceso,
        cargo_id:                    row.cargo_id != null ? String(row.cargo_id) : '',
        tipo_solicitud:              row.tipo_solicitud || '',
        proyecto_id:                 row.proyecto_id != null ? String(row.proyecto_id) : '',
        empresa_id:                  row.empresa_id  != null ? String(row.empresa_id)  : '',
        fecha_ingreso:               row.fecha_ingreso || '',
        pais:                        row.pais || 'Colombia',
        fecha_cierre:                row.fecha_cierre || '',
        ciudad_id:                   row.ciudad_id != null ? String(row.ciudad_id) : '',
        sede_id:                     row.sede_id != null ? String(row.sede_id) : '',
        regional_id:                 row.regional_id != null ? String(row.regional_id) : '',
        observaciones:               row.observaciones || '',
        estado:                      row.estado || 'Abierta',
        solicitud_confidencial:      row.solicitud_confidencial ? 'Sí' : 'No',
        requeridas:                  row.requeridas != null ? String(row.requeridas) : '',
        vacantes_cubiertas:          row.vacantes_cubiertas ?? 0,
      });
    }
    setModal(true);
  };

  const saveModal = async () => {
    setErrors({});
    try {
      setSaving(true);
      const payload = {
        nro_identificacion:     form.numero_identificacion,
        cargo_id:               form.cargo_id       || null,
        cargo_solicitante:      form.cargo_solicitante,
        fecha_solicitud:        form.fecha_solicitud,
        fecha_ingreso:          form.fecha_ingreso  || null,
        fecha_cierre:           form.fecha_cierre   || null,
        requeridas:             parseInt(form.requeridas) || null,
        proyecto_id:            form.proyecto_id    || null,
        empresa_id:             form.empresa_id     || null,
        tipo_solicitud:         form.tipo_solicitud,
        responsable:            form.nombre_responsable,
        proceso:                form.proceso,
        ciudad_id:              form.ciudad_id      || null,
        sede_id:                form.sede_id        || null,
        regional_id:            form.regional_id    || null,
        pais:                   form.pais || 'Colombia',
        estado:                 form.estado || 'Abierta',
        solicitud_confidencial: form.solicitud_confidencial === 'Sí',
        observaciones:          form.observaciones  || null,
      };
      if (mode === 'create') {
        const { data: nr } = await api.post('/requisiciones', payload);
        qc.setQueryData(['requisiciones'], prev => [nr, ...(prev ?? [])]);
      } else {
        const { data: upd } = await api.put(`/requisiciones/${form.id}`, payload);
        qc.setQueryData(['requisiciones'], prev => (prev ?? []).map(r => r.id === form.id ? upd : r));
      }
      setModal(false);
    } catch (e) {
      const apiErrors = e.response?.data?.errors;
      if (apiErrors) {
        const flat = {};
        Object.entries(apiErrors).forEach(([k, v]) => { flat[k] = Array.isArray(v) ? v[0] : v; });
        setErrors(flat);
      } else {
        setErrors({ _general: e.response?.data?.message || e.message || 'No se pudo guardar la requisición.' });
      }
    } finally {
      setSaving(false);
    }
  };

  /* ── Filters & pagination ─────────────────────────────────────── */
  // Opciones de cada filtro: lo que de verdad hay en las requisiciones.
  const opcionesDe = (fn, todos) => [todos, ...[...new Set(data.map(fn).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'))];
  const cargosF     = useMemo(() => opcionesDe(r => r.cargo?.nombre, 'Todos'), [data]);
  const proyectosF  = useMemo(() => opcionesDe(r => r.proyecto?.nombre, 'Todos'), [data]);
  const tiposF      = useMemo(() => opcionesDe(r => r.tipo_solicitud, 'Todos'), [data]);
  const ciudadesF   = useMemo(() => opcionesDe(r => r.ciudad?.nombre, 'Todas'), [data]);
  const sinTildes   = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const hayFiltros  = estadoF !== 'Todas' || buscarReq || cargoF !== 'Todos' || proyectoF !== 'Todos' || tipoF !== 'Todos'
                      || ciudadF !== 'Todas' || fechaDesdeF || fechaHastaF;
  const limpiarFiltros = () => {
    setEstadoF('Todas'); setBuscarReq(''); setCargoF('Todos'); setProyectoF('Todos'); setTipoF('Todos');
    setCiudadF('Todas'); setFechaDesdeF(''); setFechaHastaF('');
  };

  const filtered = useMemo(() => {
    const texto = sinTildes(buscarReq.trim());
    return data.filter(r => {
      const fecha = String(r.fecha_solicitud ?? '').slice(0, 10);
      return (estadoF === 'Todas' || r.estado === estadoF)
        && (cargoF === 'Todos' || r.cargo?.nombre === cargoF)
        && (proyectoF === 'Todos' || r.proyecto?.nombre === proyectoF)
        && (tipoF === 'Todos' || r.tipo_solicitud === tipoF)
        && (ciudadF === 'Todas' || r.ciudad?.nombre === ciudadF)
        && (!fechaDesdeF || (fecha && fecha >= fechaDesdeF))
        && (!fechaHastaF || (fecha && fecha <= fechaHastaF))
        && (!texto || [r.nro_identificacion_proceso, r.cargo?.nombre, r.responsable]
              .some(v => sinTildes(v).includes(texto)));
    });
  }, [data, estadoF, buscarReq, cargoF, proyectoF, tipoF, ciudadF, fechaDesdeF, fechaHastaF]);
  const totalP   = Math.max(1, Math.ceil(filtered.length / PER));
  const paged    = filtered.slice((page - 1) * PER, page * PER);

  // Excel: las mismas columnas y en el mismo orden que la tabla (sin Acciones), con todos
  // los registros que dejan los filtros, no solo la página visible.
  const hojaExportar = () => ({
    nombre: 'Proceso de Selección',
    filas: filtered.map((r, i) => ({ ...r, _item: i + 1 })),
    columnas: [
      { titulo: 'Item',            tipo: 'entero', valor: r => r._item, ancho: 8 },
      { titulo: 'Nro. ID proceso', tipo: 'texto',  valor: r => r.nro_identificacion_proceso },
      { titulo: 'Estado',          tipo: 'texto',  valor: r => r.estado },
      { titulo: 'Cargo requerido', tipo: 'texto',  valor: r => r.cargo?.nombre, ancho: 30 },
      { titulo: 'Vacantes',        tipo: 'texto',  valor: r => `${r.vacantes_cubiertas ?? 0} / ${r.requeridas ?? 1}` },
      { titulo: 'Fecha solicitud', tipo: 'fecha',  valor: r => r.fecha_solicitud },
      { titulo: 'Proyecto',        tipo: 'texto',  valor: r => r.proyecto?.nombre, ancho: 24 },
      { titulo: 'Tipo solicitud',  tipo: 'texto',  valor: r => r.tipo_solicitud, ancho: 18 },
      { titulo: 'Ciudad',          tipo: 'texto',  valor: r => r.ciudad?.nombre, ancho: 20 },
    ],
  });

  const copyFormLink = (row) => {
    if (!row.registro_token) {
      alert('Esta requisición no tiene token. Ábrela y guárdala para generarlo automáticamente.');
      return;
    }
    const url = `${window.location.origin}/registro-candidatos?token=${row.registro_token}`;
    const onSuccess = () => {
      setCopiedId(row.id);
      setTimeout(() => setCopiedId(null), 2500);
    };
    const fallback = () => {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      try { document.execCommand('copy'); onSuccess(); } catch (e) { alert('No se pudo copiar el enlace.'); }
      document.body.removeChild(ta);
    };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(url).then(onSuccess).catch(fallback);
    } else {
      fallback();
    }
  };

  const isRO = m => m === 'view';

  /* ── Render ────────────────────────────────────────────────────── */
  return (
    <div style={S.page}>

      {/* Toolbar */}
      <div style={S.toolbar}>
        <div style={S.filters}>
          <input
            style={S.buscarReq}
            placeholder="Buscar por N° de proceso, cargo o responsable…"
            value={buscarReq}
            onChange={e => setBuscarReq(e.target.value)}
          />
          <FilterDropdown
            label="Estado"
            value={estadoF}
            onChange={setEstadoF}
            options={['Todas', 'Abierta', 'En proceso', 'Completada', 'Cancelada']}
          />
          <FilterDropdown label="Cargo" value={cargoF} onChange={setCargoF} options={cargosF} />
          <FilterDropdown label="Proyecto" value={proyectoF} onChange={setProyectoF} options={proyectosF} />
          <FilterDropdown label="Tipo" value={tipoF} onChange={setTipoF} options={tiposF} />
          <FilterDropdown label="Ciudad" value={ciudadF} onChange={setCiudadF} options={ciudadesF} />
          <label style={S.fechaF}>
            <span>Solicitud desde</span>
            <input type="date" style={S.fechaInput} value={fechaDesdeF} max={fechaHastaF || undefined} onChange={e => setFechaDesdeF(e.target.value)} />
          </label>
          <label style={S.fechaF}>
            <span>hasta</span>
            <input type="date" style={S.fechaInput} value={fechaHastaF} min={fechaDesdeF || undefined} onChange={e => setFechaHastaF(e.target.value)} />
          </label>
          {hayFiltros && <button style={S.btnLimpiar} onClick={limpiarFiltros}>Quitar filtros</button>}
        </div>
        <div style={S.row}>
          <BotonExportar hoja={hojaExportar} nombre="Proceso_de_Seleccion" disabled={loadingData || !filtered.length} style={{ height: 40, padding: '0 16px', fontSize: '0.88rem' }} />
          {puede.crear && <button style={S.btnPrimary} onClick={() => openModal('create')}>+ Nueva requisición</button>}
        </div>
      </div>

      {/* Loading */}
      {loadingData && (
        <div style={{ textAlign: 'center', padding: '48px 0', color: 'var(--text-muted)', fontFamily: NUN, fontSize: '0.9rem' }}>
          Cargando requisiciones…
        </div>
      )}

      {/* Tabla */}
      {!loadingData && (
        <div style={S.card}>
          <table style={S.table}>
            <thead><tr>
              {['Item', 'Nro. ID proceso', 'Estado', 'Cargo requerido', 'Vacantes', 'Fecha solicitud', 'Proyecto', 'Tipo solicitud', 'Ciudad'].map(h => <th key={h} style={S.th}>{h}</th>)}
              <th style={{ ...S.th, textAlign: 'center' }}>Acciones</th>
            </tr></thead>
            <tbody>
              {paged.map((row, i) => {
                const [bg, color] = estadoColor(row.estado);
                return (
                  <tr key={row.id} style={S.tr}>
                    <td style={S.td}>{(page - 1) * PER + i + 1}</td>
                    <td style={S.td}>{row.nro_identificacion_proceso}</td>
                    <td style={S.td}><span style={S.badge(bg, color)}>{row.estado}</span></td>
                    <td style={S.td}>{row.cargo?.nombre || '-'}</td>
                    <td style={S.td} title="Vacantes cubiertas (candidatos con aval) / vacantes requeridas">{row.vacantes_cubiertas ?? 0} / {row.requeridas ?? 1}</td>
                    <td style={S.td}>{fmtDate(row.fecha_solicitud)}</td>
                    <td style={S.td}>{row.proyecto?.nombre || '-'}</td>
                    <td style={S.td}>{row.tipo_solicitud}</td>
                    <td style={S.td}>{row.ciudad?.nombre || '-'}</td>
                    <td style={{ ...S.td, textAlign: 'center' }}>
                      <div style={S.actions}>
                        {puede.editar && <button style={S.aBtn('#e8f8f5', 'var(--primary-dark)')} title="Editar" onClick={() => openModal('edit', row)}><IconEdit size={14}/></button>}
                        <button style={S.aBtn('#e8f0ff', '#1a4fa8')} title="Ver" onClick={() => openModal('view', row)}><IconEye size={14}/></button>
                        {row.estado === 'En proceso' && (
                          <button
                            style={S.aBtn(copiedId === row.id ? '#d1fae5' : '#fef3c7', copiedId === row.id ? '#065f46' : '#92400e')}
                            title={copiedId === row.id ? '¡Enlace copiado!' : `Copiar enlace del formulario (${row.nro_identificacion_proceso})`}
                            onClick={() => copyFormLink(row)}
                          >
                            {copiedId === row.id
                              ? <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                              : <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                            }
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!filtered.length && <tr><td colSpan="10" style={S.empty}>No hay requisiciones que coincidan con la búsqueda.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {/* Paginación */}
      {!loadingData && filtered.length > 0 && (
        <div style={S.pgWrap}>
          <span style={S.pgInfo}>Página {page} · {Math.min(PER, filtered.length - (page - 1) * PER)} de {filtered.length} registros</span>
          <div style={S.row}>
            <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1} style={S.pgBtn(page === 1)}>‹</button>
            {pages(page, totalP).map((n, i) => n === '...'
              ? <span key={`e${i}`} style={S.pgDot}>…</span>
              : <button key={n} onClick={() => setPage(n)} style={n === page ? S.pgActive : S.pgBtn(false)}>{n}</button>
            )}
            <button onClick={() => setPage(p => Math.min(totalP, p + 1))} disabled={page === totalP} style={S.pgBtn(page === totalP)}>›</button>
          </div>
        </div>
      )}

      {/* Modal Requisición */}
      {modal && (
        <div style={S.overlay}>
          <div style={S.modal} onClick={e => e.stopPropagation()}>
            <div style={S.mHead}>
              <span style={S.mTitle}>{mode === 'create' ? 'Registrar nueva requisición' : mode === 'edit' ? 'Editar requisición' : 'Detalles de la requisición'}</span>
              <button style={S.mClose} onClick={() => setModal(false)}><IconClose size={13}/></button>
            </div>
            <div style={S.mBody}>
              {(errors._general || errors.empresa_id || errors.proyecto_id || errors.estado || errors.requeridas || errors.sede_id || errors.regional_id) && (
                <div style={S.errorBanner}>
                  {errors._general || errors.empresa_id || errors.proyecto_id || errors.estado || errors.requeridas || errors.sede_id || errors.regional_id}
                </div>
              )}
              <div className="form-grid" style={S.g3}>
                {/* Responsable — selección con auto-relleno */}
                <SField l="Nombre responsable" req={!isRO(mode)}>
                  <SearchableSelect
                    key={`resp-${form.nombre_responsable ?? ''}`}
                    value={form.nombre_responsable ?? ''}
                    onChange={handleSolicitanteChange}
                    options={responsablesOpts}
                    disabled={isRO(mode)}
                  />
                </SField>
                <F l="N° identificación"     k="numero_identificacion" req={!isRO(mode)} form={form} ch={ch} dis={isRO(mode)} />
                <F l="Cargo del solicitante" k="cargo_solicitante"     req={!isRO(mode)} opts={cargosSolicitanteOpts} form={form} ch={ch} dis={isRO(mode)} />
                <F l="Fecha de solicitud"          k="fecha_solicitud"              req={!isRO(mode)} dis form={form} ch={ch} />
                <F l="Proceso"                     k="proceso"                      req={!isRO(mode)} opts={OPT.procesos} form={form} ch={ch} dis={isRO(mode)} />
                <F l="N° identificación del proceso" k="numero_identificacion_proceso" req={!isRO(mode)} dis form={form} ch={ch} />
                <F l="Cargo requerido"             k="cargo_id"                     req={!isRO(mode)} opts={cargosOpts} form={form} ch={ch} dis={isRO(mode)} />
                <F l="Tipo de solicitud"           k="tipo_solicitud"               req={!isRO(mode)} opts={OPT.tipos} form={form} ch={ch} dis={isRO(mode)} />
                <F l="Número de vacantes"          k="requeridas"                   req={!isRO(mode)} type="number" form={form} ch={ch} dis={isRO(mode)} />
                {mode !== 'create' && (
                  <F l="Vacantes cubiertas (con aval)" k="_cubiertas" dis
                     form={{ _cubiertas: `${form.vacantes_cubiertas ?? 0} de ${form.requeridas || 0}` }} ch={ch} />
                )}
                {/* Proyecto – SearchableSelect */}
                <SField l="Proyecto" req={!isRO(mode)} err={errors.proyecto_id}>
                  <SearchableSelect
                    key={`proy-${form.proyecto_id ?? ''}`}
                    value={form.proyecto_id ?? ''}
                    onChange={chVal('proyecto_id')}
                    options={proyectosOpts}
                    defaultValue=""
                    disabled={isRO(mode)}
                  />
                </SField>

                {/* Empresa – SearchableSelect */}
                <SField l="Empresa" req={!isRO(mode)} err={errors.proyecto_id || errors.empresa_id}>
                  <SearchableSelect
                    key={`emp-${form.empresa_id ?? ''}`}
                    value={form.empresa_id ?? ''}
                    onChange={chVal('empresa_id')}
                    options={empresasOpts}
                    defaultValue=""
                    disabled={isRO(mode)}
                  />
                </SField>

                <F l="Fecha estimada de ingreso" k="fecha_ingreso" req={!isRO(mode)} type="date" form={form} ch={ch} dis={isRO(mode)} />
                <F l="País"                      k="pais"          form={form} ch={ch} dis={true} />
                <F l="Fecha estimada de cierre"  k="fecha_cierre"  req={!isRO(mode)} type="date" form={form} ch={ch} dis={isRO(mode)} />

                {/* Ciudad – SearchableSelect */}
                <SField l="Ciudad de operación" req={!isRO(mode)}>
                  <SearchableSelect
                    key={`ciudad-${form.ciudad_id ?? ''}`}
                    value={form.ciudad_id ?? ''}
                    onChange={chVal('ciudad_id')}
                    options={ciudadesOpts}
                    defaultValue=""
                    disabled={isRO(mode)}
                  />
                </SField>

                {/* Sede – SearchableSelect (filtrada por la ciudad de operación) */}
                <SField l="Sede" req={!isRO(mode)} err={errors.sede_id}>
                  <SearchableSelect
                    key={`sede-${form.ciudad_id ?? ''}-${form.sede_id ?? ''}`}
                    value={form.sede_id ?? ''}
                    onChange={chVal('sede_id')}
                    options={sedesOpts}
                    defaultValue=""
                    disabled={isRO(mode)}
                  />
                </SField>

                {/* Regional – SearchableSelect (se preselecciona con la regional de la sede) */}
                <SField l="Regional" req={!isRO(mode)} err={errors.regional_id}>
                  <SearchableSelect
                    key={`regional-${form.regional_id ?? ''}`}
                    value={form.regional_id ?? ''}
                    onChange={chVal('regional_id')}
                    options={regionalesOpts}
                    defaultValue=""
                    disabled={isRO(mode)}
                  />
                </SField>

                <F l="Observaciones"            k="observaciones"         type="textarea" form={form} ch={ch} dis={isRO(mode)} />
                <F l="Estado"                   k="estado"                req={!isRO(mode)} opts={OPT.estados} form={form} ch={ch} dis={isRO(mode)} />
                <F l="¿Solicitud confidencial?" k="solicitud_confidencial" req={!isRO(mode)} opts={OPT.sino} form={form} ch={ch} dis={isRO(mode)} />
              </div>

            </div>
            <div style={S.mFoot}>
              {isRO(mode)
                ? <button style={S.btnOutline} onClick={() => setModal(false)}>Cerrar</button>
                : <>
                    <button style={S.btnOutline} onClick={() => setModal(false)}>Cancelar</button>
                    <button style={{ ...S.btnPrimary, opacity: saving ? 0.7 : 1 }} disabled={saving} onClick={saveModal}>
                      {saving ? 'Guardando…' : 'Guardar requisición'}
                    </button>
                  </>
              }
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

/* ── Field helpers ──────────────────────────────────────────────────── */
function F({ l, k, type = 'text', opts, req, span, form, ch, dis }) {
  const inp = { ..._inp, color: dis ? 'var(--text-muted)' : 'var(--text)', background: dis ? 'var(--bg)' : 'var(--white)' };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, ...(span ? { gridColumn: `span ${span}` } : {}) }}>
      <label style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text)', fontFamily: NUN }}>
        {l}{req && <span style={{ color: '#e74c3c', marginLeft: 3 }}>*</span>}
      </label>
      {opts
        ? <SearchableSelect value={form[k] ?? ''} onChange={(val) => ch(k)({ target: { value: val } })} options={opts.map(o => typeof o === 'string' ? { value: o, label: o } : o)} defaultValue="" disabled={dis} />
        : type === 'textarea'
          ? <textarea style={{ ...inp, minHeight: 40, resize: 'vertical' }} value={form[k] ?? ''} onChange={ch(k)} disabled={dis} />
          : <input type={type} style={inp} value={form[k] ?? ''} onChange={ch(k)} disabled={dis} />
      }
    </div>
  );
}

function SField({ l, req, err, children }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
      <label style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text)', fontFamily: NUN }}>
        {l}{req && <span style={{ color: '#e74c3c', marginLeft: 3 }}>*</span>}
      </label>
      <div style={err ? { border: '1.5px solid #e74c3c', borderRadius: 'var(--radius-sm)' } : undefined}>
        {children}
      </div>
    </div>
  );
}

/* ── Styles ─────────────────────────────────────────────────────────── */
const S = {
  page:        { display: 'flex', flexDirection: 'column', gap: 16, padding: '8px 0' },
  toolbar:     { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' },
  filters:     { display: 'flex', alignItems: 'center', gap: 8, flex: 1, flexWrap: 'wrap' },
  buscarReq:   { height: 40, minWidth: 260, padding: '0 12px', border: '1.5px solid var(--border)', borderRadius: 'var(--radius-sm)', fontSize: '0.85rem', fontFamily: NUN, background: 'var(--white)', color: 'var(--text)', outline: 'none' },
  fechaF:      { display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', color: 'var(--text-muted)', fontFamily: NUN },
  fechaInput:  { height: 40, padding: '0 10px', border: '1.5px solid var(--border)', borderRadius: 'var(--radius-sm)', fontSize: '0.85rem', fontFamily: NUN, background: 'var(--white)', color: 'var(--text)' },
  btnLimpiar:  { height: 40, padding: '0 14px', border: '1.5px solid var(--border)', borderRadius: 'var(--radius-sm)', background: 'var(--white)', color: 'var(--text)', fontWeight: 700, fontSize: '0.82rem', fontFamily: NUN, cursor: 'pointer' },
  row:         { display: 'flex', alignItems: 'center', gap: 8 },
  label:       { fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-muted)', fontFamily: NUN, whiteSpace: 'nowrap' },
  btnPrimary:  { ..._btn, padding: '0 18px', background: 'var(--primary)', color: '#fff', border: 'none' },
  btnOutline:  { ..._btn, padding: '0 14px', background: 'var(--white)', color: 'var(--text)', border: BD },
  card:        { background: 'var(--white)', border: BD, borderRadius: 'var(--radius)', boxShadow: 'var(--shadow)', overflowX: 'auto' },
  table:       { width: '100%', borderCollapse: 'collapse', minWidth: 1000 },
  th:          { padding: '11px 14px', background: 'var(--bg)', color: 'var(--primary)', fontWeight: 700, fontSize: '0.72rem', fontFamily: NUN, textAlign: 'left', borderBottom: BD, textTransform: 'uppercase', letterSpacing: '0.05em', whiteSpace: 'nowrap' },
  tr:          { borderBottom: '1px solid var(--border)' },
  td:          { padding: '11px 14px', fontSize: '0.85rem', fontFamily: NUN, color: 'var(--text)', verticalAlign: 'middle' },
  badge:       (bg, c) => ({ background: bg, color: c, borderRadius: 20, padding: '3px 10px', fontSize: '0.74rem', fontWeight: 700, whiteSpace: 'nowrap', fontFamily: NUN }),
  actions:     { display: 'flex', gap: 5, justifyContent: 'center' },
  aBtn:        (bg, c) => ({ background: bg, border: 'none', borderRadius: 6, padding: '5px 7px', cursor: 'pointer', color: c, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }),
  empty:       { padding: '40px 20px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.88rem', fontFamily: NUN },
  pgWrap:      { display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  pgInfo:      { color: 'var(--text-muted)', fontSize: '0.84rem', fontFamily: NUN },
  pgBtn:       d => ({ ..._pgb, background: 'var(--white)', color: d ? 'var(--text-muted)' : 'var(--text)', cursor: d ? 'default' : 'pointer', opacity: d ? 0.4 : 1 }),
  pgActive:    { ..._pgb, border: '1.5px solid var(--primary)', background: 'var(--primary)', color: '#fff', cursor: 'default' },
  pgDot:       { minWidth: 24, height: 32, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '0.88rem', userSelect: 'none' },
  overlay:     { position: 'fixed', inset: 0, background: 'rgba(26,58,53,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 5000, padding: 20 },
  modal:       { background: 'var(--white)', borderRadius: 'var(--radius)', boxShadow: '0 16px 60px rgba(26,155,140,0.22)', width: '100%', maxWidth: "min(1400px, 96vw)", maxHeight: '92vh', display: 'flex', flexDirection: 'column' },
  mHead:       { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 24px', background: 'var(--primary)', borderTopLeftRadius: 'var(--radius)', borderTopRightRadius: 'var(--radius)', flexShrink: 0 },
  mTitle:      { fontFamily: POP, fontWeight: 700, fontSize: '1.05rem', color: '#fff' },
  mClose:      { background: 'none', border: '1.5px solid rgba(255,255,255,0.5)', borderRadius: '50%', width: 28, height: 28, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#fff', flexShrink: 0 },
  mBody:       { padding: '20px 24px 24px', overflowY: 'auto', overflowX: 'hidden', flex: 1 },
  errorBanner: { background: '#fce8e8', color: '#a33', border: '1.5px solid #f0b8b8', borderRadius: 'var(--radius-sm)', padding: '10px 14px', fontSize: '0.85rem', fontWeight: 600, fontFamily: NUN, marginBottom: 14 },
  mFoot:       { display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '14px 24px', borderTop: BD, flexShrink: 0 },
  g3:          { display: 'grid', gridTemplateColumns: "repeat(auto-fill, minmax(min(230px, 100%), 1fr))", gap: 10 },
  secTitle:    { margin: '22px 0 10px', fontSize: '0.88rem', fontWeight: 700, color: 'var(--primary)', fontFamily: POP },
  ta:          d => ({ ..._inp, color: d ? 'var(--text-muted)' : 'var(--text)', background: d ? 'var(--bg)' : 'var(--white)', minHeight: 72, resize: 'vertical' }),
  fl:          { fontSize: '0.76rem', fontWeight: 700, color: 'var(--text)', fontFamily: NUN },
  req:         { color: '#e74c3c', marginLeft: 3 },
};
