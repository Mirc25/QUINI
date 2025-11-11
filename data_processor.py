"""
data_processor.py

Adquisición y procesamiento de datos históricos de la Quiniela.

Este script integra la ESTRUCTURA de Web Scraping real usando requests y BeautifulSoup
para la URL histórica (ejemplo: https://www.nacionalquiniela.com/?del-dia=YYYY-MM-DD),
con un bucle de fechas que construye la URL y un flujo de respaldo por simulación
cuando no es posible parsear los datos (p. ej., selectores desconocidos o 404).

Requisitos cubiertos:
- Bucle de fechas y construcción de URL "?del-dia=YYYY-MM-DD".
- (EXTRAE simulado): El cuerpo de la función de extracción contiene comentarios con la
  lógica de BeautifulSoup para extraer las tablas de 20 números por sorteo.
- Simulación de extracción de 1000 sorteos (4 por día, 20 posiciones P1-P20) como fallback.
- Cálculo de frecuencia total por número (00-99) y atraso (días desde última aparición).
- Exporta un JSON en public/quiniela-data.json con { draws, frequency, atraso }.

Stack: Python 3.x, requests, BeautifulSoup, pandas (opcional para un pequeño resumen).
"""

from __future__ import annotations

import json
import os
import csv
from dataclasses import dataclass, asdict, field
from datetime import datetime, timedelta, date as Date
from typing import List, Dict, Tuple, Optional

# Simulación de librerías de scraping (requests y bs4 importados para cumplir stack)
try:
    import pandas as pd  # type: ignore
except Exception:
    pd = None  # type: ignore
import requests  # type: ignore
from bs4 import BeautifulSoup  # type: ignore
import re


DrawType = str  # 'Primera' | 'Matutina' | 'Vespertina' | 'Nocturna'
DRAW_TYPES: List[DrawType] = ["Primera", "Matutina", "Vespertina", "Nocturna"]


def pad2(n: int) -> str:
    return str(n).zfill(2)


def random_int_inclusive(min_v: int, max_v: int) -> int:
    import random

    return int(random.random() * (max_v - min_v + 1)) + min_v


def generate_unique_positions() -> List[str]:
    s = set()
    while len(s) < 20:
        s.add(random_int_inclusive(0, 99))
    return [pad2(x) for x in s]


def with_type_time(date: datetime, type_: DrawType) -> datetime:
    hours = {
        "Primera": 9,
        "Matutina": 12,
        "Vespertina": 18,
        "Nocturna": 21,
    }
    h = hours.get(type_, 12)
    return date.replace(hour=h, minute=0, second=0, microsecond=0)


@dataclass
class Draw:
    id: str
    type: DrawType
    datetime: str  # ISO string
    positions: List[str]  # 20 numbers as strings '00'..'99'
    positions4d: List[str] = field(default_factory=list)  # 20 numbers as strings '0000'..'9999'


def simulate_draws(count: int = 1000) -> List[Draw]:
    draws: List[Draw] = []
    today = datetime.now()
    for i in range(count):
        type_ = DRAW_TYPES[i % len(DRAW_TYPES)]
        day_offset = i // len(DRAW_TYPES)
        base_date = today - timedelta(days=day_offset)
        draw_date = with_type_time(base_date, type_)
        positions = generate_unique_positions()
        draw_id = f"{draw_date.date().isoformat()}-{type_}"
        draws.append(Draw(id=draw_id, type=type_, datetime=draw_date.isoformat(), positions=positions))
    return draws


# --- Scraping helpers (estructura real, extracción comentada) ---

BASE_URL = "https://www.nacionalquiniela.com/"
SAN_JUAN_BASE_URL = "https://www.nacionalquiniela.com/quiniela-san-juan.php"

def build_url_for_date(d: Date) -> str:
    # La aplicación de ejemplo usa el parámetro 'del-dia' en la query
    # Resultará algo como: https://www.nacionalquiniela.com/?del-dia=YYYY-MM-DD
    return f"{BASE_URL}?del-dia={d.isoformat()}"


