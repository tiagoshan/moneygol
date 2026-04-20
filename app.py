import logging
import os
import urllib.request

from flask import Flask, request, jsonify, send_file, Response
from flask_cors import CORS
import joblib
import numpy as np
import pandas as pd

logging.basicConfig(level=logging.INFO, format='%(asctime)s [%(levelname)s] %(message)s')
logger = logging.getLogger(__name__)

app = Flask(__name__)
CORS(app)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# --- Feature sets used by ML models ---

FEATURES_PRECIO = [
    'age', 'overall_rating', 'potential', 'position_encoded',
    'crossing', 'finishing', 'heading_accuracy', 'short_passing', 'volleys',
    'dribbling', 'curve', 'fk_accuracy', 'long_passing', 'ball_control',
    'acceleration', 'sprint_speed', 'agility', 'reactions', 'balance',
    'shot_power', 'jumping', 'stamina', 'strength', 'long_shots',
    'aggression', 'interceptions', 'positioning', 'vision', 'penalties',
    'composure', 'defensive_awareness', 'standing_tackle', 'sliding_tackle',
]

FEATURES_TACTICAS = [
    'crossing', 'finishing', 'heading_accuracy', 'short_passing', 'volleys',
    'dribbling', 'curve', 'fk_accuracy', 'long_passing', 'ball_control',
    'acceleration', 'sprint_speed', 'agility', 'reactions', 'balance',
    'shot_power', 'jumping', 'stamina', 'strength', 'long_shots',
    'aggression', 'interceptions', 'positioning', 'vision', 'penalties',
    'composure', 'defensive_awareness', 'standing_tackle', 'sliding_tackle',
    'height_clean', 'weight_clean', 'is_right_footed',
]

FEATURES_KNN = [
    'overall_rating', 'potential', 'age',
    'pace', 'shooting', 'passing', 'dribbling', 'defending', 'physic',
    'height_clean', 'weight_clean', 'work_rate_att', 'work_rate_def', 'is_right_footed',
]

# Age-based growth rate factors for financial projection.
# Under-21 players grow fastest; decline starts at 30.
_GROWTH_BY_AGE = {21: 0.5, 25: 0.3, 29: 0.1}
_DECLINE_FACTOR = -0.5
_MIN_RATING = 40
_KNN_NEIGHBORS = 8


# --- Startup: data & model loading ---

def _limpiar_moneda(valor):
    """Convert FIFA-style currency strings (e.g. '€50M', '€500K') to float."""
    if pd.isna(valor):
        return 0
    if isinstance(valor, (int, float)):
        return valor
    val_str = str(valor).replace('€', '')
    if 'M' in val_str:
        return float(val_str.replace('M', '')) * 1_000_000
    if 'K' in val_str:
        return float(val_str.replace('K', '')) * 1_000
    return float(val_str) if val_str.replace('.', '').isdigit() else 0


def _load_csv():
    """Load and preprocess the player dataset. Returns an empty DataFrame on failure."""
    csv_path = os.path.join(BASE_DIR, 'datos_limpios.csv')
    if not os.path.exists(csv_path):
        logger.warning("'datos_limpios.csv' not found – running with empty dataset.")
        return pd.DataFrame(columns=['full_name', 'overall_rating', 'image'])

    frame = pd.read_csv(csv_path)
    logger.info(f"Dataset loaded: {len(frame)} players.")

    frame['value_eur'] = frame['value'].apply(_limpiar_moneda)
    frame['wage_eur']  = frame['wage'].apply(_limpiar_moneda)
    frame['positions'] = frame['positions'].astype(str).replace('nan', '')
    # Fall back to best_position when positions field is empty
    frame['positions'] = frame['positions'].where(frame['positions'] != '', frame['best_position'])
    return frame


def _load_models():
    """Load pre-trained .pkl models. Returns a dict with only the models that exist."""
    loaded = {}
    for key, filename in [
        ('precio', 'modelo_precio.pkl'),
        ('knn',    'motor_knn.pkl'),
        ('scaler', 'scaler_knn.pkl'),
    ]:
        path = os.path.join(BASE_DIR, filename)
        if os.path.exists(path):
            loaded[key] = joblib.load(path)
        else:
            logger.warning(f"'{filename}' not found – related feature will be disabled.")

    try:
        loaded['posicion'] = joblib.load(os.path.join(BASE_DIR, 'modelo_posicion.pkl'))
        loaded['encoder']  = joblib.load(os.path.join(BASE_DIR, 'encoder_posicion.pkl'))
    except Exception as exc:
        logger.warning(f"Tactical AI models not loaded: {exc}")

    return loaded


