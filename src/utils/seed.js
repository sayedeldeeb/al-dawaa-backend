require('dotenv').config();
const bcrypt = require('bcryptjs');
const db     = require('../config/database');
const genId  = require('./id');

console.log('🌱 Seeding database...');

// ── Default Projects ──────────────────────────────────────────
const projects = [
  { id: 'churned-customer', name_en: 'Churned Customers',  name_ar: 'العملاء المفقودين',     icon: '👤' },
  { id: 'yusur',            name_en: 'YUSUR',              name_ar: 'مشروع يسر',             icon: '🚀' },
  { id: 'medical-devices',  name_en: 'Medical Devices',    name_ar: 'الأجهزة الطبية',        icon: '⚕️' },
  { id: 'high-value',       name_en: 'High Value',         name_ar: 'القيمة العالية',         icon: '💎' },
  { id: 'vip-files',        name_en: 'AL-Dawaa Refill',    name_ar: 'إعادة تعبئة الدواء',    icon: '🔄' },
  { id: 'pill-pack',        name_en: 'Pill Pack',          name_ar: 'الحزمة الدوائية',       icon: '📦' },
  { id: 'p2p',              name_en: 'P2P',                name_ar: 'نقل بين الفروع',        icon: '↔️' },
  { id: 'hybrid-pharmacy',  name_en: 'Hybrid Pharmacy',    name_ar: 'صيدليات هايبرد',        icon: '🏥' },
];

const insertProject = db.prepare(`
  INSERT OR IGNORE INTO projects (id, name_en, name_ar, icon, status)
  VALUES (@id, @name_en, @name_ar, @icon, 'active')
`);

const seedProjects = db.transaction(() => {
  for (const p of projects) insertProject.run(p);
});
seedProjects();
console.log(`✅ ${projects.length} projects seeded`);

// ── Default Users ─────────────────────────────────────────────
const users = [
  { username: 'admin',    password: 'admin123',   fullName: 'Admin User',    fullNameAr: 'مشرف النظام',       role: 'admin'   },
  { username: 'manager1', password: 'admin123',   fullName: 'Branch Manager',fullNameAr: 'مدير الفرع',        role: 'manager' },
  { username: 'viewer1',  password: 'admin123',   fullName: 'Data Viewer',   fullNameAr: 'مستعرض البيانات',   role: 'viewer'  },
];

const insertUser = db.prepare(`
  INSERT OR IGNORE INTO users (id, username, password, full_name, full_name_ar, role)
  VALUES (@id, @username, @password, @fullName, @fullNameAr, @role)
`);

const seedUsers = db.transaction(() => {
  for (const u of users) {
    const hashed = bcrypt.hashSync(u.password, 10);
    insertUser.run({ id: genId(), username: u.username, password: hashed, fullName: u.fullName, fullNameAr: u.fullNameAr, role: u.role });
  }
});
seedUsers();
console.log(`✅ ${users.length} users seeded`);

console.log('\n🎉 Seed complete!');
console.log('👤 Login credentials:');
console.log('   admin    / admin123  (admin)');
console.log('   manager1 / admin123  (manager)');
console.log('   viewer1  / admin123  (viewer)\n');
