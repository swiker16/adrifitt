# Base de alimentos (Open Food Facts)

El editor de dietas busca los alimentos mientras se escribe y calcula las kcal y los macros con una
base de alimentos **local** (tabla `food_products`). En ejecución no se consulta ningún servicio
externo: ni la búsqueda ni los datos de los usuarios salen de nuestros servidores.

## Origen y licencia

- **Fuente**: extracto de [Open Food Facts](https://openfoodfacts.org) con los productos vendidos en
  España, proporcionado por el propietario del proyecto el **07/10/2026**
  (`alimentos_espana_openfoodfacts.csv`, ~257.000 filas; no se guarda en el repositorio).
- **Licencia**: la base de datos de Open Food Facts se publica bajo la
  [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/) y sus contenidos
  individuales bajo la [Database Contents License (DbCL) 1.0](https://opendatacommons.org/licenses/dbcl/1-0/).
- Nuestra tabla es una **base de datos derivada**: se publica gratis y bajo la misma licencia en
  `GET /api/public/foods/dataset` (descarga `.zip` con el CSV y un LEEME.txt con la licencia) y se explica en la página pública
  `/datos-alimentos` de la app. La atribución "Open Food Facts · ODbL" aparece en el buscador del
  editor de dietas, en las dietas (entrenador y cliente) y en el PDF.

## Cómo se genera `src/main/resources/foods/alimentos_espana.csv.gz`

```bash
python3 tools/foods/build_foods_csv.py /ruta/alimentos_espana_openfoodfacts.csv
# opcional: segundo argumento = fichero de salida
```

Solo usa la biblioteca estándar de Python 3. Pasos, en orden:

1. Lee el CSV original: UTF-8 (con o sin BOM), separador `;`, coma decimal, comillas RFC 4180
   (`""` dentro de un campo entre comillas). Columnas:
   `codigo_barras;nombre;marca;supermercado;cantidad;kcal_100g;proteinas_100g;carbohidratos_100g;grasas_100g;revisar`
   (valores por 100 g; `revisar = si` cuando las kcal no cuadran con los macros).
2. **Quita `codigo_barras`**: la app no usa códigos de barras.
3. Limpia `nombre`, `marca`, `supermercado` y `cantidad`: decodifica las entidades HTML
   (`&quot;` → `"`, con `html.unescape`), junta los espacios seguidos (también saltos de línea) en
   uno y quita los de los extremos.
4. Descarta las filas sin nombre (vacío o sin ninguna letra o cifra) y las que tienen algún valor
   nutricional vacío, no numérico, negativo o mayor de lo que admite la tabla.
5. Quita duplicados: mismo nombre, marca y supermercado sin distinguir mayúsculas, acentos ni
   signos de puntuación. Entre duplicados se queda la fila **sin** `revisar` si la hay; si no, la
   primera.
6. Ordena por nombre (sin acentos ni mayúsculas) y escribe el resultado con la cabecera
   `nombre;marca;supermercado;cantidad;kcal_100g;proteinas_100g;carbohidratos_100g;grasas_100g;revisar`,
   en UTF-8 con BOM, `;`, coma decimal y comillas solo donde hacen falta, comprimido con gzip
   (sin fecha en la cabecera gzip: la misma entrada da siempre el mismo fichero).

Resultado con el extracto del 07/10/2026: **256.966 filas leídas, 4 sin nombre, 73.724 duplicados
quitados, 183.238 productos** (~3 MB comprimido).

## Carga en la base de datos (migración V17)

`db.migration.V17__food_products` crea la tabla `food_products` e importa el fichero indicado en el
placeholder de Flyway `foodsCsv` (variable de entorno **`FOODS_CSV`**):

| Valor | Qué carga |
|---|---|
| (sin definir o vacío) | `classpath:foods/alimentos_espana.csv.gz`, el fichero incluido en el jar |
| `classpath:ruta` / `file:ruta` / `ruta` | otro fichero, comprimido con gzip o no |
| `none` | nada (base de alimentos vacía) |

El importador (`com.adrifit.backend.food.catalog.FoodCsvImporter`, JDBC sin Spring) repite la
limpieza de arriba, así que también acepta el CSV original de Open Food Facts: busca las columnas
por su nombre (ignora `codigo_barras`), quita el BOM, decodifica entidades HTML, lee la coma decimal,
`revisar = si` → `needs_review`, recorta los textos al tamaño de las columnas y vuelve a quitar
duplicados. Además calcula:

- `search_text`: nombre + marca + supermercado en minúsculas, sin acentos y solo con letras y cifras
  (las mismas reglas que `FoodSearchTerms.normalize`), donde busca el editor.
- `supermarket_keys`: `|cadena1|cadena2|` (normalizadas) para filtrar por supermercado.

Inserta en bloques de 250 filas (unos segundos con todo el catálogo) y **solo si la tabla no tiene
aún filas de Open Food Facts** (`source = 'OFF'`): cambiar `FOODS_CSV` después del primer arranque no
recarga nada. La primera carga la hace la migración V17; las siguientes las hace la app al arrancar
(`FoodCatalogLoader`) siempre que la tabla no tenga filas `OFF`. Para cargar un extracto nuevo:

1. `DELETE FROM food_products WHERE source = 'OFF';`
2. define `FOODS_CSV` con el fichero nuevo (y `FOODS_DATA_DATE` con la fecha del extracto);
3. reinicia el backend: importa el fichero al arrancar.

No borres la fila de V17 de `flyway_schema_history`: V18 y siguientes ya están aplicadas y Flyway no
arrancaría. Lo mismo sirve para un servidor que arrancó con `FOODS_CSV=none` y quiere el catálogo.

En PostgreSQL la migración intenta crear la extensión `pg_trgm` y un índice GIN de
trigramas sobre `search_text` (acelera los `LIKE '%…%'` y ordena por parecido). Si el usuario de la
base de datos no puede crear extensiones, la app arranca igual (búsqueda algo más lenta) y deja un
aviso en el log. Un superusuario puede crearlo después:

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS idx_food_products_search_trgm ON food_products USING gin (search_text gin_trgm_ops);
```

Los tests usan una muestra pequeña (`src/test/resources/foods/test-foods.csv`, con la cabecera
original, BOM, comillas, entidades y duplicados) para no cargar todo el catálogo.
