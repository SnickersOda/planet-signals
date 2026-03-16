// ===== GLOBAL STATE =====
const STATE = {
    map: null,
    clusterGroup: null,
    socket: null,
    currentRegion: 'Global',
    selectedLocation: null,
    signals: [],
    chatMessages: [],
    currentTheme: localStorage.getItem('theme') || 'dark',
    signalUsername: `User_${Math.random().toString(36).substr(2, 9).toUpperCase()}`,
    chatUsername: `User_${Math.random().toString(36).substr(2, 9).toUpperCase()}`,
};

// ===== INITIALIZATION =====
function init() {
    initTheme();
    setupSocket();
    setupMap();
    setupEventListeners();
    setupPopupClose();
    updateSignalCount();
    detectAndSetInitialLocation();
    hideLoadingScreen();
}

// ===== THEME SETUP =====
function initTheme() {
    document.documentElement.setAttribute('data-theme', STATE.currentTheme);
    updateThemeIcon();
}

function toggleTheme() {
    STATE.currentTheme = STATE.currentTheme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', STATE.currentTheme);
    localStorage.setItem('theme', STATE.currentTheme);
    updateThemeIcon();
}

function updateThemeIcon() {
    const btn = document.getElementById('themeToggle');
    btn.textContent = STATE.currentTheme === 'dark' ? '☀️' : '🌙';
}

// ===== SOCKET SETUP =====
function setupSocket() {
    STATE.socket = io({
        reconnection: true,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 5000,
        reconnectionAttempts: 5
    });

    STATE.socket.on('connect', () => {
        console.log('Connected to server');
    });

    STATE.socket.on('loadSignals', (signals) => {
        STATE.signals = signals;
        renderSignalsOnMap(signals);
    });

    STATE.socket.on('signalCreated', (signal) => {
        STATE.signals.unshift(signal);
        addSignalToMap(signal);
        updateSignalCount();
        playSignalAnimation(signal.lat, signal.lng);
        showNotification(`Signal from ${signal.city}, ${signal.country}!`, 'success');
    });

    STATE.socket.on('chatMessageCreated', (message) => {
        STATE.chatMessages.unshift(message);
        updateChatPanel();
        showNotification(`New message in ${message.region}!`, 'info');
    });

    STATE.socket.on('messageSent', (data) => {
        if (data.success) {
            clearForm();
        }
    });

    STATE.socket.on('error', (error) => {
        console.error('Socket error:', error);
        showNotification(error, 'error');
    });

    STATE.socket.on('disconnect', () => {
        console.log('Disconnected from server');
    });
}

// ===== MAP SETUP =====
function setupMap() {
    STATE.map = L.map('mapContainer').setView([20, 0], 2);

    // Dark theme tiles
    const tileUrl = STATE.currentTheme === 'dark'
        ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
        : 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png';

    L.tileLayer(tileUrl, {
        attribution: '© OpenStreetMap contributors © CARTO',
        maxZoom: 19,
        minZoom: 2
    }).addTo(STATE.map);

    STATE.clusterGroup = L.markerClusterGroup({
        maxClusterRadius: 50,
        disableClusteringAtZoom: 8
    });
    STATE.map.addLayer(STATE.clusterGroup);

    // Map click to select location
    STATE.map.on('click', (e) => {
        const { lat, lng } = e.latlng;
        selectLocation(lat, lng);
    });

    if (L.Browser.mobile) {
        STATE.map.scrollWheelZoom.disable();
    }
}