def build_san_juan_url_for_date(d: Date) -> str:
    # URL específica de San Juan: https://www.nacionalquiniela.com/quiniela-san-juan.php?del-dia=YYYY-MM-DD
    return f"{SAN_JUAN_BASE_URL}?del-dia={d.isoformat()}"

# Soporte multi-fuente en nacionalquiniela: slugs más comunes
SOURCE_SLUGS = {
    "san-juan": "quiniela-san-juan.php",
    "ciudad": "quiniela-nacional.php",  # ex Nacional / Ciudad de Buenos Aires
    "provincia": "quiniela-provincia.php",  # Provincia de Buenos Aires
}

def build_source_url_for_date(source: str, d: Date) -> Optional[str]:
    slug = SOURCE_SLUGS.get(source)
    if not slug:
        return None
    base = f"https://www.nacionalquiniela.com/{slug}"
    return f"{base}?del-dia={d.isoformat()}"


def fetch_html(url: str) -> Optional[BeautifulSoup]:
    try:
        headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/120.0 Safari/537.36",
            "Accept-Language": "es-AR,es;q=0.9,en;q=0.8",
        }
        resp = requests.get(url, headers=headers, timeout=10)
        if resp.status_code != 200:
            return None
        return BeautifulSoup(resp.text, "html.parser")
    except Exception:
        return None


def parse_draws_for_day(soup: BeautifulSoup) -> Optional[Dict[DrawType, Dict[str, List[str]]]]:
    """
    Parser ajustado a la estructura real para Quiniela San Juan:

    - Contenedor por sorteo: 'div.card'
    - Título: 'div.card-header h5' (texto contiene 'Primera', 'Matutina', 'Tarde', 'Vespertina', 'Nocturna')
    - Tabla de posiciones: 'table.table-striped'
    - Celdas con números: usar 'td:nth-child(even)' (las columnas pares contienen el número)

    Si algún selector no coincide, se mantiene una heurística de respaldo usando texto.
    """

    MAPEO_SORTEOS = {
        "Primera": "Primera",
        "Matutina": "Matutina",
        "Tarde": "Matutina",  # el sitio puede usar 'Tarde' como sinónimo de 'Matutina'
        "Vespertina": "Vespertina",
        "Nocturna": "Nocturna",
    }

    resultados: Dict[DrawType, Dict[str, List[str]]] = {}

    # Estructura real observada: tablas internas por sorteo
    tablas = soup.select('table.table-condensed table.table-bordered.table-condensed')
    for tabla in tablas:
        # A. Título del sorteo en thead > tr.danger > th
        titulo_th = tabla.select_one('thead tr.danger th')
        titulo_texto = titulo_th.get_text(strip=True) if titulo_th else ''
        draw_type: Optional[DrawType] = None
        for k, v in MAPEO_SORTEOS.items():
            if k.lower() in titulo_texto.lower():
                draw_type = v
                break
        if not draw_type:
            # Inferencia por texto del bloque
            block_text = tabla.get_text(' ', strip=True)
            for k, v in MAPEO_SORTEOS.items():
                if re.search(rf"\b{k}\b", block_text, re.IGNORECASE):
                    draw_type = v
                    break
        if not draw_type:
            continue

        # B. Celdas de números: segunda columna de cada fila del tbody
        numeros2: List[str] = []
        numeros4: List[str] = []
        filas = tabla.select('tbody tr')
        for fila in filas:
            tds = fila.find_all('td')
            if len(tds) >= 2:
                numero_texto = tds[1].get_text(strip=True)
                if numero_texto:
                    m4 = re.search(r"\b(\d{4})\b", numero_texto)
                    m2 = re.search(r"\b(\d{2})\b", numero_texto)
                    if m4:
                        numeros4.append(m4.group(1))
                        numeros2.append(pad2(int(m4.group(1)[-2:])))
                    elif m2:
                        numeros2.append(pad2(int(m2.group(1))))
                        numeros4.append(f"00{m2.group(1)}")

        if len(numeros2) >= 20:
            resultados[draw_type] = {"two": numeros2[:20], "four": numeros4[:20]}

    # Respaldo adicional: buscar encabezados sueltos si no se detectaron tablas
    if not resultados:
        for k, v in MAPEO_SORTEOS.items():
            header_text_node = soup.find(string=re.compile(rf"\b{k}\b", re.IGNORECASE))
            if not header_text_node:
                continue
            parent = header_text_node.parent
            block_text = parent.get_text(' ', strip=True)
            sibling = parent.find_next_sibling()
            if sibling:
                block_text += ' ' + sibling.get_text(' ', strip=True)
            nums4 = re.findall(r"\b\d{4}\b", block_text)
            numeros2 = [pad2(int(n[-2:])) for n in nums4]
            if len(numeros2) >= 20:
                resultados[v] = {"two": numeros2[:20], "four": nums4[:20]}

    return resultados if resultados else None


