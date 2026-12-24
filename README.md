# ⚽ MoneyGol

Aplicación web que usa **machine learning** sobre datos de jugadores de fútbol (estilo FIFA) para estimar su valor de mercado, proyectar su evolución financiera y encontrar jugadores similares.

![Ficha de un jugador con valoración y proyección](docs/screenshot.png)

## Funciones

- **Valoración:** estima el valor justo de mercado y la posición táctica ideal a partir de las estadísticas del jugador.
- **Proyección financiera:** simula la evolución del valor según la edad (crecimiento en jóvenes, declive desde los 30).
- **Gemelos:** encuentra jugadores con perfil similar usando **KNN**.
- **Búsqueda de jugadores** con imágenes servidas mediante un proxy.

## Tecnologías

Python · Flask · scikit-learn · pandas · NumPy · JavaScript · HTML/CSS

## Cómo ejecutarlo

```bash
git clone https://github.com/tiagoshan/moneygol.git
cd moneygol
pip install -r requirements.txt
python app.py
```

Abre `http://localhost:5000`.

## API

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/lista_jugadores` | Lista de jugadores |
| GET | `/api/jugador` | Datos de un jugador |
| POST | `/api/valorar` | Valor justo y posición táctica |
| POST | `/api/proyectar` | Proyección financiera |
| POST | `/api/gemelos` | Jugadores similares (KNN) |

## Estructura

```
app.py              # Backend Flask y endpoints
index.html          # Interfaz
static/             # JS y CSS
datos_limpios.csv   # Dataset limpio
*.pkl               # Modelos entrenados
```

## Pruebas

Comprueban la carga de datos y modelos y las respuestas de la API. No miden la precisión de los modelos.

```bash
pip install -r requirements-dev.txt
pytest
```

GitHub Actions las ejecuta en cada push.

## Licencia

[MIT](LICENSE). La licencia cubre el código; los datos e imágenes de jugadores pertenecen a sus fuentes y se rigen por sus propias condiciones.
