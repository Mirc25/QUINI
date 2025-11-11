"use client"

import { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'

type DrawType = 'Primera' | 'Matutina' | 'Vespertina' | 'Nocturna'

interface PredictResponse {
  date: string
  predicted: string[]
  validation: {
    summary: { type: DrawType; real: string | null; hit: boolean }[]
    totalHits: number
  }
  mode?: '4d_top10'
  type?: DrawType
  realPositions?: string[]
  placePredictions?: { mil: number[]; cent: number[]; dec: number[]; unit: number[] }
  pairPredictions?: { last2: string[]; last3?: string[] }
  byPlaceNumbers?: { mil: string[]; cent: string[]; dec: string[]; unit: string[] }
  simulationByDigits?: { d1: number[]; d2: string[]; d3: string[]; d4: string[] }
  hitsByDigits?: { d1: string[]; d2: string[]; d3: string[]; d4: string[] }
  placeValidation?: { milHits: number; centHits: number; decHits: number; unitHits: number; last2Hits: number; last3Hits?: number }
}

export default function GeneratorPage() {
  const [date, setDate] = useState('')
  const [type, setType] = useState<DrawType | 'Todos'>('Primera')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<PredictResponse | null>(null)
  const useTop10Four = true

  // Helper: pinta solo las cifras acertadas (al final) en verde
  const renderHighlightedNumber = (num: string, matchedTailDigits: number) => {
    const s = (num ?? '').toString().padStart(4, '0')
    const startGreen = Math.max(0, 4 - Math.max(0, Math.min(4, matchedTailDigits)))
    return (
      <span className="inline-flex">
        {Array.from(s).map((ch, i) => (
          <span key={`d-${i}`} className={i >= startGreen ? 'text-green-400' : 'text-neutral-200'}>{ch}</span>
        ))}
      </span>
    )
  }

  // Helper: lista con separadores y resaltado por tipo de acierto
  const renderHighlightedList = (list: string[] | undefined, matchedTailDigits: number) => {
    const items = Array.isArray(list) ? list : []
    if (items.length === 0) return <span className="text-neutral-500">—</span>
    return (
      <span className="font-mono text-sm">
        {items.map((n, idx) => (
          <span key={`hl-${matchedTailDigits}-${n}-${idx}`} className="inline-flex items-center">
            {renderHighlightedNumber(n, matchedTailDigits)}
            {idx < items.length - 1 && <span className="mx-1 text-neutral-500">-</span>}
          </span>
        ))}
      </span>
    )
  }


  // Calcula aciertos por dígitos basándose en reales y simulaciones/predicciones
  const computeHitsByDigits = (r: PredictResponse | null) => {
    const empty = { d1: [] as string[], d2: [] as string[], d3: [] as string[], d4: [] as string[] }
    if (!r || !Array.isArray(r.realPositions) || r.realPositions.length === 0) return empty
    const reals = r.realPositions.slice(0, 10)
    // Derivar colas (3/2/1 dígitos) desde predicciones Top 5
    const predicted = (r.predicted ?? []).map(String)
    const allFour = new Set<string>([...predicted])
    const tails3 = new Set<string>()
    const tails2 = new Set<string>()
    const tails1 = new Set<string>()
    for (const p of allFour) {
      if (p.length === 4) {
        tails3.add(p.slice(1))
        tails2.add(p.slice(2))
        tails1.add(p.slice(3))
      }
    }
    // No mezclar con simulaciones: sólo derivar colas desde las predicciones de 4 dígitos
    const hits = { ...empty }
    for (const rp of reals) {
      const s = String(rp).padStart(4, '0')
      const last3 = s.slice(1)
      const last2 = s.slice(2)
      const last1 = s.slice(3)
      // Nivel más alto de acierto por sufijo (4 > 3 > 2 > 1)
      let m = 0
      if (allFour.has(s)) m = 4
      else if (tails3.has(last3)) m = 3
      else if (tails2.has(last2)) m = 2
      else if (tails1.has(last1)) m = 1
      // Propagar aciertos hacia niveles inferiores para mantener consistencia
      if (m >= 4 && !hits.d4.includes(s)) hits.d4.push(s)
      if (m >= 3 && !hits.d3.includes(s)) hits.d3.push(s)
      if (m >= 2 && !hits.d2.includes(s)) hits.d2.push(s)
      if (m >= 1 && !hits.d1.includes(s)) hits.d1.push(s)
    }
    return hits
  }

  // Colas derivadas para mostrar en la UI (conjunto único, ordenado)
  const computeDerivedTails = (r: PredictResponse | null) => {
    const none = { t3: [] as string[], t2: [] as string[], t1: [] as string[] }
    if (!r) return none
    const predicted = (r.predicted ?? []).map(String)
    const allFour = new Set<string>([...predicted])
    const t3 = new Set<string>()
    const t2 = new Set<string>()
    const t1 = new Set<string>()
    for (const p of allFour) {
      if (p.length === 4) {
        t3.add(p.slice(1))
        t2.add(p.slice(2))
        t1.add(p.slice(3))
      }
    }
    const sortAsc = (a: string, b: string) => a.localeCompare(b)
    return {
      t3: Array.from(t3).sort(sortAsc),
      t2: Array.from(t2).sort(sortAsc),
      t1: Array.from(t1).sort(sortAsc),
    }
  }


  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError(null)
    setResult(null)
    try {
      const payload: any = { date, type }
      if (type !== 'Todos' && useTop10Four) {
        payload.digits = 4
        payload.topN = 5
      }
      const res = await fetch('/api/predict', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!res.ok) throw new Error('Error al generar predicción')
      const data: PredictResponse = await res.json()
      setResult(data)
    } catch (e: any) {
      setError(e?.message ?? 'Error desconocido')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-neutral-950">
      <div className="mx-auto max-w-5xl px-4 py-8">
        <header className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-neutral-100">Generador y Validador de 5 Números Probables</h1>
            <p className="text-sm text-neutral-400">Basado en 3 Calientes + 2 Fríos anteriores a la fecha</p>
          </div>
          <a href="/" className="text-sm text-fuchsia-400 hover:underline">← Volver al Dashboard</a>
        </header>

        <Card>
          <CardHeader>
            <CardTitle className="accent-2">Parámetros de Predicción</CardTitle>
            <CardDescription>Genera 4 dígitos y 5 números por lugar (mil/centena/decena/unidad)</CardDescription>
            <div className="mt-2 flex justify-end">
              <button
                type="submit"
                form="generatorForm"
                className="w-full sm:w-auto min-w-[220px] rounded-md bg-fuchsia-600 px-5 py-3 text-base font-semibold text-white ring-2 ring-fuchsia-500 shadow-lg shadow-fuchsia-500/30 hover:bg-fuchsia-700 disabled:opacity-50"
                disabled={loading}
              >
                {loading ? 'Generando…' : 'Generar (4 dígitos + 5 por lugar)'}
              </button>
            </div>
          </CardHeader>
          <CardContent>
            <form id="generatorForm" onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-sm font-medium text-neutral-300">Fecha a analizar</label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full rounded-md border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm text-neutral-200 focus:outline-none focus:ring-2 focus:ring-fuchsia-500"
                  required
                />
                <p className="mt-1 text-xs text-neutral-500">Se tomarán sorteos anteriores a esta fecha para calcular la predicción.</p>
              </div>
              <div className="grid grid-cols-2 gap-3 items-end">
                <div>
                  <label className="mb-1 block text-sm font-medium text-neutral-300">Tipo de sorteo</label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as DrawType | 'Todos')}
                    className="w-full rounded-md border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm text-neutral-200 focus:outline-none focus:ring-2 focus:ring-fuchsia-500"
                  >
                    {(['Primera','Matutina','Vespertina','Nocturna'] as const).map((t) => (
                      <option key={t} value={t} className="bg-neutral-900">{t}</option>
                    ))}
                  </select>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="w-full sm:w-auto min-w-[220px] rounded-md bg-fuchsia-600 px-5 py-3 text-base font-semibold text-white ring-2 ring-fuchsia-500 shadow-lg shadow-fuchsia-500/30 hover:bg-fuchsia-700 disabled:opacity-50"
                    disabled={loading}
                  >
                    {loading ? 'Generando…' : 'Generar (4 dígitos + 5 por lugar)'}
                  </button>
                </div>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Botón flotante para asegurar visibilidad en todas las resoluciones */}
        <button
          type="button"
          onClick={() => document.getElementById('generatorForm')?.requestSubmit()}
          className="fixed bottom-6 right-6 z-50 rounded-full bg-fuchsia-600 px-6 py-3 text-base font-semibold text-white ring-2 ring-fuchsia-500 shadow-xl shadow-fuchsia-500/40 hover:bg-fuchsia-700"
        >
          {loading ? 'Generando…' : 'Generar (4 dígitos + 5 por lugar)'}
        </button>

        {error && <div className="mt-4 rounded-md border border-fuchsia-700 bg-neutral-900 p-3 text-sm text-fuchsia-400">{error}</div>}

        {result && (
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="accent">Predicciones</CardTitle>
                <CardDescription>
                  Predicciones para {result.date}: dígitos 1/2/3/4 y Top 5 por lugar
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ul className={result.mode === '4d_top10' ? 'grid grid-cols-5 gap-2 text-sm' : 'grid grid-cols-5 gap-2 text-sm'}>
                  {result.predicted.map((n) => (
                    <li key={n} className="flex items-center justify-center rounded-md bg-neutral-800 px-2 py-2">
                      <span className="font-mono text-fuchsia-400">{n}</span>
                    </li>
                  ))}
                </ul>
                {/* Colas derivadas de Predicciones (3/2/1) y Top 5 de 4 dígitos */}
                {(() => {
                  const tails = computeDerivedTails(result)
                  return (
                    <div className="mt-4 grid sm:grid-cols-2 gap-3">
                      <div className="rounded-md bg-neutral-800 p-3">
                        <div className="mb-2 text-xs text-neutral-400">Un dígito (unidad)</div>
                        <div className="font-mono text-fuchsia-400 text-sm">
                          {tails.t1.length ? tails.t1.join(' - ') : '—'}
                        </div>
                      </div>
                      <div className="rounded-md bg-neutral-800 p-3">
                        <div className="mb-2 text-xs text-neutral-400">Dos dígitos (últimos 2)</div>
                        <div className="font-mono text-fuchsia-400 text-sm">
                          {tails.t2.length ? tails.t2.join(' - ') : '—'}
                        </div>
                      </div>
                      <div className="rounded-md bg-neutral-800 p-3">
                        <div className="mb-2 text-xs text-neutral-400">Tres dígitos (últimos 3)</div>
                        <div className="font-mono text-fuchsia-400 text-sm">
                          {tails.t3.length ? tails.t3.join(' - ') : '—'}
                        </div>
                      </div>
                      <div className="rounded-md bg-neutral-800 p-3">
                        <div className="mb-2 text-xs text-neutral-400">Cuatro dígitos (Top 5 predicciones)</div>
                        <div className="mt-1 flex flex-wrap gap-2">
                          {(result.predicted ?? []).slice(0,5).map((p) => (
                            <span key={`pred4-${p}`} className="px-2 py-1 rounded bg-neutral-900 font-mono text-fuchsia-400 text-sm">{p}</span>
                          ))}
                        </div>
                      </div>
                    </div>
                  )
                })()}

                {/* Bloque eliminado a pedido: simulación por lugar, Top 5 por lugar y pares */}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Validación (solo aciertos)</CardTitle>
                <CardDescription>Aciertos reales contra P1..P10</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-2 text-sm">
                  {/* Colas derivadas usadas para validar (3/2/1) */}
                  {(() => {
                    const tails = computeDerivedTails(result)
                    return (
                      <div className="rounded-md bg-neutral-800 p-3">
                        <div className="mb-2 text-xs text-neutral-400">Colas derivadas usadas (3/2/1)</div>
                        <div className="grid sm:grid-cols-3 gap-2 font-mono text-sm text-fuchsia-400">
                          <div>
                            <span className="text-neutral-300 mr-2">3 dígitos</span>
                            {tails.t3.length ? tails.t3.join(' - ') : '—'}
                          </div>
                          <div>
                            <span className="text-neutral-300 mr-2">2 dígitos</span>
                            {tails.t2.length ? tails.t2.join(' - ') : '—'}
                          </div>
                          <div>
                            <span className="text-neutral-300 mr-2">1 dígito</span>
                            {tails.t1.length ? tails.t1.join(' - ') : '—'}
                          </div>
                        </div>
                      </div>
                    )
                  })()}

                  {/* Solo aciertos por dígitos */}
                  {true && (
                    <div className="grid sm:grid-cols-2 gap-3">
                      {(() => {
                        const computed = computeHitsByDigits(result)
                        const d4 = computed.d4
                        const d3 = computed.d3
                        const d2 = computed.d2
                        const d1 = computed.d1
                        return (
                          <>
                            <div className="rounded-md bg-neutral-800 p-3">
                              <div className="mb-2 text-xs text-neutral-400">Aciertos 4 dígitos</div>
                              <div>
                                {renderHighlightedList(d4, 4)}
                              </div>
                            </div>
                            <div className="rounded-md bg-neutral-800 p-3">
                              <div className="mb-2 text-xs text-neutral-400">Aciertos 3 dígitos (últimos 3)</div>
                              <div>
                                {renderHighlightedList(d3, 3)}
                              </div>
                            </div>
                            <div className="rounded-md bg-neutral-800 p-3">
                              <div className="mb-2 text-xs text-neutral-400">Aciertos 2 dígitos (últimos 2)</div>
                              <div>
                                {renderHighlightedList(d2, 2)}
                              </div>
                            </div>
                            <div className="rounded-md bg-neutral-800 p-3">
                              <div className="mb-2 text-xs text-neutral-400">Aciertos 1 dígito (unidad)</div>
                              <div>
                                {renderHighlightedList(d1, 1)}
                              </div>
                            </div>
                          </>
                        )
                      })()}
                    </div>
                  )}

                  {/* Reales P1..P10 listados siempre, con orden del 1 al 10 */}
                  {Array.isArray(result.realPositions) && result.realPositions.length > 0 && (
                    <div className="mt-3 rounded-md bg-neutral-800 p-3">
                      <div className="mb-2 text-xs text-neutral-400">Reales P1..P10 (el 1 es el primer premio)</div>
                      <ul className="space-y-2">
                        {result.realPositions.slice(0,10).map((rp, i) => {
                          const computed = computeHitsByDigits(result)
                          const hasD4 = computed.d4.includes(rp)
                          const hasD3 = computed.d3.includes(rp)
                          const hasD2 = computed.d2.includes(rp)
                          const hasD1 = computed.d1.includes(rp)
                          const matchedTailDigits = hasD4 ? 4 : hasD3 ? 3 : hasD2 ? 2 : hasD1 ? 1 : 0
                          return (
                            <li key={`rp-row-${rp}-${i}`} className={`flex items-center justify-between rounded-md px-3 py-2 ${i===0 ? 'bg-neutral-900' : 'bg-neutral-800'}`}>
                              <div className="flex items-center gap-3">
                                <span className={`shrink-0 ${i===0 ? 'text-lg font-bold' : 'text-base font-semibold'} text-neutral-300`}>{i+1}.</span>
                                <span className={`font-mono ${i===0 ? 'text-lg' : 'text-base'}`}>
                                  {renderHighlightedNumber(rp, matchedTailDigits)}
                                </span>
                              </div>
                              <div className="flex flex-wrap gap-2">
                                {hasD4 && <span className="px-2 py-0.5 rounded bg-green-900/40 text-green-400 text-xs font-mono">4 dígitos</span>}
                                {hasD3 && <span className="px-2 py-0.5 rounded bg-fuchsia-900/40 text-fuchsia-300 text-xs font-mono">3 dígitos</span>}
                                {hasD2 && <span className="px-2 py-0.5 rounded bg-fuchsia-900/40 text-fuchsia-300 text-xs font-mono">2 dígitos</span>}
                                {hasD1 && <span className="px-2 py-0.5 rounded bg-fuchsia-900/40 text-fuchsia-300 text-xs font-mono">1 dígito</span>}
                              </div>
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  )}

                  {result.placeValidation && (
                    <div className="mt-3 text-xs text-neutral-300">
                      <div>Resumen por cifra: Mil {result.placeValidation.milHits}, Centena {result.placeValidation.centHits}, Decena {result.placeValidation.decHits}, Unidad {result.placeValidation.unitHits}</div>
                      <div>Por pares (últimos 2): {result.placeValidation.last2Hits}</div>
                      {typeof result.placeValidation.last3Hits === 'number' && (
                        <div>Por tríos (últimos 3): {result.placeValidation.last3Hits}</div>
                      )}
                    </div>
                  )}

                  {/* Resumen por tipo (modo clásico) */}
                  {Array.isArray(result.validation?.summary) && result.validation.summary.length > 0 && (
                    <>
                      <ul className="space-y-2 text-sm">
                        {result.validation.summary.map((s) => (
                          <li key={s.type} className="flex items-center justify-between rounded-md bg-neutral-800 px-3 py-2">
                            <span className="font-medium text-neutral-300">{s.type}</span>
                            <div className="flex items-center gap-3">
                              <span className="font-mono text-neutral-100">{s.real ?? '—'}</span>
                              <span className={s.hit ? 'text-green-400' : 'text-neutral-500'}>{s.hit ? 'Acertaste' : 'Sin acierto'}</span>
                            </div>
                          </li>
                        ))}
                      </ul>
                      <div className="mt-3 text-sm">
                        <span className="font-semibold text-neutral-200">Aciertos Totales:</span> {result.validation.totalHits}/{result.mode === '4d_top10' ? 10 : 5}
                      </div>
                    </>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </div>
  )
}