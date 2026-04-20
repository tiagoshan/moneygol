let chartInstance = null;
let radarInstance = null;
let currentPlayerData = null;

const formatoEuro = new Intl.NumberFormat('de-DE', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
});

// Inline SVG used when a player image fails to load
const IMG_FALLBACK = "data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%23ccc' width='120' height='120'%3E%3Cpath d='M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z'/%3E%3C/svg%3E";

window.handleImageError = function (img) {
    img.onerror = null;
    img.src = IMG_FALLBACK;
};

/** Route sofifa CDN images through our proxy to bypass hotlink protection. */
function getImageUrl(url) {
    if (!url || url === 'NaN' || url === 'null') return IMG_FALLBACK;
    if (url.startsWith('https://cdn.sofifa.net/')) return `/api/imagen?url=${encodeURIComponent(url)}`;
    return url;
}

document.addEventListener('DOMContentLoaded', () => {
    cargarListaLateral();

    // Toggle advanced filter panel visibility
    const toggleBtn  = document.getElementById('toggleFilterBtn');
    const filterPanel = document.getElementById('filterPanel');
    if (toggleBtn) {
        toggleBtn.addEventListener('click', () => {
            filterPanel.classList.toggle('hidden');
            toggleBtn.classList.toggle('active');
        });
    }

    // Reset all filters to defaults and reload the player list
    const resetBtn = document.getElementById('resetFiltersBtn');
    if (resetBtn) {
        resetBtn.addEventListener('click', () => {
            document.getElementById('sidebarSearch').value = '';
            document.getElementById('filterBudget').value  = '';
            document.getElementById('filterPos').value     = 'Todas';
            resetDualSlider('ageMin', 'ageMax', 'ageDisplay', 16, 45);
            resetDualSlider('ovrMin', 'ovrMax', 'ovrDisplay', 45, 99);
            resetDualSlider('potMin', 'potMax', 'potDisplay', 50, 99);
            cargarListaLateral();
        });
    }

    setupDualSlider('ageMin', 'ageMax', 'ageDisplay', 16, 45);
    setupDualSlider('ovrMin', 'ovrMax', 'ovrDisplay', 45, 99);
    setupDualSlider('potMin', 'potMax', 'potDisplay', 50, 99);
    setupMoneyInput('filterBudget');

    const searchInput = document.getElementById('sidebarSearch');
    const filterPos   = document.getElementById('filterPos');
    let debounceTimer;

    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => {
                if (!filterPanel.classList.contains('hidden')) aplicarFiltros();
                else cargarListaLateral(`search=${e.target.value}`);
            }, 300);
        });
    }

    if (filterPos) filterPos.addEventListener('change', () => aplicarFiltros());

    // Update projection chart whenever the year slider changes
    const yearSlider  = document.getElementById('yearSlider');
    const yearDisplay = document.getElementById('yearDisplay');
    if (yearSlider && yearDisplay) {
        yearSlider.addEventListener('input', (e) => yearDisplay.innerText = e.target.value);
        yearSlider.addEventListener('change', (e) => {
            if (currentPlayerData) actualizarProyeccion(currentPlayerData, e.target.value);
        });
    }
});


// --- UI Helpers ---

function resetDualSlider(minId, maxId, displayId, minVal, maxVal) {
    document.getElementById(minId).value    = minVal;
    document.getElementById(maxId).value    = maxVal;
    document.getElementById(displayId).innerText = `${minVal} - ${maxVal}`;
}

/** Format the budget input as a dot-separated number while the user types. */
function setupMoneyInput(id) {
    const el = document.getElementById(id);
    if (!el) return;
    let debounceTimer;
    el.addEventListener('input', (e) => {
        const raw = e.target.value.replace(/\D/g, '');
        e.target.value = raw ? new Intl.NumberFormat('de-DE').format(raw) : '';
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(aplicarFiltros, 500);
    });
}

/** Keep min and max range inputs in sync and trigger a debounced filter update. */
function setupDualSlider(minId, maxId, displayId) {
    const rangeMin = document.getElementById(minId);
    const rangeMax = document.getElementById(maxId);
    const display  = document.getElementById(displayId);
    let debounceTimer;

    function onSliderChange() {
        let valMin = parseInt(rangeMin.value);
        let valMax = parseInt(rangeMax.value);
        if (valMin > valMax - 1) { valMin = valMax - 1; rangeMin.value = valMin; }
        if (valMax < valMin + 1) { valMax = valMin + 1; rangeMax.value = valMax; }
        display.innerText = `${valMin} - ${valMax}`;
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(aplicarFiltros, 500);
    }

    rangeMin.addEventListener('input', onSliderChange);
    rangeMax.addEventListener('input', onSliderChange);
}

