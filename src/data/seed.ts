import { writeDB, writeSingle } from './db';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';

const hash = (pw: string) => bcrypt.hashSync(pw, 10);

// ── USERS ─────────────────────────────────────────────────────────────────
const users = [
  { id: uuidv4(), username: 'admin', password: hash('admin123'), fullName: 'Admin User', fullNameAr: 'مشرف النظام', role: 'admin', email: 'admin@aldawaa.com', isActive: true, createdAt: new Date().toISOString() },
  { id: uuidv4(), username: 'manager1', password: hash('manager123'), fullName: 'Ahmed Al-Rashid', fullNameAr: 'أحمد الراشد', role: 'manager', email: 'ahmed@aldawaa.com', isActive: true, createdAt: new Date().toISOString() },
  { id: uuidv4(), username: 'viewer1', password: hash('viewer123'), fullName: 'Sara Mohammed', fullNameAr: 'سارة محمد', role: 'viewer', email: 'sara@aldawaa.com', isActive: true, createdAt: new Date().toISOString() },
];
writeDB('users.json', users);

// ── PROJECTS ──────────────────────────────────────────────────────────────
const projects = [
  { id: 'medical-devices', nameEn: 'Medical Devices', nameAr: 'الأجهزة الطبية', descriptionEn: 'Tracks medical equipment sales including beds, wheelchairs and mattresses', descriptionAr: 'يتتبع مبيعات المعدات الطبية بما في ذلك الأسرة والكراسي المتحركة والمراتب', icon: '🏥', color: '#3b82f6', isActive: true, displayOrder: 1, primaryKpi: 'delivered_count', lastUpdatedAt: new Date().toISOString(), lastUpdatedBy: 'admin' },
  { id: 'yusur', nameEn: 'YUSUR', nameAr: 'يسر', descriptionEn: 'Tracks pharmacy system orders and fulfilment performance', descriptionAr: 'يتتبع طلبات نظام الصيدلية وأداء التنفيذ', icon: '💊', color: '#10b981', isActive: true, displayOrder: 2, primaryKpi: 'fulfillment_rate', lastUpdatedAt: new Date().toISOString(), lastUpdatedBy: 'admin' },
  { id: 'churned-customer', nameEn: 'Churned Customer', nameAr: 'العملاء المتوقفون', descriptionEn: 'Tracks prescriptions sent to pharmacies and dispensing performance', descriptionAr: 'يتتبع الوصفات الطبية المرسلة إلى الصيدليات وأداء الصرف', icon: '📋', color: '#f59e0b', isActive: true, displayOrder: 3, primaryKpi: 'success_rate', lastUpdatedAt: new Date().toISOString(), lastUpdatedBy: 'admin' },
  { id: 'vip-files', nameEn: 'VIP Files', nameAr: 'ملفات VIP', descriptionEn: 'Premium prescription tracking for high-value patients', descriptionAr: 'تتبع الوصفات الطبية المميزة للمرضى ذوي القيمة العالية', icon: '⭐', color: '#8b5cf6', isActive: true, displayOrder: 4, primaryKpi: 'success_rate', lastUpdatedAt: new Date().toISOString(), lastUpdatedBy: 'admin' },
  { id: 'p2p', nameEn: 'P2P', nameAr: 'نقل بين الفروع', descriptionEn: 'Peer-to-peer transfer tracking between branches', descriptionAr: 'تتبع التحويلات بين الفروع', icon: '🔄', color: '#ef4444', isActive: true, displayOrder: 5, primaryKpi: 'transfer_rate', lastUpdatedAt: new Date().toISOString(), lastUpdatedBy: 'admin' },
  { id: 'pill-pack', nameEn: 'Pill Pack', nameAr: 'الحزمة الدوائية', descriptionEn: 'Pill pack dispensing performance monitoring', descriptionAr: 'مراقبة أداء صرف الحزم الدوائية', icon: '💉', color: '#06b6d4', isActive: true, displayOrder: 6, primaryKpi: 'pack_fulfillment_rate', lastUpdatedAt: new Date().toISOString(), lastUpdatedBy: 'admin' },
  { id: 'high-value', nameEn: 'High Value', nameAr: 'القيمة العالية', descriptionEn: 'High-value prescription management and tracking', descriptionAr: 'إدارة وتتبع الوصفات الطبية عالية القيمة', icon: '💎', color: '#d97706', isActive: true, displayOrder: 7, primaryKpi: 'value_success_rate', lastUpdatedAt: new Date().toISOString(), lastUpdatedBy: 'admin' },
];
writeSingle('projects.json', projects);

