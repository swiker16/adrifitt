#!/usr/bin/env python3
"""Builds the food catalog shipped with the backend from the Open Food Facts export.

    python3 tools/foods/build_foods_csv.py <raw export.csv> [output.csv.gz]

Input: the Open Food Facts extract of products sold in Spain (UTF-8, optional BOM, ';' separator,
decimal comma, RFC 4180 quotes) with the columns
    codigo_barras;nombre;marca;supermercado;cantidad;kcal_100g;proteinas_100g;carbohidratos_100g;grasas_100g;revisar
Output (default src/main/resources/foods/alimentos_espana.csv.gz): the same data without barcodes,
cleaned and de-duplicated, which the V17 migration imports into the food_products table.
See README.md next to this file for every step. Standard library only.
"""

import csv
import gzip
import html
import io
import re
import sys
import unicodedata
from decimal import Decimal, InvalidOperation
from pathlib import Path

OUT_HEADER = ['nombre', 'marca', 'supermercado', 'cantidad', 'kcal_100g', 'proteinas_100g',
              'carbohidratos_100g', 'grasas_100g', 'revisar']
TEXT_COLUMNS = ['nombre', 'marca', 'supermercado', 'cantidad']
NUMBER_COLUMNS = ['kcal_100g', 'proteinas_100g', 'carbohidratos_100g', 'grasas_100g']
# Largest value each column of food_products can hold: NUMERIC(7,2) for kcal, NUMERIC(6,2) for the rest.
MAX_VALUE = {'kcal_100g': Decimal('99999.99'), 'proteinas_100g': Decimal('9999.99'),
             'carbohidratos_100g': Decimal('9999.99'), 'grasas_100g': Decimal('9999.99')}
DEFAULT_OUT = Path(__file__).resolve().parents[2] / 'src' / 'main' / 'resources' / 'foods' / 'alimentos_espana.csv.gz'
WHITESPACE = re.compile(r'\s+')
NON_ALNUM = re.compile(r'[\W_]+')
NON_SEARCH = re.compile(r'[^a-z0-9]+')


def clean_text(value):
    """HTML entities decoded (&quot; -> "), whitespace collapsed to single spaces, trimmed."""
    return WHITESPACE.sub(' ', html.unescape(value or '')).strip()


def strip_accents(value):
    return ''.join(c for c in unicodedata.normalize('NFD', value) if not unicodedata.category(c).startswith('M'))


def dedupe_key(value):
    """Accent, case and punctuation insensitive; letters of any script are kept (Cyrillic names stay apart)."""
    return NON_ALNUM.sub(' ', strip_accents(value).lower()).strip()


def search_key(value):
    """Same rules as FoodSearchTerms.normalize in the backend (only a-z and 0-9)."""
    return NON_SEARCH.sub(' ', strip_accents(value).lower()).strip()


def parse_number(value):
    """Decimal comma or point; None when missing, not a number, negative or too big for its column."""
    text = (value or '').strip().replace(',', '.')
    if not text:
        return None
    try:
        number = Decimal(text)
    except InvalidOperation:
        return None
    return number if number.is_finite() and number >= 0 else None


def format_number(number):
    return format(number, 'f').replace('.', ',')


def main(argv):
    if len(argv) < 2:
        print(__doc__)
        return 2
    source = Path(argv[1])
    target = Path(argv[2]) if len(argv) > 2 else DEFAULT_OUT

    read = skipped_name = skipped_number = 0
    kept = {}
    with source.open(encoding='utf-8-sig', newline='') as f:
        reader = csv.DictReader(f, delimiter=';')
        missing = [c for c in TEXT_COLUMNS + NUMBER_COLUMNS + ['revisar'] if c not in reader.fieldnames]
        if missing:
            print(f'Missing columns: {missing}', file=sys.stderr)
            return 1
        for raw in reader:
            read += 1
            row = {c: clean_text(raw.get(c)) for c in TEXT_COLUMNS}
            # The barcode (codigo_barras) is dropped: AdriFitt doesn't use it.
            if not dedupe_key(row['nombre']):
                skipped_name += 1
                continue
            numbers = {c: parse_number(raw.get(c)) for c in NUMBER_COLUMNS}
            if any(v is None or v > MAX_VALUE[c] for c, v in numbers.items()):
                skipped_number += 1
                continue
            row.update({c: format_number(v) for c, v in numbers.items()})
            row['revisar'] = 'si' if (raw.get('revisar') or '').strip().lower() == 'si' else ''
            key = (dedupe_key(row['nombre']), dedupe_key(row['marca']), dedupe_key(row['supermercado']))
            previous = kept.get(key)
            # Same product twice: keep the one whose kcal match its macros, otherwise the first.
            if previous is None or (previous['revisar'] and not row['revisar']):
                kept[key] = row

    rows = sorted(kept.values(), key=lambda r: (search_key(r['nombre']), r['nombre'], r['marca'], r['supermercado']))

    target.parent.mkdir(parents=True, exist_ok=True)
    buffer = io.StringIO(newline='')
    buffer.write('﻿')
    writer = csv.writer(buffer, delimiter=';', quoting=csv.QUOTE_MINIMAL, lineterminator='\r\n')
    writer.writerow(OUT_HEADER)
    for r in rows:
        writer.writerow([r[c] for c in OUT_HEADER])
    # mtime=0: the same input always gives byte-identical output.
    with open(target, 'wb') as out, gzip.GzipFile(filename='alimentos_espana.csv', mode='wb', fileobj=out,
                                                compresslevel=9, mtime=0) as gz:
        gz.write(buffer.getvalue().encode('utf-8'))

    duplicates = read - skipped_name - skipped_number - len(rows)
    print(f'Read {read} rows; skipped {skipped_name} without a name and {skipped_number} with a missing or '
          f'invalid value; removed {duplicates} duplicates.')
    print(f'Wrote {len(rows)} products to {target} ({target.stat().st_size // 1024} KB).')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