// ===== EVENT LISTENERS =====
function setupEventListeners() {
    // Theme toggle
    document.getElementById('themeToggle').addEventListener('click', toggleTheme);

    // Signal form
    document.getElementById('sendSignal').addEventListener('click', sendSignal);
    document.getElementById('signalText').addEventListener('input', (e) => {
        document.getElementById('signalChar').textContent = e.target.value.length;
    });
    document.getElementById('signalUsername').addEventListener('input', (e) => {
        STATE.signalUsername = e.target.value || STATE.signalUsername;
    });

    // Chat form
    document.getElementById('sendChat').addEventListener('click', sendChatMessage);
    document.getElementById('chatText').addEventListener('input', (e) => {
        document.getElementById('chatChar').textContent = e.target.value.length;
    });
    document.getElementById('chatUsername').addEventListener('input', (e) => {
        STATE.chatUsername = e.target.value || STATE.chatUsername;
    });

    // Composer toggles
    document.getElementById('signalToggle').addEventListener('click', () => togglePanel('signal'));
    document.getElementById('chatToggle').addEventListener('click', () => togglePanel('chat'));
    document.getElementById('chatPanelToggle').addEventListener('click', () => togglePanel('chatPanel'));

    // Chat region buttons
    document.querySelectorAll('.region-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            document.querySelectorAll('.region-btn').forEach(b => b.classList.remove('active'));
            e.target.classList.add('active');
            STATE.currentRegion = e.target.dataset.region;
            updateChatPanel();
        });
    });

    // Initialize usernames
    document.getElementById('signalUsername').value = STATE.signalUsername;
    document.getElementById('chatUsername').value = STATE.chatUsername;
}

// ===== REGION + CITY HELPERS =====
function getRegionFromCoordinates(lat, lng) {
    if (lat >= 15 && lat <= 72 && lng >= -170 && lng <= -50) return 'North America';
    if (lat >= -56 && lat <= 13 && lng >= -82 && lng <= -35) return 'South America';
    if (lat >= 35 && lat <= 71 && lng >= -10 && lng <= 40) return 'Europe';
    if (lat >= -35 && lat <= 37 && lng >= -18 && lng <= 52) return 'Africa';
    if (lat >= -10 && lat <= 55 && lng >= 26 && lng <= 145) return 'Asia';
    if (lat >= -47 && lat <= -10 && lng >= 113 && lng <= 180) return 'Oceania';
    return 'Global';
}

function updateRegionLabel(region) {
    const el = document.getElementById('regionLabel');
    if (el) el.textContent = (region || 'Global').toUpperCase();
}

