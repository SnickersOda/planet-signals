import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import sqlite3 from 'sqlite3';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
import { v4 as uuidv4 } from 'uuid';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

// Middleware
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

// Database initialization
const dbDir = process.env.DATABASE_DIR
  ? path.resolve(process.env.DATABASE_DIR)
  : path.join(__dirname, 'database');

fs.mkdirSync(dbDir, { recursive: true });

const dbPath = process.env.DATABASE_PATH
  ? path.resolve(process.env.DATABASE_PATH)
  : path.join(dbDir, 'database.db');

const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('Database connection error:', err);
  } else {
    console.log('Connected to SQLite database:', dbPath);
    initializeDatabase();
  }
});

function initializeDatabase() {
  db.run(`
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      text TEXT NOT NULL,
      region TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'signal',
      username TEXT NOT NULL,
      city TEXT,
      country TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `, (err) => {
    if (err) console.error('Table creation error:', err);
  });
}

// Utility function to determine region from coordinates
function getRegionFromCoordinates(lat, lng) {
  if (lat >= 15 && lat <= 72 && lng >= -170 && lng <= -50) {
    return 'North America';
  } else if (lat >= -56 && lat <= 13 && lng >= -82 && lng <= -35) {
    return 'South America';
  } else if (lat >= 35 && lat <= 71 && lng >= -10 && lng <= 40) {
    return 'Europe';
  } else if (lat >= -35 && lat <= 37 && lng >= -18 && lng <= 52) {
    return 'Africa';
  } else if (lat >= -10 && lat <= 55 && lng >= 26 && lng <= 145) {
    return 'Asia';
  } else if (lat >= -47 && lat <= -10 && lng >= 113 && lng <= 180) {
    return 'Oceania';
  }
  return 'Global';
}

// Simple geocoding data - major cities with coordinates
const CITIES_DATA = {
  'North America': [
    { name: 'New York', country: 'USA', lat: 40.7128, lng: -74.0060 },
    { name: 'Los Angeles', country: 'USA', lat: 34.0522, lng: -118.2437 },
    { name: 'Chicago', country: 'USA', lat: 41.8781, lng: -87.6298 },
    { name: 'Toronto', country: 'Canada', lat: 43.6532, lng: -79.3832 },
    { name: 'Mexico City', country: 'Mexico', lat: 19.4326, lng: -99.1332 },
  ],
  'South America': [
    { name: 'São Paulo', country: 'Brazil', lat: -23.5505, lng: -46.6333 },
    { name: 'Buenos Aires', country: 'Argentina', lat: -34.6037, lng: -58.3816 },
    { name: 'Lima', country: 'Peru', lat: -12.0464, lng: -77.0428 },
    { name: 'Bogotá', country: 'Colombia', lat: 4.7110, lng: -74.0721 },
  ],
  'Europe': [
    { name: 'London', country: 'UK', lat: 51.5074, lng: -0.1278 },
    { name: 'Paris', country: 'France', lat: 48.8566, lng: 2.3522 },
    { name: 'Berlin', country: 'Germany', lat: 52.5200, lng: 13.4050 },
    { name: 'Moscow', country: 'Russia', lat: 55.7558, lng: 37.6173 },
    { name: 'Madrid', country: 'Spain', lat: 40.4168, lng: -3.7038 },
  ],
  'Africa': [
    { name: 'Cairo', country: 'Egypt', lat: 30.0444, lng: 31.2357 },
    { name: 'Lagos', country: 'Nigeria', lat: 6.5244, lng: 3.3792 },
    { name: 'Johannesburg', country: 'South Africa', lat: -26.2023, lng: 28.0436 },
    { name: 'Nairobi', country: 'Kenya', lat: -1.2921, lng: 36.8219 },
  ],
  'Asia': [
    { name: 'Tokyo', country: 'Japan', lat: 35.6762, lng: 139.6503 },
    { name: 'Beijing', country: 'China', lat: 39.9042, lng: 116.4074 },
    { name: 'Hong Kong', country: 'China', lat: 22.3193, lng: 114.1694 },
    { name: 'Mumbai', country: 'India', lat: 19.0760, lng: 72.8777 },
    { name: 'Bangkok', country: 'Thailand', lat: 13.7563, lng: 100.5018 },
    { name: 'Singapore', country: 'Singapore', lat: 1.3521, lng: 103.8198 },
    { name: 'Dubai', country: 'UAE', lat: 25.2048, lng: 55.2708 },
  ],
  'Oceania': [
    { name: 'Sydney', country: 'Australia', lat: -33.8688, lng: 151.2093 },
    { name: 'Melbourne', country: 'Australia', lat: -37.8136, lng: 144.9631 },
    { name: 'Auckland', country: 'New Zealand', lat: -37.0882, lng: 174.7765 },
  ]
};