/** Collect all active filter values and reload the player list. */
function aplicarFiltros() {
    const rawBudget = document.getElementById('filterBudget').value.replace(/\./g, '');
    const params = new URLSearchParams({
        search:        document.getElementById('sidebarSearch').value,
        position:      document.getElementById('filterPos').value,
        min_age:       document.getElementById('ageMin').value,
        max_age:       document.getElementById('ageMax').value,
        min_overall:   document.getElementById('ovrMin').value,
        max_overall:   document.getElementById('ovrMax').value,
        min_potential: document.getElementById('potMin').value,
        max_potential: document.getElementById('potMax').value,
        max_value:     rawBudget,
    });
    cargarListaLateral(params.toString());
}

/** Fetch and render the player list in the sidebar. */
async function cargarListaLateral(queryParams = '') {
    const listaContainer = document.getElementById('playerList');
    if (!listaContainer) return;

    if (queryParams || listaContainer.children.length === 0) {
        listaContainer.innerHTML = '<div style="text-align:center; padding:20px; color:#666;">Buscando...</div>';
    }

    try {
        const response = await fetch(`/api/lista_jugadores?${queryParams}`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const jugadores = await response.json();

        listaContainer.innerHTML = '';
        if (jugadores.length === 0) {
            listaContainer.innerHTML = '<div style="text-align:center; padding:20px; color:#666;">No se encontraron jugadores.</div>';
            return;
        }

        jugadores.forEach(jugador => {
            const item = document.createElement('div');
            item.className = 'player-item';
            item.innerHTML = `
                <img src="${getImageUrl(jugador.image)}" class="list-img" alt="${jugador.name}" onerror="handleImageError(this)">
                <div class="list-info">
                    <h4>${jugador.name}</h4>
                    <p>${jugador.club_name || 'Agente Libre'}</p>
                </div>
                <div class="list-rating">${jugador.overall_rating}</div>
            `;
            item.addEventListener('click', () => {
                document.querySelectorAll('.player-item').forEach(el => el.classList.remove('active'));
                item.classList.add('active');
                analizarJugador(jugador.full_name);
            });
            listaContainer.appendChild(item);
        });

    } catch (err) {
        console.error('Error loading player list:', err);
        listaContainer.innerHTML = '<div style="color:#ff4d4d; text-align:center; padding:10px;">Error de conexión.</div>';
    }
}

/** Load and display all analysis sections for the selected player. */
async function analizarJugador(nombreJugador) {
    const dashboard = document.getElementById('dashboard');
    document.getElementById('emptyState').style.display = 'none';
    dashboard.style.display = 'grid';
    dashboard.style.opacity = '0.6';

    try {
        // 1. Player base data
        const jugadorResponse = await fetch(`/api/jugador?nombre=${encodeURIComponent(nombreJugador)}`);
        if (!jugadorResponse.ok) throw new Error(`Jugador no encontrado (${jugadorResponse.status})`);
        const jugador = await jugadorResponse.json();
        currentPlayerData = jugador;
        actualizarPerfil(jugador);
        dibujarRadar(jugador);

        // 2. ML valuation and tactical position prediction
        const valoracionResponse = await fetch('/api/valorar', {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify(jugador),
        });
        const valoracion = await valoracionResponse.json();
        actualizarPerfilTactico(jugador, valoracion.ai_position);
        actualizarFinanzas(jugador.value_eur || 0, valoracion.fair_value);

        // 3. Financial projection chart
        const aniosSeleccionados = document.getElementById('yearSlider').value;
        actualizarProyeccion(jugador, aniosSeleccionados);

        // 4. Similar players table
        const similaresResponse = await fetch('/api/gemelos', {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify(jugador),
        });
        const similares = await similaresResponse.json();
        actualizarGemelos(similares);

    } catch (err) {
        console.error(err);
        alert('Error cargando detalles: ' + err.message);
    } finally {
        dashboard.style.opacity = '1';
    }
}

/** Fetch and render the market value projection chart for N years. */
async function actualizarProyeccion(jugador, anios) {
    try {
        const response  = await fetch('/api/proyectar', {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({ ...jugador, years: anios }),
        });
        const proyeccion = await response.json();
        dibujarGraficoLineal(proyeccion);
    } catch (err) {
        console.error('Error projecting value:', err);
    }
}

/**
 * Map FIFA position codes to broad tactical groups so that minor variants
 * (e.g. LCB vs CB, LDM vs CDM) don't trigger false position alerts.
 */
function normalizarPosicion(pos) {
    if (!pos) return '';
    const mapa = {
        'LCB': 'CB',  'RCB': 'CB',  'CB':  'CB',
        'LB':  'LB',  'LWB': 'LB',
        'RB':  'RB',  'RWB': 'RB',
        'CDM': 'CDM', 'LDM': 'CDM', 'RDM': 'CDM',
        'CM':  'CM',  'LCM': 'CM',  'RCM': 'CM',
        'CAM': 'CAM', 'LAM': 'CAM', 'RAM': 'CAM',
        'LM':  'LM',  'LW':  'LW',
        'RM':  'RM',  'RW':  'RW',
        'ST':  'ST',  'LS':  'ST',  'RS':  'ST', 'CF': 'ST',
    };
    return mapa[pos.toUpperCase()] || pos.toUpperCase();
}


// --- Render functions ---

function actualizarPerfil(jugador) {
    const imgElement = document.getElementById('playerImage');
    imgElement.onerror = () => handleImageError(imgElement);
    imgElement.src = getImageUrl(jugador.image);

    const logo = document.getElementById('clubLogo');
    if (jugador.club_logo && jugador.club_logo !== 'NaN') {
        logo.src              = jugador.club_logo;
        logo.style.display    = 'block';
        logo.onerror          = () => { logo.style.display = 'none'; };
    } else {
        logo.style.display = 'none';
    }

    document.getElementById('pName').innerText    = jugador.full_name;
    document.getElementById('pMeta').innerText    = `${jugador.age} años | ${jugador.nationality_extracted || 'Nac.'} | ${jugador.club_name}`;
    document.getElementById('pOverall').innerText = jugador.overall_rating;
    document.getElementById('pPot').innerText     = jugador.potential;
}

function actualizarPerfilTactico(jugador, aiPosition) {
    const posicionesReales = jugador.positions || jugador.best_position;
    document.getElementById('pRealPos').innerText = posicionesReales;
    document.getElementById('pBestPos').innerText = jugador.best_position;
    document.getElementById('pAiPos').innerText   = aiPosition || 'Calc...';

    const alertBox  = document.getElementById('posAlert');
    const eaNorm    = normalizarPosicion(jugador.best_position);
    const iaNorm    = normalizarPosicion(aiPosition);
    const posReal   = (posicionesReales || '').toUpperCase();

    if (aiPosition !== 'N/A' && eaNorm !== iaNorm) {
        // AI disagrees with EA Sports' classification
        alertBox.innerHTML  = `<i class="fas fa-robot"></i> OJO: EA Sports dice que juega de <b>${jugador.best_position}</b>, pero la IA sugiere <b>${aiPosition}</b>.`;
        alertBox.style.display = 'flex';
        alertBox.className  = 'pos-alert';
    } else if (!posReal.includes(jugador.best_position) && !posReal.includes(aiPosition)) {
        // Player actually plays out of position relative to both ratings
        alertBox.innerHTML  = `<i class="fas fa-exclamation-triangle"></i> ALERTA: Juega de <b>${posReal}</b> pero rinde como <b>${jugador.best_position}</b>.`;
        alertBox.style.display = 'flex';
        alertBox.className  = 'pos-alert danger';
    } else {
        alertBox.style.display = 'none';
    }
}

function actualizarFinanzas(valorReal, fairValue) {
    const real = valorReal  || 0;
    const fair = fairValue  || 0;
    const diff = fair - real;

    document.getElementById('pRealValue').innerText = formatoEuro.format(real);
    document.getElementById('pFairValue').innerText = formatoEuro.format(fair);

    const box = document.getElementById('veredicto');
    if (real === 0 && fair > 0) {
        box.innerHTML  = "💎 OPORTUNIDAD<br><span style='font-size:0.8em; font-weight:normal'>Agente Libre</span>";
        box.className  = 'verdict-box ganga';
    } else if (diff > 0) {
        box.innerHTML  = `💎 GANGA<br><span style='font-size:0.8em; font-weight:normal'>Ahorro: ${formatoEuro.format(diff)}</span>`;
        box.className  = 'verdict-box ganga';
    } else {
        box.innerHTML  = `⚠️ SOBREVALORADO<br><span style='font-size:0.8em; font-weight:normal'>Pérdida: ${formatoEuro.format(Math.abs(diff))}</span>`;
        box.className  = 'verdict-box scam';
    }
}

function actualizarGemelos(lista) {
    const tbody = document.getElementById('tablaGemelos');
    tbody.innerHTML = '';

    if (!lista || lista.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:15px; color:#666">No hay datos suficientes.</td></tr>';
        return;
    }

    lista.forEach(jugador => {
        const valor = typeof jugador.valor === 'number' ? jugador.valor : 0;
        tbody.innerHTML += `
            <tr>
                <td style="font-weight:bold; color:white">${jugador.nombre}</td>
                <td>${jugador.posicion}</td>
                <td><span style="background:#333; padding:2px 6px; border-radius:4px">${jugador.media}</span></td>
                <td style="color:var(--primary); font-weight:bold">${jugador.similitud}%</td>
                <td>${formatoEuro.format(valor)}</td>
            </tr>`;
    });
}


// --- Chart rendering ---

function dibujarGraficoLineal(proyeccion) {
    const ctx = document.getElementById('roiChart').getContext('2d');
    if (chartInstance) chartInstance.destroy();

    chartInstance = new Chart(ctx, {
        type: 'line',
        data: {
            labels:   proyeccion.map(d => `Año +${d.anio}`),
            datasets: [{
                label:           'Valor de Mercado (€)',
                data:            proyeccion.map(d => d.valor),
                borderColor:     '#00ff88',
                backgroundColor: 'rgba(0,255,136,0.1)',
                borderWidth:     3,
                tension:         0.4,
                fill:            true,
                pointRadius:     5,
                pointBackgroundColor: '#00ff88',
            }],
        },
        options: {
            responsive:          true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks:   { label: (c) => formatoEuro.format(c.raw) },
                    backgroundColor: '#1e1e2f',
                    titleColor:  '#00ff88',
                    bodyColor:   '#fff',
                    borderColor: '#333',
                    borderWidth: 1,
                },
            },
            scales: {
                x: { ticks: { color: '#888' }, grid: { display: false } },
                y: {
                    ticks: { color: '#00ff88', callback: v => (v / 1e6).toFixed(1) + 'M€' },
                    grid:  { color: '#2a2a40' },
                },
            },
        },
    });
}

