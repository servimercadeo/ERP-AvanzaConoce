import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useAcciones } from "../hooks/useAcciones";
import { useDebounce } from '../hooks/useDebounce';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../api/axios';
import { SearchableSelect, FilterDropdown } from '../components/SearchableSelect';
import { IconEye, IconEdit, IconTrash, IconClose, IconPhone } from '../components/Icons';
import SelectBuscable from "../components/SelectBuscable";
import BotonExportar from "../components/BotonExportar";

const EMPTY_FORM = {
  candidato_id: '',
  fecha_aval: '',
  documento_identificacion: '',
  nombre_completo: '',
  cargo: '',
  ciudad: '',
  ciudad_residencia: '',
  empresa: '',
  proyecto: '',
  telefono: '',
  correo: '',
  tipo_vinculacion: '',
  lugar_trabajo: '',
  lider_inmediato: '',
  empleador: '',
  fecha_programacion_ingreso: '',
  fecha_correccion: '',
  tasa_riesgo_arl: '',
  salario_basico: '',
  auxilio_transporte: '',
  otrosi_variable: '',
  auxilio_rodamiento: '',
  auxilio_comunicacion: '',
  auxilio_alimentacion: '',
  estado: '',
};

const ESTADOS = ['activa', 'en proceso', 'finalizada', 'cancelada'];
const ESTADO_FILTERS = [
  { value: 'Todos', label: 'Todos los estados' },
  { value: 'en proceso', label: 'En proceso' },
  { value: 'activa', label: 'Activa' },
  { value: 'finalizada', label: 'Finalizada' },
  { value: 'cancelada', label: 'Cancelada' },
];

function getPaginasBotones(pagina, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const delta = 2, left = pagina - delta, right = pagina + delta;
  const pages = [1];
  if (left > 2) pages.push('...');
  for (let i = Math.max(2, left); i <= Math.min(total - 1, right); i++) pages.push(i);
  if (right < total - 1) pages.push('...');
  pages.push(total);
  return pages;
}