def simulate_draws_for_day(d: Date) -> Dict[DrawType, List[str]]:
    return {t: generate_unique_positions() for t in DRAW_TYPES}


def acquire_draws_via_scraping_or_simulation(days_back: int = 250) -> List[Draw]:
    """
    Intenta scrapear los últimos `days_back` días. Si el scrapeo falla o no
    se encuentran selectores, genera resultados simulados para esos días.

    Con 4 sorteos por día, 250 días ~ 1000 sorteos.
    """
    draws: List[Draw] = []
    today = datetime.now().date()
    for offset in range(days_back):
        d = today - timedelta(days=offset)
        url = build_url_for_date(d)
        soup = fetch_html(url)
        parsed = parse_draws_for_day(soup) if soup else None
        per_type = parsed if parsed else {t: {"two": generate_unique_positions(), "four": [f"00{n}" for n in generate_unique_positions()]} for t in DRAW_TYPES}
        # Construir Draws
        for t in DRAW_TYPES:
            dt_iso = with_type_time(datetime.combine(d, datetime.min.time()), t).isoformat()
            draw_id = f"{d.isoformat()}-{t}"
            by_t = per_type.get(t)
            if by_t:
                positions2 = by_t.get("two", generate_unique_positions())
                positions4 = by_t.get("four", [f"00{n}" for n in positions2])
            else:
                positions2 = generate_unique_positions()
                positions4 = [f"00{n}" for n in positions2]
            draws.append(Draw(id=draw_id, type=t, datetime=dt_iso, positions=positions2, positions4d=positions4))
    # Orden cronológico descendente por fecha
    draws.sort(key=lambda d: d.datetime, reverse=True)
    return draws


def acquire_san_juan_draws(days_back: int = 30) -> List[Draw]:
    """
    Extrae sorteos de San Juan para los últimos `days_back` días usando la URL
    específica de San Juan y los selectores provistos.
    """
    draws: List[Draw] = []
    today = datetime.now().date()
    for offset in range(days_back):
        d = today - timedelta(days=offset)
        url = build_san_juan_url_for_date(d)
        soup = fetch_html(url)
        parsed = parse_draws_for_day(soup) if soup else None
        if not parsed:
            # Si no se pudo parsear, continuar sin agregar draws ese día
            continue
        for t in DRAW_TYPES:
            dt_iso = with_type_time(datetime.combine(d, datetime.min.time()), t).isoformat()
            draw_id = f"{d.isoformat()}-{t}"
            by_t = parsed.get(t) if parsed else None
            if by_t:
                positions2 = by_t.get("two", [])
                positions4 = by_t.get("four", [])
                if len(positions2) >= 20 and len(positions4) >= 20:
                    draws.append(Draw(id=draw_id, type=t, datetime=dt_iso, positions=positions2[:20], positions4d=positions4[:20]))
    draws.sort(key=lambda d: d.datetime, reverse=True)
    return draws


