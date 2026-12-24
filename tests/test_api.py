import pytest

import app as moneygol


@pytest.fixture
def cliente():
    return moneygol.app.test_client()


def primer_jugador():
    return moneygol.df.sort_values("overall_rating", ascending=False).iloc[0]


@pytest.mark.parametrize("texto, esperado", [("€50M", 50_000_000), ("€500K", 500_000), ("€900", 900), (None, 0), ("abc", 0)])
def test_limpiar_moneda(texto, esperado):
    assert moneygol._limpiar_moneda(texto) == esperado


def test_carga_datos_y_modelos():
    assert not moneygol.df.empty
    assert {"precio", "knn", "scaler", "posicion", "encoder"} <= set(moneygol.models)


def test_lista_respeta_filtros_y_orden(cliente):
    jugadores = cliente.get("/api/lista_jugadores?min_overall=80").get_json()
    medias = [j["overall_rating"] for j in jugadores]
    assert 0 < len(medias) <= 50
    assert min(medias) >= 80 and medias == sorted(medias, reverse=True)


def test_jugador_sin_nombre_o_inexistente(cliente):
    assert cliente.get("/api/jugador").status_code == 400
    assert cliente.get("/api/jugador?nombre=zzzzzzzz").status_code == 404


def test_valorar_devuelve_precio_y_posicion(cliente):
    jugador = primer_jugador()
    datos = {c: float(jugador.get(c, 0) or 0) for c in moneygol.FEATURES_PRECIO + moneygol.FEATURES_TACTICAS
             if c != "position_encoded"}
    respuesta = cliente.post("/api/valorar", json=datos).get_json()
    assert respuesta["fair_value"] > 0
    assert respuesta["ai_position"] not in ("N/A", "Error")


def test_proyeccion_tiene_un_punto_por_anio(cliente):
    datos = {"age": 20, "overall_rating": 70, "potential": 85, "value_eur": 1_000_000, "years": 3}
    proyeccion = cliente.post("/api/proyectar", json=datos).get_json()
    assert [p["anio"] for p in proyeccion] == [0, 1, 2, 3]
    assert all(70 <= p["media"] <= 85 for p in proyeccion)


def test_gemelos(cliente):
    similares = cliente.post("/api/gemelos", json={"full_name": primer_jugador()["full_name"]}).get_json()
    assert len(similares) == 7
    assert all(0 < s["similitud"] <= 100 for s in similares)


def test_proxy_de_imagenes_rechaza_otros_dominios(cliente):
    assert cliente.get("/api/imagen?url=https://example.com/a.png").status_code == 400