function CandidatoSelectorIngreso({ candidatos, onChange }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(null);
  const wrapRef = useRef(null);
  const debouncedQ = useDebounce(query, 200);

  const filtered = useMemo(() => {
    const words = debouncedQ.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return candidatos.slice(0, 80);
    return candidatos.filter(c => {
      const text = `${c.nombres} ${c.identificacion}`.toLowerCase();
      return words.every(w => text.includes(w));
    }).slice(0, 80);
  }, [debouncedQ, candidatos]);

  useEffect(() => {
    const h = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  const handlePick = (c) => {
    setSelected(c);
    setQuery('');
    setOpen(false);
    onChange(String(c.id));
  };

  return (
    <div ref={wrapRef} style={{ width: '100%' }}>
      {selected ? (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 14,
          background: '#e8f8f5', border: '2px solid var(--primary)',
          borderRadius: 10, padding: '14px 18px',
        }}>
          <div style={{
            width: 46, height: 46, borderRadius: '50%',
            background: 'var(--primary)', color: '#fff',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontWeight: 800, fontSize: '1.2rem', flexShrink: 0,
            overflow: 'hidden', position: 'relative',
          }}>
            {selected.nombres.charAt(0).toUpperCase()}
            {selected.fotografia && (
              <img src={`/storage/${selected.fotografia}`} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%' }} onError={e => { e.currentTarget.style.display = 'none'; }} />
            )}
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 800, fontSize: '1rem', color: 'var(--primary-dark)', fontFamily: "'Poppins',sans-serif" }}>
              {selected.nombres}
            </div>
            <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', fontFamily: 'Nunito,sans-serif' }}>
              Doc: {selected.identificacion}
            </div>
          </div>
          <button
            onClick={() => { setSelected(null); onChange(''); }}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '1.1rem', padding: 4 }}
            title="Cambiar candidato"
          >✕</button>
        </div>
      ) : (
        <div style={{ position: 'relative' }}>
          <input
            style={{
              width: '100%', fontSize: '1rem', padding: '12px 14px',
              border: '2px solid var(--border)', borderRadius: 10,
              fontFamily: 'Nunito,sans-serif', color: 'var(--text)',
              background: 'var(--white)', outline: 'none', boxSizing: 'border-box',
            }}
            placeholder="Buscar por nombre o documento…"
            value={query}
            onChange={e => { setQuery(e.target.value); setOpen(true); }}
            onFocus={() => setOpen(true)}
          />
          {open && (
            <div style={{
              position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0,
              background: 'var(--white)', border: '1.5px solid var(--border)',
              borderRadius: 10, boxShadow: '0 8px 28px rgba(0,0,0,0.14)',
              zIndex: 3000, maxHeight: 280, overflowY: 'auto',
            }}>
              {filtered.length === 0 ? (
                <div style={{ padding: '14px 16px', color: 'var(--text-muted)', fontSize: '0.88rem' }}>Sin resultados</div>
              ) : (
                filtered.map(c => (
                  <div
                    key={c.id}
                    onMouseDown={() => handlePick(c)}
                    style={{ padding: '10px 16px', cursor: 'pointer', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 12 }}
                    onMouseEnter={e => (e.currentTarget.style.background = '#f0f9f7')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'var(--white)')}
                  >
                    <div style={{
                      width: 34, height: 34, borderRadius: '50%',
                      background: 'var(--primary)', color: '#fff',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontWeight: 800, fontSize: '0.9rem', flexShrink: 0,
                      overflow: 'hidden', position: 'relative',
                    }}>
                      {c.nombres.charAt(0).toUpperCase()}
                      {c.fotografia && (
                        <img src={`/storage/${c.fotografia}`} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%' }} onError={e => { e.currentTarget.style.display = 'none'; }} />
                      )}
                    </div>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text)' }}>{c.nombres}</div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{c.identificacion}</div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const getEstadoColors = (estado) => {
  const e = (estado ?? '').toLowerCase();
  if (e === 'activa')     return { bg: '#d1fae5', color: '#065f46' };
  if (e === 'cancelada')  return { bg: '#fee2e2', color: '#991b1b' };
  if (e === 'en proceso') return { bg: '#dbeafe', color: '#1e40af' };
  if (e === 'finalizada') return { bg: '#ffedd5', color: '#9a3412' };
  return { bg: 'var(--bg)', color: 'var(--text-muted)' };
};

export default function BaseIngresoCrud() {
    // Acciones que la matriz de Permisos le deja hacer a este rol aquí (el servidor las vuelve a validar).
    const puede = useAcciones();
  const [data, setData]           = useState([]);
  const [candidates, setCandidates] = useState([]);
  const [sedes, setSedes]         = useState([]);
  const [loading, setLoading]     = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const debouncedSearch = useDebounce(searchTerm, 300);
  const [estadoFilter, setEstadoFilter] = useState('Todos');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState('create');
  const [form, setForm]           = useState(EMPTY_FORM);
  const [pagina, setPagina]       = useState(1);
  const [toast, setToast]         = useState(null);
  const [confirmDlg, setConfirmDlg] = useState({ open: false, title: '', msg: '', onConfirm: null });
  const [alertDlg, setAlertDlg]     = useState({ open: false, title: '', msg: '' });
  const POR_PAGINA = 10;

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };
  const showAlert   = (title, msg) => setAlertDlg({ open: true, title, msg });
  const showConfirm = (title, msg, onConfirm) => setConfirmDlg({ open: true, title, msg, onConfirm });
  const handleConfirmOk     = () => { const fn = confirmDlg.onConfirm; setConfirmDlg({ open: false, title: '', msg: '', onConfirm: null }); fn?.(); };
  const handleConfirmCancel = () => setConfirmDlg({ open: false, title: '', msg: '', onConfirm: null });

  const qc = useQueryClient();
  const { data: _qBaseIngresos } = useQuery({ queryKey: ['base-ingresos'], queryFn: () => api.get('/base-ingresos').then(r => r.data) });
  const { data: _qCandidates }   = useQuery({ queryKey: ['candidatos'],    queryFn: () => api.get('/candidatos').then(r => r.data) });
  const { data: _qSedes }        = useQuery({ queryKey: ['sedes'],         queryFn: () => api.get('/sedes').then(r => r.data) });
  const { data: _qCatalogos }    = useQuery({ queryKey: ['catalogos'],     queryFn: () => api.get('/catalogos').then(r => r.data), staleTime: 10 * 60 * 1000 });
  const { data: _qSeleccionCatalogos } = useQuery({ queryKey: ['seleccion-catalogos'], queryFn: () => api.get('/seleccion/catalogos').then(r => r.data), staleTime: 10 * 60 * 1000 });
  const tiposVinculacion = _qCatalogos?.tipos_vinculacion ?? [];
  const empleadorOpts = (_qSeleccionCatalogos?.empleadores ?? []).map(e => e.nombre);
  // Cargos del catálogo (Parámetros > Cargos); si el registro trae uno que no está, se conserva.
  const cargosCatalogo = _qCatalogos?.cargos ?? [];

  useEffect(() => {
    if (_qBaseIngresos) { setData(_qBaseIngresos); setLoading(false); }
  }, [_qBaseIngresos]);
  useEffect(() => { if (_qCandidates) setCandidates(_qCandidates); }, [_qCandidates]);
  useEffect(() => {
    if (_qSedes) setSedes((_qSedes?.data ?? _qSedes ?? []).map(s => ({ value: s.nombre, label: s.nombre })));
  }, [_qSedes]);

  useEffect(() => { setPagina(1); }, [searchTerm, estadoFilter]);

  useEffect(() => {
    if (isModalOpen) {
      document.documentElement.style.overflowY = 'hidden';
      document.body.style.overflowY = 'hidden';
    } else {
      document.documentElement.style.overflowY = '';
      document.body.style.overflowY = '';
    }
    return () => {
      document.documentElement.style.overflowY = '';
      document.body.style.overflowY = '';
    };
  }, [isModalOpen]);

  // Cargo, empresa, proyecto y líder son de la requisición, que comparten varios candidatos:
  // si la requisición los tiene, aquí no se editan (no se verían; se cambian en Requisiciones).
  const reqDelAval = candidates.find((x) => String(x.id) === String(form.candidato_id))?.requisicion ?? null;
  const deRequisicion = {
    cargo: Boolean(reqDelAval?.cargo?.nombre),
    empresa: Boolean(reqDelAval?.empresa?.nombre),
    proyecto: Boolean(reqDelAval?.proyecto?.nombre),
    lider_inmediato: Boolean(reqDelAval?.responsable),
  };
  const etiquetaReq = (texto, campo) => (deRequisicion[campo] ? `${texto} (de la requisición)` : texto);

  const handleCandidatoSelect = (candidatoId) => {
    const c = candidates.find(x => String(x.id) === String(candidatoId));
    if (!c) {
      setForm(p => ({ ...p, candidato_id: candidatoId }));
      return;
    }
    const req = c.requisicion ?? {};
    setForm(p => ({
      ...p,
      candidato_id:             c.id,
      _fecha_exp_doc:           c.fecha_expedicion                     || '',
      documento_identificacion: c.identificacion                        || p.documento_identificacion,
      nombre_completo:          c.nombres                               || p.nombre_completo,
      cargo:                    req.cargo?.nombre                       || p.cargo,
      ciudad:                   c.ciudad?.nombre  || req.ciudad?.nombre || p.ciudad,
      ciudad_residencia:        c.ciudad_residencia?.nombre             || p.ciudad_residencia,
      correo:                   c.correo                               || p.correo,
      telefono:                 c.celular                               || p.telefono,
      // El proyecto se toma exclusivamente de la requisición actualmente vinculada al
      // candidato. c.negocio (foto fija del registro público) ya no se usa aquí: queda
      // desactualizado si luego se reasigna al candidato una requisición distinta.
      proyecto:                 req.proyecto?.nombre || p.proyecto,
      empresa:                  req.empresa?.nombre                    || p.empresa,
      // Empleador elegido al dar el aval; las requisiciones antiguas lo traían.
      empleador:                c.empleador?.nombre || req.empleador?.nombre || p.empleador,
      lider_inmediato:          req.responsable                        || p.lider_inmediato,
      tipo_vinculacion:         c.tipo_vinculacion                    || p.tipo_vinculacion,
      fecha_aval:               c.fecha_aval                          || p.fecha_aval,
      lugar_trabajo:            c.lugar_trabajo                      || p.lugar_trabajo,
      fecha_programacion_ingreso: c.fecha_programacion_ingreso       || p.fecha_programacion_ingreso,
      fecha_correccion:         c.fecha_correccion                   || p.fecha_correccion,
      tasa_riesgo_arl:          c.tasa_riesgo_arl                    || p.tasa_riesgo_arl,
      salario_basico:           c.salario_basico                     || p.salario_basico,
      auxilio_transporte:       c.auxilio_transporte                 || p.auxilio_transporte,
      otrosi_variable:          c.otrosi_variable                    || p.otrosi_variable,
      auxilio_rodamiento:       c.auxilio_rodamiento                 || p.auxilio_rodamiento,
      auxilio_comunicacion:     c.auxilio_comunicacion               || p.auxilio_comunicacion,
      auxilio_alimentacion:     c.auxilio_alimentacion               || p.auxilio_alimentacion,
    }));
  };

  const handleOpenModal = (mode, row = null) => {
    setModalMode(mode);
    if (row) {
      const base = { ...EMPTY_FORM, ...row, candidato_id: row.candidato_id ?? '', _fecha_exp_doc: row.candidato?.fecha_expedicion ?? '' };
      if (!base.lugar_trabajo && row.candidato_id) {
        const c = candidates.find(x => String(x.id) === String(row.candidato_id));
        if (c?.lugar_trabajo) base.lugar_trabajo = c.lugar_trabajo;
      }
      setForm(base);
    } else {
      setForm({ ...EMPTY_FORM, fecha_programacion_ingreso: new Date().toISOString().slice(0, 10), estado: 'activa' });
    }
    setIsModalOpen(true);
  };

  const handleSave = async () => {
    if (!form.documento_identificacion || !form.nombre_completo) {
      alert('Documento y nombre completo son obligatorios.');
      return;
    }
    try {
      if (modalMode === 'create') {
        const { data: created } = await api.post('/base-ingresos', form);
        setData(prev => [created, ...prev]);
        qc.invalidateQueries({ queryKey: ['base-ingresos'] });
        showToast('Ingreso registrado exitosamente');
      } else {
        const { data: updated } = await api.put(`/base-ingresos/${form.id}`, form);
        setData(prev => prev.map(r => r.id === form.id ? updated : r));
        qc.invalidateQueries({ queryKey: ['base-ingresos'] });
        showToast('Ingreso actualizado exitosamente');
      }
      setIsModalOpen(false);
    } catch (e) {
      alert('Error al guardar: ' + (e.response?.data?.message || e.message));
    }
  };

  const handleDelete = (id) => {
    showConfirm(
      '¿Eliminar registro de ingreso?',
      'Esta acción eliminará el registro permanentemente y revertirá el estado del candidato asociado.',
      async () => {
        try {
          await api.delete(`/base-ingresos/${id}`);
          setData(prev => prev.filter(r => r.id !== id));
          qc.invalidateQueries({ queryKey: ['base-ingresos'] });
          qc.invalidateQueries({ queryKey: ['candidatos'] });
          showToast('Registro eliminado');
        } catch (e) {
          if (e.response?.status === 404) {
            setData(prev => prev.filter(r => r.id !== id));
            qc.invalidateQueries({ queryKey: ['base-ingresos'] });
            showToast('El registro ya no existía, lista actualizada');
          } else {
            showAlert('Error al eliminar', e.response?.data?.message || e.message);
          }
        }
      }
    );
  };

  const handleSync = async () => {
    setLoading(true);
    try {
      const res = await api.post('/base-ingresos/sync');
      showToast(res.data.message);
      const [ing, cand] = await Promise.all([
        api.get('/base-ingresos'),
        api.get('/candidatos')
      ]);
      setData(ing.data);
      setCandidates(cand.data);
    } catch (e) {
      alert('Error al sincronizar: ' + (e.response?.data?.message || e.message));
    } finally {
      setLoading(false);
    }
  };

  const handleCopyTelefono = async (telefono) => {
    if (!telefono) {
      showToast('Esta persona no tiene teléfono registrado', 'error');
      return;
    }
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(telefono);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = telefono;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      showToast(`Teléfono copiado: ${telefono}`);
    } catch {
      showToast('No se pudo copiar el teléfono', 'error');
    }
  };

  const set = (k) => (e) => setForm(p => ({ ...p, [k]: e.target.value }));

  const filteredData = useMemo(() =>
    data.filter(row =>
      [row.nombre_completo, row.documento_identificacion, row.cargo, row.empresa, row.estado]
        .some(v => String(v ?? '').toLowerCase().includes(debouncedSearch.toLowerCase())) &&
      (estadoFilter === 'Todos' || String(row.estado ?? '').toLowerCase() === estadoFilter.toLowerCase())
    ), [data, debouncedSearch, estadoFilter]);

  const totalPaginas = Math.max(1, Math.ceil(filteredData.length / POR_PAGINA));
  const paginatedData = filteredData.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);

  // Excel: las mismas columnas y en el mismo orden que la tabla (sin Acciones), con todos
  // los registros que dejan la búsqueda y el filtro de estado, no solo la página visible.
  const hojaExportar = () => ({
    nombre: 'Base de Ingreso',
    filas: filteredData.map((r, i) => ({ ...r, _item: i + 1 })),
    columnas: [
      { titulo: '#',               tipo: 'entero', valor: r => r._item, ancho: 6 },
      { titulo: 'Documento',       tipo: 'texto',  valor: r => r.documento_identificacion, ancho: 16 },
      { titulo: 'Nombre completo', tipo: 'texto',  valor: r => r.nombre_completo, ancho: 32 },
      { titulo: 'Cargo',           tipo: 'texto',  valor: r => r.cargo, ancho: 28 },
      { titulo: 'Empresa',         tipo: 'texto',  valor: r => r.empresa, ancho: 22 },
      { titulo: 'Fecha ingreso',   tipo: 'fecha',  valor: r => r.fecha_programacion_ingreso },
      { titulo: 'Jefe Inmediato',  tipo: 'texto',  valor: r => r.lider_inmediato, ancho: 28 },
      { titulo: 'Estado',          tipo: 'texto',  valor: r => r.estado ? r.estado.charAt(0).toUpperCase() + r.estado.slice(1) : null },
    ],
  });

  const candidatoOptions = candidates
    .filter(c => c.aval === true)
    .map(c => ({
      value: String(c.id),
      label: `${c.nombres} — ${c.identificacion}`,
    }));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, padding: '10px 0' }}>

      <div style={S.toolbar}>
        <div style={S.filters}>
          <div style={S.searchWrap}>
            <span style={S.searchIcon}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
            </span>
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              style={S.searchInput}
            />
          </div>
          <FilterDropdown
            label="Estado"
            value={estadoFilter}
            onChange={setEstadoFilter}
            options={ESTADO_FILTERS}
          />
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <BotonExportar hoja={hojaExportar} nombre="Base_de_Ingreso" disabled={loading || !filteredData.length} />
          <button style={S.btnSecondary} onClick={handleSync}>Actualizar</button>
          {puede.crear && <button style={S.btnPrimary} onClick={() => handleOpenModal('create')}>+ Nuevo ingreso</button>}
        </div>
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: '48px 0', color: 'var(--text-muted)', fontFamily: 'Nunito,sans-serif', fontSize: '0.9rem' }}>
          Cargando registros…
        </div>
      ) : (
        <div style={S.tableWrap}>
          <table style={S.table}>
            <thead>
              <tr>
                <th style={S.th}>#</th>
                <th style={S.th}>Documento</th>
                <th style={S.th}>Nombre completo</th>
                <th style={S.th}>Cargo</th>
                <th style={S.th}>Empresa</th>
                <th style={S.th}>Fecha ingreso</th>
                <th style={S.th}>Jefe Inmediato</th>
                <th style={S.th}>Estado</th>
                <th style={{ ...S.th, textAlign: 'center' }}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {paginatedData.map((row, index) => {
                const ec = getEstadoColors(row.estado);
                return (
                  <tr key={row.id} style={S.tr}>
                    <td style={S.td}>{(pagina - 1) * POR_PAGINA + index + 1}</td>
                    <td style={S.td}>{row.documento_identificacion}</td>
                    <td style={{ ...S.td, fontWeight: 700 }}>{row.nombre_completo}</td>
                    <td style={S.td}>{row.cargo}</td>
                    <td style={S.td}>{row.empresa}</td>
                    <td style={S.td}>{row.fecha_programacion_ingreso}</td>
                    <td style={S.td}>{row.lider_inmediato || '—'}</td>
                    <td style={S.td}>
                      <span style={S.badge(ec.bg, ec.color)}>
                        {row.estado ? row.estado.charAt(0).toUpperCase() + row.estado.slice(1) : '—'}
                      </span>
                    </td>
                    <td style={{ ...S.td, textAlign: 'center' }}>
                      <div style={S.actions}>
                        <button style={S.actionBtn('#e8f0ff', '#1a4fa8')} title="Ver" onClick={() => handleOpenModal('view', row)}><IconEye size={15} /></button>
                        <button style={S.actionBtn('#fff4e0', '#b8720a')} title="Copiar teléfono" onClick={() => handleCopyTelefono(row.telefono)}><IconPhone size={15} /></button>
                        {puede.editar && <button style={S.actionBtn('#e8f8f5', 'var(--primary-dark)')} title="Editar" onClick={() => handleOpenModal('edit', row)}><IconEdit size={15} /></button>}
                        {puede.eliminar && <button style={S.actionBtn('#fce8e8', '#a33')} title="Eliminar" onClick={() => handleDelete(row.id)}><IconTrash size={15} /></button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredData.length === 0 && (
                <tr><td colSpan="9" style={S.empty}>No hay registros de ingreso.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {filteredData.length > POR_PAGINA && (
        <div style={S.paginationWrap}>
          <span style={S.pageInfo}>
            Página {pagina} · {Math.min(POR_PAGINA, filteredData.length - (pagina - 1) * POR_PAGINA)} de {filteredData.length} registros
          </span>
          <div style={S.pageControls}>
            <button onClick={() => setPagina(p => Math.max(1, p - 1))} disabled={pagina === 1} style={S.pageBtn(pagina === 1)}>‹</button>
            {getPaginasBotones(pagina, totalPaginas).map((n, i) =>
              n === '...'
                ? <span key={`e${i}`} style={S.pageEllipsis}>…</span>
                : <button key={n} onClick={() => setPagina(n)} style={n === pagina ? S.pageBtnActive : S.pageBtn(false)}>{n}</button>
            )}
            <button onClick={() => setPagina(p => Math.min(totalPaginas, p + 1))} disabled={pagina === totalPaginas} style={S.pageBtn(pagina === totalPaginas)}>›</button>
          </div>
        </div>
      )}

      {isModalOpen && (
        <div style={S.overlay}>
          <div style={S.modal} onClick={e => e.stopPropagation()}>

            <div style={S.modalHeader}>
              <span style={S.modalTitle}>
                {modalMode === 'create' ? 'Registrar nuevo ingreso' : modalMode === 'edit' ? 'Editar ingreso' : 'Detalles del ingreso'}
              </span>
              <button style={S.closeBtn} onClick={() => setIsModalOpen(false)}><IconClose size={14} /></button>
            </div>

            <div style={S.modalBody}>

              {modalMode === 'create' && (
                <div style={{ margin: '-22px -28px 22px', padding: '20px 28px', borderBottom: '2px solid var(--border)', background: 'var(--bg)' }}>
                  <div style={{ fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.07em', color: 'var(--primary)', fontFamily: "'Poppins',sans-serif", textTransform: 'uppercase', marginBottom: 8 }}>
                    Seleccionar candidato
                  </div>
                  <CandidatoSelectorIngreso
                    candidatos={candidates.filter(c => c.aval === true)}
                    onChange={handleCandidatoSelect}
                  />
                </div>
              )}

              <label style={S.sectionLabel}>Datos de identificación</label>
              <div className="form-grid" style={{ ...S.grid3, marginBottom: 18 }}>
                <Field label="Documento de identificación" k="documento_identificacion" req form={form} onChange={set} disabled={modalMode === 'view'} />
                <ReadField label="Fecha exp. documento" value={form._fecha_exp_doc || '—'} />
                <Field label="Nombre completo" k="nombre_completo" req span={3} form={form} onChange={set} disabled={modalMode === 'view'} />
              </div>

              <label style={S.sectionLabel}>Datos laborales</label>
              <div className="form-grid" style={{ ...S.grid3, marginBottom: 18 }}>
                <Field label={etiquetaReq("Cargo", "cargo")} k="cargo" opts={form.cargo && !cargosCatalogo.includes(form.cargo) ? [form.cargo, ...cargosCatalogo] : cargosCatalogo} form={form} onChange={set} disabled={modalMode === 'view' || deRequisicion.cargo} />
                <Field label="Ciudad donde labora" k="ciudad" form={form} onChange={set} disabled={modalMode === 'view'} />
                <Field label="Ciudad de residencia" k="ciudad_residencia" form={form} onChange={set} disabled={modalMode === 'view'} />
                <Field label={etiquetaReq("Empresa", "empresa")} k="empresa" form={form} onChange={set} disabled={modalMode === 'view' || deRequisicion.empresa} />
                <Field label={etiquetaReq("Proyecto", "proyecto")} k="proyecto" form={form} onChange={set} disabled={modalMode === 'view' || deRequisicion.proyecto} />
                <Field label="Teléfono" k="telefono" form={form} onChange={set} disabled={modalMode === 'view'} />
                <Field label="Correo electrónico" k="correo" type="email" form={form} onChange={set} disabled={modalMode === 'view'} />
                <Field label="Tipo de vinculación" k="tipo_vinculacion" opts={tiposVinculacion} form={form} onChange={set} disabled={modalMode === 'view'} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0 }}>
                  <label style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text)' }}>Sede</label>
                  <SearchableSelect
                    key={`sede-${form.lugar_trabajo ?? ''}`}
                    value={form.lugar_trabajo ?? ''}
                    defaultValue=""
                    options={sedes}
                    onChange={val => setForm(p => ({ ...p, lugar_trabajo: val }))}
                    disabled={modalMode === 'view'}
                  />
                </div>
                <Field label={etiquetaReq("Líder inmediato", "lider_inmediato")} k="lider_inmediato" form={form} onChange={set} disabled={modalMode === 'view' || deRequisicion.lider_inmediato} />
                <Field label="Empleador" k="empleador" opts={empleadorOpts} form={form} onChange={set} disabled={modalMode === 'view'} />
                <Field label="Fecha de aval" k="fecha_aval" type="date" form={form} onChange={set} disabled={modalMode === 'view'} />
                <Field label="Fecha programación ingreso" k="fecha_programacion_ingreso" type="date" form={form} onChange={set} disabled={modalMode === 'view'} />
                <Field label="Fecha de corrección" k="fecha_correccion" type="date" form={form} onChange={set} disabled={modalMode === 'view'} />
                <Field label="Estado" k="estado" opts={ESTADOS} req form={form} onChange={set} disabled={modalMode === 'view'} />
              </div>

              <label style={S.sectionLabel}>Remuneración</label>
              <div className="form-grid" style={S.grid3}>
                <Field label="Tasa de riesgo ARL" k="tasa_riesgo_arl" form={form} onChange={set} disabled={modalMode === 'view'} />
                <Field label="Salario básico" k="salario_basico" type="number" form={form} onChange={set} disabled={modalMode === 'view'} />
                <Field label="Auxilio de transporte" k="auxilio_transporte" type="number" form={form} onChange={set} disabled={modalMode === 'view'} />
                <Field label="Otrosí variable" k="otrosi_variable" type="number" form={form} onChange={set} disabled={modalMode === 'view'} />
                <Field label="Aux. rodamiento / seguridad vial" k="auxilio_rodamiento" type="number" form={form} onChange={set} disabled={modalMode === 'view'} />
                <Field label="Aux. de comunicación" k="auxilio_comunicacion" type="number" form={form} onChange={set} disabled={modalMode === 'view'} />
                <Field label="Aux. de alimentación" k="auxilio_alimentacion" type="number" form={form} onChange={set} disabled={modalMode === 'view'} />
              </div>

            </div>

            <div style={S.modalFooter}>
              {modalMode === 'view' ? (
                <button style={S.btnSecondary} onClick={() => setIsModalOpen(false)}>Cerrar</button>
              ) : (
                <>
                  <button style={S.btnSecondary} onClick={() => setIsModalOpen(false)}>Cancelar</button>
                  <button style={S.btnPrimaryGreen} onClick={handleSave}>Guardar registro</button>
                </>
              )}
            </div>

          </div>
        </div>
      )}

      {alertDlg.open && (
        <div style={{ ...S.overlay, zIndex: 6100 }}>
          <div style={{ background: 'var(--white)', borderRadius: 'var(--radius)', boxShadow: '0 16px 60px rgba(26,155,140,0.28)', width: '100%', maxWidth: 400, overflow: 'hidden' }} onClick={e => e.stopPropagation()}>
            <div style={S.modalHeader}>
              <span style={{ ...S.modalTitle, fontSize: '1rem' }}>{alertDlg.title}</span>
            </div>
            <div style={{ padding: '22px 28px' }}>
              <p style={{ margin: 0, fontSize: '0.93rem', color: 'var(--text)', fontFamily: 'Nunito,sans-serif', lineHeight: 1.6 }}>{alertDlg.msg}</p>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '14px 28px', borderTop: '1.5px solid var(--border)' }}>
              <button style={S.btnPrimaryGreen} onClick={() => setAlertDlg({ open: false, title: '', msg: '' })}>Aceptar</button>
            </div>
          </div>
        </div>
      )}

      {confirmDlg.open && (
        <div style={{ ...S.overlay, zIndex: 6000 }}>
          <div style={{ background: 'var(--white)', borderRadius: 'var(--radius)', boxShadow: '0 16px 60px rgba(26,155,140,0.28)', width: '100%', maxWidth: 400, overflow: 'hidden' }} onClick={e => e.stopPropagation()}>
            <div style={S.modalHeader}>
              <span style={{ ...S.modalTitle, fontSize: '1rem' }}>{confirmDlg.title}</span>
            </div>
            <div style={{ padding: '22px 28px' }}>
              <p style={{ margin: 0, fontSize: '0.93rem', color: 'var(--text)', fontFamily: 'Nunito,sans-serif', lineHeight: 1.6 }}>{confirmDlg.msg}</p>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, padding: '14px 28px', borderTop: '1.5px solid var(--border)' }}>
              <button style={S.btnSecondary} onClick={handleConfirmCancel}>Cancelar</button>
              <button style={S.btnPrimaryGreen} onClick={handleConfirmOk}>Aceptar</button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div style={{
          position: 'fixed', bottom: 32, left: '50%', transform: 'translateX(-50%)',
          background: toast.type === 'success' ? 'var(--primary)' : '#e74c3c',
          color: '#fff', padding: '14px 28px', borderRadius: 10,
          fontFamily: 'Nunito,sans-serif', fontWeight: 700, fontSize: '0.95rem',
          boxShadow: '0 8px 28px rgba(0,0,0,0.2)', zIndex: 9999,
          display: 'flex', alignItems: 'center', gap: 10,
        }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="20 6 9 17 4 12" />
          </svg>
          {toast.msg}
        </div>
      )}

    </div>
  );
}

function ReadField({ label, value, span }) {
  const wrap = { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, ...(span ? { gridColumn: `span ${span}` } : {}) };
  return (
    <div style={wrap}>
      <label style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text)' }}>{label}</label>
      <div style={{ padding: '8px 10px', border: '1.5px solid var(--border)', borderRadius: 'var(--radius-sm)', fontSize: '0.88rem', fontFamily: 'Nunito,sans-serif', color: 'var(--text-muted)', background: 'var(--bg)', minHeight: 36 }}>
        {value ?? '—'}
      </div>
    </div>
  );
}

