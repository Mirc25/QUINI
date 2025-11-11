import { NextResponse } from 'next/server'
import { generateDraws, loadPublicJson } from '@/lib/quiniela'

// Leer siempre desde el archivo para evitar datos obsoletos en dev
export async function GET() {
  const loaded = loadPublicJson()
  const draws = loaded?.draws ?? generateDraws(1000)
  return NextResponse.json({ draws })
}