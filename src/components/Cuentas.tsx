// src/components/Cuentas.tsx
// Las cuentas donde está el dinero (Santander, BBVA, la compartida con un amigo…): su saldo y, al abrir una, todo lo
// que ha entrado y salido de ella. Hay dos clases de movimientos: los propios (añadir o quitar dinero sin más), que se
// editan aquí, y los pagos y préstamos de las deudas que dicen pasar por esta cuenta, que se cambian desde su deuda.
// Los propios pueden estar pendientes (lo comprado con la tarjeta de crédito, que se carga a fin de mes): van en su
// sección, no cuentan en el saldo y, cuando llega el cargo, se pasan al saldo con la fecha del cargo.
// Un traspaso es una salida propia que dice a qué otra cuenta va (`MovCuenta.traspaso`): se edita en la de origen y en
// la de destino sale como entrada, con «Ver traspaso».
// Cada cuenta es una hoja del archivo (ver src/lib/registro.ts).
import { useState } from 'preact/hooks';
import { claveCuenta, hoy, juntar, movimientosCuenta, nuevoId, pendienteCuenta, porFecha, previsto, round2, saldo, type Cuenta, type Datos, type Lado, type MovCuenta, type TipoCuenta } from '../lib/registro.ts';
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

/**
 * Pendientes que se pasan al saldo: sus posiciones en la cuenta y la fecha del cargo. Con `junto` (al pasar un cargo
 * entero) quedan en un solo movimiento con la suma, llamado `concepto`, que lleva dentro los que lo forman y recuerda
 * su cargo (`grupo`).
 */
interface Pasar {
  indices: number[];
  fecha: string;
  junto: boolean;
  concepto: string;
  grupo: string;
}

const sinTraspaso = ({ traspaso: _, ...m }: MovCuenta): MovCuenta => m;

const pastilla ='rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap';
const tarjeta = 'flex cursor-pointer flex-col gap-1 rounded-xl border border-line bg-paper p-4.5 text-left transition hover:border-ink';

