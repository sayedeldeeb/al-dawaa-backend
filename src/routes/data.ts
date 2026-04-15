import { Router } from 'express';
import { readDB, writeDB } from '../data/db';
import { authenticate, requireRole, AuthRequest } from '../middleware/auth';
import { v4 as uuidv4 } from 'uuid';

const router = Router();

const DB_MAP: Record<string, string> = {
  'medical-devices': 'medical_devices.json',
  'churned-customer': 'churned_customer.json',
  'hybrid-pharmacy': 'churned_customer.json',   // same source — pharmacy view
  'vip-files': 'vip_files.json',
  'yusur': 'yusur_orders.json',
  'yusur-invoices': 'yusur_invoices.json',
  'p2p': 'p2p.json',
  'pill-pack': 'pill_pack.json',
  'high-value': 'high_value.json',
};

// ── Column helpers ────────────────────────────────────────────────────────────

/** Get a field value trying exact key, Title-case, and case-insensitive scan */
function rowVal(r: any, ...keys: string[]): any {
  for (const key of keys) {
    if (r[key] !== undefined && r[key] !== null && r[key] !== '') return r[key];
    const tc = key.charAt(0).toUpperCase() + key.slice(1);
    if (r[tc] !== undefined && r[tc] !== null && r[tc] !== '') return r[tc];
    const lk = key.toLowerCase();
    const found = Object.keys(r).find(k => k.toLowerCase() === lk);
    if (found && r[found] !== undefined && r[found] !== null) return r[found];
  }
  return undefined;
}

/** Convert Excel serial date (number) → 'YYYY-MM-DD' string */
function excelSerialToDate(serial: any): string {
  if (typeof serial !== 'number' || serial <= 0) return String(serial || '');
  // Excel epoch offset from Unix: 25569 days; correct for Excel's Feb-29-1900 bug
  const utcMs = (serial - 25569) * 86400 * 1000;
  return new Date(utcMs).toISOString().substring(0, 10);
}

/** Detect if a record came from a real Churned Customer Excel upload (not seed data) */
function isRealChurnedRow(r: any): boolean {
  return 'Net Value' in r || 'Branch' in r || 'Refill Date' in r || 'Generic Name' in r;
}

/**
 * Normalize a churned-customer row so all downstream code can use
 * consistent lowercase aliases regardless of upload format.
 *
 * Real upload format  → 'Net Value', 'Region', 'Senior', 'Branch', 'Refill Date'
 * Seed / standard fmt → 'dispensedValue', 'region', 'senior', 'pharmacy', 'uploadDate'
 */
function normalizeChurned(r: any): any {
  if (!isRealChurnedRow(r)) {
    // Already in standard format (seed data)
    return { ...r, _nv: r.dispensedValue || 0, _date: r.uploadDate || '', _region: r.region || '', _senior: r.senior || '', _supervisor: r.supervisor || '', _district: r.district || '', _pharmacy: r.pharmacy || '' };
  }
  const refillRaw = r['Refill Date'];
  return {
    ...r,
    _nv:         typeof r['Net Value'] === 'number' ? r['Net Value'] : 0,
    _date:       typeof refillRaw === 'number' ? excelSerialToDate(refillRaw) : String(refillRaw || ''),
    _region:     String(r['Region']     || r['region']     || 'Unknown'),
    _senior:     String(r['Senior']     || r['senior']     || 'Unknown'),
    _supervisor: String(r['Supervisor'] || r['supervisor'] || 'Unknown'),
    _district:   String(r['District']  || r['district']   || 'Unknown'),
    _pharmacy:   String(r['Branch']    || r['License']    || r['pharmacy'] || 'Unknown'),
  };
}

