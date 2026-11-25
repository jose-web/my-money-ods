// src/components/Cuentas.tsx
// Las cuentas donde está el dinero (Santander, BBVA, la compartida con un amigo…): su saldo y, al abrir una, todo lo
// que ha entrado y salido de ella. Hay dos clases de movimientos: los propios (añadir o quitar dinero sin más), que se
// editan aquí, y los pagos y préstamos de las deudas que dicen pasar por esta cuenta, que se cambian desde su deuda.
// Cada cuenta es una hoja del archivo (ver src/lib/registro.ts).
import { useState } from 'preact/hooks';
import { claveCuenta, hoy, movimientosCuenta, nuevoId, porFecha, round2, saldo, type Cuenta, type Datos, type Lado, type MovCuenta, type TipoCuenta } from '../lib/registro.ts';
import { eur, fecha, numeroEditable, parseNum } from '../lib/format.ts';
import { t } from '../lib/i18n.ts';
import { ModalFormulario } from './ModalFormulario.tsx';
import { Selector } from './Selector.tsx';
import { btn, campo, empty, error as errorCls, etiqueta, h2, icon, input, lista, listaFila, muted, panel, panelHead, span2 } from './ui.ts';

interface Props {
  datos: Datos;
  /** cambia los datos (al borrar una cuenta también cambian las deudas que pasaban por ella) */
  onCambiar(fn: (d: Datos) => Datos): void;
  /** la cuenta abierta (su id) o null para ver la lista; lo lleva App */
  abierta: string | null;
  onAbrir(id: string | null): void;
  /** abre una deuda (desde un movimiento que viene de ella) */
  onIrDeuda(lado: Lado, id: string): void;
}

/** Cuenta nueva o editada: `id` es el de la que se edita (null si es nueva). */
interface EdicionCuenta {
  id: string | null;
  nombre: string;
  notas: string;
  importe: string;
  fecha: string;
}

/** Movimiento propio abierto en el modal: `i` es su posición en la cuenta, o -1 si es nuevo. */
interface EdicionMov {
  i: number;
  m: MovCuenta;
  importe: string;
}

const pastilla = 'rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap';
const tarjeta = 'flex cursor-pointer flex-col gap-1 rounded-xl border border-line bg-paper p-4.5 text-left transition hover:border-ink';