df     = _load_csv()
models = _load_models()


# --- Helpers ---

def _ensure_columns(frame, columns):
    """Add any missing columns to `frame` filled with 0."""
    for col in columns:
        if col not in frame.columns:
            frame[col] = 0


# --- Routes ---

@app.route('/')
def home():
    return send_file(os.path.join(BASE_DIR, 'index.html'))


@app.route('/api/imagen')
def proxy_imagen():
    """Proxy player images from cdn.sofifa.net to bypass hotlink protection."""
    url = request.args.get('url', '')
    if not url or not url.startswith('https://cdn.sofifa.net/'):
        return '', 400
    try:
        req = urllib.request.Request(url, headers={
            'Referer':    'https://sofifa.com/',
            'User-Agent': 'Mozilla/5.0',
        })
        with urllib.request.urlopen(req, timeout=5) as resp:
            data         = resp.read()
            content_type = resp.headers.get('Content-Type', 'image/png')
        return Response(data, content_type=content_type)
    except Exception as exc:
        logger.warning(f"Image proxy error ({url}): {exc}")
        return '', 404


@app.route('/api/lista_jugadores')
def listar_jugadores():
    """Return up to 50 players sorted by overall rating, filtered by query params.

    Query params: search, position, min_age, max_age, min_overall, max_overall,
                  min_potential, max_potential, max_value
    """
    if df is None or df.empty:
        return jsonify([])

    try:
        query    = request.args.get('search', '').lower()
        posicion = request.args.get('position', '')
        min_age  = int(request.args.get('min_age', 0))
        max_age  = int(request.args.get('max_age', 45))
        min_ovr  = int(request.args.get('min_overall', 0))
        max_ovr  = int(request.args.get('max_overall', 99))
        min_pot  = int(request.args.get('min_potential', 0))
        max_pot  = int(request.args.get('max_potential', 99))

        raw_max_val = request.args.get('max_value', '')
        try:
            max_val = float(raw_max_val) if raw_max_val else float('inf')
        except (ValueError, TypeError):
            max_val = float('inf')

        result = df.copy()

        if query:
            result = result[
                result['name'].str.contains(query, case=False, na=False) |
                result['full_name'].str.contains(query, case=False, na=False)
            ]

        if posicion and posicion != 'Todas':
            result = result[result['best_position'] == posicion]

        result = result[
            (result['age'] >= min_age) & (result['age'] <= max_age) &
            (result['overall_rating'] >= min_ovr) & (result['overall_rating'] <= max_ovr) &
            (result['potential'] >= min_pot) & (result['potential'] <= max_pot) &
            (result['value_eur'] <= max_val)
        ]

        cols   = ['name', 'full_name', 'club_name', 'overall_rating', 'image']
        result = result.sort_values('overall_rating', ascending=False).head(50)[cols]
        result['club_name'] = result['club_name'].fillna('Agente Libre')
        result = result.where(pd.notnull(result), None)
        return jsonify(result.to_dict(orient='records'))

    except Exception as exc:
        logger.error(f"Error filtering players: {exc}")
        return jsonify([])


@app.route('/api/jugador')
def get_jugador():
    """Return the full data row for a single player matched by full_name."""
    if df is None or df.empty:
        return jsonify({'error': 'Datos no disponibles'}), 503

    nombre = request.args.get('nombre')
    if not nombre:
        return jsonify({'error': 'Parámetro nombre requerido'}), 400

    mask = df['full_name'].str.contains(nombre, case=False, na=False)
    if not mask.any():
        return jsonify({'error': 'Jugador no encontrado'}), 404

    jugador = df[mask].iloc[0]
    return jsonify(jugador.where(pd.notnull(jugador), None).to_dict())