function applyFilters(records: any[], filters: any) {
  let result = records.filter(r => !r.isDeleted);
  if (filters.dateFrom || filters.dateTo) {
    result = result.filter(r => {
      // Prioritise 'Refill Date' (churned) then fallback to other date fields
      const raw = rowVal(r, 'Refill Date', 'uploadDate', 'prescriptionDate', 'orderDate', 'invoiceDate');
      const d = typeof raw === 'number' ? excelSerialToDate(raw) : String(raw || '');
      if (!d) return true;                                    // no date — keep row
      if (filters.dateFrom && d < filters.dateFrom) return false;
      if (filters.dateTo   && d > filters.dateTo)   return false;
      return true;
    });
  }
  if (filters.search) {
    const s = filters.search.toLowerCase();
    result = result.filter(r => JSON.stringify(r).toLowerCase().includes(s));
  }
  if (filters.columns && typeof filters.columns === 'object') {
    for (const [key, vals] of Object.entries(filters.columns as Record<string, string[]>)) {
      if (vals && (vals as string[]).length > 0) {
        result = result.filter(r => {
          const v = rowVal(r, key);
          return v !== undefined && (vals as string[]).includes(String(v));
        });
      }
    }
  }
  return result;
}

// GET records with filters + pagination
router.get('/:projectId/records', authenticate, (req, res) => {
  const { projectId } = req.params;
  const dbFile = DB_MAP[projectId];
  if (!dbFile) return res.status(404).json({ success: false, message: 'Project not found' });
  const records: any[] = readDB(dbFile);
  const filters = req.query.filters ? JSON.parse(req.query.filters as string) : {};
  const page     = parseInt(req.query.page     as string) || 1;
  const pageSize = parseInt(req.query.pageSize as string) || 50;

  // For churned-customer with real-upload format, normalize before filter + display
  let working = records;
  if (['churned-customer','hybrid-pharmacy'].includes(projectId) && records.length > 0 && isRealChurnedRow(records[0])) {
    working = records.map(r => {
      const n = normalizeChurned(r);
      return {
        id:           r['ID'] ?? r.id,
        batchId:      r.batchId,
        ref:          r['Ref']          || '',
        drugCode:     r['Generic Drug Code'] || '',
        drugName:     r['Generic Name'] || '',
        pharmacy:     n._pharmacy,
        license:      String(r['License'] || ''),
        mob:          r['Mob']          || '',
        region:       n._region,
        senior:       n._senior,
        supervisor:   n._supervisor,
        district:     n._district,
        netValue:     n._nv,
        uploadDate:   n._date,
        group:        String(r['group'] || ''),
      };
    });
  }

  const filtered = applyFilters(working, filters);
  const total    = filtered.length;
  const data     = filtered.slice((page - 1) * pageSize, page * pageSize);
  res.json({ success: true, data, total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
});

// GET KPIs for medical devices
router.get('/medical-devices/kpis', authenticate, (req, res) => {
  const records: any[] = readDB('medical_devices.json');
  const filters = req.query.filters ? JSON.parse(req.query.filters as string) : {};
  const data = applyFilters(records, filters);
  const delivered = data.filter(r => r.status === 'Delivered');
  const outForDelivery = data.filter(r => r.status === 'Out for Delivery');
  const deliveredValue = delivered.reduce((s, r) => s + (r.value || 0), 0);
  const outValue = outForDelivery.reduce((s, r) => s + (r.value || 0), 0);
  const basketValue = delivered.length > 0 ? Math.round(deliveredValue / delivered.length) : 0;
  // stock per product
  const stockMap: Record<string, number> = {};
  data.forEach(r => { if (r.deviceType) stockMap[r.deviceType] = (stockMap[r.deviceType] || 0) + (r.stockQty || 0); });
  res.json({ success: true, data: { total: data.length, deliveredCount: delivered.length, deliveredValue: Math.round(deliveredValue), outForDeliveryCount: outForDelivery.length, outForDeliveryValue: Math.round(outValue), basketValue, stockByProduct: stockMap } });
});

// GET KPIs for churned customer or vip files
router.get('/:projectId/kpis', authenticate, (req, res) => {
  const { projectId } = req.params;
  if (projectId === 'medical-devices') return; // handled above
  const dbFile = DB_MAP[projectId];
  if (!dbFile) return res.status(404).json({ success: false, message: 'Not found' });
  const records: any[] = readDB(dbFile);
  const filters = req.query.filters ? JSON.parse(req.query.filters as string) : {};
  const data = applyFilters(records, filters);

  if (['churned-customer', 'hybrid-pharmacy', 'vip-files', 'high-value', 'p2p', 'pill-pack'].includes(projectId)) {

    if (['churned-customer','hybrid-pharmacy'].includes(projectId)) {
      // ── Real business logic for Churned Customer ──────────────────────────
      // Uploaded     = total rows
      // Invoiced     = rows where Net Value > 0
      // Net Value    = sum of Net Value column
      // Success Rate = Invoiced / Uploaded * 100
      // Pending      = Uploaded - Invoiced
      // Estimated    = Net Value ÷ (Success Rate / 100)
      // Missed       = Estimated Value - Net Value
      const norm = data.map(normalizeChurned);
      const uploaded      = norm.length;
      const invoiced      = norm.filter(r => r._nv > 0);
      const invoicedCount = invoiced.length;
      const netValueTotal = norm.reduce((s: number, r: any) => s + r._nv, 0);
      const successRate   = uploaded > 0 ? parseFloat((invoicedCount / uploaded * 100).toFixed(2)) : 0;
      const pending       = uploaded - invoicedCount;
      const estimatedValue = successRate > 0 ? netValueTotal / (successRate / 100) : 0;
      const missedValue    = Math.max(0, estimatedValue - netValueTotal);
      return res.json({ success: true, data: {
        totalUploaded:   uploaded,
        totalDispensed:  invoicedCount,
        netValue:        Math.round(netValueTotal),
        dispensedValue:  Math.round(netValueTotal),
        remaining:       pending,
        successRate:     parseFloat(successRate.toFixed(2)),
        valueSuccessRate: parseFloat(successRate.toFixed(2)),
        estimatedValue:  Math.round(estimatedValue),
        missedValue:     Math.round(missedValue),
        totalValue:      Math.round(estimatedValue),
      }});
    }

    // ── Standard status-based logic for vip-files, high-value, p2p, pill-pack ─
    const dispensed = data.filter(r => r.status === 'Dispensed');
    const dispensedValue = dispensed.reduce((s, r) => s + (r.dispensedValue || 0), 0);
    const estimatedValue = data.reduce((s, r) => s + (r.totalValue || 0), 0);
    const missedValue = Math.max(0, estimatedValue - dispensedValue);
    const successRate = data.length > 0 ? Math.round(dispensed.length / data.length * 100) : 0;
    const valueSuccessRate = estimatedValue > 0 ? Math.round(dispensedValue / estimatedValue * 100) : 0;
    return res.json({ success: true, data: { totalUploaded: data.length, totalDispensed: dispensed.length, netValue: Math.round(dispensedValue), dispensedValue: Math.round(dispensedValue), remaining: data.length - dispensed.length, successRate, valueSuccessRate, estimatedValue: Math.round(estimatedValue), missedValue: Math.round(missedValue), totalValue: Math.round(estimatedValue) } });
  }

  if (projectId === 'yusur') {
    const unavailable = data.filter(r => r.status === 'Unavailable');
    const allocated = data.filter(r => r.status !== 'Unavailable');
    const fulfilled = data.filter(r => r.status === 'Fulfilled');
    const failedOther = data.filter(r => r.status === 'Failed - Other Reason');
    const failedBranch = data.filter(r => r.status === 'Failed - Branch Closed');
    const failedTech = data.filter(r => r.status === 'Failed - Technical Issue');
    const failedCancel = data.filter(r => r.status === 'Failed - Cancelled by Provider');
    const failedTimeout = data.filter(r => r.status === 'Failed - Timeout');
    const allocLen = allocated.length || 1;
    const fulfillmentRate = Math.round(fulfilled.length / allocLen * 100);
    const unavailableRate = data.length > 0 ? Math.round(unavailable.length / data.length * 100) : 0;
    // Invoices
    const invoices: any[] = readDB('yusur_invoices.json');
    const invoiceFiltered = applyFilters(invoices, filters);
    const totalInvoiceValue = invoiceFiltered.reduce((s, r) => s + (r.value || 0), 0);
    const basketValue = invoiceFiltered.length > 0 ? Math.round(totalInvoiceValue / invoiceFiltered.length) : 0;
    return res.json({ success: true, data: { totalOrders: data.length, unavailableOrders: unavailable.length, unavailableRate, allocatedOrders: allocated.length, fulfilledOrders: fulfilled.length, fulfillmentRate, failures: { otherReason: failedOther.length, branchClosed: failedBranch.length, technicalIssue: failedTech.length, cancelled: failedCancel.length, timeout: failedTimeout.length, otherPct: Math.round(failedOther.length / allocLen * 100), branchPct: Math.round(failedBranch.length / allocLen * 100), techPct: Math.round(failedTech.length / allocLen * 100), cancelPct: Math.round(failedCancel.length / allocLen * 100), timeoutPct: Math.round(failedTimeout.length / allocLen * 100) }, invoices: { count: invoiceFiltered.length, totalValue: Math.round(totalInvoiceValue), basketValue } } });
  }

  res.json({ success: true, data: { total: data.length } });
});

// GET chart data
router.get('/:projectId/charts/:chartType', authenticate, (req, res) => {
  const { projectId, chartType } = req.params;
  const dbFile = DB_MAP[projectId];
  if (!dbFile) return res.status(404).json({ success: false, message: 'Not found' });
  const records: any[] = readDB(dbFile);
  const filters = req.query.filters ? JSON.parse(req.query.filters as string) : {};
  const data = applyFilters(records, filters);

  if (chartType === 'trend') {
    const grouped: Record<string, { count: number; value: number }> = {};
    const rows = ['churned-customer','hybrid-pharmacy'].includes(projectId) ? data.map(normalizeChurned) : data;
    rows.forEach((r: any) => {
      let dateStr: string;
      if (['churned-customer','hybrid-pharmacy'].includes(projectId)) {
        dateStr = r._date || '';
      } else {
        const raw = rowVal(r, 'orderDate', 'prescriptionDate', 'uploadDate', 'invoiceDate');
        dateStr = typeof raw === 'number' ? excelSerialToDate(raw) : String(raw || '');
      }
      const month = dateStr.substring(0, 7);
      if (month && month.length === 7) {
        if (!grouped[month]) grouped[month] = { count: 0, value: 0 };
        grouped[month].count++;
        grouped[month].value += ['churned-customer','hybrid-pharmacy'].includes(projectId)
          ? (r._nv || 0)
          : (r.value || r.dispensedValue || r.totalValue || 0);
      }
    });
    const sorted = Object.entries(grouped).sort(([a], [b]) => a.localeCompare(b));
    return res.json({ success: true, data: sorted.map(([month, v]) => ({ month, count: v.count, value: Math.round(v.value) })) });
  }

  if (chartType === 'by-region') {
    const grouped: Record<string, number> = {};
    data.forEach(r => { if (r.region) grouped[r.region] = (grouped[r.region] || 0) + 1; });
    return res.json({ success: true, data: Object.entries(grouped).map(([region, count]) => ({ region, count })) });
  }

  if (chartType === 'by-status') {
    const grouped: Record<string, number> = {};
    data.forEach(r => { if (r.status) grouped[r.status] = (grouped[r.status] || 0) + 1; });
    return res.json({ success: true, data: Object.entries(grouped).map(([status, count]) => ({ status, count })) });
  }

  if (chartType === 'by-senior') {
    const grouped: Record<string, { total: number, dispensed: number }> = {};
    data.forEach(r => {
      const k = r.senior || r.supervisor || 'Unknown';
      if (!grouped[k]) grouped[k] = { total: 0, dispensed: 0 };
      grouped[k].total++;
      if (r.status === 'Dispensed') grouped[k].dispensed++;
    });
    return res.json({ success: true, data: Object.entries(grouped).map(([senior, v]) => ({ senior, count: v.total, dispensed: v.dispensed, rate: Math.round(v.dispensed / v.total * 100) })).sort((a, b) => b.count - a.count) });
  }

  // ── Senior (or any dim) value+count by month ────────────────────────────
  if (chartType === 'senior-by-month') {
    const isChurned = ['churned-customer','hybrid-pharmacy'].includes(projectId);
    const rows = isChurned ? data.map(normalizeChurned) : data;
    // 1. find top 6 seniors by total netValue
    const seniorTotals: Record<string, number> = {};
    rows.forEach((r: any) => {
      const s = isChurned ? r._senior : (r.senior || r.supervisor || 'Unknown');
      if (s) seniorTotals[s] = (seniorTotals[s] || 0) + (isChurned ? (r._nv || 0) : (r.dispensedValue || r.value || 0));
    });
    const topSeniors = Object.entries(seniorTotals)
      .sort(([,a],[,b]) => b - a)
      .slice(0, 6)
      .map(([name]) => name);

    // 2. group by month × senior
    const monthMap: Record<string, Record<string, { count: number; value: number }>> = {};
    rows.forEach((r: any) => {
      const dateStr = isChurned ? (r._date || '') : String(rowVal(r, 'uploadDate','orderDate','prescriptionDate') || '');
      const month = dateStr.substring(0, 7);
      if (!month || month.length !== 7) return;
      const s = isChurned ? r._senior : (r.senior || r.supervisor || 'Unknown');
      if (!topSeniors.includes(s)) return;
      if (!monthMap[month]) monthMap[month] = {};
      if (!monthMap[month][s]) monthMap[month][s] = { count: 0, value: 0 };
      monthMap[month][s].count++;
      monthMap[month][s].value += isChurned ? (r._nv || 0) : (r.dispensedValue || r.value || 0);
    });

    const sorted = Object.entries(monthMap).sort(([a],[b]) => a.localeCompare(b));
    const result = sorted.map(([month, seniorData]) => {
      const row: any = { month };
      topSeniors.forEach(s => {
        row[s] = Math.round(seniorData[s]?.value || 0);
        row[`${s}_count`] = seniorData[s]?.count || 0;
      });
      return row;
    });
    return res.json({ success: true, data: result, seniors: topSeniors });
  }

  if (chartType === 'by-date') {
    const grouped: Record<string, number> = {};
    data.forEach(r => {
      const d = (r.uploadDate || r.prescriptionDate || r.orderDate || '').substring(0, 7);
      if (d) grouped[d] = (grouped[d] || 0) + 1;
    });
    const sorted = Object.entries(grouped).sort(([a], [b]) => a.localeCompare(b));
    return res.json({ success: true, data: sorted.map(([month, count]) => ({ month, count })) });
  }

  if (chartType === 'by-dimension') {
    const dimension = (req.query.dimension as string) || 'senior';
    const isChurned = ['churned-customer','hybrid-pharmacy'].includes(projectId);
    // Map frontend dimension key → normalized field for churned data
    const churnedDimKey: Record<string, string> = {
      senior: '_senior', supervisor: '_supervisor',
      region: '_region', district: '_district', pharmacy: '_pharmacy',
    };
    const rows = isChurned ? data.map(normalizeChurned) : data;
    const grouped: Record<string, { uploaded: number; invoiced: number; netValue: number }> = {};
    rows.forEach((r: any) => {
      const dimKey = isChurned ? (churnedDimKey[dimension] || dimension) : dimension;
      const k = r[dimKey] || rowVal(r, dimension) || 'Unknown';
      if (!grouped[k]) grouped[k] = { uploaded: 0, invoiced: 0, netValue: 0 };
      grouped[k].uploaded++;
      const isInv = isChurned
        ? r._nv > 0
        : ['Dispensed', 'Delivered', 'Fulfilled'].includes(r.status);
      if (isInv) {
        grouped[k].invoiced++;
        grouped[k].netValue += isChurned ? (r._nv || 0) : (r.dispensedValue || r.value || 0);
      }
    });
    const result = Object.entries(grouped).map(([name, v]) => ({
      name,
      uploaded: v.uploaded,
      invoiced: v.invoiced,
      pending: v.uploaded - v.invoiced,
      successRate: Math.round((v.invoiced / (v.uploaded || 1)) * 100),
      netValue: Math.round(v.netValue),
    })).sort((a, b) => b.uploaded - a.uploaded);
    return res.json({ success: true, data: result });   // no cap — return all rows
  }

  if (chartType === 'by-category') {
    // Medical devices product types breakdown
    const PRODUCT_TYPES = ['Beds', 'Wheelchairs', 'Mattress'];
    const result = PRODUCT_TYPES.map(pt => {
      const items = data.filter(r => (r.category || r.deviceType || '').includes(pt));
      const value = items.reduce((s, r) => s + (r.value || 0), 0);
      const total = data.length || 1;
      return { name: pt, count: items.length, value: Math.round(value), pct: Math.round(items.length / total * 100) };
    });
    return res.json({ success: true, data: result });
  }

  if (chartType === 'top-pharmacies') {
    const grouped: Record<string, { total: number, dispensed: number }> = {};
    data.forEach(r => {
      const ph = r.pharmacy || r.pharmacyCode || 'Unknown';
      if (!grouped[ph]) grouped[ph] = { total: 0, dispensed: 0 };
      grouped[ph].total++;
      if (r.status === 'Dispensed' || r.status === 'Delivered' || r.status === 'Fulfilled') grouped[ph].dispensed++;
    });
    const arr = Object.entries(grouped).map(([name, v]) => ({ name, total: v.total, dispensed: v.dispensed, rate: Math.round(v.dispensed / v.total * 100) })).sort((a, b) => b.rate - a.rate);
    return res.json({ success: true, data: { top5: arr.slice(0, 5), bottom5: arr.slice(-5).reverse() } });
  }

  if (chartType === 'by-device') {
    const grouped: Record<string, { count: number, value: number }> = {};
    data.forEach(r => { const k = r.deviceType || 'Unknown'; if (!grouped[k]) grouped[k] = { count: 0, value: 0 }; grouped[k].count++; grouped[k].value += r.value || 0; });
    return res.json({ success: true, data: Object.entries(grouped).map(([device, v]) => ({ device, count: v.count, value: Math.round(v.value) })) });
  }

  if (chartType === 'failure-breakdown') {
    const failTypes = ['Other Reason', 'Branch Closed', 'Technical Issue', 'Cancelled by Provider', 'Timeout'];
    const allocated = data.filter(r => r.status !== 'Unavailable').length || 1;
    const breakdown = failTypes.map(ft => ({
      reason: ft,
      count: data.filter(r => r.status === `Failed - ${ft}`).length,
      pct: Math.round(data.filter(r => r.status === `Failed - ${ft}`).length / allocated * 100),
    }));
    return res.json({ success: true, data: breakdown });
  }

  res.json({ success: true, data: [] });
});

// GET filter options
router.get('/:projectId/filter-options', authenticate, (req, res) => {
  const { projectId } = req.params;
  const dbFile = DB_MAP[projectId];
  if (!dbFile) return res.status(404).json({ success: false, message: 'Not found' });
  const records: any[] = readDB(dbFile);

  // Churned Customer: real uploaded data has different column names
  if (['churned-customer','hybrid-pharmacy'].includes(projectId) && records.length > 0 && isRealChurnedRow(records[0])) {
    const norm = records.map(normalizeChurned);
    const options: Record<string, string[]> = {};
    const dimMap: Record<string, string> = {
      region: '_region', senior: '_senior',
      supervisor: '_supervisor', district: '_district', pharmacy: '_pharmacy',
    };
    for (const [key, normKey] of Object.entries(dimMap)) {
      const vals = [...new Set(norm.map((r: any) => r[normKey]).filter(Boolean))].sort() as string[];
      if (vals.length > 0) options[key] = vals;
    }
    return res.json({ success: true, data: options });
  }

  // Standard format (seed data / other projects)
  const cols = ['region', 'pharmacy', 'status', 'deviceType', 'category', 'supervisor', 'district', 'senior', 'vipCategory', 'failureReason'];
  const options: Record<string, string[]> = {};
  cols.forEach(col => {
    const vals = [...new Set(records.map(r => r[col]).filter(Boolean))].sort() as string[];
    if (vals.length > 0) options[col] = vals;
  });
  res.json({ success: true, data: options });
});

// PUT record (inline edit)
router.put('/:projectId/records/:id', authenticate, requireRole('admin'), (req: AuthRequest, res) => {
  const { projectId, id } = req.params;
  const dbFile = DB_MAP[projectId];
  if (!dbFile) return res.status(404).json({ success: false, message: 'Not found' });
  const records: any[] = readDB(dbFile);
  const idx = records.findIndex(r => r.id === id);
  if (idx === -1) return res.status(404).json({ success: false, message: 'Record not found' });
  // Prevent overwriting system fields
  const { id: _id, batchId, isDeleted, ...updates } = req.body;
  records[idx] = { ...records[idx], ...updates };
  writeDB(dbFile, records);
  const logs: any[] = readDB('audit_logs.json');
  logs.push({ id: uuidv4(), userId: req.user!.username, action: 'UPDATE_RECORD', resource: projectId, detail: `Updated record ${id}`, createdAt: new Date().toISOString() });
  writeDB('audit_logs.json', logs);
  res.json({ success: true, data: records[idx] });
});

// DELETE record
router.delete('/:projectId/records/:id', authenticate, requireRole('admin'), (req: AuthRequest, res) => {
  const dbFile = DB_MAP[req.params.projectId];
  if (!dbFile) return res.status(404).json({ success: false, message: 'Not found' });
  const records: any[] = readDB(dbFile);
  const idx = records.findIndex(r => r.id === req.params.id);
  if (idx === -1) return res.status(404).json({ success: false, message: 'Record not found' });
  records[idx].isDeleted = true;
  writeDB(dbFile, records);
  // audit log
  const logs: any[] = readDB('audit_logs.json');
  logs.push({ id: uuidv4(), userId: req.user!.username, action: 'DELETE_RECORD', resource: req.params.projectId, detail: `Deleted record ${req.params.id}`, createdAt: new Date().toISOString() });
  writeDB('audit_logs.json', logs);
  res.json({ success: true, message: 'Record deleted' });
});

// GET rankings (top/bottom pharmacies by project)
router.get('/:projectId/rankings', authenticate, (req, res) => {
  const { projectId } = req.params;
  const dbFile = DB_MAP[projectId];
  if (!dbFile) return res.status(404).json({ success: false, message: 'Not found' });
  const records: any[] = readDB(dbFile);
  const filters = req.query.filters ? JSON.parse(req.query.filters as string) : {};
  const data = applyFilters(records, filters);
  const groupBy = (req.query.groupBy as string) || 'region';
  const isChurned = ['churned-customer','hybrid-pharmacy'].includes(projectId);
  const churnedDimKey: Record<string, string> = {
    region: '_region', senior: '_senior',
    supervisor: '_supervisor', district: '_district', pharmacy: '_pharmacy',
  };
  const rows = isChurned ? data.map(normalizeChurned) : data;
  const grouped: Record<string, { total: number, dispensed: number, value: number }> = {};
  rows.forEach((r: any) => {
    const dimKey = isChurned ? (churnedDimKey[groupBy] || groupBy) : groupBy;
    const k = r[dimKey] || rowVal(r, groupBy) || 'Unknown';
    if (!grouped[k]) grouped[k] = { total: 0, dispensed: 0, value: 0 };
    grouped[k].total++;
    const isInv = isChurned ? r._nv > 0 : ['Dispensed', 'Delivered', 'Fulfilled'].includes(r.status);
    if (isInv) {
      grouped[k].dispensed++;
      grouped[k].value += isChurned ? (r._nv || 0) : (r.dispensedValue || r.value || 0);
    }
  });
  const arr = Object.entries(grouped).map(([name, v]) => ({ name, total: v.total, dispensed: v.dispensed, value: Math.round(v.value), rate: Math.round(v.dispensed / v.total * 100) })).sort((a, b) => b.rate - a.rate);
  res.json({ success: true, data: { top5: arr.slice(0, 5), bottom5: [...arr].sort((a, b) => a.rate - b.rate).slice(0, 5) } });
});

export default router;