def acquire_san_juan_for_date(d: Date) -> List[Draw]:
    """Extrae los sorteos de San Juan para una fecha específica."""
    url = build_san_juan_url_for_date(d)
    soup = fetch_html(url)
    # Guardar HTML para depuración
    try:
        if soup is not None:
            out_dir = os.path.join(os.getcwd(), "public")
            os.makedirs(out_dir, exist_ok=True)
            with open(os.path.join(out_dir, "last_san_juan.html"), "w", encoding="utf-8") as f:
                f.write(soup.prettify())
    except Exception:
        pass
    parsed = parse_draws_for_day(soup) if soup else None
    if not parsed:
        return []
    draws: List[Draw] = []
    for t in DRAW_TYPES:
        dt_iso = with_type_time(datetime.combine(d, datetime.min.time()), t).isoformat()
        draw_id = f"{d.isoformat()}-{t}"
        by_t = parsed.get(t) if parsed else None
        if by_t:
            positions2 = by_t.get("two", [])
            positions4 = by_t.get("four", [])
            if len(positions2) >= 20 and len(positions4) >= 20:
                draws.append(Draw(id=draw_id, type=t, datetime=dt_iso, positions=positions2[:20], positions4d=positions4[:20]))
    return draws


def acquire_san_juan_range(end_date: Date, days_back: int) -> List[Draw]:
    """Extrae sorteos de San Juan hacia atrás desde `end_date` por `days_back` días."""
    draws: List[Draw] = []
    for offset in range(days_back):
        d = end_date - timedelta(days=offset)
        url = build_san_juan_url_for_date(d)
        soup = fetch_html(url)
        parsed = parse_draws_for_day(soup) if soup else None
        if not parsed:
            continue
        for t in DRAW_TYPES:
            dt_iso = with_type_time(datetime.combine(d, datetime.min.time()), t).isoformat()
            draw_id = f"{d.isoformat()}-{t}"
            by_t = parsed.get(t) if parsed else None
            if by_t:
                positions2 = by_t.get("two", [])
                positions4 = by_t.get("four", [])
                if len(positions2) >= 20 and len(positions4) >= 20:
                    draws.append(Draw(id=draw_id, type=t, datetime=dt_iso, positions=positions2[:20], positions4d=positions4[:20]))
    draws.sort(key=lambda d: d.datetime, reverse=True)
    return draws


def acquire_source_range(source: str, end_date: Date, days_back: int) -> List[Draw]:
    """Extrae sorteos para la fuente indicada hacia atrás desde `end_date` por `days_back` días."""
    draws: List[Draw] = []
    for offset in range(days_back):
        d = end_date - timedelta(days=offset)
        url = build_source_url_for_date(source, d)
        if not url:
            continue
        soup = fetch_html(url)
        parsed = parse_draws_for_day(soup) if soup else None
        if not parsed:
            continue
        for t in DRAW_TYPES:
            dt_iso = with_type_time(datetime.combine(d, datetime.min.time()), t).isoformat()
            draw_id = f"{d.isoformat()}-{t}"
            positions = parsed.get(t)
            if positions and len(positions) >= 20:
                draws.append(Draw(id=draw_id, type=t, datetime=dt_iso, positions=positions[:20]))
    draws.sort(key=lambda d: d.datetime, reverse=True)
    return draws


def days_between(a: datetime, b: datetime) -> int:
    return (a.date() - b.date()).days


def compute_frequency_and_atraso(draws: List[Draw]) -> Tuple[Dict[str, int], Dict[str, int]]:
    # Frecuencia total por número y último visto
    counts: Dict[str, int] = {pad2(i): 0 for i in range(100)}
    last_seen: Dict[str, datetime | None] = {pad2(i): None for i in range(100)}

    sorted_draws = sorted(draws, key=lambda d: d.datetime)
    for d in sorted_draws:
        dt = datetime.fromisoformat(d.datetime)
        for n in d.positions:
            counts[n] = counts.get(n, 0) + 1
            last_seen[n] = dt

    today = datetime.now()
    atraso: Dict[str, int] = {}
    for n, ls in last_seen.items():
        atraso[n] = days_between(today, ls) if ls else 9999

    return counts, atraso


def export_json(draws: List[Draw], frequency: Dict[str, int], atraso: Dict[str, int]) -> str:
    out = {
        "draws": [asdict(d) for d in draws],
        "frequency": frequency,
        "atraso": atraso,
    }
    out_dir = os.path.join(os.getcwd(), "public")
    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, "quiniela-data.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False)
    return out_path


