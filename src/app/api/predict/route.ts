import { NextResponse } from 'next/server'
import { DRAW_TYPES, Draw, DrawType, daysBetween, generateAllNumbers, generateDraws, loadPublicJson } from '@/lib/quiniela'

function subsetBeforeDate(draws: Draw[], dateISO: string): Draw[] {
  const cutoff = new Date(dateISO)
  return draws.filter((d) => new Date(d.datetime) < cutoff)
}

function filterByType(draws: Draw[], type?: DrawType): Draw[] {
  if (!type) return draws
  return draws.filter((d) => d.type === type)
}

function lastNDays(draws: Draw[], dateISO: string, days: number): Draw[] {
  const end = new Date(dateISO)
  const start = new Date(end)
  start.setDate(end.getDate() - days)
  return draws.filter((d) => {
    const dt = new Date(d.datetime)
    return dt >= start && dt < end
  })
}

function countPositions(draws: Draw[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const n of generateAllNumbers()) m.set(n, 0)
  for (const d of draws) for (const num of d.positions) m.set(num, (m.get(num) || 0) + 1)
  return m
}

function computeLastSeen(draws: Draw[]): Map<string, Date | null> {
  const m = new Map<string, Date | null>()
  for (const n of generateAllNumbers()) m.set(n, null)
  const sorted = [...draws].sort((a, b) => new Date(a.datetime).getTime() - new Date(b.datetime).getTime())
  for (const d of sorted) {
    const dt = new Date(d.datetime)
    for (const num of d.positions) m.set(num, dt)
  }
  return m
}

function computeLastSeenP1(draws: Draw[]): Map<string, Date | null> {
  const m = new Map<string, Date | null>()
  for (const n of generateAllNumbers()) m.set(n, null)
  const sorted = [...draws].sort((a, b) => new Date(a.datetime).getTime() - new Date(b.datetime).getTime())
  for (const d of sorted) {
    const dt = new Date(d.datetime)
    const p1 = d.positions[0]
    if (p1) m.set(p1, dt)
  }
  return m
}

function pickPredictions(drawsBefore: Draw[], dateISO: string): string[] {
  // Algoritmo mejorado v3 (orientado a P1 y por tipo):
  // - Ponderación por posición: peso agresivo a P1, caída rápida a P20
  // - Ponderación temporal: decaimiento exponencial por recencia (tau HOT=21, tau COLD=120)
  // - Calientes: top 3 por score ponderado total
  // - Fríos: bottom 2 por score ponderado priorizando mayor atraso en P1

  const ref = new Date(dateISO)

  // Pesos por posición (P1..P20): enfatiza P1
  const posWeights: number[] = [
    1.0, 0.6, 0.5, 0.4, 0.35,
    0.3, 0.26, 0.23, 0.2, 0.18,
    0.16, 0.14, 0.125, 0.11, 0.095,
    0.085, 0.075, 0.065, 0.06, 0.055,
  ]

  const weightedCounts = (tauDays: number): Map<string, number> => {
    const m = new Map<string, number>()
    for (const n of generateAllNumbers()) m.set(n, 0)
    for (const d of drawsBefore) {
      const dt = new Date(d.datetime)
      const delta = Math.max(0, daysBetween(ref, dt))
      const w = Math.exp(-delta / tauDays)
      for (let i = 0; i < d.positions.length; i++) {
        const num = d.positions[i]
        const pw = posWeights[i] ?? 0.05
        m.set(num, (m.get(num) || 0) + w * pw)
      }
    }
    return m
  }

  const countsHot = weightedCounts(21)
  const countsCold = weightedCounts(120)
  const lastSeenP1 = computeLastSeenP1(drawsBefore)

  const hotTop3 = generateAllNumbers()
    .map((n) => ({ n, c: countsHot.get(n) || 0 }))
    .sort((a, b) => b.c - a.c)
    .slice(0, 3)
    .map((x) => x.n)

  const coldTop2 = generateAllNumbers()
    .map((n) => {
      const ls = lastSeenP1.get(n)
      const atraso = ls ? daysBetween(ref, ls) : 9999
      return { n, c: countsCold.get(n) || 0, atraso }
    })
    .sort((a, b) => {
      if (a.c !== b.c) return a.c - b.c // menor frecuencia ponderada primero
      return b.atraso - a.atraso // mayor atraso primero
    })
    .slice(0, 2)
    .map((x) => x.n)

  const set = new Set<string>()
  for (const n of hotTop3) set.add(n)
  for (const n of coldTop2) set.add(n)
  if (set.size < 5) {
    for (const n of generateAllNumbers()) {
      if (!set.has(n)) {
        set.add(n)
        if (set.size === 5) break
      }
    }
  }
  return Array.from(set).slice(0, 5)
}