function Field({ label, k, type = 'text', opts, req, span, form, onChange, disabled }) {
  const wrap = { display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0, ...(span ? { gridColumn: `span ${span}` } : {}) };
  const inp  = {
    width: '100%', boxSizing: 'border-box', padding: '8px 10px',
    border: '1.5px solid var(--border)', borderRadius: 'var(--radius-sm)',
    fontSize: '0.88rem', fontFamily: 'Nunito,sans-serif',
    color: disabled ? 'var(--text-muted)' : 'var(--text)',
    background: disabled ? 'var(--bg)' : 'var(--white)',
    outline: 'none',
  };
  return (
    <div style={wrap}>
      <label style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text)' }}>
        {label}{req && <span style={{ color: '#e74c3c', marginLeft: 3 }}>*</span>}
      </label>
      {opts ? (
        <SelectBuscable style={inp} value={form[k] ?? ''} onChange={onChange(k)} disabled={disabled}>
          <option value="">-- Selecciona --</option>
          {opts.map(o => <option key={o} value={o}>{o.charAt(0).toUpperCase() + o.slice(1)}</option>)}
        </SelectBuscable>
      ) : (
        <input type={type} style={inp} value={form[k] ?? ''} onChange={onChange(k)} disabled={disabled} />
      )}
    </div>
  );
}

