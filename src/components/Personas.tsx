// src/components/Personas.tsx
// La gente que te paga cosas (pagas algo por ella con tu tarjeta y luego te lo paga, a veces más): su ficha (nombre,
// descripción, contacto) y, al abrir una, lo que pagaste por ella y lo que te ha pagado, mes a mes y movimiento a
// movimiento. Los movimientos viven en las cuentas (`MovCuenta.persona`) y la nombran por su nombre: al cambiárselo
// aquí, se cambia en todos. Las fichas van en la hoja Personas (ver src/lib/registro.ts).
import { useState } from 'preact/hooks';
import { clavePersona, conTodas, porFecha, renombrarPersona, type Cuenta, type Datos, type FichaPersona, type MovDetalle } from '../lib/registro.ts';
import { porPersona, type Persona } from '../lib/estadisticas.ts';
import { eur, fecha, mayuscula, mesAnio } from '../lib/format.ts';
import { t } from '../lib/i18n.ts';
import { ModalFormulario } from './ModalFormulario.tsx';
import { btn, campo, empty, etiqueta, h2, input, muted, panel, panelHead } from './ui.ts';

interface Props {
  datos: Datos;
  onCambiar(fn: (d: Datos) => Datos): void;
  /** la persona abierta (su clave, `clavePersona`) o null para ver la lista; lo lleva App */
  abierta: string | null;
  onAbrir(clave: string | null): void;
  /** abre una cuenta (desde uno de los movimientos) */
  onIrCuenta(id: string): void;
}

/** Ficha nueva o editada: `antes` es el nombre que tenía (null si es nueva). */
interface Edicion extends FichaPersona {
  antes: string | null;
}

/** Un movimiento con la persona: en qué cuenta está y, si va dentro de una suma, cuál. */
interface MovPersona {
  c: Cuenta;
  m: MovDetalle;
  pendiente: boolean;
  suma: string | null;
}