function realResultsForDate(draws: Draw[], dateISO: string) {
  const dateOnly = dateISO.slice(0, 10)
  const byType: Record<DrawType, string | null> = {
    Primera: null,
    Matutina: null,
    Vespertina: null,
    Nocturna: null,
  }
  for (const type of DRAW_TYPES) {
    const d = draws.find((dr) => dr.id.startsWith(dateOnly) && dr.type === type)
    byType[type] = d ? d.positions[0] : null
  }
  return byType
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}))
  const date: string | undefined = body?.date // Expected ISO 'YYYY-MM-DD' or full ISO
  const type: DrawType | 'Todos' | undefined = body?.type
  const digits: number | undefined = body?.digits
  const topN: number | undefined = body?.topN
  if (!date) return NextResponse.json({ error: 'Falta parámetro date' }, { status: 400 })

  const loaded = loadPublicJson()
  const draws = loaded?.draws ?? generateDraws(1000)
  const before = subsetBeforeDate(draws, date)
  const beforeType = type && type !== 'Todos' ? filterByType(before, type as DrawType) : before

  // Helper: último sorteo anterior a la fecha por tipo (fallback)
  const latestBeforeByType = (all: Draw[], dateISO: string, t: DrawType) => {
    const cutoff = new Date(dateISO)
    const subset = all.filter((d) => d.type === t && new Date(d.datetime) < cutoff)
    subset.sort((a, b) => new Date(b.datetime).getTime() - new Date(a.datetime).getTime())
    return subset[0] || null
  }

  // Modo 4 dígitos por tipo específico — siempre devolver exactamente 5 predicciones
  if (digits === 4 && type && type !== 'Todos') {
    const ref = new Date(date)
    const posWeights = [
      1.0, 0.6, 0.5, 0.4, 0.35,
      0.3, 0.26, 0.23, 0.2, 0.18,
    ] // peso por P1..P10
    const placeWeights = [0.9, 0.8, 0.7, 0.6] // mil, centena, decena, unidad

    // Conteo por dígito y por lugar con recencia y peso por posición
    const countsByPlace: Array<Map<number, number>> = [new Map(), new Map(), new Map(), new Map()]
    const sorted = [...beforeType].sort((a, b) => new Date(a.datetime).getTime() - new Date(b.datetime).getTime())
    for (const d of sorted) {
      const dt = new Date(d.datetime)
      const delta = Math.max(0, daysBetween(ref, dt))
      const wRecency = Math.exp(-delta / 30) // tau moderado
      const arr = (d.positions4d && d.positions4d.length >= 10)
        ? d.positions4d.slice(0, 10)
        : d.positions.slice(0, 10).map((n) => `00${n}`)
      for (let i = 0; i < arr.length; i++) {
        const num = arr[i].toString().padStart(4, '0')
        const wPos = posWeights[i] ?? 0.1
        for (let p = 0; p < 4; p++) {
          const digit = Number(num[p])
          const wPlace = placeWeights[p] ?? 0.6
          const prev = countsByPlace[p].get(digit) || 0
          countsByPlace[p].set(digit, prev + wRecency * wPos * wPlace)
        }
      }
    }

    // Selección de top dígitos por lugar
    const pickTopDigits = (place: number, k: number): number[] => {
      return Array.from(countsByPlace[place].entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, k)
        .map(([d]) => d)
    }
    const Kmil = 5, Kcent = 5, Kdec = 5, Kunid = 5
    const topMil = pickTopDigits(0, Kmil)
    const topCent = pickTopDigits(1, Kcent)
    const topDec = pickTopDigits(2, Kdec)
    const topUnid = pickTopDigits(3, Kunid)

    // Conteo de pares finales (últimos dos dígitos)
    const last2Counts = new Map<string, number>()
    for (const d of sorted) {
      const dt = new Date(d.datetime)
      const delta = Math.max(0, daysBetween(ref, dt))
      const wRecency = Math.exp(-delta / 30)
      const arr = (d.positions4d && d.positions4d.length >= 10)
        ? d.positions4d.slice(0, 10)
        : d.positions.slice(0, 10).map((n) => `00${n}`)
      for (let i = 0; i < arr.length; i++) {
        const n = arr[i].toString().padStart(4, '0')
        const pair = n.slice(2)
        const wPos = posWeights[i] ?? 0.1
        const wPair = (placeWeights[2] + placeWeights[3]) / 2
        last2Counts.set(pair, (last2Counts.get(pair) || 0) + wRecency * wPos * wPair)
      }
    }
    const topLast2 = Array.from(last2Counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([p]) => p)

    // Conteo de tríos finales (últimos tres dígitos)
    const last3Counts = new Map<string, number>()
    for (const d of sorted) {
      const dt = new Date(d.datetime)
      const delta = Math.max(0, daysBetween(ref, dt))
      const wRecency = Math.exp(-delta / 30)
      const arr = (d.positions4d && d.positions4d.length >= 10)
        ? d.positions4d.slice(0, 10)
        : d.positions.slice(0, 10).map((n) => `00${n}`)
      for (let i = 0; i < arr.length; i++) {
        const n = arr[i].toString().padStart(4, '0')
        const last3 = n.slice(1)
        const wPos = posWeights[i] ?? 0.1
        const wTrip = (placeWeights[1] + placeWeights[2] + placeWeights[3]) / 3
        last3Counts.set(last3, (last3Counts.get(last3) || 0) + wRecency * wPos * wTrip)
      }
    }
    const topLast3 = Array.from(last3Counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([p]) => p)

    // Generar combinaciones por lugar (A) y por colas 3/2 (B) y luego fusionar
    const combos: Array<{ n: string; score: number }> = []
    for (const a of topMil) for (const b of topCent) for (const c of topDec) for (const dgt of topUnid) {
      const n = `${a}${b}${c}${dgt}`
      const score = (countsByPlace[0].get(a) || 0) + (countsByPlace[1].get(b) || 0) + (countsByPlace[2].get(c) || 0) + (countsByPlace[3].get(dgt) || 0)
      combos.push({ n, score })
    }

    const tailCandidates: Array<{ n: string; score: number }> = []
    const bonusTail3 = 0.5
    const bonusTail2 = 0.3
    // Estrategia B1: construir con últimos 3 dígitos preferidos
    for (const last3 of topLast3) {
      const b = Number(last3[0])
      const c = Number(last3[1])
      const dgt = Number(last3[2])
      for (const a of topMil.slice(0, 5)) {
        const n = `${a}${b}${c}${dgt}`
        const score = (countsByPlace[0].get(a) || 0) + (countsByPlace[1].get(b) || 0) + (countsByPlace[2].get(c) || 0) + (countsByPlace[3].get(dgt) || 0) + bonusTail3
        tailCandidates.push({ n, score })
      }
    }
    // Estrategia B2: construir con últimos 2 dígitos preferidos
    for (const last2 of topLast2) {
      const c = Number(last2[0])
      const dgt = Number(last2[1])
      for (const a of topMil.slice(0, 5)) for (const b of topCent.slice(0, 5)) {
        const n = `${a}${b}${c}${dgt}`
        const score = (countsByPlace[0].get(a) || 0) + (countsByPlace[1].get(b) || 0) + (countsByPlace[2].get(c) || 0) + (countsByPlace[3].get(dgt) || 0) + bonusTail2
        tailCandidates.push({ n, score })
      }
    }

    // Fusionar candidatos por mejor puntaje por número
    const merged = new Map<string, number>()
    const accumulate = (arr: Array<{ n: string; score: number }>) => {
      for (const it of arr) {
        const prev = merged.get(it.n) || 0
        if (it.score > prev) merged.set(it.n, it.score)
      }
    }
    accumulate(combos)
    accumulate(tailCandidates)
    const mergedSorted = Array.from(merged.entries()).sort((a, b) => b[1] - a[1])

    // Función para puntuar una combinación específica
    const scoreFor = (a:number,b:number,c:number,dgt:number) => (
      (countsByPlace[0].get(a) || 0) +
      (countsByPlace[1].get(b) || 0) +
      (countsByPlace[2].get(c) || 0) +
      (countsByPlace[3].get(dgt) || 0)
    )

    // Construcción prioritaria por colas 3/2 para cobertura diversa
    const predictedSet = new Set<string>()
    const pushPred = (n:string) => { if (!predictedSet.has(n)) predictedSet.add(n) }

    // 1) Usar top de últimos 3 para 2-3 candidatos
    for (const last3 of topLast3.slice(0, 3)) {
      const b = Number(last3[0])
      const c = Number(last3[1])
      const dgt = Number(last3[2])
      const aChoices = topMil.slice(0, 3)
      let bestN = ''
      let bestS = -1
      for (const a of aChoices) {
        const s = scoreFor(a, b, c, dgt) + 0.6 // bono fuerte por cola 3
        const n = `${a}${b}${c}${dgt}`
        if (s > bestS) { bestS = s; bestN = n }
      }
      if (bestN) pushPred(bestN)
    }

    // 2) Completar con top de últimos 2 para cubrir pares
    for (const last2 of topLast2.slice(0, 4)) {
      const c = Number(last2[0])
      const dgt = Number(last2[1])
      const aChoices = topMil.slice(0, 3)
      const bChoices = topCent.slice(0, 3)
      let bestN = ''
      let bestS = -1
      for (const a of aChoices) for (const b of bChoices) {
        const s = scoreFor(a, b, c, dgt) + 0.4 // bono por cola 2
        const n = `${a}${b}${c}${dgt}`
        if (s > bestS) { bestS = s; bestN = n }
      }
      if (bestN) pushPred(bestN)
      if (predictedSet.size >= 5) break
    }

    // 3) Rellenar con candidatos globales por mejor puntaje
    const target = Math.min(topN ?? 5, 5)
    for (const [n] of mergedSorted) {
      if (predictedSet.size >= target) break
      pushPred(n)
    }
    let predicted4d = Array.from(predictedSet).slice(0, target)
    // Fallback si no hay suficientes combos
    if (predicted4d.length < target) {
      const extras = Array.from({ length: 10000 }, (_, i) => i.toString().padStart(4, '0'))
      for (const e of extras) {
        if (!predicted4d.includes(e)) predicted4d.push(e)
        if (predicted4d.length >= target) break
      }
    }

    // Predicciones de 2/3 cifras ya calculadas (topLast2/topLast3) para referencia

    // Validación: P1..P10 del tipo y fecha
    // Toma el sorteo del día exacto; si no existe, usa el último anterior de ese tipo
    const dateOnly = date.slice(0, 10)
    const exactDraw = draws.find((dr) => dr.id.startsWith(dateOnly) && dr.type === (type as DrawType))
    const realDraw = exactDraw ?? latestBeforeByType(draws, date, type as DrawType)
    const realPositions = realDraw?.positions4d && realDraw.positions4d.length >= 10
      ? realDraw.positions4d.slice(0, 10)
      : realDraw?.positions.slice(0, 10).map((n) => `00${n}`) ?? []
    const hits = predicted4d.filter((n) => realPositions.includes(n))
    const totalHits = hits.length
    // Validación por lugar y por pares
    const unitHits = realPositions.filter((rp) => topUnid.includes(Number(rp[3]))).length
    const decHits = realPositions.filter((rp) => topDec.includes(Number(rp[2]))).length
    const centHits = realPositions.filter((rp) => topCent.includes(Number(rp[1]))).length
    const milHits = realPositions.filter((rp) => topMil.includes(Number(rp[0]))).length
    const last2Hits = realPositions.filter((rp) => topLast2.includes(rp.slice(2))).length
    const last3Hits = realPositions.filter((rp) => topLast3.includes(rp.slice(1))).length

    // Listas de aciertos concretos por dígitos
    const hits4dList = realPositions.filter((rp) => predicted4d.includes(rp))
    const hits3dList = realPositions.filter((rp) => topLast3.includes(rp.slice(1)))
    const hits2dList = realPositions.filter((rp) => topLast2.includes(rp.slice(2)))
    const hits1dList = realPositions.filter((rp) => topUnid.includes(Number(rp[3])))

    // Listas de 5 números por lugar (unidad/decena/centena/mil)
    const take5 = (arr: string[]) => arr.slice(0, 5)
    const unitNumbers = take5(combos.filter((x) => topUnid.includes(Number(x.n[3]))).map((x) => x.n))
    const decNumbers = take5(combos.filter((x) => topDec.includes(Number(x.n[2]))).map((x) => x.n))
    const centNumbers = take5(combos.filter((x) => topCent.includes(Number(x.n[1]))).map((x) => x.n))
    const milNumbers = take5(combos.filter((x) => topMil.includes(Number(x.n[0]))).map((x) => x.n))

    return NextResponse.json({
      date,
      type,
      mode: '4d_top10',
      predicted: predicted4d,
      validation: { summary: [{ type: type as DrawType, real: realPositions.join(','), hit: totalHits > 0 }], totalHits },
      realPositions,
      placePredictions: { mil: topMil, cent: topCent, dec: topDec, unit: topUnid },
    pairPredictions: { last2: topLast2, last3: topLast3 },
      placeValidation: { milHits, centHits, decHits, unitHits, last2Hits, last3Hits },
      byPlaceNumbers: { mil: milNumbers, cent: centNumbers, dec: decNumbers, unit: unitNumbers },
    simulationByDigits: { d1: topUnid, d2: topLast2, d3: topLast3, d4: predicted4d },
      hitsByDigits: { d1: hits1dList, d2: hits2dList, d3: hits3dList, d4: hits4dList },
    })
  }

  // Modo por defecto: 2 dígitos, 5 números (3 calientes + 2 fríos)
  const predicted = pickPredictions(beforeType, date)
  const realP1 = realResultsForDate(draws, date)

  const summary = DRAW_TYPES.map((t) => {
    const real = realP1[t]
    const hit = real ? predicted.includes(real) : false
    return { type: t, real, hit }
  })

  const totalHits = summary.filter((s) => s.hit).length

  return NextResponse.json({ date, predicted, validation: { summary, totalHits } })
}