const S = {
  toolbar:      { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' },
  filters:      { display: 'flex', alignItems: 'center', gap: 10, flex: 1, flexWrap: 'wrap' },
  searchWrap:   { position: 'relative', flex: 1, minWidth: 200, maxWidth: 380 },
  searchIcon:   { position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', display: 'flex', alignItems: 'center', color: 'var(--text-muted)', pointerEvents: 'none' },
  searchInput:  { width: '100%', padding: '9px 12px 9px 34px', border: '1.5px solid var(--border)', borderRadius: 'var(--radius-sm)', fontSize: '0.88rem', fontFamily: 'Nunito,sans-serif', background: 'var(--white)', color: 'var(--text)', outline: 'none' },
  btnPrimary:   { padding: '10px 24px', background: 'var(--primary)', color: '#fff', border: 'none', borderRadius: 'var(--radius-sm)', fontSize: '0.9rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'Nunito,sans-serif', whiteSpace: 'nowrap' },
  btnPrimaryGreen: { padding: '10px 20px', background: 'var(--primary)', color: '#fff', border: 'none', borderRadius: 'var(--radius-sm)', fontSize: '0.9rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'Nunito,sans-serif' },
  btnSecondary: { padding: '10px 20px', background: 'var(--bg)', color: 'var(--text)', border: '1.5px solid var(--border)', borderRadius: 'var(--radius-sm)', fontSize: '0.9rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'Nunito,sans-serif' },
  tableWrap:    { background: 'var(--white)', border: '1.5px solid var(--border)', borderRadius: 'var(--radius)', boxShadow: 'var(--shadow)', overflowX: 'auto' },
  table:        { width: '100%', borderCollapse: 'collapse', minWidth: 1000 },
  th:           { padding: '14px', background: 'var(--bg)', color: 'var(--primary)', fontWeight: 700, fontSize: '0.75rem', fontFamily: 'Nunito,sans-serif', textAlign: 'left', borderBottom: '1.5px solid var(--border)', textTransform: 'uppercase', letterSpacing: '0.05em', whiteSpace: 'nowrap' },
  tr:           { borderBottom: '1px solid var(--border)' },
  td:           { padding: '13px 14px', fontSize: '0.85rem', fontFamily: 'Nunito,sans-serif', color: 'var(--text)', verticalAlign: 'middle' },
  badge:        (bg, color) => ({ background: bg, color, borderRadius: 20, padding: '3px 10px', fontSize: '0.78rem', fontWeight: 700, whiteSpace: 'nowrap', fontFamily: 'Nunito,sans-serif' }),
  actions:      { display: 'flex', gap: 6, justifyContent: 'center' },
  actionBtn:    (bg, color) => ({ background: bg, border: 'none', borderRadius: 6, padding: '5px 8px', cursor: 'pointer', color, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }),
  empty:        { padding: '60px 20px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.9rem', fontFamily: 'Nunito,sans-serif' },
  paginationWrap: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 },
  pageInfo:     { color: 'var(--text-muted)', fontSize: '0.85rem', fontFamily: 'Nunito,sans-serif' },
  pageControls: { display: 'flex', alignItems: 'center', gap: 6 },
  pageBtn:      (disabled) => ({ minWidth: 32, height: 32, padding: '0 8px', border: '1.5px solid var(--border)', borderRadius: 6, background: 'var(--white)', color: disabled ? 'var(--text-muted)' : 'var(--text)', fontSize: '0.88rem', fontWeight: 700, fontFamily: 'Nunito,sans-serif', cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.4 : 1 }),
  pageBtnActive:{ minWidth: 32, height: 32, padding: '0 8px', border: '1.5px solid var(--primary)', borderRadius: 6, background: 'var(--primary)', color: '#fff', fontSize: '0.88rem', fontWeight: 700, fontFamily: 'Nunito,sans-serif', cursor: 'default' },
  pageEllipsis: { minWidth: 28, height: 32, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '0.88rem' },
  overlay:      { position: 'fixed', inset: 0, background: 'rgba(26,58,53,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 5000, padding: 20 },
  modal:        { background: 'var(--white)', borderRadius: 'var(--radius)', boxShadow: '0 16px 60px rgba(26,155,140,0.22)', width: '100%', maxWidth: "min(1400px, 96vw)", maxHeight: '92vh', display: 'flex', flexDirection: 'column' },
  modalHeader:  { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '22px 28px', background: 'var(--primary)', borderTopLeftRadius: 'var(--radius)', borderTopRightRadius: 'var(--radius)', flexShrink: 0 },
  modalTitle:   { fontFamily: "'Poppins',sans-serif", fontWeight: 700, fontSize: '1.2rem', color: '#fff' },
  closeBtn:     { background: 'none', border: '1.5px solid rgba(255,255,255,0.6)', borderRadius: '50%', width: 26, height: 26, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#fff' },
  modalBody:    { padding: '22px 28px 28px', overflowY: 'auto', overflowX: 'hidden', flex: 1 },
  modalFooter:  { display: 'flex', justifyContent: 'flex-end', gap: 12, padding: '16px 28px', borderTop: '1.5px solid var(--border)', flexShrink: 0 },
  grid3:        { display: 'grid', gridTemplateColumns: "repeat(auto-fill, minmax(min(230px, 100%), 1fr))", gap: 14 },
  sectionLabel: { display: 'block', fontSize: '0.82rem', fontWeight: 800, color: 'var(--primary)', fontFamily: "'Poppins',sans-serif", textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 10 },
};
