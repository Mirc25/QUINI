export type DrawType = 'Primera' | 'Matutina' | 'Vespertina' | 'Nocturna'

export interface Draw {
  id: string
  type: DrawType
  datetime: string
  positions: string[]
  positions4d?: string[]
}

export const DRAW_TYPES: DrawType[] = ['Primera', 'Matutina', 'Vespertina', 'Nocturna']

export function pad2(n: number): string {
  return n.toString().padStart(2, '0')
}

export function randomIntInclusive(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min
}

export function generateUniquePositions(): string[] {
  const set = new Set<number>()
  while (set.size < 20) set.add(randomIntInclusive(0, 99))
  return Array.from(set).map(pad2)
}

export function withTypeTime(date: Date, type: DrawType): Date {
  const d = new Date(date)
  switch (type) {
    case 'Primera':
      d.setHours(9, 0, 0, 0)
      break
    case 'Matutina':
      d.setHours(12, 0, 0, 0)
      break
    case 'Vespertina':
      d.setHours(18, 0, 0, 0)
      break
    case 'Nocturna':
      d.setHours(21, 0, 0, 0)
      break
  }
  return d
}

export function generateDraws(count: number): Draw[] {
  const draws: Draw[] = []
  const today = new Date()
  for (let i = 0; i < count; i++) {
    const type = DRAW_TYPES[i % DRAW_TYPES.length]
    const dayOffset = Math.floor(i / DRAW_TYPES.length)
    const baseDate = new Date(today)
    baseDate.setDate(today.getDate() - dayOffset)
    const drawDate = withTypeTime(baseDate, type)
    const positions = generateUniquePositions()
    const id = `${drawDate.toISOString().slice(0, 10)}-${type}`
    draws.push({ id, type, datetime: drawDate.toISOString(), positions })
  }
  return draws
}

export function generateAllNumbers(): string[] {
  return Array.from({ length: 100 }, (_, i) => i.toString().padStart(2, '0'))
}

export function daysBetween(a: Date, b: Date): number {
  const msPerDay = 1000 * 60 * 60 * 24
  return Math.floor((a.getTime() - b.getTime()) / msPerDay)
}

export function loadPublicJson(): { draws: Draw[] } | null {
  try {
    // dynamic import of JSON is not allowed; read via fs
    const fs = require('fs') as typeof import('fs')
    const path = require('path') as typeof import('path')
    const filePath = path.join(process.cwd(), 'public', 'quiniela-data.json')
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf-8')
      const parsed = JSON.parse(raw)
      if (parsed?.draws) return { draws: parsed.draws as Draw[] }
    }
    return null
  } catch {
    return null
  }
}