// ── GENERATE MEDICAL DEVICES DATA ──────────────────────────────────────────
const deviceTypes = ['Medical Bed', 'Wheelchair', 'Medical Mattress', 'Walking Aid', 'CPAP Machine', 'Oxygen Concentrator'];
const deviceTypesAr = ['سرير طبي', 'كرسي متحرك', 'مرتبة طبية', 'مساعد مشي', 'جهاز ضغط إيجابي', 'مركز أكسجين'];
const categories = ['Mobility Aids', 'Sleep Therapy', 'Respiratory', 'Home Care'];
const statusList = ['Delivered', 'Out for Delivery', 'Processing', 'Pending', 'Cancelled'];
const regions = ['Riyadh', 'Jeddah', 'Dammam', 'Mecca', 'Medina', 'Tabuk', 'Abha'];
const regionsAr = ['الرياض', 'جدة', 'الدمام', 'مكة المكرمة', 'المدينة المنورة', 'تبوك', 'أبها'];

function rnd(arr: any[]) { return arr[Math.floor(Math.random() * arr.length)]; }
function rndNum(min: number, max: number) { return Math.round(min + Math.random() * (max - min)); }
function rndDate(daysBack: number) {
  const d = new Date();
  d.setDate(d.getDate() - Math.floor(Math.random() * daysBack));
  return d.toISOString().split('T')[0];
}

const medicalDevices = Array.from({ length: 400 }, (_, i) => {
  const typeIdx = Math.floor(Math.random() * deviceTypes.length);
  const regionIdx = Math.floor(Math.random() * regions.length);
  const status = rnd(statusList);
  const value = rndNum(500, 8000);
  return {
    id: uuidv4(), rxNumber: `MD-${String(i + 1001).padStart(5, '0')}`,
    deviceType: deviceTypes[typeIdx], deviceTypeAr: deviceTypesAr[typeIdx],
    category: rnd(categories), status,
    prescriptionDate: rndDate(180), deliveryDate: status === 'Delivered' ? rndDate(30) : null,
    patientId: `P${rndNum(10000, 99999)}`, value,
    region: regions[regionIdx], regionAr: regionsAr[regionIdx],
    pharmacyCode: `PH${rndNum(100, 999)}`, supervisor: rnd(['Ahmad', 'Mohammed', 'Khalid', 'Saad']),
    stockQty: rndNum(0, 50), batchId: 'seed-batch-1',
  };
});
writeDB('medical_devices.json', medicalDevices);

// ── CHURNED CUSTOMER DATA ──────────────────────────────────────────────────
const pharmacies = ['Al-Nakheel Pharmacy', 'Al-Rawabi Pharmacy', 'Nahdi Medical', 'Al-Dawaa Pharmacy', 'Dawaa Plus', 'Care Pharmacy', 'Al-Riyadh Pharmacy'];
const pharmaciesAr = ['صيدلية النخيل', 'صيدلية الروابي', 'نهدي الطبية', 'صيدلية الدواء', 'دواء بلس', 'صيدلية كير', 'صيدلية الرياض'];
const supervisors = ['Mohammed Al-Ghamdi', 'Khalid Al-Otaibi', 'Ahmad Al-Zahrani', 'Fahad Al-Dosari', 'Omar Al-Harbi'];
const districts = ['Al-Malaz', 'Al-Olaya', 'Al-Naseem', 'Al-Rawdah', 'Al-Shifa', 'Al-Aziziyah'];
const churnedStatuses = ['Dispensed', 'Not Dispensed', 'Partially Dispensed', 'Expired'];