export function Cuentas({ datos, onCambiar, abierta, onAbrir, onIrDeuda }: Props) {
  const [cuenta, setCuenta] = useState<EdicionCuenta | null>(null);
  const [mov, setMov] = useState<EdicionMov | null>(null);
  const [pasar, setPasar] = useState<Pasar | null>(null);
  // las sumas desplegadas (su posición en la cuenta abierta)
  const [desplegadas, setDesplegadas] = useState<number[]>([]);
  const desplegar = (i: number) => setDesplegadas(d => (d.includes(i) ? d.filter(x => x !== i) : [...d, i]));
  const todas = datos.cuentas.map(c => {
    const movs = movimientosCuenta(c, datos.deudas, datos.cuentas);
    return { c, movs, saldo: saldo(movs), pendiente: pendienteCuenta(movs), previsto: previsto(movs) };
  });
  /** «−25,50 €» o «+10,00 €»: lo pendiente lleva siempre su signo */
  const conSigno = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${eur(Math.abs(n))}`;
  const actual = todas.find(({ c }) => c.id === abierta) ?? null;
  /** El nombre de un cargo pendiente: el puesto, o «Cargo pendiente» si no tiene. */
  const nombreCargo = (grupo?: string) => grupo?.trim() || t.cuentas.cargoConcepto;
  // los cargos que ya tiene la cuenta abierta, para proponerlos al apuntar un pendiente
  const nombresCargos = [...new Set((actual?.c.movimientos ?? []).filter(m => m.pendiente && m.grupo?.trim()).map(m => m.grupo!.trim()))];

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
        ? [{ fecha: cuenta.fecha, concepto: t.cuentas.saldoInicial, tipo: importeInicial < 0 ? 'salida' : 'entrada', importe: Math.abs(importeInicial), notas: '', pendiente: false }]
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
    const traspasos = datos.cuentas.reduce((s, y) => s + y.movimientos.filter(m => m.traspaso === c.id).length, 0)
      + c.movimientos.filter(m => m.traspaso).length;
    if (!confirm(t.cuentas.confirmarEliminar(c.nombre, c.movimientos.length, deDeudas, traspasos))) return;
    // los pagos y préstamos que pasaban por ella se quedan en su deuda, sin cuenta; los traspasos con otra cuenta se
    // quedan en ella como una salida o una entrada más (así su saldo no cambia)
    onCambiar(d => ({
      ...d,
      cuentas: d.cuentas.filter(y => y.id !== c.id).map(y => {
        const llegan = c.movimientos.filter(m => m.traspaso === y.id).map((m): MovCuenta => ({ ...sinTraspaso(m), tipo: 'entrada' }));
        if (!llegan.length && !y.movimientos.some(m => m.traspaso === c.id)) return y;
        return { ...y, movimientos: porFecha([...y.movimientos.map(m => (m.traspaso === c.id ? sinTraspaso(m) : m)), ...llegan]) };
      }),
      deudas: d.deudas.map(x => (x.movimientos.some(m => m.cuenta === c.id)
        ? { ...x, movimientos: x.movimientos.map(m => (m.cuenta === c.id ? { ...m, cuenta: '' } : m)) }
        : x)),
    }));
    onAbrir(null);
  }

  // ------------------------------------------------------------ movimientos propios
  // a dónde se puede traspasar desde la cuenta abierta
  const otras = datos.cuentas.filter(c => c.id !== actual?.c.id);
  function abrirMov(i: number, tipo: TipoCuenta = 'entrada', pendiente = false, grupo = '', traspaso?: string) {
    if (!actual) return;
    const m: MovCuenta = i < 0 ? { fecha: hoy(), concepto: '', tipo, importe: 0, notas: '', pendiente, grupo, ...(traspaso ? { traspaso } : {}) } : actual.c.movimientos[i];
    setMov({ i, m, importe: i < 0 ? '' : numeroEditable(m.importe) });
  }
  const importeMov = mov ? parseNum(mov.importe) : null;
  // solo una salida que ya toca el saldo puede ir a otra cuenta
  const puedeTraspaso = !!mov && mov.m.tipo === 'salida' && !mov.m.pendiente && !mov.m.detalle?.length;
  function aceptarMov() {
    if (!mov || !actual || importeMov === null) return;
    // el cargo solo tiene sentido en lo pendiente (y en las sumas, que lo guardan para devolverlas a pendientes)
    const grupo = mov.m.pendiente || mov.m.detalle?.length ? mov.m.grupo?.trim() ?? '' : '';
    const base = puedeTraspaso && mov.m.traspaso ? mov.m : sinTraspaso(mov.m);
    const m = { ...base, concepto: mov.m.concepto.trim(), notas: mov.m.notas.trim(), importe: Math.abs(importeMov), grupo };
    cambiarCuenta(actual.c.id, c => ({
      ...c, movimientos: porFecha(mov.i < 0 ? [...c.movimientos, m] : c.movimientos.map((y, j) => (j === mov.i ? m : y))),
    }));
    setMov(null);
  }
  const editarMov = (cambio: Partial<MovCuenta>) => mov && setMov({ ...mov, m: { ...mov.m, ...cambio } });

  /** Lo que suman los pendientes que se van a pasar al saldo. */
  const importePasar = pasar && actual ? pendienteCuenta(pasar.indices.map(i => actual.c.movimientos[i])) : 0;
  function aceptarPasar() {
    if (!pasar || !actual || !pasar.fecha) return;
    const { indices, fecha: f, junto, concepto, grupo } = pasar;
    cambiarCuenta(actual.c.id, c => ({
      ...c,
      movimientos: porFecha(junto
        ? [...c.movimientos.filter((_, i) => !indices.includes(i)), juntar(indices.map(i => c.movimientos[i]), f, concepto.trim() || nombreCargo(grupo), grupo)]
        : c.movimientos.map((m, i) => (indices.includes(i) ? { ...m, pendiente: false, fecha: f, grupo: '' } : m))),
    }));
    setPasar(null);
    setDesplegadas([]);
  }

  /** Deshace una suma: lo que la formaba vuelve a pendientes. */
  function devolverPendientes(i: number) {
    if (!actual) return;
    cambiarCuenta(actual.c.id, c => ({
      ...c,
      movimientos: porFecha([
        ...c.movimientos.filter((_, j) => j !== i),
        ...(c.movimientos[i].detalle ?? []).map(x => ({ ...x, pendiente: true, grupo: c.movimientos[i].grupo ?? '' })),
      ]),
    }));
    setDesplegadas([]);
  }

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
        <ModalFormulario titulo={mov.i >= 0 ? t.cuentas.editarMov : mov.m.pendiente ? t.cuentas.apuntarPendiente : mov.m.traspaso ? t.cuentas.traspasar : mov.m.tipo === 'entrada' ? t.cuentas.anadir : t.cuentas.quitar}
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
              <input class={input} value={mov.m.concepto}
                placeholder={mov.m.pendiente ? t.cuentas.conceptoPendiente : puedeTraspaso && mov.m.traspaso ? t.cuentas.conceptoTraspaso
                  : mov.m.tipo === 'entrada' ? t.cuentas.conceptoEntrada : t.cuentas.conceptoSalida}
                onInput={e => editarMov({ concepto: e.currentTarget.value })} />
            </label>
            {puedeTraspaso && otras.length > 0 && (
              <label class={`${campo} ${span2}`}>
                <span class={etiqueta}>{t.cuentas.traspasoA}</span>
                <Selector valor={mov.m.traspaso ?? ''} onChange={v => editarMov({ traspaso: v || undefined })}
                  opciones={[{ valor: '', texto: t.cuentas.ningunaCuenta }, ...otras.map(o => ({ valor: o.id, texto: o.nombre }))]} />
                <span class={`${muted} text-xs`}>{t.cuentas.traspasoNota}</span>
              </label>
            )}
            <label class={`${campo} ${span2}`}>
              <span class={etiqueta}>{t.deudas.notas}</span>
              <input class={input} value={mov.m.notas} onInput={e => editarMov({ notas: e.currentTarget.value })} />
            </label>
            {/* una suma ya está en el saldo (para volver atrás, «Volver a pendientes») */}
            {!mov.m.detalle?.length && !(puedeTraspaso && mov.m.traspaso) && (
              <label class={`${span2} flex cursor-pointer items-start gap-2.5 text-[13.5px]`}>
                <input type="checkbox" class="mt-0.5 size-4 shrink-0 cursor-pointer accent-ink" checked={mov.m.pendiente}
                  onChange={e => editarMov({ pendiente: e.currentTarget.checked })} />
                <span>{t.cuentas.esPendiente}</span>
              </label>
            )}
            {mov.m.pendiente && (
              <label class={`${campo} ${span2}`}>
                <span class={etiqueta}>{t.cuentas.cargo}</span>
                <input class={input} list="cargos-cuenta" value={mov.m.grupo ?? ''} placeholder={t.cuentas.cargoConcepto}
                  onInput={e => editarMov({ grupo: e.currentTarget.value })} />
                <datalist id="cargos-cuenta">{nombresCargos.map(n => <option key={n} value={n} />)}</datalist>
                <span class={`${muted} text-xs`}>{t.cuentas.cargoNota}</span>
              </label>
            )}
          </div>
        </ModalFormulario>
      )}

      {pasar && (
        <ModalFormulario titulo={t.cuentas.pasarTitulo(pasar.indices.length)} valido={!!pasar.fecha} aceptar={t.cuentas.pasar}
          onAceptar={aceptarPasar} onCancelar={() => setPasar(null)}>
          <div class="grid grid-cols-2 gap-x-4 gap-y-3.5 movil:grid-cols-1">
            <label class={campo}>
              <span class={etiqueta}>{t.cuentas.fechaCargo}</span>
              <input class={input} type="date" value={pasar.fecha} onInput={e => setPasar({ ...pasar, fecha: e.currentTarget.value })} />
            </label>
            {pasar.junto && (
              <label class={campo}>
                <span class={etiqueta}>{t.deudas.concepto}</span>
                <input class={input} value={pasar.concepto} onInput={e => setPasar({ ...pasar, concepto: e.currentTarget.value })} />
              </label>
            )}
          </div>
          <p class={`${muted} mt-2 text-xs`}>
            {pasar.junto ? t.cuentas.pasarNotaJunto(conSigno(importePasar), pasar.indices.length) : t.cuentas.pasarNota(conSigno(importePasar))}
          </p>
        </ModalFormulario>
      )}
    </>
  );

  // ------------------------------------------------------------ una cuenta
  if (actual) {
    const { c, movs } = actual;
    // lo pendiente va aparte (lo más reciente arriba) y no cuenta en el saldo
    const pendientes = movs.filter(m => m.pendiente).reverse();
    // por cargos (una tarjeta, otra…), en el orden en que aparecen; los sin nombre, en «Cargo pendiente»
    const cargos: { nombre: string; grupo: string; movs: typeof pendientes }[] = [];
    for (const m of pendientes) {
      const nombre = nombreCargo(m.grupo);
      const g = cargos.find(x => claveCuenta(x.nombre) === claveCuenta(nombre));
      if (g) g.movs.push(m);
      else cargos.push({ nombre, grupo: m.grupo?.trim() ?? '', movs: [m] });
    }
    // el saldo tras cada movimiento, en orden de fecha; se enseña lo más reciente arriba
    let acumulado = 0;
    const filas = movs.filter(m => !m.pendiente).map(m => {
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
            {otras.length > 0 && <button class={btn('ghost')} onClick={() => abrirMov(-1, 'salida', false, '', otras[0].id)}>{t.cuentas.traspasar}</button>}
            <button class={btn('ghost')} onClick={() => abrirMov(-1, 'salida', true)}>{t.cuentas.apuntarPendiente}</button>
          </div>
        </div>

        <div class={`mb-6 rounded-xl px-5 py-4 ${actual.saldo < 0 ? 'bg-danger-soft' : 'bg-field'}`}>
          <p class="text-[13px] font-medium text-ink-2">{actual.saldo < 0 ? t.cuentas.negativo : t.cuentas.saldo}</p>
          <p class={`text-[34px] leading-tight font-bold tracking-[-.02em] tabular-nums ${actual.saldo < 0 ? 'text-danger' : ''}`}>{eur(actual.saldo)}</p>
          <p class={`${muted} text-xs`}>{t.cuentas.movimientos(filas.length)}</p>
          {pendientes.length > 0 && (
            <p class="mt-1.5 text-[13px] text-ink-2">
              {t.cuentas.pendienteDe(conSigno(actual.pendiente))} · <b class={`tabular-nums ${actual.previsto < 0 ? 'text-danger' : ''}`}>{t.cuentas.quedara(eur(actual.previsto))}</b>
            </p>
          )}
        </div>

        {pendientes.length > 0 && (
          <div class="mb-7 rounded-xl border border-dashed border-line-2 px-4 pt-3.5 pb-1.5">
            <h3 class={etiqueta}>{t.cuentas.pendientes} · <span class="tabular-nums">{conSigno(actual.pendiente)}</span></h3>
            <p class={`${muted} mb-1 text-xs`}>{t.cuentas.pendientesNota}</p>
            {cargos.map(({ nombre, grupo, movs: ms }) => (
              <div key={nombre} class="mt-3">
                <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pb-1.5">
                  <p class="min-w-0 font-semibold"><span class="break-words">{nombre}</span> · <span class="tabular-nums">{conSigno(pendienteCuenta(ms))}</span></p>
                  <span class="flex flex-wrap gap-2">
                    <button class={btn('ghost', 'small')} onClick={() => abrirMov(-1, 'salida', true, grupo)}>{t.cuentas.apuntarAqui}</button>
                    {ms.length > 1 && (
                      <button class={btn('primary', 'small')} onClick={() => setPasar({ indices: ms.map(m => m.propio!), fecha: hoy(), junto: true, concepto: nombre, grupo })}>
                        {t.cuentas.pasarCargo}
                      </button>
                    )}
                  </span>
                </div>
                <ul>
                  {ms.map(m => {
                    const titulo = m.concepto || t.cuentas.tipo[m.tipo];
                    return (
                      <li key={`p:${m.propio}`} class="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line py-2.5">
                        {/* con poco ancho, el importe y los botones bajan a otra línea en vez de aplastar el concepto */}
                        <div class="min-w-0 flex-1 basis-44">
                          <p class="truncate font-semibold">{titulo}</p>
                          <p class="truncate text-xs text-muted">{[fecha(m.fecha), m.notas].filter(Boolean).join(' · ')}</p>
                        </div>
                        <span class="font-semibold whitespace-nowrap tabular-nums">{m.tipo === 'salida' ? '−' : '+'}{eur(m.importe)}</span>
                        <span class="ml-auto flex items-center gap-2">
                          <button class={btn(ms.length > 1 ? 'ghost' : 'primary', 'small')}
                            onClick={() => setPasar({ indices: [m.propio!], fecha: hoy(), junto: false, concepto: '', grupo })}>{t.cuentas.pasar}</button>
                          <button class={btn('ghost', 'small')} onClick={() => abrirMov(m.propio!)}>{t.comun.editar}</button>
                          <button class={icon} title={t.comun.eliminar} onClick={() => {
                            if (confirm(t.cuentas.confirmarEliminarMov(titulo, eur(m.importe)))) {
                              cambiarCuenta(c.id, y => ({ ...y, movimientos: y.movimientos.filter((_, j) => j !== m.propio) }));
                            }
                          }}>×</button>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}

        {filas.length === 0 && <p class={empty}>{t.cuentas.sinMovs}</p>}
        <ul class={lista}>
          {filas.map(({ m, queda }) => {
            // los de una deuda: su concepto o, si no tiene, lo que fue («Pagué», «Me devolvió»), y con quién
            const o = m.deuda && m.deuda.x.movimientos[m.deuda.i];
            // un traspaso: la otra cuenta (a la que va, o de la que viene)
            const otra = m.desde ? m.desde.c : m.traspaso ? datos.cuentas.find(y => y.id === m.traspaso) : undefined;
            const titulo = m.concepto || (m.deuda && o ? t.deudas[m.deuda.x.lado].tipo[o.tipo] : otra ? t.cuentas.traspaso : t.cuentas.tipo[m.tipo]);
            const conQuien = m.deuda && [m.deuda.x.quien || t.deudas.sinNombre, m.deuda.x.motivo].filter(Boolean).join(' · ');
            const detalle = m.detalle ?? [];
            const abierto = m.propio !== null && desplegadas.includes(m.propio);
            return (
              <li key={m.deuda ? `${m.deuda.x.id}:${m.deuda.i}` : m.desde ? `t:${m.desde.c.id}:${m.desde.i}` : `p:${m.propio}`} class={`${listaFila} flex-wrap`}>
                <div class="min-w-0 flex-1">
                  {/* si no cabe, la pastilla baja de línea en vez de cortar el concepto */}
                  <p class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <span class="max-w-full truncate font-semibold">{titulo}</span>
                    {m.deuda && <span class={`${pastilla} bg-primary text-ink`} title={t.cuentas.deDeudaNota}>{t.cuentas.deDeuda}</span>}
                    {otra && (
                      <span class={`${pastilla} max-w-full truncate bg-field text-ink-2`} title={m.desde ? t.cuentas.desdeNota : undefined}>
                        {m.desde ? t.cuentas.desdeCuenta(otra.nombre) : t.cuentas.aCuenta(otra.nombre)}
                      </span>
                    )}
                    {detalle.length > 0 && (
                      <button class={`${pastilla} cursor-pointer bg-field text-ink-2 hover:bg-primary hover:text-ink`} aria-expanded={abierto}
                        onClick={() => desplegar(m.propio!)}>
                        {abierto ? '▾' : '▸'} {t.cuentas.verDetalle(detalle.length)}
                      </button>
                    )}
                  </p>
                  <p class="truncate text-xs text-muted">{[fecha(m.fecha), conQuien, t.cuentas.saldoTras(eur(queda)), m.notas].filter(Boolean).join(' · ')}</p>
                </div>
                <span class={`font-semibold whitespace-nowrap tabular-nums ${m.tipo === 'salida' ? '' : 'text-ok'}`}>{m.tipo === 'salida' ? '−' : '+'}{eur(m.importe)}</span>
                {m.deuda ? (
                  <button class={btn('ghost', 'small')} onClick={() => onIrDeuda(m.deuda!.x.lado, m.deuda!.x.id)}>{t.cuentas.verDeuda}</button>
                ) : m.desde ? (
                  <button class={btn('ghost', 'small')} onClick={() => onAbrir(m.desde!.c.id)}>{t.cuentas.verTraspaso}</button>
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
                {abierto && (
                  <div class="mt-1 basis-full rounded-lg bg-field px-3.5 pt-2.5 pb-2">
                    <p class={`${muted} mb-1 text-xs`}>{t.cuentas.detalleNota}</p>
                    <ul>
                      {detalle.map((x, j) => (
                        <li key={j} class="flex items-baseline gap-3 border-t border-line py-1.5 text-[13px] first:border-t-0">
                          <span class="min-w-0 flex-1 truncate">
                            {x.concepto || t.cuentas.tipo[x.tipo]}
                            <span class="text-muted"> · {[fecha(x.fecha), x.notas].filter(Boolean).join(' · ')}</span>
                          </span>
                          <span class="whitespace-nowrap tabular-nums">{x.tipo === 'salida' ? '−' : '+'}{eur(x.importe)}</span>
                        </li>
                      ))}
                    </ul>
                    <button class={`${btn('ghost', 'small')} mt-1.5`} onClick={() => devolverPendientes(m.propio!)}>{t.cuentas.devolverPendientes}</button>
                  </div>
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
          {todas.map(({ c, movs, saldo, pendiente, previsto }) => (
            <button key={c.id} class={tarjeta} onClick={() => onAbrir(c.id)}>
              <span class="truncate font-semibold">{c.nombre}</span>
              {c.notas && <span class="truncate text-xs text-muted">{c.notas}</span>}
              <span class={`mt-1 text-[24px] leading-tight font-bold tracking-[-.02em] tabular-nums ${saldo < 0 ? 'text-danger' : ''}`}>{eur(saldo)}</span>
              <span class="text-xs text-muted">{t.cuentas.movimientos(movs.filter(m => !m.pendiente).length)}</span>
              {movs.some(m => m.pendiente) && (
                <span class="mt-1 text-xs text-ink-2">{t.cuentas.pendienteDe(conSigno(pendiente))} · {t.cuentas.quedara(eur(previsto))}</span>
              )}
            </button>
          ))}
        </div>
      )}
      {modales}
    </section>
  );
}