@app.route('/api/valorar', methods=['POST'])
def valorar():
    """Predict fair market value and tactical position for the given player stats."""
    try:
        data     = request.json
        input_df = pd.DataFrame([data]).fillna(0)
        _ensure_columns(input_df, FEATURES_PRECIO)

        fair_value = 0
        if 'precio' in models:
            fair_value = models['precio'].predict(input_df[FEATURES_PRECIO])[0]

        ai_position = 'N/A'
        if 'posicion' in models and 'encoder' in models:
            input_tac = pd.DataFrame([data]).fillna(0)
            _ensure_columns(input_tac, FEATURES_TACTICAS)
            pred_num    = models['posicion'].predict(input_tac[FEATURES_TACTICAS])[0]
            ai_position = models['encoder'].inverse_transform([pred_num])[0]

        return jsonify({'fair_value': fair_value, 'ai_position': ai_position})

    except Exception as exc:
        logger.error(f"Error in /api/valorar: {exc}")
        return jsonify({'fair_value': 0, 'ai_position': 'Error'})


@app.route('/api/proyectar', methods=['POST'])
def proyectar():
    """Project a player's market value over the requested number of years.

    Uses age-based growth/decline factors to evolve overall_rating year by year,
    then re-runs the price model to get the estimated future value.
    """
    try:
        data      = request.json
        edad      = int(data.get('age', 20))
        media     = float(data.get('overall_rating', 70))
        potencial = float(data.get('potential', 80))
        precio    = data.get('value_eur', 0)
        anios     = int(data.get('years', 3))

        proyeccion = [{'anio': 0, 'valor': precio, 'media': int(media)}]

        if 'precio' not in models:
            return jsonify(proyeccion)

        input_base = pd.DataFrame([data]).fillna(0)

        for i in range(1, anios + 1):
            edad  += 1
            margen = potencial - media

            if edad <= 21:
                factor = _GROWTH_BY_AGE[21]
            elif edad <= 25:
                factor = _GROWTH_BY_AGE[25]
            elif edad <= 29:
                factor = _GROWTH_BY_AGE[29]
            else:
                factor = _DECLINE_FACTOR

            # Before peak: only allow positive growth; after 30: allow decline
            media += max(margen * factor, 0) if edad < 30 else margen * factor
            media  = min(max(media, _MIN_RATING), potencial)

            input_fut                 = input_base.copy()
            input_fut['age']          = edad
            input_fut['overall_rating'] = media
            _ensure_columns(input_fut, FEATURES_PRECIO)

            precio_fut = models['precio'].predict(input_fut[FEATURES_PRECIO])[0]
            proyeccion.append({'anio': i, 'valor': precio_fut, 'media': int(media)})

        return jsonify(proyeccion)

    except Exception as exc:
        logger.error(f"Error in /api/proyectar: {exc}")
        return jsonify([])


@app.route('/api/gemelos', methods=['POST'])
def gemelos():
    """Find the most similar players to the given player using KNN."""
    try:
        data   = request.json
        nombre = data.get('full_name')

        matches = df.index[df['full_name'] == nombre]
        if matches.empty:
            return jsonify([])

        if 'knn' not in models or 'scaler' not in models:
            return jsonify([])

        idx        = matches[0]
        vec        = df.iloc[[idx]][FEATURES_KNN].fillna(0)
        vec_scaled = models['scaler'].transform(vec)
        dist, indices = models['knn'].kneighbors(vec_scaled, n_neighbors=_KNN_NEIGHBORS)

        similares = []
        for rank, neighbor_idx in enumerate(indices[0][1:], start=1):
            player     = df.iloc[neighbor_idx]
            similarity = round((1 / (1 + dist[0][rank])) * 100, 1)
            valor      = player['value_eur'] if pd.notna(player['value_eur']) else 0
            similares.append({
                'nombre':    player['full_name'],
                'posicion':  player['best_position'],
                'media':     int(player['overall_rating']),
                'valor':     valor,
                'similitud': similarity,
            })

        return jsonify(similares)

    except Exception as exc:
        logger.error(f"Error in /api/gemelos: {exc}")
        return jsonify([])


if __name__ == '__main__':
    port = int(os.getenv('PORT', 5000))
    app.run(debug=os.getenv('FLASK_DEBUG', 'false').lower() == 'true', port=port)
