const express = require('express');
const cors = require('cors');
const fs = require('fs');
const app = express();
const port = 3000;

app.use(cors());
app.use(express.json());

let db;

async function initDatabase() {
  const initSqlJs = require('sql.js');
  const SQL = await initSqlJs();
  
  if (fs.existsSync('parking.db')) {
    const fileBuffer = fs.readFileSync('parking.db');
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS parking_spots (
      id TEXT PRIMARY KEY,
      name TEXT,
      lng REAL,
      lat REAL,
      type TEXT,
      total INTEGER DEFAULT 100,
      occupied INTEGER DEFAULT 0
    )
  `);

  const count = db.exec("SELECT COUNT(*) as cnt FROM parking_spots");
  if (count[0].values[0][0] === 0) {
    const stmt = db.prepare("INSERT INTO parking_spots (id, name, lng, lat, type, total, occupied) VALUES (?, ?, ?, ?, ?, ?, ?)");
    const seedData = [
      ['B000A8V7F1', '欧亚商都停车场', 125.276, 43.853, 'normal', 200, 85],
      ['B000A8V7F2', '万达广场立体停车场(立体)', 125.303, 43.870, 'stereo', 150, 42],
      ['B000A8V7F3', '欧亚新生活停车场', 125.298, 43.858, 'normal', 180, 110],
      ['B000A8V7F4', '南湖公园停车场', 125.303, 43.849, 'normal', 80, 55],
      ['B000A8V7F5', '桂林路立体车库(立体)', 125.308, 43.868, 'stereo', 60, 18]
    ];
    seedData.forEach(row => stmt.run(row));
    stmt.free();
    saveDatabase();
  }
}

function saveDatabase() {
  const data = db.export();
  const buffer = Buffer.from(data);
  fs.writeFileSync('parking.db', buffer);
}

app.get('/parking/nearby', (req, res) => {
  const { lng, lat, radius = 5000 } = req.query;
  const latDelta = (radius / 111320) * 1.2;
  const lngDelta = (radius / (111320 * Math.cos(lat * Math.PI / 180))) * 1.2;

  const spots = db.exec(`
    SELECT * FROM parking_spots
    WHERE lng BETWEEN ${parseFloat(lng) - lngDelta} AND ${parseFloat(lng) + lngDelta}
    AND lat BETWEEN ${parseFloat(lat) - latDelta} AND ${parseFloat(lat) + latDelta}
  `);

  let result = [];
  if (spots.length > 0 && spots[0].values) {
    result = spots[0].values.map(row => ({
      id: row[0],
      name: row[1],
      lng: row[2],
      lat: row[3],
      type: row[4],
      total: row[5],
      occupied: row[6],
      available: row[5] - row[6]
    }));
  }

  res.json({ status: '1', pois: result });
});

app.post('/parking/book', (req, res) => {
  const { id } = req.body;
  const stmt = db.prepare("SELECT * FROM parking_spots WHERE id = ?");
  stmt.bind([id]);
  let spot = null;
  while (stmt.step()) spot = stmt.getAsObject();
  stmt.free();

  if (!spot) return res.json({ success: false, message: '停车场不存在' });
  if (spot.occupied >= spot.total) return res.json({ success: false, message: '车位已满，无法预约' });

  db.run("UPDATE parking_spots SET occupied = occupied + 1 WHERE id = ?", [id]);
  saveDatabase();
  res.json({ success: true, message: `预约成功！${spot.name}` });
});

// 新增取消预约接口
app.post('/parking/cancel', (req, res) => {
  const { id } = req.body;
  const stmt = db.prepare("SELECT * FROM parking_spots WHERE id = ?");
  stmt.bind([id]);
  let spot = null;
  while (stmt.step()) spot = stmt.getAsObject();
  stmt.free();

  if (!spot) return res.json({ success: false, message: '停车场不存在' });
  if (spot.occupied <= 0) return res.json({ success: false, message: '该车位无预约记录' });

  db.run("UPDATE parking_spots SET occupied = occupied - 1 WHERE id = ?", [id]);
  saveDatabase();
  res.json({ success: true, message: `已取消预约：${spot.name}` });
});

setInterval(() => {
  const results = db.exec("SELECT * FROM parking_spots");
  if (results.length === 0) return;
  const spots = results[0].values.map(row => ({
    id: row[0], name: row[1], lng: row[2], lat: row[3], type: row[4], total: row[5], occupied: row[6]
  }));

  spots.forEach(spot => {
    const hour = new Date().getHours();
    let changeProb = 0.3;
    if ((hour >= 8 && hour <= 9) || (hour >= 17 && hour <= 18)) changeProb = 0.6;

    if (Math.random() < changeProb) {
      if (Math.random() < 0.5 && spot.occupied < spot.total) {
        db.run("UPDATE parking_spots SET occupied = occupied + 1 WHERE id = ?", [spot.id]);
        console.log(`🚗 ${spot.name} 入场一辆，占用：${spot.occupied + 1}/${spot.total}`);
      } else if (spot.occupied > 0) {
        db.run("UPDATE parking_spots SET occupied = occupied - 1 WHERE id = ?", [spot.id]);
        console.log(`🚙 ${spot.name} 离场一辆，占用：${spot.occupied - 1}/${spot.total}`);
      }
    }
  });
  saveDatabase();
}, 30000);

async function startServer() {
  await initDatabase();
  app.listen(port, () => {
    console.log(`🅿️  停车系统后端已启动：http://localhost:${port}`);
    console.log('📡 测试接口：http://localhost:3000/parking/nearby?lng=125.2844&lat=43.8548');
  });
}

startServer().catch(err => {
  console.error('❌ 启动失败:', err);
});