const pastilla = 'rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap';
const tarjeta = 'flex cursor-pointer flex-col gap-1 rounded-xl border border-line bg-paper p-4.5 text-left transition hover:border-ink';
/** «+4,70 €» o «−3,00 €»: la diferencia lleva siempre su signo */
const conSigno = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${eur(Math.abs(n))}`;
const SIN_CIFRAS = { gastado: 0, cobrado: 0, diferencia: 0, porCobrar: 0, meses: [] };

export function Personas({ datos, onCambiar, abierta, onAbrir, onIrCuenta }: Props) {
  const [edicion, setEdicion] = useState<Edicion | null>(null);
  const fichas = conTodas(datos.personas, datos.cuentas);
  const cifras = new Map(porPersona(datos.cuentas).map(p => [clavePersona(p.nombre), p]));
  const todas = fichas.map(f => ({ f, p: { ...SIN_CIFRAS, ...cifras.get(clavePersona(f.nombre)), nombre: f.nombre } as Persona }));
  const actual = todas.find(({ f }) => clavePersona(f.nombre) === abierta) ?? null;

  /** Los movimientos de una persona en todas las cuentas, del más reciente al más antiguo. */
  const movsDe = (nombre: string): MovPersona[] => {
    const k = clavePersona(nombre);
    const es = (m: MovDetalle) => !!m.persona && clavePersona(m.persona) === k;
    const r: MovPersona[] = [];
    for (const c of datos.cuentas) {
      for (const m of c.movimientos) {
        if (es(m)) r.push({ c, m, pendiente: m.pendiente, suma: null });
        for (const x of m.detalle ?? []) if (es(x)) r.push({ c, m: x, pendiente: false, suma: m.concepto || t.cuentas.cargoConcepto });
      }
    }
    return porFecha(r.map(x => ({ ...x, fecha: x.m.fecha }))).reverse();
  };

  // ------------------------------------------------------------ ficha nueva o editada
  const repetida = !!edicion && fichas.some(f => clavePersona(f.nombre) !== clavePersona(edicion.antes ?? '\u0000') && clavePersona(f.nombre) === clavePersona(edicion.nombre));
  const valida = !!edicion && !!edicion.nombre.trim() && !repetida;
  // cuántos movimientos cambiarán de nombre (solo si cambia algo más que mayúsculas o espacios)
  const aRenombrar = edicion?.antes && edicion.nombre.trim() && edicion.nombre.trim() !== edicion.antes ? movsDe(edicion.antes).length : 0;

  function aceptar() {
    if (!edicion || !valida) return;
    const { antes } = edicion;
    const ficha: FichaPersona = { nombre: edicion.nombre.trim(), notas: edicion.notas.trim(), contacto: edicion.contacto.trim() };
    onCambiar(d => {
      const lista = conTodas(d.personas, d.cuentas);
      const i = antes === null ? -1 : lista.findIndex(f => clavePersona(f.nombre) === clavePersona(antes));
      const personas = i < 0 ? [...lista, ficha] : lista.map((f, k) => (k === i ? ficha : f));
      const cuentas = antes !== null && antes !== ficha.nombre ? renombrarPersona(d.cuentas, antes, ficha.nombre) : d.cuentas;
      return { ...d, personas, cuentas };
    });
    if (antes !== null && abierta === clavePersona(antes)) onAbrir(clavePersona(ficha.nombre));
    setEdicion(null);
  }

  function eliminar(f: FichaPersona) {
    if (!confirm(t.personas.confirmarEliminar(f.nombre))) return;
    onCambiar(d => ({ ...d, personas: d.personas.filter(x => clavePersona(x.nombre) !== clavePersona(f.nombre)) }));
    onAbrir(null);
  }

  const modal = edicion && (
    <ModalFormulario titulo={edicion.antes === null ? t.personas.nueva : t.personas.editar} valido={valida} onAceptar={aceptar} onCancelar={() => setEdicion(null)}>
      <div class="grid grid-cols-2 gap-x-4 gap-y-3.5 movil:grid-cols-1">
        <label class={campo}>
          <span class={etiqueta}>{t.personas.nombre}</span>
          <input class={input} value={edicion.nombre} placeholder={t.personas.nombreEj} onInput={e => setEdicion({ ...edicion, nombre: e.currentTarget.value })} />
          {repetida && <span class="text-xs font-medium text-danger">{t.personas.repetida}</span>}
          {aRenombrar > 0 && <span class={`${muted} text-xs`}>{t.personas.renombrarNota(aRenombrar)}</span>}
        </label>
        <label class={campo}>
          <span class={etiqueta}>{t.personas.contacto}</span>
          <input class={input} value={edicion.contacto} placeholder={t.personas.contactoEj} onInput={e => setEdicion({ ...edicion, contacto: e.currentTarget.value })} />
        </label>
        <label class={`${campo} col-span-2 movil:col-auto`}>
          <span class={etiqueta}>{t.personas.notas}</span>
          <textarea class={`${input} min-h-20 resize-y`} value={edicion.notas} placeholder={t.personas.notasEj}
            onInput={e => setEdicion({ ...edicion, notas: e.currentTarget.value })} />
        </label>
      </div>
    </ModalFormulario>
  );

  // ------------------------------------------------------------ una persona
  if (actual) {
    const { f, p } = actual;
    const movs = movsDe(f.nombre);
    return (
      <section class={panel}>
        <button class="mb-3 cursor-pointer text-[13px] font-semibold text-muted hover:text-ink" onClick={() => onAbrir(null)}>← {t.personas.titulo}</button>
        <div class={panelHead}>
          <div class="min-w-0">
            <h2 class={`${h2} break-words`}>{f.nombre}</h2>
            {f.notas && <p class={`${muted} whitespace-pre-line`}>{f.notas}</p>}
            {f.contacto && <p class="mt-1 text-[13px] text-ink-2 break-words">{f.contacto}</p>}
          </div>
          <div class="flex flex-wrap gap-2">
            <button class={btn()} onClick={() => setEdicion({ ...f, antes: f.nombre })}>{t.comun.editar}</button>
            <button class={btn('ghost')} disabled={movs.length > 0} title={movs.length ? t.personas.noEliminar : undefined} onClick={() => eliminar(f)}>{t.comun.eliminar}</button>
          </div>
        </div>

        <div class={`mb-6 rounded-xl px-5 py-4 ${p.diferencia < 0 ? 'bg-danger-soft' : 'bg-field'}`}>
          <p class="text-[13px] font-medium text-ink-2">{t.personas.diferenciaTitulo}</p>
          <p class={`text-[34px] leading-tight font-bold tracking-[-.02em] tabular-nums ${p.diferencia < 0 ? 'text-danger' : ''}`}>{conSigno(p.diferencia)}</p>
          <p class="mt-1 text-[13px] text-ink-2 tabular-nums">
            {t.personas.resumen(eur(p.gastado), eur(p.cobrado))}
            {p.porCobrar > 0 && <span class="text-muted"> · {t.personas.porCobrar(eur(p.porCobrar))}</span>}
          </p>
        </div>

        {movs.length === 0 && <p class={empty}>{t.personas.sinMovs}</p>}

        {p.meses.length > 0 && (
          <>
            <h3 class={`${etiqueta} mb-1`}>{t.personas.porMes}</h3>
            <div class="mb-7 overflow-x-auto">
              <table class="w-full border-collapse text-[13px] tabular-nums">
                <thead>
                  <tr class="text-left text-[11px] tracking-[.08em] text-muted uppercase">
                    {[t.estadisticas.mes, t.personas.pagaste, t.personas.tePago, t.personas.diferenciaCol].map((h, i) => (
                      <th key={h} class={`border-b border-line px-2 py-2 ${i ? 'text-right' : ''}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {p.meses.map(m => (
                    <tr key={m.mes}>
                      <td class="border-b border-line px-2 py-1.5 whitespace-nowrap">{mayuscula(mesAnio(m.mes))}</td>
                      <td class="border-b border-line px-2 py-1.5 text-right whitespace-nowrap">{eur(m.gastado)}</td>
                      <td class="border-b border-line px-2 py-1.5 text-right whitespace-nowrap">{eur(m.cobrado)}</td>
                      <td class={`border-b border-line px-2 py-1.5 text-right whitespace-nowrap ${m.diferencia < 0 ? 'text-danger' : ''}`}>{conSigno(m.diferencia)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {movs.length > 0 && (
          <>
            <h3 class={etiqueta}>{t.personas.movimientos(movs.length)}</h3>
            <ul>
              {movs.map(({ c, m, pendiente, suma }, i) => (
                <li key={i} class="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line py-2.5">
                  <div class="min-w-0 flex-1">
                    <p class="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span class="min-w-0 truncate font-semibold">{m.concepto || t.cuentas.tipo[m.tipo]}</span>
                      {m.tipo === 'salida'
                        ? <span class={`${pastilla} ${m.cobrado !== undefined ? 'bg-primary text-ink' : 'bg-field text-ink-2'}`}>
                            {m.cobrado !== undefined ? t.personas.yaPago(eur(m.cobrado)) : t.personas.sinPagar}
                          </span>
                        : <span class={`${pastilla} bg-field text-ink-2`}>{t.personas.pagoRecibido}</span>}
                      {pendiente && <span class={`${pastilla} border border-dashed border-line-2 text-ink-2`}>{t.personas.pendiente}</span>}
                    </p>
                    <p class="truncate text-xs text-muted">{[fecha(m.fecha), c.nombre, suma && t.personas.enSuma(suma), m.cobrado !== undefined && m.cobradoEn && t.personas.entroEn(datos.cuentas.find(o => o.id === m.cobradoEn)?.nombre ?? '')].filter(Boolean).join(' · ')}</p>
                  </div>
                  <span class="font-semibold whitespace-nowrap tabular-nums">{m.tipo === 'salida' ? '−' : '+'}{eur(m.importe)}</span>
                  <button class={btn('ghost', 'small')} onClick={() => onIrCuenta(c.id)}>{t.personas.verCuenta}</button>
                </li>
              ))}
            </ul>
          </>
        )}
        {modal}
      </section>
    );
  }

  // ------------------------------------------------------------ todas
  return (
    <section class={panel}>
      <div class={panelHead}>
        <div class="min-w-0">
          <h2 class={h2}>{t.personas.titulo}</h2>
          <p class={`${muted} max-w-150 text-[13px]`}>{t.personas.nota}</p>
        </div>
        <button class={btn()} onClick={() => setEdicion({ antes: null, nombre: '', notas: '', contacto: '' })}>{t.personas.nueva}</button>
      </div>

      {todas.length === 0 && <p class={empty}>{t.personas.vacio}</p>}
      {todas.length > 0 && (
        <div class="grid grid-cols-3 gap-3 tablet:grid-cols-2 movil:grid-cols-1">
          {todas.map(({ f, p }) => (
            <button key={clavePersona(f.nombre)} class={tarjeta} onClick={() => onAbrir(clavePersona(f.nombre))}>
              <span class="truncate font-semibold">{f.nombre}</span>
              {f.notas && <span class="truncate text-xs text-muted">{f.notas}</span>}
              {p.gastado || p.cobrado ? <>
                <span class={`mt-1 text-[24px] leading-tight font-bold tracking-[-.02em] tabular-nums ${p.diferencia < 0 ? 'text-danger' : ''}`}>{conSigno(p.diferencia)}</span>
                <span class="text-xs text-ink-2 tabular-nums">{t.personas.resumen(eur(p.gastado), eur(p.cobrado))}</span>
              </> : <span class="mt-1 text-xs text-muted">{t.personas.sinMovsCorto}</span>}
              {p.porCobrar > 0 && <span class="text-xs text-muted tabular-nums">{t.personas.porCobrar(eur(p.porCobrar))}</span>}
            </button>
          ))}
        </div>
      )}
      {modal}
    </section>
  );
}
