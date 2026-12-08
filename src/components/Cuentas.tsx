// src/components/Cuentas.tsx
// Las cuentas donde está el dinero (Santander, BBVA, la compartida con un amigo…): su saldo y, al abrir una, todo lo
// que ha entrado y salido de ella. Hay dos clases de movimientos: los propios (añadir o quitar dinero sin más), que se
// editan aquí, y los pagos y préstamos de las deudas que dicen pasar por esta cuenta, que se cambian desde su deuda.
// Los propios pueden estar pendientes (lo comprado con la tarjeta de crédito, que se carga a fin de mes): van en su
// sección, no cuentan en el saldo y, cuando llega el cargo, se pasan al saldo con la fecha del cargo.
// Un traspaso es una salida propia que dice a qué otra cuenta va (`MovCuenta.traspaso`): se edita en la de origen y en
// la de destino sale como entrada, con «Ver traspaso». También se puede apuntar o cambiar desde la de destino («Añadir
// dinero» con «Desde la cuenta»): se guarda igual, como salida de la de origen. Puede estar pendiente: entonces llega pendiente a la de destino
// (en su sección, aparte por cuenta) y se pasa al saldo desde la de origen.
// Cada cuenta es una hoja del archivo (ver src/lib/registro.ts).
import { useState } from 'preact/hooks';
import { claveCuenta, clavePersona, conTodas, tipoFicha, hoy, juntar, movimientosCuenta, nuevoId, pendienteCuenta, porFecha, previsto, round2, saldo, type Cuenta, type Datos, type Lado, type MovCuenta, type MovDetalle, type MovEnCuenta, type TipoCuenta, type TipoFicha } from '../lib/registro.ts';
import { eur, fecha, norm, numeroEditable, parseNum } from '../lib/format.ts';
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
  /** abre la página de una persona (su clave, `clavePersona`) */
  onIrPersona(clave: string): void;
}

/** Cuenta nueva o editada: `id` es el de la que se edita (null si es nueva). */
interface EdicionCuenta {
  id: string | null;
  nombre: string;
  notas: string;
  importe: string;
  fecha: string;
}

/**
 * Movimiento abierto en el modal: `i` es su posición en la cuenta, o -1 si es nuevo o es un traspaso que llega de otra
 * cuenta (`origen`: esa cuenta y la posición allí de su salida). `desde` es la cuenta de la que viene una entrada ('' si
 * de ninguna): un traspaso que llega se guarda como salida de esa cuenta.
 */
interface EdicionMov {
  i: number;
  m: MovCuenta;
  importe: string;
  desde: string;
  origen: { c: string; i: number } | null;
  /** en un gasto de otra persona: lo que ya te ha pagado ('' = aún no) */
  cobrado: string;
  /** la etiqueta se escribe a mano (una que aún no está en Etiquetas) en vez de elegirla de la lista */
  personaNueva?: boolean;
  /** de qué tipo es la etiqueta escrita a mano, si aún no tiene ficha */
  tipoNueva?: TipoFicha;
}

// la opción del desplegable de etiquetas que deja escribir otra
const OTRA_PERSONA = '\u0000otra';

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

/**
 * Lo que alguien te paga por un gasto que hiciste por él: el gasto (`i`, su posición en la cuenta abierta, y `j` si
 * está dentro de una suma) y cuánto (puede ser más que el gasto). Se queda en el mismo gasto (`cobrado`), sin apuntar
 * ninguna entrada (lo pidió el usuario).
 */
interface Cobro {
  i: number;
  j: number | null;
  persona: string;
  concepto: string;
  gastado: number;
  importe: string;
  /** la cuenta a la que te entró ('' = ninguna) */
  cuenta: string;
}

const sinTraspaso = ({ traspaso: _, ...m }: MovCuenta): MovCuenta => m;
const sinPersona = ({ persona: _p, cobrado: _c, cobradoEn: _e, ...m }: MovCuenta): MovCuenta => m;

const pastilla ='rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap';
const tarjeta = 'flex cursor-pointer flex-col gap-1 rounded-xl border border-line bg-paper p-4.5 text-left transition hover:border-ink';