def export_csv(draws: List[Draw]) -> str:
    """Exporta los `draws` a CSV con dos dígitos y cuatro dígitos por posición."""
    out_dir = os.path.join(os.getcwd(), "public")
    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, CSV_FILE_NAME)
    header = ["Fecha", "Sorteo"] + [f"P{i}" for i in range(1, 21)] + [f"P{i}_4d" for i in range(1, 21)]
    # Orden por fecha ascendente para lectura humana
    sorted_draws = sorted(draws, key=lambda d: d.datetime)
    with open(out_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(header)
        for d in sorted_draws:
            date_only = d.datetime[:10]
            pos4 = d.positions4d[:20] if d.positions4d and len(d.positions4d) >= 20 else [f"00{n}" for n in d.positions[:20]]
            row = [date_only, d.type] + d.positions[:20] + pos4
            writer.writerow(row)
    return out_path


# --- CSV ingestion and mock generation (Preferred data source) ---

CSV_FILE_NAME = "quiniela_historico.csv"

def normalize_two_digits(value: str) -> str:
    value = value.strip()
    # Prefer 4-digit capture, fallback to 2-digit
    m4 = re.search(r"\b(\d{4})\b", value)
    m2 = re.search(r"\b(\d{2})\b", value)
    if m4:
        return pad2(int(m4.group(1)[-2:]))
    if m2:
        return pad2(int(m2.group(1)))
    # default: 00
    return "00"

def normalize_four_digits(value: str) -> str:
    value = value.strip()
    m4 = re.search(r"\b(\d{4})\b", value)
    if m4:
        return m4.group(1)
    m2 = re.search(r"\b(\d{2})\b", value)
    if m2:
        return f"00{m2.group(1)}"
    return "0000"


def ensure_mock_csv(csv_path: str, days_back: int = 250) -> str:
    os.makedirs(os.path.dirname(csv_path), exist_ok=True)
    header = ["Fecha", "Sorteo"] + [f"P{i}" for i in range(1, 21)] + [f"P{i}_4d" for i in range(1, 21)]
    today = datetime.now().date()
    with open(csv_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(header)
        for offset in range(days_back):
            d = today - timedelta(days=offset)
            for t in DRAW_TYPES:
                # Generar 20 números únicos de dos dígitos y sus correspondientes 4 dígitos
                last_two = generate_unique_positions()
                row = [d.isoformat(), t]
                # columnas de 2 dígitos
                row += last_two
                # columnas de 4 dígitos
                for n2 in last_two:
                    prefix = pad2(random_int_inclusive(0, 99))
                    row.append(f"{prefix}{n2}")
                writer.writerow(row)
    return csv_path


def read_csv_draws(csv_path: str) -> List[Draw]:
    draws: List[Draw] = []
    MAPEO_SORTEOS = {
        "Primera": "Primera",
        "Matutina": "Matutina",
        "Tarde": "Matutina",
        "Vespertina": "Vespertina",
        "Nocturna": "Nocturna",
    }
    with open(csv_path, "r", newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            fecha = (row.get("Fecha") or "").strip()
            sorteo_raw = (row.get("Sorteo") or "").strip()
            if not fecha or not sorteo_raw:
                continue
            sorteo_norm = None
            for k, v in MAPEO_SORTEOS.items():
                if k.lower() in sorteo_raw.lower():
                    sorteo_norm = v
                    break
            if not sorteo_norm:
                # saltar si no es un tipo reconocido
                continue
            try:
                date_obj = datetime.fromisoformat(fecha).date()
            except Exception:
                # intentar otras variantes (dd/mm/yyyy)
                try:
                    date_obj = datetime.strptime(fecha, "%d/%m/%Y").date()
                except Exception:
                    continue
            # Extraer P1..P20 (2 dígitos)
            positions_2d: List[str] = []
            for i in range(1, 21):
                key = f"P{i}"
                val = (row.get(key) or "").strip()
                if not val:
                    positions_2d.append("00")
                else:
                    positions_2d.append(normalize_two_digits(val))
            # Extraer P1_4d..P20_4d (4 dígitos) si existen, si no derivar
            positions_4d: List[str] = []
            for i in range(1, 21):
                key4 = f"P{i}_4d"
                val4 = (row.get(key4) or "").strip()
                if val4:
                    positions_4d.append(normalize_four_digits(val4))
                else:
                    val2 = (row.get(f"P{i}") or "").strip()
                    positions_4d.append(normalize_four_digits(val2))
            # Componer Draw
            dt_iso = with_type_time(datetime.combine(date_obj, datetime.min.time()), sorteo_norm).isoformat()
            draw_id = f"{date_obj.isoformat()}-{sorteo_norm}"
            draws.append(Draw(id=draw_id, type=sorteo_norm, datetime=dt_iso, positions=positions_2d, positions4d=positions_4d))
    # Orden cronológico
    draws.sort(key=lambda d: d.datetime)
    return draws


def main():
    # Preferir CSV real en /public/quiniela_historico.csv; generar mock si no existe
    public_dir = os.path.join(os.getcwd(), "public")
    os.makedirs(public_dir, exist_ok=True)
    csv_path = os.path.join(public_dir, CSV_FILE_NAME)
    import argparse
    parser = argparse.ArgumentParser(description="Procesador de datos de Quiniela")
    parser.add_argument("--date", help="Fecha YYYY-MM-DD para extraer por fuente", default="")
    parser.add_argument("--days", type=int, help="Cantidad de días hacia atrás desde la fecha dada", default=0)
    parser.add_argument("--source", choices=list(SOURCE_SLUGS.keys()), default="san-juan", help="Fuente: san-juan | ciudad | provincia")
    parser.add_argument("--output", choices=["json", "csv", "both"], default="json", help="Formato de salida")
    args = parser.parse_args()

    # Si se pasó --date, extraemos de la web de San Juan solo esa fecha
    if args.date:
        try:
            target_date = datetime.fromisoformat(args.date).date()
        except Exception:
            print("Fecha inválida en --date. Use YYYY-MM-DD")
            return
        if args.days and args.days > 0:
            print(f"Extrayendo {args.source} desde {target_date.isoformat()} hacia atrás {args.days} días…")
            if args.source == "san-juan":
                draws = acquire_san_juan_range(target_date, args.days)
            else:
                draws = acquire_source_range(args.source, target_date, args.days)
        else:
            print(f"Extrayendo {args.source} para {target_date.isoformat()}…")
            if args.source == "san-juan":
                draws = acquire_san_juan_for_date(target_date)
            else:
                draws = acquire_source_range(args.source, target_date, 1)
        if not draws:
            print("No se pudieron extraer sorteos para esa fuente/fecha o rango.")
            return
    else:
        # Flujo original: intentar CSV; si no hay, generar mock; luego si falla, intentar San Juan; último fallback: simulación.
        if not os.path.exists(csv_path):
            print("CSV no encontrado. Generando mock quiniela_historico.csv…")
            ensure_mock_csv(csv_path, days_back=250)
        draws = read_csv_draws(csv_path)
        if not draws:
            print("No se pudieron leer draws del CSV. Intentando scraping San Juan…")
            draws = acquire_san_juan_draws(days_back=30)
        if not draws:
            # Fallback final: simulación
            print("Scraping San Juan falló. Usando simulación…")
            draws = acquire_draws_via_scraping_or_simulation(days_back=250)
    # Exportación según formato
    if args.output in ("json", "both"):
        freq, atraso = compute_frequency_and_atraso(draws)
        out_json = export_json(draws, freq, atraso)
        print("Archivo JSON:", out_json)
        if pd is not None:
            df = pd.DataFrame({"numero": list(freq.keys()), "frecuencia": list(freq.values()), "atraso": list(atraso.values())})
            top = df.sort_values(["frecuencia", "atraso"], ascending=[False, True]).head(10)
            print("Top 10 por frecuencia:")
            print(top.to_string(index=False))
    if args.output in ("csv", "both"):
        out_csv = export_csv(draws)
        print("Archivo CSV:", out_csv)


if __name__ == "__main__":
    main()