function haversineKm(lat1, lng1, lat2, lng2) {
    const R = 6371;
    const toRad = (d) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
        Math.sin(dLng / 2) * Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

// ===== LOCATION SELECTION =====
function selectLocation(lat, lng) {
    STATE.selectedLocation = { lat, lng };
    const cities = getCityName(lat, lng);
    document.getElementById('locationInfo').innerHTML = `
        <small>📍 ${cities.city}, ${cities.country}</small>
    `;
    showNotification(`Location selected: ${cities.city}`, 'success');
    updateRegionLabel(getRegionFromCoordinates(lat, lng));
}

function getCityName(lat, lng) {
    const regions = {
        'North America': [
            { name: 'New York', country: 'USA', lat: 40.7128, lng: -74.0060 },
            { name: 'Los Angeles', country: 'USA', lat: 34.0522, lng: -118.2437 },
            { name: 'Toronto', country: 'Canada', lat: 43.6532, lng: -79.3832 },
            { name: 'Mexico City', country: 'Mexico', lat: 19.4326, lng: -99.1332 },
        ],
        'South America': [
            { name: 'São Paulo', country: 'Brazil', lat: -23.5505, lng: -46.6333 },
            { name: 'Buenos Aires', country: 'Argentina', lat: -34.6037, lng: -58.3816 },
            { name: 'Lima', country: 'Peru', lat: -12.0464, lng: -77.0428 },
        ],
        'Europe': [
            { name: 'London', country: 'UK', lat: 51.5074, lng: -0.1278 },
            { name: 'Paris', country: 'France', lat: 48.8566, lng: 2.3522 },
            { name: 'Berlin', country: 'Germany', lat: 52.5200, lng: 13.4050 },
            { name: 'Moscow', country: 'Russia', lat: 55.7558, lng: 37.6173 },
        ],
        'Africa': [
            { name: 'Cairo', country: 'Egypt', lat: 30.0444, lng: 31.2357 },
            { name: 'Lagos', country: 'Nigeria', lat: 6.5244, lng: 3.3792 },
        ],
        'Asia': [
            { name: 'Tokyo', country: 'Japan', lat: 35.6762, lng: 139.6503 },
            { name: 'Beijing', country: 'China', lat: 39.9042, lng: 116.4074 },
            { name: 'Dubai', country: 'UAE', lat: 25.2048, lng: 55.2708 },
            { name: 'Singapore', country: 'Singapore', lat: 1.3521, lng: 103.8198 },
        ],
        'Oceania': [
            { name: 'Sydney', country: 'Australia', lat: -33.8688, lng: 151.2093 },
            { name: 'Auckland', country: 'New Zealand', lat: -37.0882, lng: 174.7765 },
        ]
    };

    const allCities = Object.values(regions).flat();
    let nearest = allCities[0];
    let minDist = Infinity;

    allCities.forEach(city => {
        const dist = haversineKm(lat, lng, city.lat, city.lng);
        if (dist < minDist) {
            minDist = dist;
            nearest = city;
        }
    });

    // Avoid "random nearest мегаполис" when point is far (oceans, deserts).
    if (!Number.isFinite(minDist) || minDist > 500) {
        return { name: 'Unknown', country: 'Unknown' };
    }

    return nearest;
}

// ===== INITIAL LOCATION DETECTION =====
async function detectAndSetInitialLocation() {
    updateRegionLabel('Detecting');

    // Prefer browser geolocation (works on HTTPS; Railway provides HTTPS).
    const geo = await tryBrowserGeolocation();
    if (geo) {
        STATE.map.setView([geo.lat, geo.lng], 4);
        selectLocation(geo.lat, geo.lng);
        return;
    }

    // Fallback: IP-based geolocation (best-effort).
    const ipGeo = await tryIpGeolocation();
    if (ipGeo) {
        STATE.map.setView([ipGeo.lat, ipGeo.lng], 4);
        selectLocation(ipGeo.lat, ipGeo.lng);
        showNotification(`Approx location: ${ipGeo.city || 'Unknown'}`, 'info');
        return;
    }

    updateRegionLabel('Global');
}

function tryBrowserGeolocation() {
    return new Promise((resolve) => {
        if (!('geolocation' in navigator)) return resolve(null);

        navigator.geolocation.getCurrentPosition(
            (pos) => resolve({
                lat: pos.coords.latitude,
                lng: pos.coords.longitude
            }),
            () => resolve(null),
            {
                enableHighAccuracy: false,
                timeout: 8000,
                maximumAge: 5 * 60 * 1000
            }
        );
    });
}

async function tryIpGeolocation() {
    try {
        const res = await fetch('https://ipwho.is/', { cache: 'no-store' });
        if (!res.ok) return null;
        const data = await res.json();
        if (!data || data.success === false) return null;
        if (typeof data.latitude !== 'number' || typeof data.longitude !== 'number') return null;
        return {
            lat: data.latitude,
            lng: data.longitude,
            city: data.city,
            country: data.country
        };
    } catch {
        return null;
    }
}

// ===== SEND SIGNAL (MAP) =====
function sendSignal() {
    const text = document.getElementById('signalText').value.trim();
    const username = document.getElementById('signalUsername').value.trim();

    if (!text) {
        showNotification('Message cannot be empty', 'error');
        return;
    }

    if (!STATE.selectedLocation) {
        showNotification('Please click on the map to select location', 'error');
        return;
    }

    STATE.socket.emit('newSignal', {
        lat: STATE.selectedLocation.lat,
        lng: STATE.selectedLocation.lng,
        text,
        username: username || STATE.signalUsername
    });
}

// ===== SEND CHAT MESSAGE =====
function sendChatMessage() {
    const text = document.getElementById('chatText').value.trim();
    const username = document.getElementById('chatUsername').value.trim();

    if (!text) {
        showNotification('Message cannot be empty', 'error');
        return;
    }

    STATE.socket.emit('newChatMessage', {
        text,
        username: username || STATE.chatUsername,
        region: STATE.currentRegion
    });
}

// ===== CLEAR FORM =====
function clearForm() {
    document.getElementById('signalText').value = '';
    document.getElementById('chatText').value = '';
    document.getElementById('signalChar').textContent = '0';
    document.getElementById('chatChar').textContent = '0';
}

// ===== MAP RENDERING =====
function renderSignalsOnMap(signals) {
    STATE.clusterGroup.clearLayers();
    signals.forEach(signal => {
        addSignalToMap(signal);
    });
}

function addSignalToMap(signal) {
    const customIcon = L.divIcon({
        className: 'custom-marker',
        html: `
            <div style="
                width: 12px;
                height: 12px;
                background: radial-gradient(circle, #00E5FF 0%, #00B8D4 100%);
                border-radius: 50%;
                border: 2px solid rgba(0, 229, 255, 0.8);
                box-shadow: 0 0 15px rgba(0, 229, 255, 0.8);
            "></div>
        `,
        iconSize: [12, 12],
        iconAnchor: [6, 6]
    });

    const marker = L.marker([signal.lat, signal.lng], { icon: customIcon });

    marker.on('click', () => {
        showMessageInfo(signal);
    });

    STATE.clusterGroup.addLayer(marker);
}

// ===== SIGNAL ANIMATION =====
function playSignalAnimation(lat, lng) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 200 200');
    svg.setAttribute('width', '200');
    svg.setAttribute('height', '200');
    svg.style.position = 'absolute';
    svg.style.pointerEvents = 'none';

    const point = STATE.map.latLngToContainerPoint([lat, lng]);
    svg.style.left = (point.x - 100) + 'px';
    svg.style.top = (point.y - 100) + 'px';

    const circle1 = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    circle1.setAttribute('cx', '100');
    circle1.setAttribute('cy', '100');
    circle1.setAttribute('r', '0');
    circle1.classList.add('signal-pulse');

    const circle2 = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    circle2.setAttribute('cx', '100');
    circle2.setAttribute('cy', '100');
    circle2.setAttribute('r', '0');
    circle2.classList.add('signal-pulse');
    circle2.style.stroke = '#FF006E';
    circle2.style.opacity = '0.6';

    svg.appendChild(circle1);
    svg.appendChild(circle2);

    document.querySelector('.leaflet-pane.leaflet-overlay-pane').appendChild(svg);

    const anim1 = document.createElementNS('http://www.w3.org/2000/svg', 'animate');
    anim1.setAttribute('attributeName', 'r');
    anim1.setAttribute('from', '0');
    anim1.setAttribute('to', '100');
    anim1.setAttribute('dur', '1.5s');
    anim1.setAttribute('fill', 'freeze');
    circle1.appendChild(anim1);

    const anim2 = document.createElementNS('http://www.w3.org/2000/svg', 'animate');
    anim2.setAttribute('attributeName', 'opacity');
    anim2.setAttribute('from', '1');
    anim2.setAttribute('to', '0');
    anim2.setAttribute('dur', '1.5s');
    anim2.setAttribute('fill', 'freeze');
    circle1.appendChild(anim2);

    const anim3 = document.createElementNS('http://www.w3.org/2000/svg', 'animate');
    anim3.setAttribute('attributeName', 'r');
    anim3.setAttribute('from', '0');
    anim3.setAttribute('to', '100');
    anim3.setAttribute('dur', '1.5s');
    anim3.setAttribute('begin', '0.3s');
    anim3.setAttribute('fill', 'freeze');
    circle2.appendChild(anim3);

    const anim4 = document.createElementNS('http://www.w3.org/2000/svg', 'animate');
    anim4.setAttribute('attributeName', 'opacity');
    anim4.setAttribute('from', '1');
    anim4.setAttribute('to', '0');
    anim4.setAttribute('dur', '1.5s');
    anim4.setAttribute('begin', '0.3s');
    anim4.setAttribute('fill', 'freeze');
    circle2.appendChild(anim4);

    setTimeout(() => svg.remove(), 2000);
}