export function Cuentas({ datos, onCambiar, abierta, onAbrir, onIrDeuda, onIrPersona }: Props) {
  const [cuenta, setCuenta] = useState<EdicionCuenta | null>(null);
  const [mov, setMov] = useState<EdicionMov | null>(null);
  const [pasar, setPasar] = useState<Pasar | null>(null);
  const [cobro, setCobro] = useState<Cobro | null>(null);
  // los pendientes desmarcados (los objetos de la cuenta: no cambian al reordenar), que no se pasan con su cargo; los
  // demás están marcados
  const [desmarcados, setDesmarcados] = useState<Set<MovCuenta>>(new Set());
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
  // las etiquetas (con ficha o que ya salen en algún movimiento), para proponerlas: primero las personas
  const fichas = conTodas(datos.personas, datos.cuentas);
  const nombresPersonas = [...fichas.filter(f => f.tipo === 'persona'), ...fichas.filter(f => f.tipo !== 'persona')].map(p => p.nombre);
  /** Si la etiqueta de un movimiento es una persona (que te paga cosas) y no una categoría de gastos. */
  const esPersona = (nombre?: string) => !!nombre?.trim() && tipoFicha(fichas, nombre) === 'persona';

  /** Abre «Me lo ha pagado» para un gasto pagado por otra persona (`j`: su posición dentro de la suma `i`). */
  function abrirCobro(i: number, j: number | null = null) {
    if (!actual) return;
    const m: MovDetalle = j === null ? actual.c.movimientos[i] : actual.c.movimientos[i].detalle![j];
    setCobro({ i, j, persona: m.persona!.trim(), concepto: m.concepto, gastado: m.importe, importe: numeroEditable(m.importe), cuenta: cuentaHabitual(m.persona!) });
  }
  /** La cuenta a la que suele entrar lo que paga una persona: la del último gasto suyo que lo dice; si no hay, ninguna. */
  function cuentaHabitual(persona: string): string {
    const k = clavePersona(persona);
    return datos.cuentas.flatMap(c => c.movimientos.flatMap((m): MovDetalle[] => [m, ...(m.detalle ?? [])]))
      .filter(m => m.cobradoEn && m.persona && clavePersona(m.persona) === k && datos.cuentas.some(c => c.id === m.cobradoEn))
      .sort((a, b) => a.fecha.localeCompare(b.fecha)).pop()?.cobradoEn ?? '';
  }
  const importeCobro = cobro ? parseNum(cobro.importe) : null;
  function aceptarCobro() {
    if (!cobro || !actual || !importeCobro) return;
    const { i, j, cuenta } = cobro;
    const pago = { cobrado: Math.abs(importeCobro), ...(cuenta ? { cobradoEn: cuenta } : {}) };
    // (sin la cuenta de antes, si la tenía)
    const con = <T extends MovDetalle>({ cobradoEn: _, ...x }: T) => ({ ...x, ...pago });
    cambiarCuenta(actual.c.id, c => ({
      ...c,
      movimientos: c.movimientos.map((m, k) => (k !== i ? m : j === null ? con(m) : { ...m, detalle: m.detalle!.map((x, l) => (l === j ? con(x) : x)) })),
    }));
    setCobro(null);
  }
  /** La pastilla de quien paga un movimiento: en un gasto, si ya lo ha pagado (y cuánto); en una entrada, de quién es. */
  const pastillaPersona = (m: MovDetalle) => {
    const p = m.persona?.trim();
    if (!p) return null;
    // (lleva a su página, en la pestaña Etiquetas)
    const ir = (color: string, texto: string) => (
      <button class={`${pastilla} max-w-full cursor-pointer truncate hover:underline ${color}`} title={t.cuentas.verPersona} onClick={() => onIrPersona(clavePersona(p))}>{texto}</button>
    );
    if (!esPersona(p)) return ir('bg-field text-ink-2', p);
    if (m.tipo === 'entrada') return ir('bg-field text-ink-2', t.cuentas.deParteDe(p));
    if (m.cobrado === undefined) return ir('bg-field text-ink-2', t.cuentas.loPaga(p));
    const en = m.cobradoEn && datos.cuentas.find(c => c.id === m.cobradoEn);
    return ir('bg-primary text-ink', en ? t.cuentas.pagadoPorEn(p, eur(m.cobrado), en.nombre) : t.cuentas.pagadoPor(p, eur(m.cobrado)));
  };
  /** El botón «Me lo ha pagado», en un gasto de otra persona que aún no ha pagado. */
  const botonCobro = (m: MovDetalle, i: number, j: number | null = null) =>
    m.tipo === 'salida' && esPersona(m.persona) && m.cobrado === undefined
      ? <button class={btn('ghost', 'small')} onClick={() => abrirCobro(i, j)}>{t.cuentas.meLoHaPagado}</button>
      : null;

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
        const llegan = c.movimientos.filter(m => m.traspaso === y.id).map((m): MovCuenta => ({ ...sinTraspaso(m), tipo: 'entrada', grupo: '' }));
        // lo cobrado por sus gastos que entraba en esta otra: se queda aquí como una entrada de esa persona
        const cobros = c.movimientos.flatMap((m): MovDetalle[] => [m, ...(m.detalle ?? [])])
          .filter(m => m.tipo === 'salida' && m.persona && m.cobrado !== undefined && m.cobradoEn === y.id)
          .map((m): MovCuenta => ({ fecha: m.fecha, concepto: m.concepto, tipo: 'entrada', importe: m.cobrado!, notas: '', pendiente: false, persona: m.persona }));
        const sinEsta = <T extends MovDetalle>(m: T): T => (m.cobradoEn === c.id ? (({ cobradoEn: _, ...x }) => x as T)(m) : m);
        const toca = (m: MovCuenta) => m.traspaso === c.id || m.cobradoEn === c.id || m.detalle?.some(x => x.cobradoEn === c.id);
        if (!llegan.length && !cobros.length && !y.movimientos.some(toca)) return y;
        return { ...y, movimientos: porFecha([...y.movimientos.map(m => (toca(m) ? { ...sinEsta(m.traspaso === c.id ? sinTraspaso(m) : m), ...(m.detalle ? { detalle: m.detalle.map(sinEsta) } : {}) } : m)), ...llegan, ...cobros]) };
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
    setMov({ i, m, importe: i < 0 ? '' : numeroEditable(m.importe), desde: '', origen: null, cobrado: i >= 0 && m.cobrado !== undefined ? numeroEditable(m.cobrado) : '' });
  }
  /** Abre un traspaso que llega de otra cuenta (se cambia la salida de esa cuenta). */
  function abrirLlegada(desde: { c: Cuenta; i: number }) {
    const m: MovCuenta = { ...desde.c.movimientos[desde.i], tipo: 'entrada' };
    setMov({ i: -1, m, importe: numeroEditable(m.importe), desde: desde.c.id, origen: { c: desde.c.id, i: desde.i }, cobrado: '' });
  }
  const importeMov = mov ? parseNum(mov.importe) : null;
  // una salida puede ir a otra cuenta, también pendiente (entonces llega pendiente); una suma, no
  const puedeTraspaso = !!mov && mov.m.tipo === 'salida' && !mov.m.detalle?.length;
  // y una entrada puede venir de otra (se guarda allí, como salida hacia esta)
  const puedeDesde = !!mov && mov.m.tipo === 'entrada' && !mov.m.detalle?.length;
  const esTraspaso = !!mov && ((puedeTraspaso && !!mov.m.traspaso) || (puedeDesde && !!mov.desde));
  // la etiqueta escrita a mano que aún no tiene ficha: se le pregunta el tipo y, al aceptar, se le hace la ficha
  const etiquetaNueva = !!mov?.personaNueva && !!mov.m.persona?.trim() && !fichas.some(f => clavePersona(f.nombre) === clavePersona(mov.m.persona!));
  const tipoEtiqueta: TipoFicha = etiquetaNueva ? mov!.tipoNueva ?? 'persona' : tipoFicha(fichas, mov?.m.persona ?? '');
  // lo que ya te ha pagado: solo en un gasto con una persona
  const conCobro = !!mov && !esTraspaso && !mov.m.detalle?.length && mov.m.tipo === 'salida' && !!mov.m.persona?.trim() && tipoEtiqueta === 'persona';
  function aceptarMov() {
    if (!mov || !actual || importeMov === null) return;
    const aqui = actual.c.id;
    const desde = puedeDesde ? mov.desde : '';
    // el cargo solo tiene sentido en lo pendiente (y en las sumas, que lo guardan para devolverlas a pendientes); el de
    // un traspaso que llega es cosa de la cuenta de origen
    const grupo = (mov.m.pendiente && !desde) || mov.m.detalle?.length ? mov.m.grupo?.trim() ?? '' : '';
    const base = sinPersona(puedeTraspaso && mov.m.traspaso ? mov.m : sinTraspaso(mov.m));
    // quien paga: no en un traspaso ni en una suma; lo que ya ha pagado, solo en un gasto
    const persona = esTraspaso || mov.m.detalle?.length ? '' : mov.m.persona?.trim() ?? '';
    const cobrado = persona && conCobro && mov.cobrado.trim() ? parseNum(mov.cobrado) : null;
    const ficha = persona && etiquetaNueva ? { nombre: persona, tipo: tipoEtiqueta, notas: '', contacto: '' } : null;
    const cobradoEn = cobrado !== null && mov.m.cobradoEn ? mov.m.cobradoEn : '';
    const m: MovCuenta = { ...base, concepto: mov.m.concepto.trim(), notas: mov.m.notas.trim(), importe: Math.abs(importeMov), grupo, ...(persona ? { persona } : {}), ...(cobrado !== null ? { cobrado: Math.abs(cobrado) } : {}), ...(cobradoEn ? { cobradoEn } : {}) };
    const { i, origen } = mov;
    onCambiar(d => ({
      ...d,
      ...(ficha ? { personas: [...conTodas(d.personas, d.cuentas), ficha] } : {}),
      cuentas: d.cuentas.map(c => {
        let movs = c.movimientos;
        // en esta cuenta: el movimiento propio (si pasa a venir de otra cuenta, se va de aquí)
        if (c.id === aqui) {
          if (i >= 0) movs = desde ? movs.filter((_, j) => j !== i) : movs.map((y, j) => (j === i ? m : y));
          else if (!desde) movs = [...movs, m];
        }
        // en la de origen: la salida hacia esta (conserva su cargo si sigue en la misma cuenta)
        const salida = (g: string): MovCuenta => ({ ...sinTraspaso(m), tipo: 'salida', traspaso: aqui, grupo: g });
        if (origen && c.id === origen.c) {
          movs = desde === c.id ? movs.map((y, j) => (j === origen.i ? salida(y.grupo ?? '') : y)) : movs.filter((_, j) => j !== origen.i);
        } else if (desde && c.id === desde) {
          movs = [...movs, salida('')];
        }
        return movs === c.movimientos ? c : { ...c, movimientos: porFecha(movs) };
      }),
    }));
    setMov(null);
  }
  const editarMov = (cambio: Partial<MovCuenta>) => mov && setMov({ ...mov, m: { ...mov.m, ...cambio } });

  /**
   * Al pasar un cargo entero, los traspasos van cada uno por su lado (si se juntaran, la otra cuenta dejaría de verlos);
   * el resto se junta si son más de uno.
   */
  const partirPasar = (p: Pasar, movs: MovCuenta[]) => {
    const traspasos = p.junto ? p.indices.filter(i => movs[i].traspaso) : [];
    const resto = p.indices.filter(i => !traspasos.includes(i));
    return resto.length > 1 && p.junto ? { juntos: resto, sueltos: traspasos } : { juntos: [], sueltos: p.indices };
  };
  const partes = pasar && actual ? partirPasar(pasar, actual.c.movimientos) : null;
  /** Lo que suman los pendientes que se van a pasar al saldo (y los que se juntan en uno). */
  const importePasar = pasar && actual ? pendienteCuenta(pasar.indices.map(i => actual.c.movimientos[i])) : 0;
  const importeJuntos = partes && actual ? pendienteCuenta(partes.juntos.map(i => actual.c.movimientos[i])) : 0;
  function aceptarPasar() {
    if (!pasar || !actual || !pasar.fecha) return;
    const { fecha: f, concepto, grupo } = pasar;
    cambiarCuenta(actual.c.id, c => {
      const { juntos, sueltos } = partirPasar(pasar, c.movimientos);
      return {
        ...c,
        movimientos: porFecha([
          ...c.movimientos.flatMap((m, i) => (juntos.includes(i) ? [] : sueltos.includes(i) ? [{ ...m, pendiente: false, fecha: f, grupo: '' }] : [m])),
          ...(juntos.length ? [juntar(juntos.map(i => c.movimientos[i]), f, concepto.trim() || nombreCargo(grupo), grupo)] : []),
        ]),
      };
    });
    setPasar(null);
    setDesplegadas([]);
    setDesmarcados(new Set());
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
        <ModalFormulario titulo={mov.i >= 0 || mov.origen ? t.cuentas.editarMov : mov.m.pendiente ? t.cuentas.apuntarPendiente : esTraspaso ? t.cuentas.traspasar : mov.m.tipo === 'entrada' ? t.cuentas.anadir : t.cuentas.quitar}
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
                placeholder={esTraspaso ? t.cuentas.conceptoTraspaso : mov.m.pendiente ? t.cuentas.conceptoPendiente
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
            {puedeDesde && otras.length > 0 && (
              <label class={`${campo} ${span2}`}>
                <span class={etiqueta}>{t.cuentas.desdeCampo}</span>
                <Selector valor={mov.desde} onChange={v => setMov({ ...mov, desde: v })}
                  opciones={[{ valor: '', texto: t.cuentas.ningunaCuentaEntrada }, ...otras.map(o => ({ valor: o.id, texto: o.nombre }))]} />
                <span class={`${muted} text-xs`}>{t.cuentas.desdeCampoNota}</span>
              </label>
            )}
            <label class={`${campo} ${span2}`}>
              <span class={etiqueta}>{t.deudas.notas}</span>
              <input class={input} value={mov.m.notas} onInput={e => editarMov({ notas: e.currentTarget.value })} />
            </label>
            {/* una suma ya está en el saldo (para volver atrás, «Volver a pendientes») */}
            {!mov.m.detalle?.length && (
              <label class={`${span2} flex cursor-pointer items-start gap-2.5 text-[13.5px]`}>
                <input type="checkbox" class="mt-0.5 size-4 shrink-0 cursor-pointer accent-ink" checked={mov.m.pendiente}
                  onChange={e => editarMov({ pendiente: e.currentTarget.checked })} />
                <span>{t.cuentas.esPendiente}</span>
              </label>
            )}
            {mov.m.pendiente && !(puedeDesde && mov.desde) && (
              <label class={`${campo} ${span2}`}>
                <span class={etiqueta}>{t.cuentas.cargo}</span>
                <input class={input} list="cargos-cuenta" value={mov.m.grupo ?? ''} placeholder={t.cuentas.cargoConcepto}
                  onInput={e => editarMov({ grupo: e.currentTarget.value })} />
                <datalist id="cargos-cuenta">{nombresCargos.map(n => <option key={n} value={n} />)}</datalist>
                <span class={`${muted} text-xs`}>{t.cuentas.cargoNota}</span>
              </label>
            )}
            {/* la etiqueta: otra persona que paga esto (o de parte de quién llega) o una categoría de gastos */}
            {!esTraspaso && !mov.m.detalle?.length && (
              <label class={`${campo} ${conCobro || etiquetaNueva ? '' : span2}`}>
                <span class={etiqueta}>{t.cuentas.personaCampo}</span>
                {mov.personaNueva ? (
                  <span class="flex items-center gap-2">
                    <input class={input} value={mov.m.persona ?? ''} placeholder={t.cuentas.personaEj}
                      onInput={e => editarMov({ persona: e.currentTarget.value })} />
                    <button type="button" class="shrink-0 cursor-pointer text-xs font-semibold text-muted underline hover:text-ink"
                      onClick={() => setMov({ ...mov, personaNueva: false, m: { ...mov.m, persona: '' } })}>{t.cuentas.personaLista}</button>
                  </span>
                ) : (
                  // con la ficha de su nombre (aunque esté escrito con otras mayúsculas), para que salga elegida
                  <Selector valor={nombresPersonas.find(n => clavePersona(n) === clavePersona(mov.m.persona ?? '')) ?? mov.m.persona?.trim() ?? ''}
                    vacio={t.cuentas.personaNadie}
                    opciones={[...nombresPersonas, { valor: OTRA_PERSONA, texto: t.cuentas.personaOtra }]}
                    onChange={v => (v === OTRA_PERSONA ? setMov({ ...mov, personaNueva: true, m: { ...mov.m, persona: '' } }) : editarMov({ persona: v }))} />
                )}
                {!mov.m.persona?.trim() && (
                  <span class={`${muted} text-xs`}>{mov.m.tipo === 'salida' ? t.cuentas.personaGastoNota : t.cuentas.personaEntradaNota}</span>
                )}
              </label>
            )}
            {!esTraspaso && !mov.m.detalle?.length && etiquetaNueva && (
              <label class={campo}>
                <span class={etiqueta}>{t.cuentas.personaTipo}</span>
                <Selector valor={tipoEtiqueta} onChange={v => setMov({ ...mov, tipoNueva: v as TipoFicha })}
                  opciones={(['persona', 'categoria'] as const).map(x => ({ valor: x, texto: t.personas.tipos[x] }))} />
                <span class={`${muted} text-xs`}>{t.personas.tipoNota[tipoEtiqueta]}</span>
              </label>
            )}
            {conCobro && (
              <label class={`${campo} ${etiquetaNueva ? span2 : ''}`}>
                <span class={etiqueta}>{t.cuentas.yaPagado}</span>
                <input class={`${input} text-right tabular-nums`} inputMode="decimal" value={mov.cobrado} placeholder={t.cuentas.yaPagadoEj}
                  onInput={e => {
                    const v = e.currentTarget.value;
                    // al empezar a escribirlo, la cuenta de siempre de esa persona
                    setMov({ ...mov, cobrado: v, m: !mov.cobrado.trim() && !mov.m.cobradoEn ? { ...mov.m, cobradoEn: cuentaHabitual(mov.m.persona!) } : mov.m });
                  }} />
              </label>
            )}
            {conCobro && mov.cobrado.trim() && (
              <label class={`${campo} ${span2}`}>
                <span class={etiqueta}>{t.cuentas.cobroCuenta}</span>
                <Selector valor={mov.m.cobradoEn ?? ''} vacio={t.cuentas.cobroNinguna} onChange={v => editarMov({ cobradoEn: v })}
                  opciones={datos.cuentas.map(o => ({ valor: o.id, texto: o.nombre }))} />
                <span class={`${muted} text-xs`}>{t.cuentas.cobroCuentaNota}</span>
              </label>
            )}
          </div>
        </ModalFormulario>
      )}

      {cobro && (
        <ModalFormulario titulo={t.cuentas.cobroTitulo(cobro.persona)} valido={!!importeCobro} aceptar={t.comun.aceptar}
          onAceptar={aceptarCobro} onCancelar={() => setCobro(null)}>
          <p class={`${muted} mb-3 text-[13px]`}>{t.cuentas.cobroGasto(cobro.concepto || t.cuentas.tipo.salida, eur(cobro.gastado))}</p>
          <label class={campo}>
            <span class={etiqueta}>{t.cuentas.cobroImporte}</span>
            <input class={`${input} text-right tabular-nums`} inputMode="decimal" value={cobro.importe}
              onInput={e => setCobro({ ...cobro, importe: e.currentTarget.value })} />
          </label>
          <label class={`${campo} mt-3.5`}>
            <span class={etiqueta}>{t.cuentas.cobroCuenta}</span>
            <Selector valor={cobro.cuenta} vacio={t.cuentas.cobroNinguna} onChange={v => setCobro({ ...cobro, cuenta: v })}
              opciones={datos.cuentas.map(o => ({ valor: o.id, texto: o.nombre }))} />
          </label>
          {importeCobro !== null && importeCobro !== 0 && (
            <p class={`${muted} mt-2 text-xs`}>{t.cuentas.cobroNota(conSigno(round2(Math.abs(importeCobro) - cobro.gastado)), datos.cuentas.find(o => o.id === cobro.cuenta)?.nombre ?? '')}</p>
          )}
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
            {partes!.juntos.length > 0 && (
              <label class={campo}>
                <span class={etiqueta}>{t.deudas.concepto}</span>
                <input class={input} value={pasar.concepto} onInput={e => setPasar({ ...pasar, concepto: e.currentTarget.value })} />
              </label>
            )}
          </div>
          <p class={`${muted} mt-2 text-xs`}>
            {partes!.juntos.length > 0 ? t.cuentas.pasarNotaJunto(conSigno(importeJuntos), partes!.juntos.length) : t.cuentas.pasarNota(conSigno(importePasar))}
            {partes!.juntos.length > 0 && partes!.sueltos.length > 0 && ` ${t.cuentas.traspasosAparte(partes!.sueltos.length)}`}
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
    // por cargos (una tarjeta, otra…), en el orden en que aparecen; los sin nombre, en «Cargo pendiente»; los traspasos
    // pendientes que llegan de otra cuenta, aparte por cuenta (se pasan al saldo desde ella)
    const cargos: { clave: string; nombre: string; grupo: string; llegan: boolean; movs: typeof pendientes }[] = [];
    for (const m of pendientes) {
      const nombre = m.desde ? t.cuentas.traspasosDe(m.desde.c.nombre) : nombreCargo(m.grupo);
      const clave = m.desde ? `desde:${m.desde.c.id}` : `cargo:${claveCuenta(nombre)}`;
      const g = cargos.find(x => x.clave === clave);
      if (g) g.movs.push(m);
      else cargos.push({ clave, nombre, grupo: m.desde ? '' : m.grupo?.trim() ?? '', llegan: !!m.desde, movs: [m] });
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
            {cargos.map(({ clave, nombre, grupo, llegan, movs: ms }) => {
              // con más de uno, cada pendiente lleva su casilla: se pasa al saldo solo lo marcado (lo que ya se cargó)
              const conCasillas = !llegan && ms.length > 1;
              const marcado = (m: MovEnCuenta) => !desmarcados.has(c.movimientos[m.propio!]);
              const elegidos = ms.filter(marcado);
              const importeElegidos = pendienteCuenta(elegidos);
              const todos = elegidos.length === ms.length;
              const marcar = (lista: MovEnCuenta[], si: boolean) => setDesmarcados(prev => {
                const s = new Set(prev);
                for (const m of lista) s[si ? 'delete' : 'add'](c.movimientos[m.propio!]);
                return s;
              });
              return (
              <div key={clave} class="mt-3">
                <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pb-1.5">
                  <p class="min-w-0 font-semibold"><span class="break-words">{nombre}</span> · <span class="tabular-nums">{conSigno(pendienteCuenta(ms))}</span></p>
                  {llegan ? <span class={`${muted} text-xs`}>{t.cuentas.traspasosDeNota}</span> : <span class="flex flex-wrap gap-2">
                    <button class={btn('ghost', 'small')} onClick={() => abrirMov(-1, 'salida', true, grupo)}>{t.cuentas.apuntarAqui}</button>
                    {conCasillas && (
                      <button class={btn('primary', 'small')} disabled={!elegidos.length}
                        onClick={() => setPasar({ indices: elegidos.map(m => m.propio!), fecha: hoy(), junto: true, concepto: nombre, grupo })}>
                        {todos ? t.cuentas.pasarCargo : t.cuentas.pasarSeleccionados(elegidos.length)}
                      </button>
                    )}
                  </span>}
                </div>
                {conCasillas && (
                  <div class="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-field px-3 py-2 text-[13px]">
                    <span class="min-w-0 flex-1">
                      {t.cuentas.seleccionados(elegidos.length, ms.length)} · <b class="tabular-nums">{conSigno(importeElegidos)}</b>
                      {elegidos.length > 0 && <span class="text-ink-2"> · {t.cuentas.saldoQuedara(eur(round2(actual.saldo + importeElegidos)))}</span>}
                    </span>
                    <button class="cursor-pointer text-xs font-semibold text-muted underline hover:text-ink" onClick={() => marcar(ms, !todos)}>
                      {todos ? t.cuentas.desmarcarTodos : t.cuentas.marcarTodos}
                    </button>
                  </div>
                )}
                <ul>
                  {ms.map(m => {
                    const destino = m.traspaso ? datos.cuentas.find(y => y.id === m.traspaso) : undefined;
                    const titulo = m.concepto || (m.desde || destino ? t.cuentas.traspaso : t.cuentas.tipo[m.tipo]);
                    return (
                      <li key={m.desde ? `t:${m.desde.c.id}:${m.desde.i}` : `p:${m.propio}`} class="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line py-2.5">
                        {conCasillas && (
                          <input type="checkbox" class="size-4 shrink-0 cursor-pointer accent-ink" checked={marcado(m)} aria-label={t.cuentas.seleccionar(m.concepto || t.cuentas.tipo[m.tipo])}
                            onChange={e => marcar([m], e.currentTarget.checked)} />
                        )}
                        {/* con poco ancho, el importe y los botones bajan a otra línea en vez de aplastar el concepto */}
                        <div class="min-w-0 flex-1 basis-40">
                          <p class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                            <span class="max-w-full truncate font-semibold">{titulo}</span>
                            {destino && <span class={`${pastilla} max-w-full truncate bg-field text-ink-2`}>{t.cuentas.aCuenta(destino.nombre)}</span>}
                            {pastillaPersona(m)}
                          </p>
                          <p class="truncate text-xs text-muted">{[fecha(m.fecha), m.notas].filter(Boolean).join(' · ')}</p>
                        </div>
                        <span class="font-semibold whitespace-nowrap tabular-nums">{m.tipo === 'salida' ? '−' : '+'}{eur(m.importe)}</span>
                        {m.desde ? (
                          <span class="ml-auto flex items-center gap-2">
                            <button class={btn('ghost', 'small')} onClick={() => onAbrir(m.desde!.c.id)}>{t.cuentas.verTraspaso}</button>
                            <button class={btn('ghost', 'small')} onClick={() => abrirLlegada(m.desde!)}>{t.comun.editar}</button>
                          </span>
                        ) : <span class="ml-auto flex flex-wrap items-center justify-end gap-2">
                          {botonCobro(m, m.propio!)}
                          <button class={btn(ms.length > 1 ? 'ghost' : 'primary', 'small')}
                            onClick={() => setPasar({ indices: [m.propio!], fecha: hoy(), junto: false, concepto: '', grupo })}>{t.cuentas.pasar}</button>
                          <button class={btn('ghost', 'small')} onClick={() => abrirMov(m.propio!)}>{t.comun.editar}</button>
                          <button class={icon} title={t.comun.eliminar} onClick={() => {
                            if (confirm(t.cuentas.confirmarEliminarMov(titulo, eur(m.importe)))) {
                              cambiarCuenta(c.id, y => ({ ...y, movimientos: y.movimientos.filter((_, j) => j !== m.propio) }));
                            }
                          }}>×</button>
                        </span>}
                      </li>
                    );
                  })}
                </ul>
              </div>
              );
            })}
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
              <li key={m.deuda ? `${m.deuda.x.id}:${m.deuda.i}` : m.desde ? `t:${m.desde.c.id}:${m.desde.i}` : m.cobro ? `c:${m.cobro.c.id}:${m.cobro.i}:${m.cobro.j}` : `p:${m.propio}`} class={`${listaFila} flex-wrap`}>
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
                    {pastillaPersona(m)}
                    {m.cobro && <span class={`${pastilla} max-w-full truncate bg-field text-ink-2`} title={t.cuentas.cobroDeGastoNota}>{t.cuentas.cobroDeGasto(m.cobro.c.nombre)}</span>}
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
                  <>
                    <button class={btn('ghost', 'small')} onClick={() => onAbrir(m.desde!.c.id)}>{t.cuentas.verTraspaso}</button>
                    <button class={btn('ghost', 'small')} onClick={() => abrirLlegada(m.desde!)}>{t.comun.editar}</button>
                  </>
                ) : m.cobro ? (
                  <button class={btn('ghost', 'small')} onClick={() => onAbrir(m.cobro!.c.id)}>{t.cuentas.verGasto}</button>
                ) : (
                  <>
                    {botonCobro(m, m.propio!)}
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
                        <li key={j} class="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line py-1.5 text-[13px] first:border-t-0">
                          <span class="min-w-0 flex-1 basis-40 truncate">
                            {x.concepto || t.cuentas.tipo[x.tipo]}
                            <span class="text-muted"> · {[fecha(x.fecha), x.notas].filter(Boolean).join(' · ')}</span>
                          </span>
                          {pastillaPersona(x)}
                          <span class="whitespace-nowrap tabular-nums">{x.tipo === 'salida' ? '−' : '+'}{eur(x.importe)}</span>
                          {botonCobro(x, m.propio!, j)}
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
