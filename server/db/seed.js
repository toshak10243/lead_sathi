// Creates one sample business + owner login so you can open the dashboard.
// Usage: npm run db:seed   →  login: owner@suryaurja.in / solar123
import bcrypt from 'bcryptjs';
import { pool, one } from '../src/db.js';
import { addSamples } from './samples.js';

const KB = `Business: Surya Urja Solutions, Jaipur (Rajasthan). Rooftop solar — घर और commercial।
Service area: Jaipur, Ajmer, Sikar, Alwar, Tonk, Dausa (100 km तक)।
Packages (on-grid, installation के साथ, subsidy से पहले):
- 2 kW: ₹1,30,000 (बिल ₹1,200–2,000)
- 3 kW: ₹1,85,000 (बिल ₹2,000–3,500, सबसे popular)
- 5 kW: ₹2,90,000 (बिल ₹3,500–6,000)
- Commercial 10 kW+: site visit के बाद quote
PM Surya Ghar subsidy: 1 kW ₹30,000 · 2 kW ₹60,000 · 3 kW+ ₹78,000 (paperwork हम करते हैं)
EMI: 0% down payment, 5 साल तक। Warranty: panels 25 साल, inverter 8 साल।
Installation 10–15 दिन में। Site survey free, 48 घंटे में। Office 10am–7pm, Sunday बंद।`;

const biz = await one(
  `INSERT INTO businesses (name, industry, city, owner_name, owner_phone, owner_email)
   VALUES ('Surya Urja Solutions','solar','Jaipur','Vikram Singh','919829000000','owner@suryaurja.in')
   RETURNING id, widget_key`);
await pool.query(`INSERT INTO knowledge_base (business_id, content) VALUES ($1,$2)`, [biz.id, KB]);
await pool.query(
  `INSERT INTO users (business_id, name, email, password_hash, role) VALUES ($1,'Vikram Singh','owner@suryaurja.in',$2,'owner')`,
  [biz.id, await bcrypt.hash('solar123', 10)]);
await pool.query(
  `INSERT INTO channels (business_id, type, status, display_name) VALUES ($1,'website','connected','Website chat')`,
  [biz.id]);

await addSamples();
console.log('✓ Seeded. Login: owner@suryaurja.in / solar123');
console.log('  Website widget key:', biz.widget_key);
await pool.end();
