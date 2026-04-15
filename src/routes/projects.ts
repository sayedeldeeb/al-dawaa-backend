import { Router } from 'express';
import { readDB, readSingle, writeSingle } from '../data/db';
import { authenticate, requireRole, AuthRequest } from '../middleware/auth';

const router = Router();

function safeRead(file: string): any[] { try { return readDB(file); } catch { return []; } }

function getKpiSummary(projectId: string): any {
  try {
    if (projectId === 'medical-devices') {
      const recs = safeRead('medical_devices.json').filter(r => !r.isDeleted);
      const delivered = recs.filter(r => r.status === 'Delivered');
      const salesValue = Math.round(delivered.reduce((s, r) => s + (r.value || 0), 0));
      return { main: salesValue, mainLabel: 'Sales Value', mainLabelAr: 'قيمة المبيعات', unit: 'SAR' };
    }
    if (projectId === 'yusur') {
      const recs = safeRead('yusur_orders.json').filter(r => !r.isDeleted);
      const inv = safeRead('yusur_invoices.json').filter(r => !r.isDeleted);
      const invValue = Math.round(inv.reduce((s, r) => s + (r.value || 0), 0));
      return { main: recs.length, mainLabel: 'Total Orders', mainLabelAr: 'إجمالي الطلبات', secondary: invValue, secondaryLabel: 'Invoice Value', secondaryLabelAr: 'قيمة الفواتير', unit: 'SAR' };
    }
    const fileMap: Record<string, string> = { 'churned-customer': 'churned_customer.json', 'vip-files': 'vip_files.json', 'high-value': 'high_value.json', 'p2p': 'p2p.json', 'pill-pack': 'pill_pack.json' };
    if (fileMap[projectId]) {
      const recs = safeRead(fileMap[projectId]).filter(r => !r.isDeleted);
      const dispensed = recs.filter(r => r.status === 'Dispensed');
      const netValue = Math.round(dispensed.reduce((s, r) => s + (r.dispensedValue || 0), 0));
      return { main: dispensed.length, mainLabel: 'Invoiced', mainLabelAr: 'مُصروف', secondary: netValue, secondaryLabel: 'Net Value', secondaryLabelAr: 'القيمة الصافية', unit: 'SAR' };
    }
  } catch (e) {}
  return null;
}

// GET all projects with record counts
router.get('/', authenticate, (req, res) => {
  const projects: any[] = readSingle('projects.json') || [];
  const batches: any[] = readDB('upload_batches.json');
  const fileMap: Record<string, string> = {
    'medical-devices': 'medical_devices.json',
    'churned-customer': 'churned_customer.json',
    'vip-files': 'vip_files.json',
    'yusur': 'yusur_orders.json',
    'high-value': 'high_value.json',
    'p2p': 'p2p.json',
    'pill-pack': 'pill_pack.json',
  };
  const enriched = projects.map(p => {
    const lastBatch = batches.filter(b => b.projectId === p.id && b.status === 'done').sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime())[0];
    const file = fileMap[p.id];
    const recordCount = file ? safeRead(file).filter((r: any) => !r.isDeleted).length : 0;
    const kpiSummary = getKpiSummary(p.id);
    // Override VIP Files display name to AL-Dawaa Refill
    const overrides = p.id === 'vip-files' ? { nameEn: 'AL-Dawaa Refill', nameAr: 'إعادة تعبئة الدواء' } : {};
    return { ...p, ...overrides, recordCount, kpiSummary, lastBatch: lastBatch ? { fileName: lastBatch.fileName, uploadedAt: lastBatch.uploadedAt, uploadedBy: lastBatch.uploadedBy, totalRows: lastBatch.totalRows } : null };
  });
  res.json({ success: true, data: enriched });
});

// GET global summary
router.get('/global-summary', authenticate, (req, res) => {
  const cc: any[] = readDB('churned_customer.json');
  const vip: any[] = readDB('vip_files.json');
  const md: any[] = readDB('medical_devices.json');
  const yo: any[] = readDB('yusur_orders.json');
  const yi: any[] = readDB('yusur_invoices.json');

  const totalPrescriptions = cc.length + vip.length + md.length;
  const totalOrders = yo.length;
  const totalValue = [...cc, ...vip].reduce((s, r) => s + (r.dispensedValue || 0), 0) + md.filter(r => r.status === 'Delivered').reduce((s, r) => s + (r.value || 0), 0) + yi.reduce((s, r) => s + (r.value || 0), 0);
  const totalDispensed = cc.filter(r => r.status === 'Dispensed').length + vip.filter(r => r.status === 'Dispensed').length;
  const totalUploaded = cc.length + vip.length;
  const successRate = totalUploaded > 0 ? Math.round((totalDispensed / totalUploaded) * 100) : 0;
  const fulfilled = yo.filter(r => r.status === 'Fulfilled').length;
  const allocated = yo.filter(r => r.status !== 'Unavailable').length;
  const fulfillmentRate = allocated > 0 ? Math.round((fulfilled / allocated) * 100) : 0;
  const basketValue = totalDispensed > 0 ? Math.round(totalValue / (totalDispensed + md.filter(r => r.status === 'Delivered').length)) : 0;

  // per-project success rates for top/bottom
  const projectRates = [
    { id: 'churned-customer', nameEn: 'Churned Customer', nameAr: 'العملاء المتوقفون', rate: cc.length > 0 ? Math.round(cc.filter(r => r.status === 'Dispensed').length / cc.length * 100) : 0 },
    { id: 'vip-files', nameEn: 'VIP Files', nameAr: 'ملفات VIP', rate: vip.length > 0 ? Math.round(vip.filter(r => r.status === 'Dispensed').length / vip.length * 100) : 0 },
    { id: 'yusur', nameEn: 'YUSUR', nameAr: 'يسر', rate: fulfillmentRate },
    { id: 'medical-devices', nameEn: 'Medical Devices', nameAr: 'الأجهزة الطبية', rate: md.length > 0 ? Math.round(md.filter(r => r.status === 'Delivered').length / md.length * 100) : 0 },
  ].sort((a, b) => b.rate - a.rate);

  res.json({ success: true, data: { totalPrescriptions, totalOrders, totalValue: Math.round(totalValue), basketValue, successRate, fulfillmentRate, topProject: projectRates[0], lowestProject: projectRates[projectRates.length - 1] } });
});

// GET single project
router.get('/:id', authenticate, (req, res) => {
  const projects: any[] = readSingle('projects.json') || [];
  const project = projects.find(p => p.id === req.params.id);
  if (!project) return res.status(404).json({ success: false, message: 'Project not found' });
  res.json({ success: true, data: project });
});

// PUT update project
router.put('/:id', authenticate, requireRole('admin'), (req: AuthRequest, res) => {
  const projects: any[] = readSingle('projects.json') || [];
  const idx = projects.findIndex(p => p.id === req.params.id);
  if (idx === -1) return res.status(404).json({ success: false, message: 'Not found' });
  projects[idx] = { ...projects[idx], ...req.body, id: req.params.id };
  writeSingle('projects.json', projects);
  res.json({ success: true, data: projects[idx] });
});

export default router;