const churnedCustomer = Array.from({ length: 600 }, (_, i) => {
  const pharmIdx = Math.floor(Math.random() * pharmacies.length);
  const regionIdx = Math.floor(Math.random() * regions.length);
  const status = rnd(churnedStatuses);
  const totalValue = rndNum(200, 3000);
  const dispensedValue = status === 'Dispensed' ? totalValue : status === 'Partially Dispensed' ? Math.round(totalValue * 0.6) : 0;
  return {
    id: uuidv4(), rxNumber: `CC-${String(i + 2001).padStart(5, '0')}`,
    pharmacy: pharmacies[pharmIdx], pharmacyAr: pharmaciesAr[pharmIdx],
    supervisor: rnd(supervisors), senior: rnd(['Senior A', 'Senior B', 'Senior C']),
    district: rnd(districts), region: regions[regionIdx], regionAr: regionsAr[regionIdx],
    uploadDate: rndDate(120), dispensingDate: status === 'Dispensed' ? rndDate(60) : null,
    status, totalValue, dispensedValue,
    patientId: `P${rndNum(10000, 99999)}`, batchId: 'seed-batch-1',
    drugName: rnd(['Metformin', 'Lisinopril', 'Atorvastatin', 'Omeprazole', 'Amlodipine']),
  };
});
writeDB('churned_customer.json', churnedCustomer);

// ── VIP FILES (same structure, smaller dataset) ────────────────────────────
const vipFiles = Array.from({ length: 200 }, (_, i) => {
  const pharmIdx = Math.floor(Math.random() * pharmacies.length);
  const regionIdx = Math.floor(Math.random() * regions.length);
  const status = Math.random() > 0.25 ? 'Dispensed' : rnd(['Not Dispensed', 'Partially Dispensed']);
  const totalValue = rndNum(2000, 15000);
  const dispensedValue = status === 'Dispensed' ? totalValue : status === 'Partially Dispensed' ? Math.round(totalValue * 0.7) : 0;
  return {
    id: uuidv4(), rxNumber: `VIP-${String(i + 3001).padStart(5, '0')}`,
    pharmacy: pharmacies[pharmIdx], pharmacyAr: pharmaciesAr[pharmIdx],
    supervisor: rnd(supervisors), senior: rnd(['Senior A', 'Senior B', 'Senior C']),
    district: rnd(districts), region: regions[regionIdx], regionAr: regionsAr[regionIdx],
    uploadDate: rndDate(90), dispensingDate: status === 'Dispensed' ? rndDate(45) : null,
    status, totalValue, dispensedValue,
    patientId: `VP${rndNum(1000, 9999)}`, batchId: 'seed-batch-1',
    vipCategory: rnd(['Platinum', 'Gold', 'Silver']),
    drugName: rnd(['Insulin Glargine', 'Adalimumab', 'Rituximab', 'Trastuzumab', 'Bevacizumab']),
  };
});
writeDB('vip_files.json', vipFiles);

// ── YUSUR ORDERS ───────────────────────────────────────────────────────────
const failureReasons = ['Other Reason', 'Branch Closed', 'Technical Issue', 'Cancelled by Provider', 'Timeout'];
const yusurStatuses = ['Fulfilled', 'Unavailable', 'Allocated', 'Failed - Other Reason', 'Failed - Branch Closed', 'Failed - Technical Issue', 'Failed - Cancelled by Provider', 'Failed - Timeout'];

const yusurOrders = Array.from({ length: 800 }, (_, i) => {
  const pharmIdx = Math.floor(Math.random() * pharmacies.length);
  const regionIdx = Math.floor(Math.random() * regions.length);
  const rand = Math.random();
  let status: string;
  if (rand < 0.55) status = 'Fulfilled';
  else if (rand < 0.65) status = 'Unavailable';
  else if (rand < 0.68) status = 'Allocated';
  else status = `Failed - ${rnd(failureReasons)}`;
  return {
    id: uuidv4(), orderNumber: `YS-${String(i + 4001).padStart(5, '0')}`,
    pharmacy: pharmacies[pharmIdx], pharmacyAr: pharmaciesAr[pharmIdx],
    region: regions[regionIdx], regionAr: regionsAr[regionIdx],
    district: rnd(districts), orderDate: rndDate(90),
    status, failureReason: status.startsWith('Failed') ? status.replace('Failed - ', '') : null,
    batchId: 'seed-batch-1', value: rndNum(100, 2000),
  };
});
writeDB('yusur_orders.json', yusurOrders);

// ── YUSUR INVOICES ─────────────────────────────────────────────────────────
const yusurInvoices = Array.from({ length: 350 }, (_, i) => ({
  id: uuidv4(), invoiceNumber: `INV-${String(i + 5001).padStart(5, '0')}`,
  pharmacy: rnd(pharmacies), region: rnd(regions), invoiceDate: rndDate(90),
  value: rndNum(500, 10000), itemCount: rndNum(1, 20), batchId: 'seed-batch-1',
}));
writeDB('yusur_invoices.json', yusurInvoices);