// Find nearest city and country
function findNearestCity(lat, lng) {
  const region = getRegionFromCoordinates(lat, lng);
  const cities = CITIES_DATA[region] || [];
  
  if (cities.length === 0) {
    return { city: 'Unknown', country: 'Unknown' };
  }

  let nearest = cities[0];
  let minDistance = Infinity;

  const haversineKm = (lat1, lng1, lat2, lng2) => {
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
  };

  cities.forEach(city => {
    const distance = haversineKm(lat, lng, city.lat, city.lng);
    if (distance < minDistance) {
      minDistance = distance;
      nearest = city;
    }
  });

  // If point is far from all "major cities", do not lie.
  if (!Number.isFinite(minDistance) || minDistance > 500) {
    return { city: 'Unknown', country: 'Unknown' };
  }

  return { city: nearest.name, country: nearest.country };
}

// REST API endpoints

app.get('/healthz', (_req, res) => {
  res.status(200).json({ ok: true });
});

// Get all signals (map only)
app.get('/api/signals', (req, res) => {
  db.all(
    "SELECT * FROM messages WHERE type = 'signal' ORDER BY created_at DESC LIMIT 1000",
    [],
    (err, rows) => {
      if (err) {
        res.status(500).json({ error: 'Database error' });
        return;
      }
      res.json(rows || []);
    }
  );
});

// Get chat messages by region
app.get('/api/chat/:region', (req, res) => {
  const { region } = req.params;
  db.all(
    "SELECT * FROM messages WHERE type = 'chat' AND region = ? ORDER BY created_at DESC LIMIT 100",
    [region],
    (err, rows) => {
      if (err) {
        res.status(500).json({ error: 'Database error' });
        return;
      }
      res.json(rows || []);
    }
  );
});

// Get stats
app.get('/api/stats', (req, res) => {
  db.get(
    "SELECT COUNT(*) as signals FROM messages WHERE type = 'signal'",
    [],
    (err, row) => {
      if (err) {
        res.status(500).json({ error: 'Database error' });
        return;
      }
      res.json({ signals: row?.signals || 0 });
    }
  );
});

// Socket.IO event handlers
io.on('connection', (socket) => {
  console.log('New client connected:', socket.id);

  // Send existing signals to new client
  db.all(
    "SELECT * FROM messages WHERE type = 'signal' ORDER BY created_at DESC LIMIT 500",
    [],
    (err, rows) => {
      if (!err && rows) {
        socket.emit('loadSignals', rows);
      }
    }
  );

  // Handle new signal (map click)
  socket.on('newSignal', (data) => {
    const { lat, lng, text, username } = data;

    if (!text || text.trim().length === 0 || !username || username.trim().length === 0) {
      socket.emit('error', 'Message text and username are required');
      return;
    }

    if (typeof lat !== 'number' || typeof lng !== 'number') {
      socket.emit('error', 'Invalid coordinates');
      return;
    }

    const id = uuidv4();
    const region = getRegionFromCoordinates(lat, lng);
    const timestamp = new Date().toISOString();
    const { city, country } = findNearestCity(lat, lng);

    db.run(
      "INSERT INTO messages (id, lat, lng, text, region, type, username, city, country, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [id, lat, lng, text, region, 'signal', username, city, country, timestamp],
      (err) => {
        if (err) {
          console.error('Insert error:', err);
          socket.emit('error', 'Failed to save message');
          return;
        }

        const messageObject = {
          id, lat, lng, text, region, type: 'signal',
          username, city, country, created_at: timestamp
        };

        // Broadcast signal to all clients (only for map)
        io.emit('signalCreated', messageObject);
        socket.emit('messageSent', { success: true, id });
      }
    );
  });

  // Handle new chat message
  socket.on('newChatMessage', (data) => {
    const { text, username, region } = data;

    if (!text || text.trim().length === 0 || !username || username.trim().length === 0) {
      socket.emit('error', 'Message text and username are required');
      return;
    }

    const id = uuidv4();
    const timestamp = new Date().toISOString();

    db.run(
      "INSERT INTO messages (id, lat, lng, text, region, type, username, city, country, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [id, 0, 0, text, region, 'chat', username, null, null, timestamp],
      (err) => {
        if (err) {
          console.error('Insert error:', err);
          socket.emit('error', 'Failed to save message');
          return;
        }

        const messageObject = {
          id, lat: 0, lng: 0, text, region,
          type: 'chat', username, city: null, country: null,
          created_at: timestamp
        };

        // Broadcast chat only to people viewing that region
        io.emit('chatMessageCreated', messageObject);
        socket.emit('messageSent', { success: true, id });
      }
    );
  });

  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);
  });
});

// Start server
const PORT = process.env.PORT || 3000;
httpServer.listen(PORT, () => {
  console.log(`
╔═══════════════════════════════════╗
║     PLANET SIGNALS v2.0 ACTIVE   ║
║     Server running on port ${PORT}     ║
║   Dark/Light Theme + City Detect  ║
╚═══════════════════════════════════╝
  `);
});
