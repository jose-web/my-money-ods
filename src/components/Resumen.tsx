// src/components/Resumen.tsx
// Portada: cuánto debo, cuánto me deben y la diferencia; debajo, cada deuda pendiente de los dos lados y, si hay
// cuentas, lo que tiene cada una.
import { cifras, movimientosCuenta, pendienteCuenta, round2, saldo, type Datos, type Deuda, type Lado } from '../lib/registro.ts';
import { eur, mesAnio } from '../lib/format.ts';
import { estimar } from '../lib/estimacion.ts';
import { hoy } from '../lib/registro.ts';
import { etiqueta, h2, muted, panel } from './ui.ts';
import { t } from '../lib/i18n.ts';

interface Props {
  datos: Datos;
  /** abre una deuda (o la lista de su lado, con null) */
  onIr(lado: Lado, id: string | null): void;
  /** abre una cuenta (o la lista, con null) */
  onIrCuenta(id: string | null): void;
}

const tarjeta = 'flex cursor-pointer flex-col gap-1 rounded-[10px] bg-paper p-5 text-left shadow-[0_1px_0_var(--color-line)] transition hover:shadow-[0_0_0_1.5px_var(--color-ink)] movil:p-4';
const cifra = 'text-[30px] leading-tight font-bold tracking-[-.02em] tabular-nums';