export function Cuentas({ datos, onCambiar, abierta, onAbrir, onIrDeuda }: Props) {
  const [cuenta, setCuenta] = useState<EdicionCuenta | null>(null);
  const [mov, setMov] = useState<EdicionMov | null>(null);
  const todas = datos.cuentas.map(c => {
    const movs = movimientosCuenta(c, datos.deudas);
    return { c, movs, saldo: saldo(movs) };
  });
  const actual = todas.find(({ c }) => c.id === abierta) ?? null;

  const cambiarCuenta = (id: string, fn: (c: Cuenta) => Cuenta) =>
    onCambiar(d => ({ ...d, cuentas: d.cuentas.map(c => (c.id === id ? fn(c) : c)) }));

  // ------------------------------------------------------------ cuenta nueva o editada
  const importeInicial = cuenta?.importe.trim() ? parseNum(cuenta.importe) : 0;
  const repetida = !!cuenta && datos.cuentas.some(c => c.id !== cuenta.id && claveCuenta(c.nombre) === claveCuenta(cuenta.nombre));
  const cuentaValida = !!cuenta && !!cuenta.nombre.trim() && !repetida && importeInicial !== null;

  function aceptarCuenta() {
    if (!cuenta || !cuentaValida) return;
    const nombre = cuenta.nombre.trim();
    const notas = cuenta.notas.trim();
    if (cuenta.id === null) {
      // lo que ya tiene la cuenta entra como primer movimiento (si es negativo, como salida)
      const movimientos: MovCuenta[] = importeInicial
        ? [{ fecha: cuenta.fecha, concepto: t.cuentas.saldoInicial, tipo: importeInicial < 0 ? 'salida' : 'entrada', importe: Math.abs(importeInicial), notas: '' }]
        : [];
      const nueva: Cuenta = { id: nuevoId(), nombre, notas, movimientos };
      onCambiar(d => ({ ...d, cuentas: [...d.cuentas, nueva] }));
      onAbrir(nueva.id);
    } else {
      cambiarCuenta(cuenta.id, c => ({ ...c, nombre, notas }));
    }
    setCuenta(null);
  }

  function eliminarCuenta(c: Cuenta) {
    const deDeudas = datos.deudas.reduce((s, x) => s + x.movimientos.filter(m => m.cuenta === c.id).length, 0);
    if (!confirm(t.cuentas.confirmarEliminar(c.nombre, c.movimientos.length, deDeudas))) return;
    // los pagos y préstamos que pasaban por ella se quedan en su deuda, sin cuenta
    onCambiar(d => ({
      ...d,
      cuentas: d.cuentas.filter(y => y.id !== c.id),
      deudas: d.deudas.map(x => (x.movimientos.some(m => m.cuenta === c.id)
        ? { ...x, movimientos: x.movimientos.map(m => (m.cuenta === c.id ? { ...m, cuenta: '' } : m)) }
        : x)),
    }));
    onAbrir(null);
  }

  // ------------------------------------------------------------ movimientos propios
  function abrirMov(i: number, tipo: TipoCuenta = 'entrada') {
    if (!actual) return;
    const m = i < 0 ? { fecha: hoy(), concepto: '', tipo, importe: 0, notas: '' } : actual.c.movimientos[i];
    setMov({ i, m, importe: i < 0 ? '' : numeroEditable(m.importe) });
  }
  const importeMov = mov ? parseNum(mov.importe) : null;
  function aceptarMov() {
    if (!mov || !actual || importeMov === null) return;
    const m = { ...mov.m, concepto: mov.m.concepto.trim(), notas: mov.m.notas.trim(), importe: Math.abs(importeMov) };
    cambiarCuenta(actual.c.id, c => ({
      ...c, movimientos: porFecha(mov.i < 0 ? [...c.movimientos, m] : c.movimientos.map((y, j) => (j === mov.i ? m : y))),
    }));
    setMov(null);
  }
  const editarMov = (cambio: Partial<MovCuenta>) => mov && setMov({ ...mov, m: { ...mov.m, ...cambio } });

  // ------------------------------------------------------------ modales
  const modales = (
    <>
      {cuenta && (
        <ModalFormulario titulo={cuenta.id === null ? t.cuentas.nueva : t.cuentas.editar} valido={cuentaValida}
          onAceptar={aceptarCuenta} onCancelar={() => setCuenta(null)}>
          <div class="grid grid-cols-2 gap-x-4 gap-y-3.5 movil:grid-cols-1">
            <label class={campo}>
              <span class={etiqueta}>{t.cuentas.nombre}</span>
              <input class={input} value={cuenta.nombre} placeholder={t.cuentas.nombreEj} onInput={e => setCuenta({ ...cuenta, nombre: e.currentTarget.value })} />
            </label>
            <label class={campo}>
              <span class={etiqueta}>{t.cuentas.notas}</span>
              <input class={input} value={cuenta.notas} placeholder={t.cuentas.notasEj} onInput={e => setCuenta({ ...cuenta, notas: e.currentTarget.value })} />
            </label>
            {cuenta.id === null && (
              <>
                <label class={campo}>
                  <span class={etiqueta}>{t.cuentas.inicial}</span>
                  <input class={`${input} text-right tabular-nums`} inputMode="decimal" value={cuenta.importe} placeholder={numeroEditable(0, true)}
                    onInput={e => setCuenta({ ...cuenta, importe: e.currentTarget.value })} />
                </label>
                <label class={campo}>
                  <span class={etiqueta}>{t.cuentas.fecha}</span>
                  <input class={input} type="date" value={cuenta.fecha} onInput={e => setCuenta({ ...cuenta, fecha: e.currentTarget.value })} />
                </label>
                <p class={`${muted} ${span2} text-xs`}>{t.cuentas.inicialNota}</p>
              </>
            )}
            {repetida && <p class={`${errorCls} ${span2}`}>{t.cuentas.repetida}</p>}
          </div>
        </ModalFormulario>
      )}

      {mov && (
        <ModalFormulario titulo={mov.i < 0 ? (mov.m.tipo === 'entrada' ? t.cuentas.anadir : t.cuentas.quitar) : t.cuentas.editarMov}
          valido={importeMov !== null && importeMov !== 0} onAceptar={aceptarMov} onCancelar={() => setMov(null)}>
          <div class="grid grid-cols-2 gap-x-4 gap-y-3.5 movil:grid-cols-1">
            <label class={campo}>
              <span class={etiqueta}>{t.deudas.tipo}</span>
              <Selector valor={mov.m.tipo} onChange={tipo => editarMov({ tipo: tipo as TipoCuenta })}
                opciones={(['entrada', 'salida'] as const).map(x => ({ valor: x, texto: t.cuentas.tipo[x] }))} />
            </label>
            <label class={campo}>
              <span class={etiqueta}>{t.deudas.importe}</span>
              <input class={`${input} text-right tabular-nums`} inputMode="decimal" value={mov.importe} placeholder={numeroEditable(0, true)}
                onInput={e => setMov({ ...mov, importe: e.currentTarget.value })} />
            </label>
            <label class={campo}>
              <span class={etiqueta}>{t.deudas.fecha}</span>
              <input class={input} type="date" value={mov.m.fecha} onInput={e => editarMov({ fecha: e.currentTarget.value })} />
            </label>
            <label class={campo}>
              <span class={etiqueta}>{t.deudas.concepto}</span>
              <input class={input} value={mov.m.concepto} placeholder={mov.m.tipo === 'entrada' ? t.cuentas.conceptoEntrada : t.cuentas.conceptoSalida}
                onInput={e => editarMov({ concepto: e.currentTarget.value })} />
            </label>
            <label class={`${campo} ${span2}`}>
              <span class={etiqueta}>{t.deudas.notas}</span>
              <input class={input} value={mov.m.notas} onInput={e => editarMov({ notas: e.currentTarget.value })} />
            </label>
          </div>
        </ModalFormulario>
      )}
    </>
  );

  // ------------------------------------------------------------ una cuenta
  if (actual) {
    const { c, movs } = actual;
    // el saldo tras cada movimiento, en orden de fecha; se enseña lo más reciente arriba
    let acumulado = 0;
    const filas = movs.map(m => {
      acumulado = round2(acumulado + (m.tipo === 'salida' ? -m.importe : m.importe));
      return { m, queda: acumulado };
    }).reverse();

    return (
      <section class={panel}>
        <button class="mb-3 cursor-pointer text-[13px] font-semibold text-muted hover:text-ink" onClick={() => onAbrir(null)}>← {t.cuentas.titulo}</button>
        <div class={panelHead}>
          <div class="min-w-0">
            <h2 class={`${h2} truncate`}>{c.nombre}</h2>
            {c.notas && <p class={muted}>{c.notas}</p>}
          </div>
          <div class="flex flex-wrap gap-2">
            <button class={btn()} onClick={() => abrirMov(-1, 'entrada')}>{t.cuentas.anadir}</button>
            <button class={btn('ghost')} onClick={() => abrirMov(-1, 'salida')}>{t.cuentas.quitar}</button>
          </div>
        </div>

        <div class={`mb-6 rounded-xl px-5 py-4 ${actual.saldo < 0 ? 'bg-danger-soft' : 'bg-field'}`}>
          <p class="text-[13px] font-medium text-ink-2">{actual.saldo < 0 ? t.cuentas.negativo : t.cuentas.saldo}</p>
          <p class={`text-[34px] leading-tight font-bold tracking-[-.02em] tabular-nums ${actual.saldo < 0 ? 'text-danger' : ''}`}>{eur(actual.saldo)}</p>
          <p class={`${muted} text-xs`}>{t.cuentas.movimientos(movs.length)}</p>
        </div>

        {filas.length === 0 && <p class={empty}>{t.cuentas.sinMovs}</p>}
        <ul class={lista}>
          {filas.map(({ m, queda }) => {
            // los de una deuda: su concepto o, si no tiene, lo que fue («Pagué», «Me devolvió»), y con quién
            const o = m.deuda && m.deuda.x.movimientos[m.deuda.i];
            const titulo = m.concepto || (m.deuda && o ? t.deudas[m.deuda.x.lado].tipo[o.tipo] : t.cuentas.tipo[m.tipo]);
            const conQuien = m.deuda && [m.deuda.x.quien || t.deudas.sinNombre, m.deuda.x.motivo].filter(Boolean).join(' · ');
            return (
              <li key={m.deuda ? `${m.deuda.x.id}:${m.deuda.i}` : `p:${m.propio}`} class={listaFila}>
                <div class="min-w-0 flex-1">
                  <p class="flex min-w-0 items-center gap-2">
                    <span class="truncate font-semibold">{titulo}</span>
                    {m.deuda && <span class={`${pastilla} bg-primary text-ink`} title={t.cuentas.deDeudaNota}>{t.cuentas.deDeuda}</span>}
                  </p>
                  <p class="truncate text-xs text-muted">{[fecha(m.fecha), conQuien, t.cuentas.saldoTras(eur(queda)), m.notas].filter(Boolean).join(' · ')}</p>
                </div>
                <span class={`font-semibold whitespace-nowrap tabular-nums ${m.tipo === 'salida' ? '' : 'text-ok'}`}>{m.tipo === 'salida' ? '−' : '+'}{eur(m.importe)}</span>
                {m.deuda ? (
                  <button class={btn('ghost', 'small')} onClick={() => onIrDeuda(m.deuda!.x.lado, m.deuda!.x.id)}>{t.cuentas.verDeuda}</button>
                ) : (
                  <>
                    <button class={btn('ghost', 'small')} onClick={() => abrirMov(m.propio!)}>{t.comun.editar}</button>
                    <button class={icon} title={t.comun.eliminar} onClick={() => {
                      if (confirm(t.cuentas.confirmarEliminarMov(titulo, eur(m.importe)))) {
                        cambiarCuenta(c.id, y => ({ ...y, movimientos: y.movimientos.filter((_, j) => j !== m.propio) }));
                      }
                    }}>×</button>
                  </>
                )}
              </li>
            );
          })}
        </ul>

        <div class="mt-5 flex flex-wrap gap-2">
          <button class={btn('ghost', 'small')} onClick={() => setCuenta({ id: c.id, nombre: c.nombre, notas: c.notas, importe: '', fecha: '' })}>
            {t.cuentas.cambiarNombre}
          </button>
          <button class={btn('ghost', 'small')} onClick={() => eliminarCuenta(c)}>{t.cuentas.eliminar}</button>
        </div>
        {modales}
      </section>
    );
  }

  // ------------------------------------------------------------ todas
  const total = round2(todas.reduce((s, x) => s + x.saldo, 0));
  return (
    <section class={panel}>
      <div class={panelHead}>
        <div>
          <h2 class={h2}>{t.cuentas.titulo}</h2>
          {todas.length > 0 && <p class={muted}>{t.cuentas.enTotal(eur(total), todas.length)}</p>}
        </div>
        <button class={btn()} onClick={() => setCuenta({ id: null, nombre: '', notas: '', importe: '', fecha: hoy() })}>{t.cuentas.nueva}</button>
      </div>

      {todas.length === 0 && <p class={empty}>{t.cuentas.vacio}</p>}
      {todas.length > 0 && (
        <div class="grid grid-cols-3 gap-3 tablet:grid-cols-2 movil:grid-cols-1">
          {todas.map(({ c, movs, saldo }) => (
            <button key={c.id} class={tarjeta} onClick={() => onAbrir(c.id)}>
              <span class="truncate font-semibold">{c.nombre}</span>
              {c.notas && <span class="truncate text-xs text-muted">{c.notas}</span>}
              <span class={`mt-1 text-[24px] leading-tight font-bold tracking-[-.02em] tabular-nums ${saldo < 0 ? 'text-danger' : ''}`}>{eur(saldo)}</span>
              <span class="text-xs text-muted">{t.cuentas.movimientos(movs.length)}</span>
            </button>
          ))}
        </div>
      )}
      {modales}
    </section>
  );
}