// ── UPLOAD BATCHES ──────────────────────────────────────────────────────────
const batches = [
  { id: 'seed-batch-1', projectId: 'medical-devices', uploadedBy: 'admin', fileName: 'medical_devices_march_2026.xlsx', uploadMode: 'replace', status: 'done', totalRows: 400, validRows: 400, errorRows: 0, uploadedAt: new Date(Date.now() - 86400000 * 2).toISOString() },
  { id: 'seed-batch-2', projectId: 'churned-customer', uploadedBy: 'admin', fileName: 'churned_jan_mar_2026.xlsx', uploadMode: 'replace', status: 'done', totalRows: 600, validRows: 600, errorRows: 0, uploadedAt: new Date(Date.now() - 86400000 * 1).toISOString() },
  { id: 'seed-batch-3', projectId: 'yusur', uploadedBy: 'admin', fileName: 'yusur_orders_march.xlsx', uploadMode: 'replace', status: 'done', totalRows: 800, validRows: 800, errorRows: 0, uploadedAt: new Date(Date.now() - 3600000 * 5).toISOString() },
  { id: 'seed-batch-4', projectId: 'vip-files', uploadedBy: 'manager1', fileName: 'vip_files_q1_2026.xlsx', uploadMode: 'append', status: 'done', totalRows: 200, validRows: 200, errorRows: 0, uploadedAt: new Date(Date.now() - 86400000 * 3).toISOString() },
];
writeDB('upload_batches.json', batches);

// ── AUDIT LOGS ──────────────────────────────────────────────────────────────
const auditLogs = [
  { id: uuidv4(), userId: 'admin', action: 'UPLOAD', resource: 'medical-devices', detail: 'Uploaded medical_devices_march_2026.xlsx (400 rows)', createdAt: new Date(Date.now() - 86400000 * 2).toISOString() },
  { id: uuidv4(), userId: 'admin', action: 'UPLOAD', resource: 'churned-customer', detail: 'Uploaded churned_jan_mar_2026.xlsx (600 rows)', createdAt: new Date(Date.now() - 86400000 * 1).toISOString() },
  { id: uuidv4(), userId: 'admin', action: 'UPLOAD', resource: 'yusur', detail: 'Uploaded yusur_orders_march.xlsx (800 rows)', createdAt: new Date(Date.now() - 3600000 * 5).toISOString() },
  { id: uuidv4(), userId: 'manager1', action: 'EXPORT', resource: 'churned-customer', detail: 'Exported filtered data as Excel', createdAt: new Date(Date.now() - 3600000 * 2).toISOString() },
  { id: uuidv4(), userId: 'admin', action: 'LOGIN', resource: 'auth', detail: 'Admin logged in from 192.168.1.1', createdAt: new Date(Date.now() - 3600000 * 1).toISOString() },
];
writeDB('audit_logs.json', auditLogs);

// ── NOTES ───────────────────────────────────────────────────────────────────
writeDB('notes.json', [
  { id: uuidv4(), projectId: 'churned-customer', content: 'Al-Rawabi Pharmacy showed a 15% drop this week — follow up with supervisor.', author: 'manager1', authorName: 'Ahmed Al-Rashid', createdAt: new Date(Date.now() - 3600000 * 8).toISOString(), isResolved: false },
  { id: uuidv4(), projectId: 'medical-devices', content: 'CPAP Machine stock critically low in Riyadh region (12 units). Reorder needed.', author: 'admin', authorName: 'Admin User', createdAt: new Date(Date.now() - 86400000 * 1).toISOString(), isResolved: false },
]);

console.log('✅ Seed data generated successfully!');
console.log(`   Users: ${users.length}`);
console.log(`   Projects: ${projects.length}`);
console.log(`   Medical Devices records: ${medicalDevices.length}`);
console.log(`   Churned Customer records: ${churnedCustomer.length}`);
console.log(`   VIP Files records: ${vipFiles.length}`);
console.log(`   YUSUR Orders: ${yusurOrders.length}`);
console.log(`   YUSUR Invoices: ${yusurInvoices.length}`);