// ===== MESSAGE INFO POPUP =====
function showMessageInfo(signal) {
    document.getElementById('popupUsername').textContent = escapeHtml(signal.username);
    document.getElementById('popupTime').textContent = new Date(signal.created_at).toLocaleTimeString();
    
    const locationText = signal.city && signal.country 
        ? `<strong>📍 From:</strong> ${signal.city}, ${signal.country}`
        : '<strong>📍 Location:</strong> Unknown';
    document.getElementById('popupLocation').innerHTML = locationText;
    
    document.getElementById('popupText').textContent = signal.text;
    
    const popup = document.getElementById('messagePopup');
    popup.classList.add('active');
}

function hideMessageInfo() {
    document.getElementById('messagePopup').classList.remove('active');
}

// ===== UI SETUP =====
function setupPopupClose() {
    document.getElementById('popupClose').addEventListener('click', hideMessageInfo);
    document.getElementById('messagePopup').addEventListener('click', (e) => {
        if (e.target === document.getElementById('messagePopup')) {
            hideMessageInfo();
        }
    });
}

// ===== CHAT MESSAGE CLICK =====
function updateChatPanel() {
    const chatMessages = document.getElementById('chatMessages');
    let filtered = STATE.chatMessages;

    if (STATE.currentRegion !== 'Global') {
        filtered = STATE.chatMessages.filter(m => m.region === STATE.currentRegion);
    }

    chatMessages.innerHTML = '';

    if (filtered.length === 0) {
        chatMessages.innerHTML = '<div class="chat-placeholder"><span>NO MESSAGES YET</span></div>';
        return;
    }

    filtered.slice(0, 50).forEach(msg => {
        const div = document.createElement('div');
        div.className = 'chat-message';
        const time = new Date(msg.created_at).toLocaleTimeString();
        
        div.innerHTML = `
            <div class="chat-message-header">
                <div class="chat-message-username">${escapeHtml(msg.username)}</div>
                <div class="chat-message-time">${time}</div>
            </div>
            <div class="chat-message-text">${escapeHtml(msg.text)}</div>
        `;
        
        // Добавляю клик для показа инфо
        div.style.cursor = 'pointer';
        div.addEventListener('click', () => {
            showChatInfo(msg);
        });
        
        chatMessages.appendChild(div);
    });
}