function dibujarRadar(jugador) {
    const ctx = document.getElementById('statsChart').getContext('2d');
    if (radarInstance) radarInstance.destroy();

    let labels, statsValues;

    if (jugador.best_position === 'GK') {
        labels = ['EST', 'PAR', 'SAQ', 'REF', 'VEL', 'POS'];
        statsValues = [
            jugador.gk_diving      || 0,
            jugador.gk_handling    || 0,
            jugador.gk_kicking     || 0,
            jugador.gk_reflexes    || 0,
            Math.round(((jugador.acceleration || 0) + (jugador.sprint_speed || 0)) / 2),
            jugador.gk_positioning || 0,
        ].map(Math.round);
    } else {
        labels = ['RIT', 'TIR', 'PAS', 'REG', 'DEF', 'FÍS'];
        const pace      = jugador.pace      || ((jugador.acceleration  + jugador.sprint_speed)  / 2) || 50;
        const shooting  = jugador.shooting  || ((jugador.finishing     + jugador.shot_power + jugador.long_shots) / 3) || 50;
        const passing   = jugador.passing   || ((jugador.short_passing + jugador.vision    + jugador.crossing)    / 3) || 50;
        const dribbling = jugador.dribbling || ((jugador.ball_control  + jugador.dribbling + jugador.agility)     / 3) || 50;
        const defending = jugador.defending || ((jugador.defensive_awareness + jugador.standing_tackle) / 2) || 50;
        const physic    = jugador.physic    || ((jugador.strength + jugador.stamina) / 2) || 50;
        statsValues = [pace, shooting, passing, dribbling, defending, physic].map(Math.round);
    }

    radarInstance = new Chart(ctx, {
        type: 'radar',
        data: {
            labels,
            datasets: [{
                label:                'Stats',
                data:                 statsValues,
                backgroundColor:      'rgba(0, 255, 136, 0.2)',
                borderColor:          '#00ff88',
                borderWidth:          2,
                pointBackgroundColor: '#fff',
                pointBorderColor:     '#00ff88',
                pointRadius:          4,
                pointHoverRadius:     6,
            }],
        },
        options: {
            responsive:          true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                r: {
                    min: 0, max: 100,
                    angleLines:  { color: 'rgba(255,255,255,0.1)' },
                    grid:        { color: 'rgba(255,255,255,0.1)' },
                    pointLabels: { color: '#fff', font: { size: 14, weight: 'bold' } },
                    ticks:       { display: false, stepSize: 20 },
                },
            },
        },
    });
}