export function Resumen({ datos, onIr, onIrCuenta }: Props) {
  // las pendientes de cada lado, con lo que queda
  type ConPendiente = Deuda & { pendiente: number };
  const pendientes = (lado: Lado): ConPendiente[] =>
    datos.deudas.filter(d => d.lado === lado).map(d => ({ ...d, pendiente: cifras(d).pendiente })).filter(d => d.pendiente !== 0);
  const debo = pendientes('debo');
  const meDeben = pendientes('meDeben');
  const total = (ds: ConPendiente[]) => round2(ds.reduce((s, d) => s + d.pendiente, 0));
  const tDebo = total(debo);
  const tMeDeben = total(meDeben);
  const neto = round2(tMeDeben - tDebo);
  const cuentas = datos.cuentas.map(c => {
    const movs = movimientosCuenta(c, datos.deudas, datos.cuentas);
    return { c, saldo: saldo(movs), pendiente: pendienteCuenta(movs) };
  });
  const tCuentas = round2(cuentas.reduce((s, x) => s + x.saldo, 0));

  const columna = (lado: Lado, ds: ConPendiente[], total: number) => {
    const max = Math.max(...ds.map(d => d.pendiente), 1);
    return (
      <section class={panel}>
        <div class="mb-4 flex items-baseline justify-between gap-3">
          <h2 class={h2}>{t.deudas[lado].titulo}</h2>
          <button class="cursor-pointer text-[13px] font-semibold text-muted hover:text-ink" onClick={() => onIr(lado, null)}>{t.resumen.verTodas}</button>
        </div>
        {ds.length ? (
          <ul class="flex flex-col gap-1">
            {[...ds].sort((a, b) => b.pendiente - a.pendiente).map(d => (
              <li key={d.id}>
                <button class="grid w-full cursor-pointer grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 rounded-lg px-2 py-2 text-left text-[13px] hover:bg-field"
                  onClick={() => onIr(lado, d.id)}>
                  <span class="min-w-0 truncate"><b>{d.quien || t.deudas.sinNombre}</b>{d.motivo && <span class="text-muted"> · {d.motivo}</span>}</span>
                  <span class="text-right font-semibold tabular-nums">{eur(d.pendiente)}</span>
                  <span class="col-span-2 h-2 rounded-full bg-field">
                    <span class={`block h-2 rounded-full ${lado === 'debo' ? 'bg-danger/60' : 'bg-ok/60'}`} style={{ width: `${Math.max(0, d.pendiente / max) * 100}%` }} />
                  </span>
                  {(() => {
                    const e = estimar(d, hoy());
                    return e.tipo === 'estimada' && e.meses < 1200 && <span class="col-span-2 text-[11.5px] text-muted">{t.estimacion.corta(mesAnio(e.mes))}</span>;
                  })()}
                </button>
              </li>
            ))}
          </ul>
        ) : <p class={muted}>{lado === 'debo' ? t.resumen.noDebes : t.resumen.nadieTeDebe}</p>}
        {ds.length > 1 && <p class={`${muted} mt-3 px-2 text-right text-xs`}>{t.resumen.total(eur(total))}</p>}
      </section>
    );
  };

  return (
    <div class="flex flex-col gap-5">
      <div class="grid grid-cols-3 gap-4 tablet:grid-cols-1 movil:gap-3">
        <button class={tarjeta} onClick={() => onIr('debo', null)}>
          <span class={etiqueta}>{t.resumen.debo}</span>
          <span class={`${cifra} ${tDebo > 0 ? 'text-danger' : ''}`}>{eur(tDebo)}</span>
          <span class={`${muted} text-xs`}>{t.resumen.deudasPendientes(debo.length)}</span>
        </button>
        <button class={tarjeta} onClick={() => onIr('meDeben', null)}>
          <span class={etiqueta}>{t.resumen.meDeben}</span>
          <span class={`${cifra} ${tMeDeben > 0 ? 'text-ok' : ''}`}>{eur(tMeDeben)}</span>
          <span class={`${muted} text-xs`}>{t.resumen.prestamosPendientes(meDeben.length)}</span>
        </button>
        <div class="flex flex-col gap-1 rounded-[10px] bg-paper p-5 shadow-[0_1px_0_var(--color-line)] movil:p-4">
          <span class={etiqueta}>{t.resumen.balance}</span>
          <span class={`${cifra} ${neto < 0 ? 'text-danger' : neto > 0 ? 'text-ok' : ''}`}>{neto > 0 ? '+' : ''}{eur(neto)}</span>
          <span class={`${muted} text-xs`}>{t.resumen.balanceNota}</span>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-5 tablet:grid-cols-1">
        {columna('debo', debo, tDebo)}
        {columna('meDeben', meDeben, tMeDeben)}
      </div>

      {cuentas.length > 0 && (
        <section class={panel}>
          <div class="mb-4 flex items-baseline justify-between gap-3">
            <h2 class={h2}>{t.resumen.cuentas}</h2>
            <button class="cursor-pointer text-[13px] font-semibold text-muted hover:text-ink" onClick={() => onIrCuenta(null)}>{t.resumen.verCuentas}</button>
          </div>
          <ul class="grid grid-cols-3 gap-x-5 gap-y-1 tablet:grid-cols-2 movil:grid-cols-1">
            {cuentas.map(({ c, saldo, pendiente }) => (
              <li key={c.id}>
                <button class="grid w-full cursor-pointer grid-cols-[1fr_auto] items-baseline gap-x-3 rounded-lg px-2 py-2 text-left text-[13px] hover:bg-field" onClick={() => onIrCuenta(c.id)}>
                  <span class="min-w-0 truncate"><b>{c.nombre}</b>{c.notas && <span class="text-muted"> · {c.notas}</span>}</span>
                  <span class={`font-semibold whitespace-nowrap tabular-nums ${saldo < 0 ? 'text-danger' : ''}`}>{eur(saldo)}</span>
                  {pendiente !== 0 && (
                    <span class="col-span-2 text-right text-[11.5px] text-muted tabular-nums">
                      {t.cuentas.pendienteDe(`${pendiente > 0 ? '+' : '−'}${eur(Math.abs(pendiente))}`)}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          {cuentas.length > 1 && <p class={`${muted} mt-3 px-2 text-right text-xs`}>{t.resumen.total(eur(tCuentas))}</p>}
        </section>
      )}
    </div>
  );
}