function showChatInfo(msg) {
    document.getElementById('popupUsername').textContent = escapeHtml(msg.username);
    document.getElementById('popupTime').textContent = new Date(msg.created_at).toLocaleTimeString();
    
    document.getElementById('popupLocation').innerHTML = `<strong>💬 Region:</strong> ${msg.region}`;
    document.getElementById('popupText').textContent = msg.text;
    
    const popup = document.getElementById('messagePopup');
    popup.classList.add('active');
}

// ===== UI CONTROLS =====
function togglePanel(type) {
    if (type === 'signal') {
        document.getElementById('signalContent').classList.toggle('hidden');
    } else if (type === 'chat') {
        document.getElementById('chatContent').classList.toggle('hidden');
    } else if (type === 'chatPanel') {
        document.querySelector('.chat-content').classList.toggle('hidden');
    }
}

function updateSignalCount() {
    document.getElementById('messageCount').textContent = STATE.signals.length;
}

function hideLoadingScreen() {
    const loading = document.getElementById('loadingScreen');
    loading.classList.add('hidden');
    setTimeout(() => {
        loading.style.display = 'none';
    }, 300);
}

function showNotification(message, type = 'info') {
    const notification = document.createElement('div');
    const bgColor = type === 'error' ? 'rgba(255, 0, 110, 0.2)' : 
                    type === 'success' ? 'rgba(0, 229, 255, 0.2)' : 
                    'rgba(0, 229, 255, 0.1)';
    const borderColor = type === 'error' ? 'rgba(255, 0, 110, 0.5)' :
                        'rgba(0, 229, 255, 0.5)';
    const textColor = type === 'error' ? '#FF006E' : '#00E5FF';

    notification.style.cssText = `
        position: fixed;
        top: 80px;
        left: 50%;
        transform: translateX(-50%);
        background: ${bgColor};
        border: 1px solid ${borderColor};
        color: ${textColor};
        padding: 12px 20px;
        border-radius: 6px;
        font-family: 'Space Mono', monospace;
        font-size: 12px;
        letter-spacing: 0.5px;
        backdrop-filter: blur(10px);
        z-index: 10000;
        animation: slideIn 0.3s ease;
    `;
    notification.textContent = message;
    document.body.appendChild(notification);

    setTimeout(() => {
        notification.style.animation = 'fadeOut 0.3s ease';
        setTimeout(() => notification.remove(), 300);
    }, 3000);
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// ===== INIT =====
document.addEventListener('DOMContentLoaded', init);
