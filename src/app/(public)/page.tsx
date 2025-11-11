"use client"

import { useEffect, useMemo, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableCaption, TableHead, TableHeader, TableRow } from "@/components/ui/table"

type DrawType = "Primera" | "Matutina" | "Vespertina" | "Nocturna"

interface Draw {
  id: string
  type: DrawType
  datetime: string // ISO
  positions: string[] // 20 numbers '00'..'99'
}

interface ApiResponse {
  draws: Draw[]
}

const TYPE_OPTIONS: (DrawType | "Todos")[] = [
  "Todos",
  "Primera",
  "Matutina",
  "Vespertina",
  "Nocturna",
]

function toDate(value?: string): Date | null {
  if (!value) return null
  const d = new Date(value)
  return isNaN(d.getTime()) ? null : d
}

function daysBetween(a: Date, b: Date): number {
  const msPerDay = 1000 * 60 * 60 * 24
  return Math.floor((a.getTime() - b.getTime()) / msPerDay)
}

function generateAllNumbers(): string[] {
  return Array.from({ length: 100 }, (_, i) => i.toString().padStart(2, "0"))
}

export default function DashboardPage() {
  const [draws, setDraws] = useState<Draw[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [typeFilter, setTypeFilter] = useState<(DrawType | "Todos")>("Todos")
  const [inputDateFrom, setInputDateFrom] = useState<string>("")
  const [inputDateTo, setInputDateTo] = useState<string>("")
  const [appliedDateFrom, setAppliedDateFrom] = useState<string>("")
  const [appliedDateTo, setAppliedDateTo] = useState<string>("")

  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true)
        const res = await fetch("/api/quiniela-data")
        if (!res.ok) throw new Error("Error al cargar datos")
        const data: ApiResponse = await res.json()
        setDraws(data.draws)
      } catch (e: any) {
        setError(e?.message ?? "Error desconocido")
      } finally {
        setLoading(false)
      }
    }
    fetchData()
  }, [])

  const filteredDraws = useMemo(() => {
    const from = toDate(appliedDateFrom)
    const to = toDate(appliedDateTo)
    return draws.filter((d) => {
      if (typeFilter !== "Todos" && d.type !== typeFilter) return false
      const dt = new Date(d.datetime)
      if (from && dt < from) return false
      if (to && dt > new Date(to.getTime() + 1000 * 60 * 60 * 24 - 1)) return false // inclusive
      return true
    })
  }, [draws, typeFilter, appliedDateFrom, appliedDateTo])

  const frequency = useMemo(() => {
    const counts = new Map<string, number>()
    const lastSeen = new Map<string, Date | null>()
    const numbers = generateAllNumbers()
    numbers.forEach((n) => {
      counts.set(n, 0)
      lastSeen.set(n, null)
    })
    // Sort draws by datetime ascending for last-seen calc
    const sorted = [...filteredDraws].sort(
      (a, b) => new Date(a.datetime).getTime() - new Date(b.datetime).getTime()
    )
    for (const draw of sorted) {
      const dt = new Date(draw.datetime)
      for (const num of draw.positions) {
        counts.set(num, (counts.get(num) || 0) + 1)
        lastSeen.set(num, dt)
      }
    }
    const today = new Date()
    const rows = generateAllNumbers().map((n) => {
      const ls = lastSeen.get(n) || null
      const atraso = ls ? daysBetween(today, ls) : null
      return { number: n, count: counts.get(n) || 0, lastSeen: ls, atraso }
    })
    // Sort by count desc, then by lower atraso
    rows.sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count
      const aA = a.atraso ?? Infinity
      const bA = b.atraso ?? Infinity
      return aA - bA
    })
    return rows
  }, [filteredDraws])

  const hotCold = useMemo(() => {
    const today = new Date()
    const inLastDays = (d: Draw, days: number) => {
      const dt = new Date(d.datetime)
      return daysBetween(today, dt) <= days
    }
    const typeMatch = (d: Draw) => typeFilter === "Todos" || d.type === typeFilter

    const last30 = draws.filter((d) => typeMatch(d) && inLastDays(d, 30))
    const last90 = draws.filter((d) => typeMatch(d) && inLastDays(d, 90))

    const countFor = (subset: Draw[]) => {
      const m = new Map<string, number>()
      generateAllNumbers().forEach((n) => m.set(n, 0))
      for (const draw of subset) {
        for (const num of draw.positions) m.set(num, (m.get(num) || 0) + 1)
      }
      return m
    }

    const lastSeenAll = (() => {
      const m = new Map<string, Date | null>()
      generateAllNumbers().forEach((n) => m.set(n, null))
      const sorted = [...draws]
        .filter(typeMatch)
        .sort((a, b) => new Date(a.datetime).getTime() - new Date(b.datetime).getTime())
      for (const draw of sorted) {
        const dt = new Date(draw.datetime)
        for (const num of draw.positions) m.set(num, dt)
      }
      return m
    })()

    const counts30 = countFor(last30)
    const counts90 = countFor(last90)
    const todayD = new Date()

    const hot = generateAllNumbers()
      .map((n) => ({ number: n, count: counts30.get(n) || 0 }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10)

    const cold = generateAllNumbers()
      .map((n) => {
        const ls = lastSeenAll.get(n)
        return {
          number: n,
          count: counts90.get(n) || 0,
          atraso: ls ? daysBetween(todayD, ls) : null,
        }
      })
      .sort((a, b) => {
        if (a.count !== b.count) return a.count - b.count
        const aA = a.atraso ?? -1
        const bA = b.atraso ?? -1
        return bA - aA
      })
      .slice(0, 10)

    return { hot, cold }
  }, [draws, typeFilter])

  return (
    <div className="min-h-screen bg-neutral-950">
      <div className="mx-auto max-w-7xl px-4 py-8">
        <header className="mb-6">
          <h1 className="text-2xl font-bold tracking-tight text-neutral-100">Análisis Estadístico de la Quiniela</h1>
          <p className="text-sm text-neutral-400">Frecuencias de los sorteos cargados desde el sistema</p>
          <p className="text-xs text-neutral-500">Fuente de datos: San Juan</p>
          <p className="text-xs text-neutral-500">Sorteos cargados: {draws.length}</p>
        </header>

        {/* Filtros */}
        <Card className="mb-6">
          <CardHeader>
            <CardTitle className="accent-2">Filtros</CardTitle>
            <CardDescription>Filtra por tipo de sorteo y rango de fechas</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-sm font-medium text-neutral-300">Tipo de Sorteo</label>
                <select
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value as DrawType | "Todos")}
                  className="w-full rounded-md border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm text-neutral-200 focus:outline-none focus:ring-2 focus:ring-fuchsia-500"
                >
                  {TYPE_OPTIONS.map((opt) => (
                    <option key={opt} value={opt} className="bg-neutral-900">
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-neutral-300">Desde</label>
                <input
                  type="date"
                  value={inputDateFrom}
                  onChange={(e) => setInputDateFrom(e.target.value)}
                  className="w-full rounded-md border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm text-neutral-200 focus:outline-none focus:ring-2 focus:ring-fuchsia-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-neutral-300">Hasta</label>
                <input
                  type="date"
                  value={inputDateTo}
                  onChange={(e) => setInputDateTo(e.target.value)}
                  className="w-full rounded-md border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm text-neutral-200 focus:outline-none focus:ring-2 focus:ring-fuchsia-500"
                />
              </div>
            </div>
            <div className="mt-4 flex gap-3">
              <button
                type="button"
                onClick={() => {
                  setAppliedDateFrom(inputDateFrom)
                  setAppliedDateTo(inputDateTo)
                }}
                className="rounded-md bg-fuchsia-600 px-4 py-2 text-sm font-medium text-white hover:bg-fuchsia-700"
              >
                Buscar
              </button>
              <button
                type="button"
                onClick={() => {
                  setInputDateFrom("")
                  setInputDateTo("")
                  setAppliedDateFrom("")
                  setAppliedDateTo("")
                }}
                className="rounded-md border border-neutral-700 bg-neutral-900 px-4 py-2 text-sm font-medium text-neutral-200 hover:bg-neutral-800"
              >
                Limpiar
              </button>
            </div>
          </CardContent>
        </Card>

        {/* Calientes y Fríos */}
        <div className="mb-6 grid gap-4 sm:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="accent">Números Calientes (últimos 30 días)</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="grid grid-cols-5 gap-2 text-sm">
                {hotCold.hot.map((h) => (
                  <li
                    key={h.number}
                    className="flex items-center justify-between rounded-md bg-neutral-800 px-2 py-1"
                  >
                    <span className="font-mono font-bold text-fuchsia-400">{h.number}</span>
                    <span className="text-fuchsia-400">{h.count}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="accent-2">Números Fríos (últimos 90 días)</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="grid grid-cols-5 gap-2 text-sm">
                {hotCold.cold.map((c) => (
                  <li
                    key={c.number}
                    className="flex items-center justify-between rounded-md bg-neutral-800 px-2 py-1"
                  >
                    <span className="font-mono font-bold text-purple-400">{c.number}</span>
                    <span className="text-purple-400">{c.count}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>

        {/* Tabla de Frecuencia General */}
        <Card>
          <CardHeader>
            <CardTitle>Tabla de Frecuencia General (00-99)</CardTitle>
            <CardDescription>Ordenado por cantidad de apariciones en las 20 posiciones</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              {loading ? (
                <div className="p-6 text-sm text-neutral-400">Cargando…</div>
              ) : error ? (
                <div className="p-6 text-sm text-fuchsia-400">{error}</div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Número</TableHead>
                      <TableHead>Frecuencia</TableHead>
                      <TableHead>Atraso (días)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {frequency.map((row) => (
                      <TableRow key={row.number}>
                        <TableCell className="font-mono text-neutral-100">{row.number}</TableCell>
                        <TableCell>{row.count}</TableCell>
                        <TableCell>{row.atraso ?? "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableCaption>Fuente: San Juan · JSON en `public/quiniela-data.json` (o datos de ejemplo si falta)</TableCaption>
                </Table>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}